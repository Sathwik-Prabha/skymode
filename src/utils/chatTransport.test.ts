import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/weather-chat-worker.js';
import { streamWeatherChat } from '../services/weatherChat';

const params = {
  message: 'Weather?', history: [], mode: 'fast' as const, weatherContext: '',
  onToken: (_text: string) => {},
};
const chunk = 'event: chunk\ndata: {"delta":"Rain"}\n\n';
const done = 'event: done\ndata: {"ok":true}\n\n';
const sse = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });

test('Worker preserves both assistant role spellings and accepts both local origins', async t => {
  const requests: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)).contents.map((m: { role: string }) => m.role));
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Rain' }] } }] });
  });
  for (const origin of ['http://localhost:3000', 'http://127.0.0.1:3000']) {
    const history = ['user', 'assistant', 'user', 'model'].map(role => ({ role, text: 'test' }));
    const response = await worker.fetch(new Request(origin + '/api/weather-chat', {
      method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ ...params, history }),
    }), { GEMINI_API_KEY: 'test' });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    assert.deepEqual(requests.at(-1), ['user', 'model', 'user', 'model', 'user']);
  }
});

test('chat accepts complete JSON and SSE with CRLF delimiters', async t => {
  const replies = [Response.json({ text: 'Rain' }), sse((chunk + done).replaceAll('\n', '\r\n'))];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (let i = 0; i < 2; i++) {
    const tokens: string[] = [];
    const result = await streamWeatherChat({ ...params, onToken: text => tokens.push(text) });
    assert.equal(result.fullText, 'Rain');
    assert.deepEqual(tokens, ['Rain']);
  }
});

test('truncation, negative completion and server failures reject the response', async t => {
  const replies = [sse(chunk), sse(chunk + done.replace('true', 'false')),
    sse(chunk + 'event: error\ndata: {"error":"interrupted"}\n\n'), new Response('', { status: 503 })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (const error of [/before completion/, /incomplete/, /interrupted/, /503/]) {
    await assert.rejects(streamWeatherChat(params), error);
  }
});

test('rate limiting uses a clear retry message regardless of upstream copy', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Limit exceeded' }, { status: 429 }));
  await assert.rejects(streamWeatherChat(params), { message: 'Too many requests — please wait a moment.' });
});

test('timeout and manual stop cancel a pending chat request', async t => {
  t.mock.method(globalThis, 'fetch', (_url: string, { signal }: { signal: AbortSignal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  let expire!: () => void;
  t.mock.method(globalThis, 'setTimeout', (callback: () => void, delay: number) => {
    assert.equal(delay, 25_000);
    expire = callback;
  });
  const hanging = streamWeatherChat(params);
  expire();
  await assert.rejects(hanging, /timed out after 25 seconds/);
  const controller = new AbortController();
  const stopped = streamWeatherChat({ ...params, signal: controller.signal });
  controller.abort();
  await assert.rejects(stopped, { name: 'AbortError' });
});

test('POST keeps the last eight usable turns and limits each to 2000 characters', async t => {
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    return Response.json({ text: 'OK' });
  });
  const history = Array.from({ length: 15 }, (_, i) => ({
    id: String(i), createdAt: i, role: 'user' as const,
    text: i === 13 ? '  ' : String(i) + 'x'.repeat(2500), error: i === 12,
  }));
  await streamWeatherChat({ ...params, history });
  const turns: { text: string }[] = JSON.parse(bodies[0]).history;
  assert.deepEqual(turns.map(m => parseInt(m.text)), [5, 6, 7, 8, 9, 10, 11, 14]);
  assert.ok(turns.every(m => m.text.length === 2000));

  await streamWeatherChat({
    ...params, history: history.map(m => ({ ...m, text: m.id + '日'.repeat(2000) })),
    weatherContext: '日'.repeat(4000),
  });
  assert.ok(Buffer.byteLength(bodies[1]) <= 24_000);
  assert.ok(JSON.parse(bodies[1]).history.at(-1).text.startsWith('14'));
});
