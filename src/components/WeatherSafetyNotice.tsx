import { officialWarningUrl, type WeatherSafety } from '../utils/weatherSafety';

export function WeatherSafetyNotice({ safety }: { safety?: WeatherSafety }) {
  if (!safety?.reasons.length) return null;
  return (
    <div className="my-2 rounded-xl border border-amber-400/45 bg-amber-500/10 p-2.5 text-xs leading-relaxed">
      <strong>Outdoor conditions require caution</strong>
      <p>{safety.reasons.join(' · ')}. {safety.guidance}</p>
      {safety.warnings.map(alert => (
        <a key={alert.id} className="mr-2 underline" href={officialWarningUrl(alert)} target="_blank" rel="noreferrer">
          Official warning — {alert.event}
        </a>
      ))}
    </div>
  );
}
