import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentResponse,
} from '@google/genai';
import type WebPushType from 'web-push';

const require = createRequire(import.meta.url);
const webPush = require('web-push') as typeof WebPushType;
import type { AlertSeverity, GeoLocation, WeatherAlert } from './src/types/weather.ts';
import {
  buildAlertDedupeKey,
  buildTestNotificationPayload,
  formatAlertNotificationPayload,
  pruneDeliveredRegistry,
  shouldNotifyForAlert,
  validatePushEndpointUrl,
} from './src/utils/notifications.ts';
import { deriveOpenMeteoAdvisories, mergeAndSortAlerts, normalizeNwsAlerts } from './src/utils/alerts.ts';
import { normalizeOpenMeteoWeather } from './src/utils/weather.ts';
import {
  buildWeatherSystemInstruction,
  MAX_CHAT_MESSAGE_CHARS,
  MAX_WEATHER_CONTEXT_CHARS,
  resolveChatModel,
  resolveChatThinkingLevel,
  sanitizeChatHistory,
} from './src/utils/weatherChat.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SERVER_POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const TEST_RATE_LIMIT_MS = 5000;
const MAX_SAVED_LOCATIONS = 12;
const MAX_SUBSCRIPTIONS = 2000;

const NWS_SUPPORTED_COUNTRIES = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP']);
const VALID_SEVERITIES = new Set<AlertSeverity>(['extreme', 'severe', 'moderate', 'minor']);

// Configure VAPID credentials from environment or generate ephemeral in-memory keys for local/preview
let vapidPublicKey = (process.env.VAPID_PUBLIC_KEY ?? '').trim();
let vapidPrivateKey = (process.env.VAPID_PRIVATE_KEY ?? '').trim();
const vapidSubject = (process.env.VAPID_SUBJECT ?? 'mailto:alerts@skymode.app').trim();
const vapidConfiguredFromEnv = Boolean(vapidPublicKey && vapidPrivateKey);

if (!vapidConfiguredFromEnv) {
  const generated = webPush.generateVAPIDKeys();
  vapidPublicKey = generated.publicKey;
  vapidPrivateKey = generated.privateKey;
}

webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

interface StoredPushSubscription {
  id: string;
  tokenHash: Buffer;
  subscription: {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  locations: GeoLocation[];
  minSeverity: AlertSeverity;
  disabledCityIds: string[];
  deliveredRegistry: Record<string, number>;
  lastTestAt: number;
  createdAt: number;
}

const subscriptions = new Map<string, StoredPushSubscription>();

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeTokenEquals(rawToken: string, expectedHash: Buffer): boolean {
  const actualHash = sha256(rawToken);
  if (actualHash.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length >= 32 && token.length <= 256 ? token : null;
}

function findAuthorizedSubscription(req: Request): StoredPushSubscription | null {
  const token = getBearerToken(req);
  if (!token) return null;
  const subId = typeof req.body?.subscriptionId === 'string' ? req.body.subscriptionId : null;

  if (subId) {
    const candidate = subscriptions.get(subId);
    if (candidate && safeTokenEquals(token, candidate.tokenHash)) {
      return candidate;
    }
    return null;
  }

  for (const sub of subscriptions.values()) {
    if (safeTokenEquals(token, sub.tokenHash)) {
      return sub;
    }
  }
  return null;
}

function sanitizeLocations(raw: unknown): GeoLocation[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: GeoLocation[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (cleaned.length >= MAX_SAVED_LOCATIONS) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 64) : '';
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 100) : '';
    const country = typeof obj.country === 'string' ? obj.country.trim().slice(0, 100) : '';
    const countryCode =
      typeof obj.countryCode === 'string' ? obj.countryCode.trim().toUpperCase().slice(0, 4) : undefined;
    const timezone = typeof obj.timezone === 'string' ? obj.timezone.trim().slice(0, 64) : undefined;
    const latitude = typeof obj.latitude === 'number' ? obj.latitude : Number.NaN;
    const longitude = typeof obj.longitude === 'number' ? obj.longitude : Number.NaN;

    if (
      !id ||
      !name ||
      seen.has(id) ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      continue;
    }

    seen.add(id);
    cleaned.push({
      id,
      name,
      country: country || countryCode || 'Unknown',
      countryCode,
      timezone,
      latitude,
      longitude,
    });
  }

