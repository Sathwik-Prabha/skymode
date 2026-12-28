import { getWeatherSafety, officialWarningUrl } from './weatherSafety';
import type {
  AlertFeedStatus,
  GeoLocation,
  UserPreferences,
  WeatherBundle,
  WeatherChatMode,
  WeatherChatRole,
} from '../types/weather.ts';
import {
  classifyAqi,
  formatPressure,
  formatTemp,
  formatVisibility,
  formatWind,
  getWeatherCondition,
} from './weather.ts';

export const CHAT_MODEL_ID = 'gemini-4-hydrogen' as const;

export const MAX_CHAT_MESSAGE_CHARS = 2000;
export const MAX_CHAT_HISTORY_TURNS = 20;
export const MAX_WEATHER_CONTEXT_CHARS = 6000;

export interface SanitizedChatTurn {
  role: WeatherChatRole;
  text: string;
}

export interface SafeInlineRun {
  text: string;
  bold: boolean;
  href?: string;
}

export type SafeMarkdownBlock =
  | { type: 'paragraph'; runs: SafeInlineRun[] }
  | { type: 'list'; items: SafeInlineRun[][] };

/**
 * Strictly maps a client chat speed mode onto an allowlisted Gemini model ID.
 */
export function resolveChatModel(_mode?: unknown): 'gemini-4-hydrogen' {
  return CHAT_MODEL_ID;
}

/**
 * Maps client response speed mode to a valid Gemini 4 thinking level.
 */
export function resolveChatThinkingLevel(mode: unknown): 'LOW' | 'MEDIUM' {
  return mode === 'fast' ? 'LOW' : 'MEDIUM';
}

/**
 * Sanitizes, bounds, and normalizes multi-turn chat history before passing to Gemini `ai.chats.create`.
 * Guarantees leading user turn, strictly alternating user/model turns, and bounded text lengths.
 */
export function sanitizeChatHistory(raw: unknown): SanitizedChatTurn[] {
  if (!Array.isArray(raw)) return [];

  const filtered: SanitizedChatTurn[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const role = obj.role === 'user' || obj.role === 'model' ? obj.role : null;
    const text = typeof obj.text === 'string' ? obj.text.trim() : '';
    if (!role || !text) continue;
    filtered.push({
      role,
      text: text.slice(0, MAX_CHAT_MESSAGE_CHARS),
    });
  }

  // Keep only the most recent bounded turns
  const recent = filtered.slice(-MAX_CHAT_HISTORY_TURNS);

  // Merge consecutive same-role entries and ensure history starts with a user turn and ends on a model turn
  const normalized: SanitizedChatTurn[] = [];
  for (const turn of recent) {
    if (normalized.length === 0) {
      if (turn.role !== 'user') continue;
      normalized.push(turn);
      continue;
    }
    const prev = normalized[normalized.length - 1];
    if (prev.role === turn.role) {
      prev.text = `${prev.text}\n${turn.text}`.slice(0, MAX_CHAT_MESSAGE_CHARS);
    } else {
      normalized.push(turn);
    }
  }

  // `sendMessageStream` will send the new user message next, so history should end with a model turn
  while (normalized.length > 0 && normalized[normalized.length - 1].role !== 'model') {
    normalized.pop();
  }

  return normalized;
}

// Keep bulletin excerpts whole so a cutoff cannot separate a wind value from its unit.
function officialBulletinExcerpt(description: string): string {
  const text = description.trim();
  const what = /(?:^|\r?\n)\s*\*\s*WHAT(?:\.{3}|…|:)\s*([\s\S]+?)(?=\r?\n\s*\*|$)/i.exec(text)?.[1].trim();
  const excerpt = what ?? text;
  if (excerpt.length <= 420) return excerpt;
  const sentenceEnd = excerpt.search(/[.!?](?=\s|$)/);
  return sentenceEnd >= 0 && sentenceEnd < 420 ? excerpt.slice(0, sentenceEnd + 1) : '';
}

/**
 * Serializes live SKYMODE weather telemetry, alerts, and saved locations into a compact
 * context string for grounding Gemini responses in real current conditions.
 */
