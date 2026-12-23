import type {
  AlertSeverity,
  WeatherAlert,
  WeatherBundle,
} from '../types/weather';

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  extreme: 4,
  severe: 3,
  moderate: 2,
  minor: 1,
};

function mapNwsSeverity(raw: unknown): AlertSeverity {
  if (typeof raw !== 'string') return 'moderate';
  switch (raw.toLowerCase()) {
    case 'extreme':
      return 'extreme';
    case 'severe':
      return 'severe';
    case 'moderate':
      return 'moderate';
    case 'minor':
      return 'minor';
    default:
      return 'moderate';
  }
}

function inferHazardKey(eventName: string): string | undefined {
  const lower = eventName.toLowerCase();
  if (lower.includes('thunderstorm') || lower.includes('tornado') || lower.includes('lightning')) {
    return 'storm';
  }
  if (lower.includes('flood') || lower.includes('rain')) return 'rain';
  if (lower.includes('wind') || lower.includes('gale')) return 'wind';
  if (lower.includes('snow') || lower.includes('blizzard') || lower.includes('winter')) return 'snow';
  if (lower.includes('ice') || lower.includes('freez')) return 'ice';
  if (lower.includes('heat') || lower.includes('excessive')) return 'heat';
  if (lower.includes('cold') || lower.includes('frost') || lower.includes('chill')) return 'cold';
  if (lower.includes('fog') || lower.includes('smoke') || lower.includes('visibility')) return 'visibility';
  if (lower.includes('air quality') || lower.includes('ozone')) return 'aqi';
  return undefined;
}

/**
 * Parses and validates GeoJSON alerts returned by NOAA / National Weather Service (api.weather.gov).
 */
export function normalizeNwsAlerts(raw: unknown, nowMs = Date.now()): WeatherAlert[] {
  if (!raw || typeof raw !== 'object') return [];
  const features = (raw as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];

  const parsed: WeatherAlert[] = [];

  for (const feature of features) {
    if (!feature || typeof feature !== 'object') continue;
    const props = (feature as { properties?: Record<string, unknown> }).properties;
    if (!props || typeof props !== 'object') continue;

    // Exclude non-actual bulletins (Test, Exercise, Draft)
    const status = typeof props.status === 'string' ? props.status.toLowerCase() : 'actual';
    if (status !== 'actual') continue;

    const event = typeof props.event === 'string' && props.event.trim() ? props.event.trim() : null;
    if (!event) continue;

    const expires = typeof props.expires === 'string' ? props.expires : null;
    if (expires) {
      const expMs = Date.parse(expires);
      if (Number.isFinite(expMs) && expMs < nowMs) continue;
    }

    const id =
      typeof props.id === 'string' && props.id.trim()
        ? props.id.trim()
        : typeof (feature as { id?: unknown }).id === 'string'
          ? ((feature as { id: string }).id)
          : `nws-${event}-${props.effective ?? parsed.length}`;

    const severity = mapNwsSeverity(props.severity);
    const urgency = typeof props.urgency === 'string' && props.urgency.trim() ? props.urgency.trim() : 'Active';
    const headline =
      typeof props.headline === 'string' && props.headline.trim()
        ? props.headline.trim()
        : `${event} active for this location`;
    const description =
      typeof props.description === 'string' && props.description.trim()
        ? props.description.trim()
        : headline;
    const instruction =
      typeof props.instruction === 'string' && props.instruction.trim() ? props.instruction.trim() : null;
    const areaDesc =
      typeof props.areaDesc === 'string' && props.areaDesc.trim() ? props.areaDesc.trim() : null;
    const senderName =
      typeof props.senderName === 'string' && props.senderName.trim()
        ? props.senderName.trim()
        : 'National Weather Service (NOAA)';
    const effective =
      typeof props.effective === 'string'
        ? props.effective
        : typeof props.onset === 'string'
          ? props.onset
          : null;

    parsed.push({
      id,
      event,
      severity,
      urgency,
      headline,
      description,
      instruction,
      areaDesc,
      senderName,
      effective,
      expires,
      source: 'nws',
      hazardKey: inferHazardKey(event),
    });
  }

  return parsed;
}