  return cleaned;
}

function sanitizeSeverity(raw: unknown): AlertSeverity {
  if (typeof raw === 'string' && VALID_SEVERITIES.has(raw as AlertSeverity)) {
    return raw as AlertSeverity;
  }
  return 'moderate';
}

function sanitizeDisabledCityIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim().slice(0, 64))
    .slice(0, MAX_SAVED_LOCATIONS);
}

function isUsCoverage(loc: GeoLocation): boolean {
  if (loc.countryCode) {
    return NWS_SUPPORTED_COUNTRIES.has(loc.countryCode.toUpperCase());
  }
  const { latitude: lat, longitude: lon } = loc;
  return (
    (lat >= 24.3 && lat <= 49.4 && lon >= -125.0 && lon <= -66.8) ||
    (lat >= 51.0 && lat <= 71.5 && lon >= -170.0 && lon <= -129.9) ||
    (lat >= 18.8 && lat <= 22.4 && lon >= -160.5 && lon <= -154.7)
  );
}

// Open-Meteo 429 protection: 15-min cache by rounded lat/lon + serial queue.
const alertCache = new Map<string, { at: number; data: WeatherAlert[] }>();
let alertQueue: Promise<unknown> = Promise.resolve();
async function fetchAlertsForLocationServer(loc: GeoLocation): Promise<WeatherAlert[]> {
  const key = `${loc.latitude.toFixed(2)},${loc.longitude.toFixed(2)}`;
  const hit = alertCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit.data;
  const run = alertQueue.then(() => fetchAlertsUncached(loc));
  alertQueue = run.catch(() => undefined);
  const data = await run;
  alertCache.set(key, { at: Date.now(), data });
  return data;
}
async function fetchAlertsUncached(loc: GeoLocation): Promise<WeatherAlert[]> {
  const forecastParams = new URLSearchParams({
    latitude: loc.latitude.toFixed(4),
    longitude: loc.longitude.toFixed(4),
    timezone: 'auto',
    forecast_days: '2',
    current: [
      'temperature_2m',
      'apparent_temperature',
      'relative_humidity_2m',
      'is_day',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'pressure_msl',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
    ].join(','),
    hourly: [
      'temperature_2m',
      'apparent_temperature',
      'relative_humidity_2m',
      'precipitation_probability',
      'precipitation',
      'weather_code',
      'pressure_msl',
      'visibility',
      'wind_speed_10m',
      'wind_direction_10m',
      'uv_index',
      'is_day',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'sunrise',
      'sunset',
      'uv_index_max',
      'precipitation_probability_max',
      'precipitation_sum',
      'wind_speed_10m_max',
    ].join(','),
  });

  const aqiParams = new URLSearchParams({
    latitude: loc.latitude.toFixed(4),
    longitude: loc.longitude.toFixed(4),
    timezone: 'auto',
    current: 'us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide',
  });

  const [forecastRes, aqiRes, nwsRes] = await Promise.allSettled([
    fetch(`https://api.open-meteo.com/v1/forecast?${forecastParams.toString()}`),
    fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${aqiParams.toString()}`),
    isUsCoverage(loc)
      ? fetch(
          `https://api.weather.gov/alerts/active?point=${encodeURIComponent(
            `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}`
          )}`,
          {
            headers: {
              Accept: 'application/geo+json',
              'User-Agent': 'SKYMODE Weather Alerts (alerts@skymode.app)',
            },
          }
        )
      : Promise.resolve(null),
  ]);

  let derived: WeatherAlert[] = [];
  if (forecastRes.status === 'fulfilled' && forecastRes.value.ok) {
    const forecastJson = (await forecastRes.value.json()) as unknown;
    const aqiJson =
      aqiRes.status === 'fulfilled' && aqiRes.value.ok ? ((await aqiRes.value.json()) as unknown) : null;
    try {
      const bundle = normalizeOpenMeteoWeather(
        forecastJson as Record<string, unknown>,
        aqiJson as Record<string, unknown> | null,
        loc
      );
      derived = deriveOpenMeteoAdvisories(bundle);
    } catch {
      derived = [];
    }
  }

  let official: WeatherAlert[] = [];
  if (nwsRes.status === 'fulfilled' && nwsRes.value && nwsRes.value.ok) {
    try {
      const nwsJson = (await nwsRes.value.json()) as unknown;
      official = normalizeNwsAlerts(nwsJson, Date.now());
    } catch {
      official = [];
    }
  }

  return mergeAndSortAlerts(official, derived);
}

async function evaluateAndPushForSubscriber(sub: StoredPushSubscription): Promise<{
  checkedLocations: number;
  alertsFound: number;
  notificationsSent: number;
}> {
  const now = Date.now();
  sub.deliveredRegistry = pruneDeliveredRegistry(sub.deliveredRegistry, now);

  const monitored = sub.locations.filter((loc) => !sub.disabledCityIds.includes(loc.id));
  let alertsFound = 0;
  let notificationsSent = 0;

  for (const loc of monitored) {
    let alerts: WeatherAlert[] = [];
    try {
      alerts = await fetchAlertsForLocationServer(loc);
    } catch {
      continue;
    }

    alertsFound += alerts.length;

    for (const alert of alerts) {
      const allowed = shouldNotifyForAlert(
        alert,
        loc.id,
        {
          enabled: true,
          minSeverity: sub.minSeverity,
          disabledCityIds: sub.disabledCityIds,
        },
        sub.deliveredRegistry,
        now
      );
      if (!allowed) continue;

      const payload = formatAlertNotificationPayload(alert, loc, now);
      try {
        await webPush.sendNotification(sub.subscription, JSON.stringify(payload), {
          TTL: 3600,
          urgency: alert.severity === 'extreme' || alert.severity === 'severe' ? 'high' : 'normal',
        });
        sub.deliveredRegistry[buildAlertDedupeKey(loc.id, alert.id)] = now;
        notificationsSent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          subscriptions.delete(sub.id);
          return { checkedLocations: monitored.length, alertsFound, notificationsSent };
        }
      }
    }
  }

  return {
    checkedLocations: monitored.length,
    alertsFound,
    notificationsSent,
  };
}

const CHAT_RATE_WINDOW_MS = 60_000;
const CHAT_RATE_MAX_REQUESTS = 20;
const chatRateBuckets = new Map<string, number[]>();

let sharedGeminiClient: GoogleGenAI | null = null;
let sharedGeminiKeySnapshot = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!sharedGeminiClient || sharedGeminiKeySnapshot !== apiKey) {
    sharedGeminiKeySnapshot = apiKey;
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedGeminiClient;
}

function checkChatRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const timestamps = (chatRateBuckets.get(clientKey) ?? []).filter(
    (t) => now - t < CHAT_RATE_WINDOW_MS
  );
  if (timestamps.length >= CHAT_RATE_MAX_REQUESTS) {
    chatRateBuckets.set(clientKey, timestamps);
    return false;
  }
  timestamps.push(now);
  chatRateBuckets.set(clientKey, timestamps);
  if (chatRateBuckets.size > 1000) {
    const oldest = chatRateBuckets.keys().next().value;
    if (oldest) chatRateBuckets.delete(oldest);
  }
  return true;
}

function classifyGeminiError(err: unknown): { status: number; message: string; retryable: boolean } {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMessage.toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: number }).status)
      : 0;

  if (
    code === 401 ||
    code === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      message:
        'Weather Assistant is temporarily unavailable. Please try again shortly.',
      retryable: false,
    };
  }

  if (code === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Weather Assistant is temporarily unavailable. Please try again shortly.',
      retryable: false,
    };
  }

  if (code === 404 || lower.includes('not_found')) {
    return {
      status: 502,
      message: 'The configured Gemini model could not be found by the upstream API.',
      retryable: false,
    };
  }

  const retryable =
    code === 500 || code === 502 || code === 503 || code === 504 || lower.includes('fetch');
  return {
    status: 502,
    message: 'The Gemini weather assistant is temporarily unavailable. Please try again shortly.',
    retryable,
  };
}

async function openGeminiChatStreamWithRetry(
  ai: GoogleGenAI,
  model: string,
  thinkingLevel: ThinkingLevel | undefined,
  history: Content[],
  systemInstruction: string,
  message: string
): Promise<AsyncGenerator<GenerateContentResponse>> {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const chat = ai.chats.create({
        model,
        history,
        config: {
          systemInstruction,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });
      return await chat.sendMessageStream({ message });
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      if (!classified.retryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350 * 2 ** (attempt - 1)));
    }
  }

  throw lastError;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/weather-chat', async (req: Request, res: Response) => {
    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : undefined) ??
      req.socket.remoteAddress ??
      'unknown';

    if (!checkChatRateLimit(clientIp)) {
      res
        .status(429)
        .json({ error: 'Too many chat requests in a short period. Please wait a few seconds.' });
      return;
    }

    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      res.status(400).json({ error: 'Please enter a weather question before sending.' });
      return;
    }
    if (rawMessage.length > MAX_CHAT_MESSAGE_CHARS) {
      res
        .status(400)
        .json({ error: `Messages must be ${MAX_CHAT_MESSAGE_CHARS} characters or fewer.` });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Weather Assistant is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    const model = resolveChatModel(req.body?.mode);
    const thinkingLevel =
      resolveChatThinkingLevel(req.body?.mode) === 'LOW' ? ThinkingLevel.LOW : undefined;
    const sanitizedHistory = sanitizeChatHistory(req.body?.history);
    const geminiHistory: Content[] = sanitizedHistory.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    }));

    const rawContext =
      typeof req.body?.weatherContext === 'string'
        ? req.body.weatherContext.slice(0, MAX_WEATHER_CONTEXT_CHARS)
        : '';
    const systemInstruction = buildWeatherSystemInstruction(rawContext);

    let stream: AsyncGenerator<GenerateContentResponse>;
    try {
      stream = await openGeminiChatStreamWithRetry(
        ai,
        model,
        thinkingLevel,
        geminiHistory,
        systemInstruction,
        rawMessage
      );
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('meta', { model });

    let clientDisconnected = false;
    req.on('close', () => {
      clientDisconnected = true;
    });

    try {
      for await (const chunk of stream) {
        if (clientDisconnected) break;
        const delta = chunk.text ?? '';
        if (delta) {
          writeEvent('chunk', { delta });
        }
      }
      if (!clientDisconnected) {
        writeEvent('done', { ok: true });
      }
    } catch (err) {
      if (!clientDisconnected) {
        const classified = classifyGeminiError(err);
        writeEvent('error', { error: classified.message });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.get('/api/push/public-key', (_req: Request, res: Response) => {
    res.json({
      publicKey: vapidPublicKey,
      vapidConfigured: vapidConfiguredFromEnv,
    });
  });

  app.post('/api/push/subscribe', (req: Request, res: Response) => {
    const rawSub = req.body?.subscription as Record<string, unknown> | undefined;
    const endpoint = validatePushEndpointUrl(rawSub?.endpoint);
    const keys = rawSub?.keys as Record<string, unknown> | undefined;
    const p256dh = typeof keys?.p256dh === 'string' ? keys.p256dh.trim() : '';
    const auth = typeof keys?.auth === 'string' ? keys.auth.trim() : '';

    if (
      !endpoint ||
      p256dh.length < 16 ||
      p256dh.length > 256 ||
      auth.length < 8 ||
      auth.length > 128
    ) {
      res.status(400).json({ error: 'Invalid Web Push subscription payload.' });
      return;
    }

    if (subscriptions.size >= MAX_SUBSCRIPTIONS) {
      const oldestKey = subscriptions.keys().next().value;
      if (oldestKey) subscriptions.delete(oldestKey);
    }

    const id = crypto.randomUUID();
    const rawToken = crypto.randomBytes(32).toString('hex');
    const stored: StoredPushSubscription = {
      id,
      tokenHash: sha256(rawToken),
      subscription: {
        endpoint,
        keys: { p256dh, auth },
      },
      locations: sanitizeLocations(req.body?.locations),
      minSeverity: sanitizeSeverity(req.body?.minSeverity),
      disabledCityIds: sanitizeDisabledCityIds(req.body?.disabledCityIds),
      deliveredRegistry: {},
      lastTestAt: 0,
      createdAt: Date.now(),
    };

    subscriptions.set(id, stored);

    res.status(201).json({
      ok: true,
      subscriptionId: id,
      subscriptionToken: rawToken,
      monitoredCities: stored.locations.length,
    });
  });

  app.put('/api/push/preferences', (req: Request, res: Response) => {
    const sub = findAuthorizedSubscription(req);
    if (!sub) {
      res.status(401).json({ error: 'Unauthorized push subscription token.' });
      return;
    }

    if (req.body?.locations !== undefined) {
      sub.locations = sanitizeLocations(req.body.locations);
    }
    if (req.body?.minSeverity !== undefined) {
      sub.minSeverity = sanitizeSeverity(req.body.minSeverity);
    }
    if (req.body?.disabledCityIds !== undefined) {
      sub.disabledCityIds = sanitizeDisabledCityIds(req.body.disabledCityIds);
    }

    res.json({
      ok: true,
      monitoredCities: sub.locations.filter((l) => !sub.disabledCityIds.includes(l.id)).length,
    });
  });

  app.post('/api/push/unsubscribe', (req: Request, res: Response) => {
    const sub = findAuthorizedSubscription(req);
    if (!sub) {
      res.status(401).json({ error: 'Unauthorized push subscription token.' });
      return;
    }
    subscriptions.delete(sub.id);
    res.json({ ok: true });
  });

  app.post('/api/push/test', async (req: Request, res: Response) => {
    const sub = findAuthorizedSubscription(req);
    if (!sub) {
      res.status(401).json({ error: 'Unauthorized push subscription token.' });
      return;
    }

    const now = Date.now();
    if (now - sub.lastTestAt < TEST_RATE_LIMIT_MS) {
      res.status(429).json({ error: 'Please wait a few seconds before sending another test alert.' });
      return;
    }
    sub.lastTestAt = now;

    const requestedCityId =
      typeof req.body?.cityId === 'string' ? req.body.cityId.trim().slice(0, 64) : null;
    const targetCity =
      (requestedCityId ? sub.locations.find((l) => l.id === requestedCityId) : null) ??
      sub.locations[0] ?? { id: 'default', name: 'your saved locations' };

    const payload = buildTestNotificationPayload(targetCity, now);

    try {
      await webPush.sendNotification(sub.subscription, JSON.stringify(payload), {
        TTL: 300,
        urgency: 'high',
      });
      res.json({ ok: true, payload });
    } catch (err: unknown) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode)
          : 502;
      if (statusCode === 404 || statusCode === 410) {
        subscriptions.delete(sub.id);
        res.status(410).json({ error: 'Push subscription expired. Please re-enable alerts.' });
        return;
      }
      res.status(502).json({ error: 'Browser push service rejected or could not receive the message.' });
    }
  });

  app.post('/api/push/check-now', async (req: Request, res: Response) => {
    const sub = findAuthorizedSubscription(req);
    if (!sub) {
      res.status(401).json({ error: 'Unauthorized push subscription token.' });
      return;
    }

    const result = await evaluateAndPushForSubscriber(sub);
    res.json({ ok: true, ...result });
  });

  // Periodic server-side weather alert sweep for subscribed users
  const pollTimer = setInterval(() => {
    for (const sub of subscriptions.values()) {
      void evaluateAndPushForSubscriber(sub);
    }
  }, SERVER_POLL_INTERVAL_MS);
  pollTimer.unref();

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SKYMODE server listening on http://0.0.0.0:${PORT}`);
  });
}

void createApp();
