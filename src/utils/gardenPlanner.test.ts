import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSevenDayGardenPlan } from './gardenPlanner';
import type { DailyPoint } from '../types/weather';

function makeDay(
  dayOffset: number,
  minC: number,
  maxC: number,
  precipMm: number,
  precipProb: number,
  weatherCode = precipMm >= 2 ? 61 : 1,
  windMaxKmh = 14
): DailyPoint {
  return {
    date: `2026-11-${String(21 + dayOffset).padStart(2, '0')}`,
    weatherCode,
    tempMaxC: maxC,
    tempMinC: minC,
    apparentMaxC: maxC,
    apparentMinC: minC,
    sunrise: `2026-11-${String(21 + dayOffset).padStart(2, '0')}T06:50`,
    sunset: `2026-11-${String(21 + dayOffset).padStart(2, '0')}T16:35`,
    uvIndexMax: 3.5,
    precipitationProbabilityMax: precipProb,
    precipitationSumMm: precipMm,
    windSpeedMaxKmh: windMaxKmh,
  };
}

test('buildSevenDayGardenPlan selects dry mild day before gentle rain as optimal and skips manual watering in wet week', () => {
  const daily: DailyPoint[] = [
    makeDay(0, 7, 19, 0.0, 5),     // Today: dry mild, rain tomorrow -> bonus!
    makeDay(1, 8, 18, 14.0, 85),   // Sun: heavy rain
    makeDay(2, 8, 16, 18.0, 82),   // Mon: heavy rain
    makeDay(3, 4, 11, 0.0, 10),    // Tue: dry cooler
    makeDay(4, 2, 8, 0.0, 10),     // Wed: chilly
    makeDay(5, 5, 10, 8.0, 70),    // Thu: rain
    makeDay(6, 9, 13, 6.0, 60),    // Fri: rain
  ];

  const plan = buildSevenDayGardenPlan(daily, 'C', 'km');
  assert.equal(plan.available, true);
  assert.equal(plan.days.length, 7);
  assert.equal(plan.optimalDayIndex, 0);
  assert.equal(plan.days[0].isOptimalDay, true);
  assert.equal(plan.days[0].plantingRating, 'ideal');
  assert.equal(plan.days[0].wateringAction, 'wait-rain');
  assert.equal(plan.days[1].wateringAction, 'skip-rain');
  assert.equal(plan.wateringStatus, 'skip');
  assert.equal(plan.supplementalWaterMm, 0);
  assert.equal(plan.moistureCoveragePct, 100);
  assert.equal(plan.cropTier, 'cool-season');
});

test('buildSevenDayGardenPlan recommends deep watering and warm-season crops during hot dry week in imperial units', () => {
  const daily: DailyPoint[] = Array.from({ length: 7 }, (_, i) =>
    makeDay(i, 16, 29, i === 3 ? 1.0 : 0.0, 10, 0, 12)
  );

  const plan = buildSevenDayGardenPlan(daily, 'F', 'mi');
  assert.equal(plan.available, true);
  assert.equal(plan.cropTier, 'warm-season');
  assert.equal(plan.wateringStatus, 'heavy');
  assert.ok(plan.supplementalWaterMm !== null && plan.supplementalWaterMm >= 25);
  assert.match(plan.wateringSummary, /in/);
  assert.equal(plan.days[0].wateringAction, 'deep-water');
  assert.equal(plan.frostNightsCount, 0);
});

test('buildSevenDayGardenPlan holds outdoor planting during hard freeze and handles empty forecast gracefully', () => {
  const freezeDaily: DailyPoint[] = Array.from({ length: 7 }, (_, i) =>
    makeDay(i, -6, 1, 2.0, 40, 73, 25)
  );
  const freezePlan = buildSevenDayGardenPlan(freezeDaily, 'C', 'km');
  assert.equal(freezePlan.available, true);
  assert.equal(freezePlan.frostNightsCount, 7);
  assert.equal(freezePlan.cropTier, 'indoor-only');
  assert.equal(freezePlan.optimalWindowLabel, 'Hold outdoor planting');
  assert.equal(freezePlan.wateringStatus, 'skip');

  const empty = buildSevenDayGardenPlan([], 'C', 'km');
  assert.equal(empty.available, false);
  assert.equal(empty.days.length, 0);
});

test('buildSevenDayGardenPlan aligns ideal check-soil guidance, imperial soil depth, and nearly-meets wording', () => {
  // Weekly target for avg high ~18°C is 25 mm; total 23.0 mm is >= 90% (22.5 mm) but < 25 mm -> "nearly meets"
  const daily: DailyPoint[] = [
    makeDay(0, 8, 18, 12.0, 80),
    makeDay(1, 8, 18, 0.0, 5), // ideal day right after 12 mm rain -> check-soil
    makeDay(2, 8, 18, 0.0, 5),
    makeDay(3, 8, 18, 11.0, 75),
    makeDay(4, 8, 18, 0.0, 5),
    makeDay(5, 8, 18, 0.0, 5),
    makeDay(6, 8, 18, 0.0, 5),
  ];
  const planImperial = buildSevenDayGardenPlan(daily, 'F', 'mi');
  assert.equal(planImperial.wateringStatus, 'skip');
  assert.match(planImperial.wateringSummary, /nearly meets/);
  assert.equal(planImperial.days[1].wateringAction, 'check-soil');
  assert.match(planImperial.days[1].dayGuidance, /top 2 in of soil/);
  assert.doesNotMatch(planImperial.days[1].dayGuidance, /5 cm/);
});

