import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig } from 'vite';

test('Vite exposes the explicit browser key and excludes server secrets', async () => {
  const sentinels = {
    GOOGLE_MAPS_API_KEY: 'private-map-fixture',
    GEMINI_API_KEY: 'server-ai-fixture',
    VAPID_PRIVATE_KEY: 'server-push-fixture',
    VITE_GOOGLE_MAPS_API_KEY: 'public-browser-map-fixture',
  };
  const previous = new Map(Object.keys(sentinels).map(name => [name, process.env[name]]));
  try {
    Object.assign(process.env, sentinels);
    const config = await resolveConfig({}, 'build');
    const clientValues = JSON.stringify({ env: config.env, define: config.define });
    for (const secret of [sentinels.GOOGLE_MAPS_API_KEY, sentinels.GEMINI_API_KEY, sentinels.VAPID_PRIVATE_KEY]) {
      assert.ok(!clientValues.includes(secret));
    }
    assert.equal(config.env.VITE_GOOGLE_MAPS_API_KEY, sentinels.VITE_GOOGLE_MAPS_API_KEY);
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