export function buildWeatherContextSummary(
  bundle: WeatherBundle | null,
  alertStatus: Partial<Pick<AlertFeedStatus, 'officialFeedStatus' | 'alerts'>> | null | undefined,
  favorites: GeoLocation[],
  prefs: Pick<UserPreferences, 'tempUnit' | 'windUnit' | 'pressureUnit' | 'distanceUnit' | 'aqiScale'>
): string {
  const lines: string[] = [];
  const unavailable = 'Official weather warnings: Status unavailable. Do not claim none are active. Check the local weather authority.';

  lines.push(
    `User unit preferences: Temperature=${prefs.tempUnit === 'F' ? '°F' : '°C'}, Wind=${prefs.windUnit}, Pressure=${prefs.pressureUnit}, Visibility=${prefs.distanceUnit}, AQI scale=${prefs.aqiScale.toUpperCase()}.`
  );

  if (favorites.length > 0) {
    lines.push(
      `Saved locations (${favorites.length}): ${favorites
        .slice(0, 12)
        .map((c) => `${c.name}${c.country ? `, ${c.country}` : ''}`)
        .join('; ')}.`
    );
  }

  if (!bundle) {
    lines.unshift(unavailable);
    lines.push('Current dashboard location: Loading live forecast data.');
    return lines.join('\n').slice(0, MAX_WEATHER_CONTEXT_CHARS);
  }

  const safety = getWeatherSafety(bundle, alertStatus);
  const alerts = alertStatus?.alerts;
  if (alertStatus?.officialFeedStatus === 'unsupported-region') {
    lines.unshift('Official weather warnings: Unavailable in SKYMODE for this region. Do not claim none are active. Check the local weather authority.');
  } else if (alertStatus?.officialFeedStatus === 'live' && Array.isArray(alerts)) {
    lines.unshift(safety.warnings.length
      ? 'Official weather warnings: Official feed checked. Active alerts are listed below.'
      : 'Official weather warnings: None active (official feed checked).');
  } else {
    lines.unshift(unavailable);
  }
  if (safety.reasons.length) {
    lines.unshift(`Outdoor safety constraints: ${safety.reasons.join('; ')}. ${safety.guidance} Never recommend a safe or ideal outdoor window while these apply.`);
    for (const warning of safety.warnings) lines.push(`Official warning: ${warning.event} — ${officialWarningUrl(warning)}`);
  }

  const cond = getWeatherCondition(bundle.current.weatherCode, bundle.current.isDay);
  const today = bundle.daily[0];
  const aqiValue =
    prefs.aqiScale === 'eu' ? bundle.airQuality.europeanAqi : bundle.airQuality.usAqi;
  const aqiCat = classifyAqi(aqiValue, prefs.aqiScale);

  lines.push(
    `Active city: ${bundle.location.name}${bundle.location.admin1 ? `, ${bundle.location.admin1}` : ''}, ${bundle.location.country} (Timezone: ${bundle.timezone}, Local time: ${bundle.current.time}).`
  );

  lines.push(
    `Current conditions: ${cond.label}, Temp ${formatTemp(bundle.current.temperatureC, prefs.tempUnit)}, Feels like ${formatTemp(bundle.current.apparentTemperatureC, prefs.tempUnit)}, Humidity ${bundle.current.relativeHumidity ?? 'N/A'}%, Wind ${formatWind(bundle.current.windSpeedKmh, prefs.windUnit)}${bundle.current.windGustsKmh !== null ? ` (gusts ${formatWind(bundle.current.windGustsKmh, prefs.windUnit)})` : ''}, Rain chance ${bundle.current.precipitationProbability ?? 'N/A'}%, Precip ${bundle.current.precipitationMm ?? 'unavailable'} mm, UV ${bundle.current.uvIndex ?? 'N/A'}, Pressure ${formatPressure(bundle.current.pressureMslHpa, prefs.pressureUnit)}, Visibility ${formatVisibility(bundle.current.visibilityMeters, prefs.distanceUnit)}, Cloud cover ${bundle.current.cloudCoverPct ?? 'N/A'}%.`
  );

  if (today) {
    lines.push(
      `Today's range: High ${formatTemp(today.tempMaxC, prefs.tempUnit)}, Low ${formatTemp(today.tempMinC, prefs.tempUnit)}, Max rain prob ${today.precipitationProbabilityMax ?? 'N/A'}%, Total rain ${today.precipitationSumMm ?? 'unavailable'} mm, Max UV ${today.uvIndexMax ?? 'N/A'}, Sunrise ${today.sunrise ?? 'N/A'}, Sunset ${today.sunset ?? 'N/A'}.`
    );
  }

  if (bundle.airQuality.available) {
    lines.push(
      `Air Quality (${aqiCat.scaleName}): ${aqiValue ?? 'N/A'} (${aqiCat.label}) — PM2.5: ${bundle.airQuality.pm25 ?? 'N/A'} µg/m³, PM10: ${bundle.airQuality.pm10 ?? 'N/A'} µg/m³, Ozone: ${bundle.airQuality.ozone ?? 'N/A'} µg/m³, NO2: ${bundle.airQuality.nitrogenDioxide ?? 'N/A'} µg/m³.`
    );
  }

  const advisories = (alerts ?? []).filter(alert => alert.source === 'open-meteo-derived');
  for (const alert of [...safety.warnings, ...advisories].slice(0, 6)) {
    const official = alert.source === 'nws';
    const source = official ? 'Official NOAA/NWS' : 'Open-Meteo forecast advisory';
    const excerpt = official ? officialBulletinExcerpt(alert.description) : alert.description.slice(0, 260);
    const detail = excerpt && (official ? ` Bulletin excerpt (original units): ${JSON.stringify(excerpt)}` : ` ${excerpt}`);
    lines.push(
      `- [${alert.severity.toUpperCase()} | ${source}] ${alert.event}: ${alert.headline}${alert.windowLabel ? ` (${alert.windowLabel})` : ''}${alert.expires ? ` (Expires: ${alert.expires})` : ''}.${detail}${alert.instruction ? ` Guidance: ${alert.instruction.slice(0, 180)}` : ''}`
    );
  }

  // Next 12 hours snapshot
  const nextHours = bundle.hourly.slice(0, 12);
  if (nextHours.length > 0) {
    const compactHours = nextHours
      .filter((_, idx) => idx % 2 === 0)
      .map((h) => {
        const hh = h.time.slice(11, 16) || h.time;
        const hc = getWeatherCondition(h.weatherCode, h.isDay);
        return `${hh} ${formatTemp(h.temperatureC, prefs.tempUnit)} ${hc.shortLabel} (${h.precipitationProbability === null ? 'precipitation probability unavailable' : h.precipitationProbability + '% precipitation probability'})`;
      })
      .join(' | ');
    lines.push(`Next 12h highlights: ${compactHours}.`);
  }

  // Next 5 days outlook
  const nextDays = bundle.daily.slice(0, 5);
  if (nextDays.length > 0) {
    const compactDays = nextDays
      .map((d) => {
        const dc = getWeatherCondition(d.weatherCode, true);
        return `${d.date}: ${dc.shortLabel} ${formatTemp(d.tempMinC, prefs.tempUnit)}–${formatTemp(d.tempMaxC, prefs.tempUnit)} (${d.precipitationProbabilityMax === null ? 'rain probability unavailable' : d.precipitationProbabilityMax + '% rain probability'})`;
      })
      .join(' | ');
    lines.push(`5-day outlook: ${compactDays}.`);
  }

  return lines.join('\n').slice(0, MAX_WEATHER_CONTEXT_CHARS);
}

