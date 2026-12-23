import test from 'node:test';
import assert from 'node:assert/strict';
import { isAlertHistory, isAlertSettings, isLocation, isLocationList, isPreferences, isRegistry, parseStoredValue } from './storage';

const city = { id: 'tokyo', name: 'Tokyo', country: 'Japan', latitude: 35.68, longitude: 139.69 };

test('corrupted favorites and recents fall back before array operations', () => {
  const fallback = [city];
  for (const raw of [null, '{', '{}', 'null', '[null]', '[{"name":"bad"}]']) {
    assert.equal(parseStoredValue(raw, fallback, isLocationList), fallback);
  }
  assert.deepEqual(parseStoredValue('[]', fallback, isLocationList), []);
  assert.deepEqual(parseStoredValue(JSON.stringify(fallback), [], isLocationList), fallback);
});

test('stored locations and partial legacy preferences are checked at runtime', () => {
  assert.ok(isLocation(city));
  assert.ok(!isLocation({ ...city, latitude: 91 }));
  assert.ok(!isLocation({ ...city, country: {} }));
  assert.ok(!isLocation({ ...city, longitude: '0' }));
  assert.ok(isPreferences({ tempUnit: 'F' }));
  for (const invalid of [null, [], 'C', { defaultView: 'invalid' }]) assert.ok(!isPreferences(invalid));
});

test('notification storage rejects invalid settings, history and timestamps', () => {
  const settings = { enabled: true, minSeverity: 'moderate', disabledCityIds: [] };
  assert.ok(isAlertSettings(settings));
  assert.ok(!isAlertSettings({ ...settings, disabledCityIds: [{}] }));
  assert.ok(!isAlertSettings({ ...settings, minSeverity: 'unknown' }));
  assert.ok(!isRegistry({ id: 'bad' }));
  assert.ok(isRegistry({ id: 123 }));
  assert.ok(!isAlertHistory([{}]));
  assert.ok(isAlertHistory([]));
});
