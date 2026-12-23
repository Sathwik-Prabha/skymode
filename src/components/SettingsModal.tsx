import React, { useEffect, useRef } from 'react';
import { BellRing, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  ActiveView,
  ClockFormat,
  SkyQuality,
  UserPreferences,
} from '../types/weather';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onResetDefaults: () => void;
  onClearCacheAndRecents: () => void;
  alertsEnabled?: boolean;
  onOpenAlerts?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  prefs,
  onUpdatePrefs,
  onResetDefaults,
  onClearCacheAndRecents,
  alertsEnabled = false,
  onOpenAlerts,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const segmented = <T extends string>(
    label: string,
    value: T,
    options: Array<{ value: T; label: string }>,
    onChange: (next: T) => void
  ) => (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
      <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08]"
      >
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={value === opt.value}
            className={`sky-pressable min-h-[32px] px-2.5 sm:px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
              value === opt.value
                ? 'bg-white dark:bg-[#1C2338] text-slate-900 dark:text-[#C8F560] shadow-xs font-semibold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 sky-modal-layer flex items-end sm:items-center justify-center p-0 sm:p-4 sky-modal-scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sky-modal-glass sky-modal-scroll w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl liquid-glass p-5 sm:p-6 pb-12 sm:pb-12 max-h-[94dvh] scroll-pb-12 overflow-y-auto">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-white/[0.08]">
          <div>
            <h2
              id="settings-modal-title"
              className="font-display text-xl font-bold text-slate-900 dark:text-[#F5F3EF]"
            >
              Preferences
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Customize measurement units, clock format, and 3D Sky quality. Appearance follows the city sky automatically.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="sky-pressable min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/[0.06] mt-2">
          {segmented(
            'Temperature',
            prefs.tempUnit,
            [
              { value: 'C', label: '°C' },
              { value: 'F', label: '°F' },
            ],
            (tempUnit) => onUpdatePrefs({ tempUnit })
          )}
          {segmented(
            'Wind speed',
            prefs.windUnit,
            [
              { value: 'kmh', label: 'km/h' },
              { value: 'mph', label: 'mph' },
            ],
            (windUnit) => onUpdatePrefs({ windUnit })
          )}
          {segmented(
            'Pressure',
            prefs.pressureUnit,
            [
              { value: 'hPa', label: 'hPa' },
              { value: 'inHg', label: 'inHg' },
            ],
            (pressureUnit) => onUpdatePrefs({ pressureUnit })
          )}
          {segmented(
            'Visibility',
            prefs.distanceUnit,
            [
              { value: 'km', label: 'km' },
              { value: 'mi', label: 'mi' },
            ],
            (distanceUnit) => onUpdatePrefs({ distanceUnit })
          )}
          {segmented(
            'Air quality scale',
            prefs.aqiScale,
            [
              { value: 'us', label: 'US EPA' },
              { value: 'eu', label: 'EU EAQI' },
            ],
            (aqiScale) => onUpdatePrefs({ aqiScale })
          )}
          {segmented<ClockFormat>(
            'Clock format',
            prefs.clockFormat,
            [
              { value: '12h', label: '12-hour' },
              { value: '24h', label: '24-hour' },
            ],
            (clockFormat) => onUpdatePrefs({ clockFormat })
          )}
          {segmented(
            'Animations',
            prefs.motion,
            [
              { value: 'system', label: 'Standard' },
              { value: 'reduced', label: 'Reduced' },
            ],
            (motion) => onUpdatePrefs({ motion })
          )}
          {segmented<SkyQuality>(
            '3D Sky quality',
            prefs.skyQuality,
            [
              { value: 'auto', label: 'Auto' },
              { value: 'low', label: 'Low' },
              { value: 'high', label: 'High' },
            ],
            (skyQuality) => onUpdatePrefs({ skyQuality })
          )}
          {segmented<ActiveView>(
            'Default landing tab',
            prefs.defaultView,
            [
              { value: 'forecast', label: 'Forecast' },
              { value: 'sky3d', label: '3D Sky' },
              { value: 'compare', label: 'Compare' },
              { value: 'saved', label: 'Saved' },
            ],
            (defaultView) => onUpdatePrefs({ defaultView })
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-white/[0.08] space-y-3">
          {onOpenAlerts && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAlerts();
              }}
              className="sky-pressable w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#C8F560]/50 flex items-center justify-between gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
            >
              <span className="inline-flex items-center gap-2">
                <BellRing
                  className={`w-4 h-4 ${
                    alertsEnabled ? 'text-[#6D4AFF] dark:text-[#C8F560]' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>Weather alert push notifications</span>
              </span>
              <span
                className={`font-mono-num text-[11px] font-semibold ${
                  alertsEnabled
                    ? 'text-[#6D4AFF] dark:text-[#C8F560]'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {alertsEnabled ? 'Active' : 'Configure'}
              </span>
            </button>
          )}

          <PWAInstallButton variant="full" />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onResetDefaults}
              className="sky-pressable w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#B8A1FF]/50 inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset to defaults</span>
            </button>

            <button
              type="button"
              onClick={onClearCacheAndRecents}
              className="sky-pressable w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-rose-400/60 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear cache &amp; recents</span>
            </button>
          </div>

          <div className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 pt-1">
            <strong className="text-slate-700 dark:text-slate-300 font-medium">Privacy &amp; Data:</strong> Favorites
            and preferences are saved only in your browser. Browser geolocation coordinates are never stored permanently
            unless you explicitly save a location. Forecasts and air quality telemetry are provided by{' '}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-900 dark:hover:text-white"
            >
              Open-Meteo
            </a>{' '}
            (CC BY 4.0) for informational use without street-level guarantees.
          </div>
        </div>
      </div>
    </div>
  );
};