/**
 * Inspects real Open-Meteo current, 12-hour forecast, and air quality telemetry to generate
 * clearly-labeled forecast-based notices globally (since Open-Meteo has no native government CAP alerts endpoint).
 * Never claims official issuance and never fabricates expiration timestamps.
 */
export function deriveOpenMeteoAdvisories(bundle: WeatherBundle): WeatherAlert[] {
  const advisories: WeatherAlert[] = [];
  const next12h = bundle.hourly.slice(0, 12);
  const { current, airQuality } = bundle;
  const locName = bundle.location.name;

  const currentOrSoonCodes = [current.weatherCode, ...next12h.map((h) => h.weatherCode)];

  // 1. Thunderstorm / Hail (WMO 95, 96, 99)
  const hasHailStorm = currentOrSoonCodes.some((c) => c === 96 || c === 99);
  const hasStorm = currentOrSoonCodes.some((c) => c === 95);
  if (hasHailStorm || hasStorm) {
    advisories.push({
      id: `om-storm-${bundle.location.id}`,
      event: hasHailStorm ? 'Forecast-based thunderstorm & hail notice' : 'Forecast-based thunderstorm notice',
      severity: hasHailStorm ? 'extreme' : 'severe',
      urgency: current.weatherCode >= 95 ? 'Immediate' : 'Expected',
      headline: hasHailStorm
        ? `Open-Meteo forecasts thunderstorm activity with possible hail near ${locName} within the next 12 hours.`
        : `Thunderstorms are forecast for ${locName} within the next 12 hours.`,
      description:
        'Inferred from live Open-Meteo WMO weather code telemetry (codes 95–99). Lightning, sudden wind shifts, and brief downpours are possible.',
      instruction: 'Check your national meteorological service for official warnings and move indoors if thunder is audible.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'storm',
    });
  }

  // 2. Freezing Rain / Freezing Drizzle (WMO 56, 57, 66, 67)
  if (currentOrSoonCodes.some((c) => c === 56 || c === 57 || c === 66 || c === 67)) {
    advisories.push({
      id: `om-ice-${bundle.location.id}`,
      event: 'Forecast-based freezing rain notice',
      severity: 'severe',
      urgency: 'Expected',
      headline: `Freezing rain or drizzle is forecast for ${locName}, creating slippery road and walkway hazards.`,
      description:
        'Inferred from live Open-Meteo WMO precipitation codes (56–57 / 66–67). Freezing moisture can form thin ice layers on untreated surfaces.',
      instruction: 'Use caution on roads and sidewalks, and verify official bulletins from your local weather agency.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'ice',
    });
  }

  // 3. Heavy Snowfall (WMO 75, 86)
  if (currentOrSoonCodes.some((c) => c === 75 || c === 86)) {
    advisories.push({
      id: `om-snow-${bundle.location.id}`,
      event: 'Forecast-based heavy snow notice',
      severity: 'moderate',
      urgency: 'Expected',
      headline: `Heavy snowfall is forecast for ${locName} over the next 12 hours.`,
      description:
        'Inferred from live Open-Meteo snowfall intensity codes (75 / 86). Reduced visibility and accumulating snow may impact transit.',
      instruction: 'Allow extra travel time and dress in insulated waterproof layers.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'snow',
    });
  }

  // 4. Heavy Rain (WMO 65, 82 or hourly precip >= 10 mm)
  const maxHourlyPrecip = Math.max(
    current.precipitationMm ?? 0,
    ...next12h.map((h) => h.precipitationMm ?? 0)
  );
  if (currentOrSoonCodes.some((c) => c === 65 || c === 82) || maxHourlyPrecip >= 10) {
    advisories.push({
      id: `om-rain-${bundle.location.id}`,
      event: 'Forecast-based heavy rain notice',
      severity: maxHourlyPrecip >= 20 ? 'severe' : 'moderate',
      urgency: 'Expected',
      headline: `Heavy rainfall${maxHourlyPrecip >= 5 ? ` (up to ${maxHourlyPrecip.toFixed(1)} mm/h / ${(maxHourlyPrecip / 25.4).toFixed(2)} in/h)` : ''} is forecast for ${locName}.`,
      description:
        'Inferred from live Open-Meteo precipitation rate and weather code data. Standing water and localized runoff are possible in low-lying areas.',
      instruction: 'Avoid flooded underpasses and check official local drainage or transit updates.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'rain',
    });
  }

  // 5. High Winds / Strong Gusts (sustained >= 50 km/h or gusts >= 65 km/h)
  const maxWind = Math.max(
    current.windSpeedKmh ?? 0,
    ...next12h.map((h) => h.windSpeedKmh ?? 0)
  );
  const gusts = current.windGustsKmh ?? 0;
  if (maxWind >= 50 || gusts >= 65) {
    const isSevere = maxWind >= 65 || gusts >= 80;
    advisories.push({
      id: `om-wind-${bundle.location.id}`,
      event: isSevere ? 'Forecast-based high wind notice' : 'Forecast-based wind notice',
      severity: isSevere ? 'severe' : 'moderate',
      urgency: (current.windSpeedKmh ?? 0) >= 50 || gusts >= 65 ? 'Immediate' : 'Expected',
      headline: `Strong winds forecast near ${locName} (${Math.round(Math.max(maxWind, gusts))} km/h / ${Math.round(Math.max(maxWind, gusts) * 0.621371)} mph peak wind/gusts).`,
      description:
        'Inferred from live Open-Meteo 10m wind speed and gust forecast thresholds. Not an official government alert — loose outdoor items and exposed routes may be affected.',
      instruction: 'Secure loose outdoor objects and use caution when cycling or driving in exposed corridors.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'wind',
    });
  }

  // 6. Extreme Heat (apparent >= 38°C) or Extreme Cold (apparent <= -15°C)
  const maxApparent = Math.max(
    current.apparentTemperatureC,
    ...next12h.map((h) => h.apparentTemperatureC ?? h.temperatureC)
  );
  const minApparent = Math.min(
    current.apparentTemperatureC,
    ...next12h.map((h) => h.apparentTemperatureC ?? h.temperatureC)
  );

  if (maxApparent >= 38) {
    advisories.push({
      id: `om-heat-${bundle.location.id}`,
      event: 'Forecast-based extreme heat notice',
      severity: maxApparent >= 42 ? 'extreme' : 'severe',
      urgency: current.apparentTemperatureC >= 38 ? 'Immediate' : 'Expected',
      headline: `Feels-like temperatures are forecast to reach ${Math.round(maxApparent)}°C (${Math.round((maxApparent * 9) / 5 + 32)}°F) in ${locName}.`,
      description:
        'Inferred from live Open-Meteo apparent temperature forecast thresholds. Prolonged outdoor heat exposure increases strain.',
      instruction: 'Stay hydrated, limit strenuous midday activity, and seek shaded or cooled indoor spaces.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'heat',
    });
  } else if (minApparent <= -15) {
    advisories.push({
      id: `om-cold-${bundle.location.id}`,
      event: 'Forecast-based extreme cold notice',
      severity: minApparent <= -25 ? 'extreme' : 'severe',
      urgency: current.apparentTemperatureC <= -15 ? 'Immediate' : 'Expected',
      headline: `Wind-chill / feels-like temperatures drop to ${Math.round(minApparent)}°C (${Math.round((minApparent * 9) / 5 + 32)}°F) in ${locName}.`,
      description:
        'Inferred from live Open-Meteo apparent temperature forecast thresholds. Exposed skin can chill rapidly in sub-zero conditions.',
      instruction: 'Wear insulated, wind-blocking outer layers and cover extremities when outdoors.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Next 12h forecast window',
      source: 'open-meteo-derived',
      hazardKey: 'cold',
    });
  }

  // 7. Unhealthy Air Quality (US EPA AQI >= 151)
  if (airQuality.usAqi !== null && airQuality.usAqi >= 151) {
    const isVeryUnhealthy = airQuality.usAqi >= 201;
    advisories.push({
      id: `om-aqi-${bundle.location.id}`,
      event: isVeryUnhealthy ? 'Forecast-based very unhealthy air notice' : 'Forecast-based air quality notice',
      severity: isVeryUnhealthy ? 'severe' : 'moderate',
      urgency: 'Immediate',
      headline: `Air quality reached ${Math.round(airQuality.usAqi)} on the US EPA AQI scale in ${locName}.`,
      description: `Live Open-Meteo Air Quality telemetry reports elevated pollution${airQuality.pm25 !== null ? ` (PM2.5: ${airQuality.pm25.toFixed(1)} µg/m³)` : ''}.`,
      instruction: 'Consider reducing prolonged or intense outdoor exertion and check official local air advisories.',
      areaDesc: locName,
      senderName: 'Open-Meteo Air Quality model',
      effective: airQuality.time ?? current.time,
      expires: null,
      windowLabel: 'Current observation',
      source: 'open-meteo-derived',
      hazardKey: 'aqi',
    });
  }

  // 8. Dense Fog / Very Low Visibility (<= 500m)
  if (current.visibilityMeters !== null && current.visibilityMeters <= 500) {
    advisories.push({
      id: `om-vis-${bundle.location.id}`,
      event: 'Forecast-based low visibility notice',
      severity: 'moderate',
      urgency: 'Immediate',
      headline: `Current visibility is reduced to approximately ${Math.round(current.visibilityMeters)} m (${(current.visibilityMeters / 1609.344).toFixed(2)} mi) in ${locName}.`,
      description:
        'Inferred from live Open-Meteo visibility telemetry. Dense fog, mist, or heavy precipitation may impair driving sightlines.',
      instruction: 'Use low-beam headlights and leave extra stopping distance while driving.',
      areaDesc: locName,
      senderName: 'Open-Meteo forecast model',
      effective: current.time,
      expires: null,
      windowLabel: 'Current observation',
      source: 'open-meteo-derived',
      hazardKey: 'visibility',
    });
  }

  return advisories;
}

