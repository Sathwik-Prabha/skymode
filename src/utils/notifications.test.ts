import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_DEDUPE_WINDOW_MS,
  buildAlertDedupeKey,
  buildTestNotificationPayload,
  formatAlertNotificationPayload,
  meetsSeverityThreshold,
  pruneDeliveredRegistry,
  shouldNotifyForAlert,
  urlBase64ToUint8Array,
  validatePushEndpointUrl,
} from './notifications';
import type { AlertNotificationSettings, WeatherAlert } from '../types/weather';

const SAMPLE_ALERT: WeatherAlert = {
  id: 'nws-alert-123',
  event: 'High Wind Warning',
  severity: 'severe',
  urgency: 'Expected',
  headline: 'High Wind Warning issued until 6:00 PM EST with gusts up to 60 mph.',
  description: 'Damaging winds will blow down trees and power lines.',
  instruction: 'Remain indoors away from windows.',
  areaDesc: 'New York County',
  senderName: 'NWS New York NY',
  effective: '2026-11-25T10:00:00Z',
  expires: '2026-11-25T23:00:00Z',
  source: 'nws',
  hazardKey: 'wind',
};

test('validatePushEndpointUrl allows trusted HTTPS push services and blocks SSRF/private URLs', () => {
  assert.equal(
    validatePushEndpointUrl('https://fcm.googleapis.com/fcm/send/abc123'),
    'https://fcm.googleapis.com/fcm/send/abc123'
  );
  assert.equal(
    validatePushEndpointUrl('https://updates.push.services.mozilla.com/wpush/v2/token'),
    'https://updates.push.services.mozilla.com/wpush/v2/token'
  );
  assert.equal(
    validatePushEndpointUrl('https://web.push.apple.com/QABCD1234'),
    'https://web.push.apple.com/QABCD1234'
  );
  assert.equal(
    validatePushEndpointUrl('https://wns2-bl2p.notify.windows.com/w/?token=xyz'),
    'https://wns2-bl2p.notify.windows.com/w/?token=xyz'
  );

  // Reject insecure, loopback, metadata, private, or arbitrary third-party URLs
  assert.equal(validatePushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc'), null);
  assert.equal(validatePushEndpointUrl('https://127.0.0.1/push'), null);
  assert.equal(validatePushEndpointUrl('https://localhost:3000/api/push'), null);
  assert.equal(validatePushEndpointUrl('https://169.254.169.254/latest/meta-data/'), null);
  assert.equal(validatePushEndpointUrl('https://10.0.0.5/internal'), null);
  assert.equal(validatePushEndpointUrl('https://evil.example.com/ssrf'), null);
  assert.equal(validatePushEndpointUrl('https://user:pass@fcm.googleapis.com/fcm/send/x'), null);
  assert.equal(validatePushEndpointUrl('javascript:alert(1)'), null);
});

test('urlBase64ToUint8Array decodes URL-safe base64 VAPID keys accurately', () => {
  const bytes = urlBase64ToUint8Array('SGVsbG8td29ybGQ_');
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes.length, 12);
  assert.equal(bytes[0], 72); // 'H'
  assert.equal(bytes[1], 101); // 'e'
});

test('meetsSeverityThreshold and shouldNotifyForAlert enforce preferences, city filter, and 6h dedupe', () => {
  assert.equal(meetsSeverityThreshold('extreme', 'severe'), true);
  assert.equal(meetsSeverityThreshold('severe', 'severe'), true);
  assert.equal(meetsSeverityThreshold('moderate', 'severe'), false);
  assert.equal(meetsSeverityThreshold('minor', 'moderate'), false);

  const settings: AlertNotificationSettings = {
    enabled: true,
    minSeverity: 'moderate',
    disabledCityIds: ['london'],
  };

  const now = 1_700_000_000_000;
  assert.equal(shouldNotifyForAlert(SAMPLE_ALERT, 'nyc', settings, {}, now), true);
  assert.equal(shouldNotifyForAlert(SAMPLE_ALERT, 'london', settings, {}, now), false);
  assert.equal(
    shouldNotifyForAlert(SAMPLE_ALERT, 'nyc', { ...settings, enabled: false }, {}, now),
    false
  );
  assert.equal(
    shouldNotifyForAlert(SAMPLE_ALERT, 'nyc', { ...settings, minSeverity: 'extreme' }, {}, now),
    false
  );

  // Deduplication prevents duplicate alert spam within 6 hours
  const key = buildAlertDedupeKey('nyc', SAMPLE_ALERT.id);
  assert.equal(
    shouldNotifyForAlert(SAMPLE_ALERT, 'nyc', settings, { [key]: now - 1000 }, now),
    false
  );
  // Once dedupe window elapses, alert can be delivered again
  assert.equal(
    shouldNotifyForAlert(
      SAMPLE_ALERT,
      'nyc',
      settings,
      { [key]: now - ALERT_DEDUPE_WINDOW_MS - 1000 },
      now
    ),
    true
  );
});

test('formatAlertNotificationPayload, buildTestNotificationPayload, and pruneDeliveredRegistry produce clean payloads', () => {
  const now = 1_700_000_000_000;
  const payload = formatAlertNotificationPayload(
    SAMPLE_ALERT,
    { id: '5128581', name: 'New York' },
    now
  );
  assert.equal(payload.title, 'SEVERE · New York: High Wind Warning');
  assert.equal(payload.cityId, '5128581');
  assert.equal(payload.requireInteraction, true);
  assert.equal(payload.url, '/?city=5128581');
  assert.equal(payload.icon, '/pwa-192x192.png');

  const testPayload = buildTestNotificationPayload({ id: '1850147', name: 'Tokyo' }, now);
  assert.match(testPayload.title, /Tokyo/);
  assert.equal(testPayload.source, 'test');
  assert.equal(testPayload.requireInteraction, false);

  const pruned = pruneDeliveredRegistry(
    {
      fresh: now - 5000,
      expired: now - ALERT_DEDUPE_WINDOW_MS - 5000,
    },
    now
  );
  assert.deepEqual(Object.keys(pruned), ['fresh']);
});
