import type { AlertFeedStatus, WeatherAlert, WeatherBundle } from '../types/weather';
import { classifyAqi } from './weather';

export function officialWarningUrl(alert: WeatherAlert): string {
  return alert.id.startsWith('https://api.weather.gov/alerts/') ? alert.id : 'https://www.weather.gov/';
}

export function getWeatherSafety(bundle: WeatherBundle, status: Partial<Pick<AlertFeedStatus, 'alerts'>> | null | undefined, now = Date.now()) {
  const warnings = (status?.alerts ?? []).filter(alert => {
    if (alert.source !== 'nws') return false;
    const end = Date.parse(alert.ends ?? '');
    const expiry = Date.parse(alert.expires ?? '');
    return (!Number.isFinite(end) || end > now) && (!Number.isFinite(expiry) || expiry > now);
  });
  const air = (['us', 'eu'] as const).flatMap(scale => {
    const value = scale === 'us' ? bundle.airQuality.usAqi : bundle.airQuality.europeanAqi;
    const category = classifyAqi(value, scale);
    return value !== null && ['unhealthy', 'very-unhealthy', 'hazardous'].includes(category.level)
      ? [{ scale, value, category }]
      : [];
  });
  const reasons = [
    ...warnings.map(alert => 'Official warning: ' + alert.event),
    ...air.map(({ value, category }) => `${category.scaleName} ${Math.round(value)} — ${category.label}`),
  ];
  const guidance = [
    warnings.length ? 'Follow the official warning before making outdoor plans.' : '',
    air.length ? 'Check local air-quality guidance before outdoor exertion.' : '',
  ].filter(Boolean).join(' ');
  return { warnings, air, reasons, guidance };
}

export type WeatherSafety = ReturnType<typeof getWeatherSafety>;