/**
 * Merges official government warnings and Open-Meteo forecast-based notices, deduplicating
 * redundant derived notices when an official warning already covers the same hazard.
 */
export function mergeAndSortAlerts(
  officialAlerts: WeatherAlert[],
  derivedAdvisories: WeatherAlert[]
): WeatherAlert[] {
  const officialHazards = new Set(
    officialAlerts.map((a) => a.hazardKey).filter((k): k is string => Boolean(k))
  );

  const filteredDerived = derivedAdvisories.filter(
    (adv) => !adv.hazardKey || !officialHazards.has(adv.hazardKey)
  );

  return [...officialAlerts, ...filteredDerived].sort((a, b) => {
    const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (rankDiff !== 0) return rankDiff;
    // Prefer official government alerts before derived notices at equal severity
    if (a.source !== b.source) return a.source === 'nws' ? -1 : 1;
    return a.event.localeCompare(b.event);
  });
}

function getTimezoneShortName(timezone: string, referenceDate = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'short',
    }).formatToParts(referenceDate);
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

export function formatAlertTimestamp(iso: string | null | undefined, timezone: string): string {
  if (!iso) return '—';
  // If string lacks timezone offset (Open-Meteo local ISO), format directly without shifting
  if (!iso.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(iso) && iso.includes('T')) {
    const [datePart, timePart] = iso.split('T');
    const [hhStr, mmStr] = timePart.split(':');
    const hh = Number(hhStr);
    const mm = Number(mmStr ?? '0');
    if (Number.isFinite(hh)) {
      const period = hh >= 12 ? 'PM' : 'AM';
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      const parts = datePart.split('-').map(Number);
      const refDate =
        parts.length === 3 ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12)) : new Date();
      const monthDay =
        parts.length === 3
          ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(refDate)
          : datePart;
      const tzAbbr = getTimezoneShortName(timezone, refDate);
      return `${monthDay}, ${h12}:${String(mm).padStart(2, '0')} ${period}${tzAbbr ? ` ${tzAbbr}` : ''}`;
    }
  }

  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    }).format(parsed);
  } catch {
    return parsed.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}
