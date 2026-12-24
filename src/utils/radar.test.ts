import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRadarGridSpec,
  classifyRadarIntensity,
  formatDriftLabel,
  formatRadarHourLabel,
  interpolateRadarFrameCells,
  normalizeOpenMeteoRadarGrid,
  precipToRgba,
  sampleBilinearField,
  windFromToDriftHeading,
} from './radar';

test('buildRadarGridSpec builds a 3x3 symmetric grid with latitude-adjusted longitude span', () => {
  const nyc = buildRadarGridSpec(40.7128, -74.006, 0.65);
  assert.equal(nyc.coords.length, 9);
  assert.equal(nyc.rows, 3);
  assert.equal(nyc.cols, 3);

  // Center point is index 4
  assert.equal(nyc.coords[4].latitude, 40.7128);
  assert.equal(nyc.coords[4].longitude, -74.006);

  // North > Center > South
  assert.ok(nyc.coords[0].latitude > nyc.coords[4].latitude);
  assert.ok(nyc.coords[8].latitude < nyc.coords[4].latitude);
  assert.ok(nyc.bounds.north > nyc.coords[0].latitude);
  assert.ok(nyc.bounds.south < nyc.coords[8].latitude);

  // Higher latitude stretches longitude span wider than equator
  const equator = buildRadarGridSpec(0, 0, 0.65);
  const oslo = buildRadarGridSpec(59.91, 10.75, 0.65);
  assert.ok(oslo.spanLonDeg > equator.spanLonDeg * 1.8);
});

test('windFromToDriftHeading flips meteorological wind-from bearing to rain movement direction', () => {
  // Wind blowing FROM SW (225°) pushes rain bands TOWARD NE (45°)
  assert.equal(windFromToDriftHeading(225), 45);
  assert.equal(formatDriftLabel(45, 22), 'Moving NE');

  // Wind blowing FROM North (0°) pushes rain bands TOWARD South (180°)
  assert.equal(windFromToDriftHeading(0), 180);
  assert.equal(formatDriftLabel(180, 15), 'Moving S');

  // Calm wind reports nearly stationary
  assert.equal(formatDriftLabel(90, 2), 'Nearly stationary');
});

test('normalizeOpenMeteoRadarGrid parses 9-point Open-Meteo payload for wet and dry forecasts', () => {
  const spec = buildRadarGridSpec(51.5074, -0.1278);
  const times = [
    '2026-06-14T14:00',
    '2026-06-14T15:00',
    '2026-06-14T16:00',
  ];

  const wetPayload = spec.coords.map((coord, idx) => ({
    latitude: coord.latitude,
    longitude: coord.longitude,
    timezone: 'Europe/London',
    hourly: {
      time: times,
      precipitation: idx === 0 ? [0, 2.4, 5.1] : [0, 0.4, 1.0],
      precipitation_probability: idx === 0 ? [10, 75, 90] : [5, 45, 65],
      weather_code: [1, 61, 63],
      wind_speed_10m: [18, 22, 25],
      wind_direction_10m: [225, 225, 225],
    },
  }));

  const timeline = normalizeOpenMeteoRadarGrid(wetPayload, spec, 7, 1700000000000);
  assert.equal(timeline.frames.length, 3);
  assert.equal(timeline.hasAnyPrecipitation, true);
  assert.equal(timeline.nextWetFrameIndex, 1);
  assert.equal(timeline.peakPrecipMm, 5.1);
  assert.equal(timeline.frames[0].intensityLabel, 'Dry');
  assert.equal(timeline.frames[1].intensityLabel, 'Moderate rain');
  assert.equal(timeline.frames[2].intensityLabel, 'Heavy rain');
  assert.equal(timeline.frames[1].movementLabel, 'Moving NE');

  // Dry forecast must report hasAnyPrecipitation = false
  const dryPayload = spec.coords.map((coord) => ({
    latitude: coord.latitude,
    longitude: coord.longitude,
    timezone: 'Europe/London',
    hourly: {
      time: times,
      precipitation: [0, 0, 0],
      precipitation_probability: [0, 5, 10],
      weather_code: [0, 0, 1],
      wind_speed_10m: [8, 9, 10],
      wind_direction_10m: [90, 90, 90],
    },
  }));
  const dryTimeline = normalizeOpenMeteoRadarGrid(dryPayload, spec, 7);
  assert.equal(dryTimeline.hasAnyPrecipitation, false);
  assert.equal(dryTimeline.nextWetFrameIndex, null);
  assert.equal(dryTimeline.peakPrecipMm, 0);
});

