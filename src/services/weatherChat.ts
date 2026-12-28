import type { WeatherChatMessage, WeatherChatMode } from '../types/weather';

export interface StreamWeatherChatParams {
  message: string;
  history: WeatherChatMessage[];
  mode: WeatherChatMode;
  weatherContext: string;
  signal?: AbortSignal;
  onToken: (delta: string) => void;
}

export interface StreamWeatherChatResult {
  fullText: string;
  model: string;
}

/**
 * Streams a multi-turn weather assistant response from the server-side Gemini endpoint (`/api/weather-chat`).
 * Never imports `@google/genai` or handles API keys on the client.
 */
export async function streamWeatherChat(params: StreamWeatherChatParams): Promise<StreamWeatherChatResult> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timeout = new Error('Weather assistant timed out after 25 seconds. Please try again.');
  const timer = setTimeout(() => controller.abort(timeout), 25_000);
  params.signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (params.signal?.aborted) cancel();
    return await requestWeatherChat({ ...params, signal: controller.signal });
  } catch (error) {
    if (controller.signal.reason === timeout) throw timeout;
    throw error;
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', cancel);
  }
}

async function requestWeatherChat({
  message,
  history,
  mode,
  weatherContext,
  signal,
  onToken,
}: StreamWeatherChatParams): Promise<StreamWeatherChatResult> {
  const payload = {
    message: message.trim().slice(0, 2000),
    history: history
      .filter(m => !m.error && m.text.trim())
      .slice(-8)
      .map(m => ({ role: m.role, text: m.text.trim().slice(0, 2000) })),
    mode,
    weatherContext: weatherContext.slice(0, 4000),
  };

  // JSON escaping and multibyte text can exceed the Worker's byte limit even
  // with eight turns. Preserve the current question and newest turns first.
  const encoder = new TextEncoder();
  let body = JSON.stringify(payload);
  while (encoder.encode(body).byteLength > 24_000) {
    if (payload.history.length) payload.history.shift();
    else if (payload.weatherContext.length) payload.weatherContext = payload.weatherContext.slice(0, -256);
    else throw new Error('Please shorten your question.');
    body = JSON.stringify(payload);
  }

  const apiBase = ((import.meta as any).env?.VITE_WEATHER_API_URL ?? '').trim().replace(/\/+$/, '');
  const res = await fetch(apiBase ? `${apiBase}/api/weather-chat` : '/api/weather-chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body,
    signal,
  });

  if (!res.ok) {
    if (res.status === 429) throw new Error('Too many requests — please wait a moment.');
    let errorMessage = `Weather assistant request failed (${res.status}).`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (typeof errBody?.error === 'string' && errBody.error.trim()) {
        errorMessage = errBody.error.trim();
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(errorMessage);
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = (await res.json()) as { text?: string; model?: string; error?: string };
    if (data.error) throw new Error(data.error);
    const fullText = typeof data.text === 'string' ? data.text : '';
    if (fullText) onToken(fullText);
    return { fullText, model: data.model ?? 'gemini-4-hydrogen' };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let completed = false;
  let buffer = '';
  let fullText = '';
  let resolvedModel = mode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const processEventBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataParts: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataParts.push(line.slice(5).trim());
      }
    }

    if (dataParts.length === 0) return;
    const rawData = dataParts.join('\n');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      throw new Error('Invalid weather assistant stream data.');
    }

    if (eventName === 'done') {
      if (parsed.ok !== true) throw new Error('Weather assistant response was incomplete.');
      completed = true;
      return;
    }

    if (eventName === 'error') {
      const errText =
        typeof parsed.error === 'string' && parsed.error.trim()
          ? parsed.error.trim()
          : 'The weather assistant ran into an error while responding.';
      throw new Error(errText);
    }

    if (eventName === 'meta' && typeof parsed.model === 'string') {
      resolvedModel = parsed.model;
      return;
    }

    if (eventName === 'chunk' && typeof parsed.delta === 'string' && parsed.delta.length > 0) {
      fullText += parsed.delta;
      onToken(parsed.delta);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');

      let boundaryIdx = buffer.indexOf('\n\n');
      while (boundaryIdx !== -1) {
        const block = buffer.slice(0, boundaryIdx).trim();
        buffer = buffer.slice(boundaryIdx + 2);
        if (block) {
          processEventBlock(block);
          if (completed) return { fullText, model: resolvedModel };
        }
        boundaryIdx = buffer.indexOf('\n\n');
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processEventBlock(buffer.trim());
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  if (!completed) throw new Error('Weather assistant stream ended before completion. Please retry.');
  return { fullText, model: resolvedModel };
}