/**
 * Constructs the SKYMODE Weather & Alerts specialist system instruction.
 */
export function buildWeatherSystemInstruction(weatherContext: string): string {
  const safeContext = weatherContext.trim().slice(0, MAX_WEATHER_CONTEXT_CHARS);
  return [
    'You are SKYMODE Weather Assistant, a concise, accurate, and practical meteorology and weather-safety advisor.',
    'Role & guidelines:',
    '- Answer questions about current weather, hourly/7-day forecasts, severe weather alerts, air quality, UV safety, clothing/layering, travel timing, and outdoor planning.',
    '- Ground answers about the active city in the supplied SKYMODE telemetry. Match the user\'s preferred units for model readings and forecasts.',
    '- Interpret short follow-ups using recent conversation. Answer historical weather and climate questions as historical context, separate from the live forecast. Say when an official record cannot be verified. Decline new unrelated requests even after a weather discussion.',
    '- Reply in the user’s language and use the standard unit symbols °C, °F, km/h, mph, mm, and %.',
    '- For official alerts, quote wind speeds, ranges, and gusts with their original numbers and units exactly as written in the bulletin. Never convert, relabel, or add equivalents, even when user preferences differ. If a value or its unit is missing or unclear, omit the numeric wind detail and refer to the official bulletin.',
    '- When explaining weather alerts or advisories, clearly distinguish between official government warnings (NOAA/NWS) and model-derived forecast advisories (Open-Meteo), summarize timing and severity, and give clear, actionable safety precautions.',
    '- Only report no active official alerts when the official feed was checked and reported none for the city being discussed. If official status is unsupported, unavailable, or missing, say you cannot verify active official warnings and direct the user to the local weather authority.',
    '- Never invent live measurements for cities or dates not present in the telemetry. If the user asks about a different city not in the live snapshot, explain that you can give general meteorological guidance or they can switch to that city in SKYMODE for live readings.',
    '- Keep responses focused, well-structured, and scannable (short paragraphs or brief bullet points, typically under 180 words unless the user asks for a detailed breakdown).',
    safeContext ? `\nLIVE SKYMODE TELEMETRY SNAPSHOT:\n${safeContext}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Generates contextual starter prompts tailored to the active city and any live weather alerts.
 */
export function buildStarterPrompts(
  bundle: WeatherBundle | null,
  alertStatus: AlertFeedStatus | null
): string[] {
  const city = bundle?.location.name ?? 'this location';
  const activeAlerts = alertStatus?.alerts ?? [];

  if (activeAlerts.length > 0) {
    const topAlert = activeAlerts[0];
    return [
      `Explain the ${topAlert.event} alert in ${city} and what precautions to take.`,
      `What conditions should I check before going outside in ${city} today?`,
      `What should I wear and pack for ${city} over the next 12 hours?`,
      `How is the air quality and visibility affecting outdoor plans in ${city}?`,
    ];
  }

  return [
    `Are there any weather alerts, wind gusts, or hazards to watch for in ${city}?`,
    `What is the best time to go outside in ${city} today?`,
    `Do I need an umbrella or extra layers in ${city} over the next 12 hours?`,
    `Summarize the air quality, UV index, and 5-day trend for ${city}.`,
  ];
}

/**
 * Parses inline **bold** segments into safe React-renderable runs without HTML injection.
 */
function safeMarkdownHref(destination: string): string | undefined {
  if (!/^https?:\/\//i.test(destination)) return;
  try {
    const url = new URL(destination);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    // Keep the label as plain text when the destination is invalid.
  }
}

function appendBareLinks(runs: SafeInlineRun[], text: string, bold: boolean) {
  const urls = /\bhttps?:\/\/[^\s<>"']+/gi;
  let end = 0;
  for (const match of text.matchAll(urls)) {
    const raw = match[0];
    let link = raw.replace(/[.,!?;:]+$/, '');
    let balance = 0;
    for (const character of link) {
      if (character === '(') balance++;
      if (character === ')') balance--;
    }
    while (balance < 0 && link.endsWith(')')) {
      link = link.slice(0, -1);
      balance++;
    }
    const href = safeMarkdownHref(link);
    if (!href) continue;
    if (end < match.index) runs.push({ text: text.slice(end, match.index), bold });
    runs.push({ text: link, bold, href });
    end = match.index + link.length;
  }
  if (end < text.length) runs.push({ text: text.slice(end), bold });
}

function parseInline(line: string, bold = false): SafeInlineRun[] {
  const runs: SafeInlineRun[] = [];
  const tokens = /\[([^\[\]]+)\]\((<[^<>\s]+>|(?:[^\s()<>]|\([^\s()<>]*\))+)(?:[ \t]+(?:"[^"]*"|'[^']*'))?\)|\*\*([^*]+)\*\*/g;
  let lastIdx = 0;
  for (const match of line.matchAll(tokens)) {
    if (match.index > lastIdx) {
      appendBareLinks(runs, line.slice(lastIdx, match.index), bold);
    }
    if (match[2]) {
      const destination = match[2].replace(/^<|>$/g, '');
      const href = safeMarkdownHref(destination);
      runs.push({
        text: match[1],
        bold,
        ...(href ? { href } : {}),
      });
    } else {
      runs.push(...parseInline(match[3], true));
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < line.length) {
    appendBareLinks(runs, line.slice(lastIdx), bold);
  }

  return runs;
}

/**
 * Converts assistant text into safe paragraph and bullet-list blocks for React JSX rendering.
 */
export function parseSafeMarkdownBlocks(text: string): SafeMarkdownBlock[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const blocks: SafeMarkdownBlock[] = [];
  const lines = normalized.split('\n');
  let paragraphLines: string[] = [];
  let listItems: SafeInlineRun[][] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    blocks.push({
      type: 'paragraph',
      runs: parseInline(paragraphLines.join(' ').trim()),
    });
    paragraphLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push({ type: 'list', items: listItems });
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const bulletMatch = /^(?:[-*•]|\d+\.)\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      flushParagraph();
      listItems.push(parseInline(bulletMatch[1].trim()));
      continue;
    }

    // Strip leading markdown heading hashes gracefully
    const headingClean = trimmed.replace(/^#{1,4}\s+/, '');
    flushList();
    paragraphLines.push(headingClean);
  }

  flushParagraph();
  flushList();

  return blocks;
}