test('precipToRgba keeps dry skies completely transparent and scales intensity accurately', () => {
  const dry = precipToRgba(0, 10, 1);
  assert.equal(dry[3], 0);

  const chance = precipToRgba(0, 45, 1);
  const light = precipToRgba(0.5, 60, 1);
  const moderate = precipToRgba(2.5, 80, 1);
  const heavy = precipToRgba(7.0, 95, 1);

  assert.ok(chance[3] > 0 && chance[3] < light[3]);
  assert.ok(light[3] < moderate[3]);
  assert.ok(moderate[3] < heavy[3]);

  // Edge fade at border attenuates cleanly to zero
  const faded = precipToRgba(5.0, 90, 0);
  assert.equal(faded[3], 0);
});

test('sampleBilinearField and interpolateRadarFrameCells preserve center peaks and blend smoothly', () => {
  const spec = buildRadarGridSpec(35.6762, 139.6503);
  const frameA = normalizeOpenMeteoRadarGrid(
    spec.coords.map((_, idx) => ({
      hourly: {
        time: ['2026-06-14T10:00'],
        precipitation: [idx === 4 ? 4.0 : 0],
        precipitation_probability: [idx === 4 ? 80 : 10],
        weather_code: [63],
        wind_speed_10m: [14],
        wind_direction_10m: [180],
      },
    })),
    spec,
    1
  ).frames[0];

  const frameB = normalizeOpenMeteoRadarGrid(
    spec.coords.map((_, idx) => ({
      hourly: {
        time: ['2026-06-14T11:00'],
        precipitation: [idx === 4 ? 0 : 2.0],
        precipitation_probability: [idx === 4 ? 20 : 60],
        weather_code: [61],
        wind_speed_10m: [14],
        wind_direction_10m: [180],
      },
    })),
    spec,
    1
  ).frames[0];

  const centerSample = sampleBilinearField(frameA.cells, 0.5, 0.5);
  assert.equal(centerSample.precipMm, 4.0);
  assert.equal(centerSample.edgeFade, 1);

  const midpoint = interpolateRadarFrameCells(frameA, frameB, 0.5);
  assert.equal(midpoint[4].precipMm, 2.0);
  assert.equal(midpoint[0].precipMm, 1.0);

  assert.equal(classifyRadarIntensity(0.4, 50), 'Light rain');
  assert.equal(formatRadarHourLabel('2026-06-14T15:00', 0), 'Now');
  assert.equal(formatRadarHourLabel('2026-06-14T15:00', 2), '3 PM');
});

test('missing precipitation grid cells and off-hour values stay unknown', () => {
  const time = '2026-12-24T23:00';
  const grid = buildRadarGridSpec(40, -74);
  const points = Array.from({ length: 9 }, (_, i) => ({
    timezone: 'America/New_York',
    hourly: {
      time: [i === 0 ? '2026-12-25T00:00' : time],
      precipitation: [i === 4 ? null : 0],
      precipitation_probability: [i === 4 ? null : 0],
      wind_speed_10m: [null],
      wind_direction_10m: [null],
    },
  }));
  const { frames: [frame] } = normalizeOpenMeteoRadarGrid(points, grid);
  assert.equal(frame.cells[0].precipMm, null);
  assert.equal(frame.cells[1].precipMm, 0);
  assert.equal(frame.centerPrecipMm, null);
  assert.equal(frame.centerPrecipProb, null);
  assert.equal(frame.meanWindSpeedKmh, null);
  assert.equal(frame.intensityLabel, 'Unavailable');
  assert.equal(sampleBilinearField(frame.cells, 0.5, 0.5).precipMm, null);
});
