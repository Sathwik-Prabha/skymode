import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSTELLATION_CATALOG,
  computeLocalSiderealTimeDeg,
  computeViewAlignmentScore,
  computeVisibleConstellations,
  equatorialToHorizontal,
} from './constellations';

test('CONSTELLATION_CATALOG has valid star coordinates and edge indices', () => {
  assert.ok(CONSTELLATION_CATALOG.length >= 12);
  for (const c of CONSTELLATION_CATALOG) {
    assert.ok(c.stars.length >= 4, `${c.name} should have at least 4 stars`);
    assert.ok(c.edges.length >= 2, `${c.name} should have at least 2 edges`);
    for (const [a, b] of c.edges) {
      assert.ok(a >= 0 && a < c.stars.length, `${c.name} edge start out of bounds`);
      assert.ok(b >= 0 && b < c.stars.length, `${c.name} edge end out of bounds`);
    }
  }
});

test('equatorialToHorizontal projects north celestial pole near observer latitude and normalizes vector', () => {
  const lst = computeLocalSiderealTimeDeg(new Date('2026-11-21T03:00:00Z'), -74.006);
  assert.ok(lst >= 0 && lst < 360);

  // North Celestial Pole (Dec +90°) should sit at altitude ≈ latitude, azimuth = 0° (North = -Z)
  const pole = equatorialToHorizontal(0, 89.9, 40.71, lst);
  assert.ok(Math.abs(pole.altitudeDeg - 40.71) < 0.3);
  assert.ok(pole.dir.z < -0.5, 'North star should project toward -Z');
  const mag = Math.hypot(pole.dir.x, pole.dir.y, pole.dir.z);
  assert.ok(Math.abs(mag - 1) < 1e-6);
});

test('computeVisibleConstellations respects northern vs southern hemisphere visibility', () => {
  // New York (40.7°N): Ursa Major / Cassiopeia circumpolar visible; Crux (-60° Dec) never rises
  const nyc = computeVisibleConstellations({
    latitude: 40.71,
    longitude: -74.01,
    localIso: '2026-11-21T22:00',
    utcOffsetSeconds: -18000,
  });
  const nycIds = new Set(nyc.map((c) => c.def.id));
  assert.ok(nyc.length >= 4, 'NYC night sky should display multiple constellations');
  assert.ok(nycIds.has('cassiopeia') || nycIds.has('ursa-major'), 'Northern circumpolar constellations should be visible in NYC');
  assert.equal(nycIds.has('crux'), false, 'Southern Cross must stay below horizon in NYC');

  // Sydney (-33.87°S): Crux is circumpolar and visible; Ursa Major stays below horizon
  const sydney = computeVisibleConstellations({
    latitude: -33.87,
    longitude: 151.21,
    localIso: '2026-05-15T22:00',
    utcOffsetSeconds: 36000,
  });
  const sydIds = new Set(sydney.map((c) => c.def.id));
  assert.ok(sydIds.has('crux'), 'Southern Cross should be visible in Sydney');
  assert.equal(sydIds.has('ursa-major'), false, 'Ursa Major should stay below horizon in Sydney');
});

test('computeViewAlignmentScore peaks when centered in camera gaze and drops to 0 behind camera', () => {
  const forward = { x: 0, y: 0.35, z: -0.9367 };
  const centered = computeViewAlignmentScore({ x: 0, y: 0.35, z: -0.9367 }, forward);
  const angled = computeViewAlignmentScore({ x: 0.45, y: 0.35, z: -0.82 }, forward);
  const behind = computeViewAlignmentScore({ x: 0, y: 0.3, z: 0.95 }, forward);

  assert.ok(centered > 0.95, 'Centered constellation should score near 1');
  assert.ok(angled > 0 && angled < centered, 'Off-center constellation should score lower than centered');
  assert.equal(behind, 0, 'Constellation behind camera must score 0');
});
