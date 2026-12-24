import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { AlertSeverity, GeoLocation } from '../types/weather';
import type { UseAlertNotificationsResult } from '../hooks/useAlertNotifications';
import { formatLocationSubtitle, formatRelativeUpdated } from '../utils/weather';

interface AlertNotificationsModalProps {
  open: boolean;
  onClose: () => void;
  favorites: GeoLocation[];
  notifications: UseAlertNotificationsResult;
  onOpenCity: (cityId: string) => void;
}

const SEVERITY_OPTIONS: Array<{ value: AlertSeverity; label: string; hint: string }> = [
  { value: 'extreme', label: 'Extreme', hint: 'Life-threatening warnings only' },
  { value: 'severe', label: 'Severe+', hint: 'Warnings & severe hazards' },
  { value: 'moderate', label: 'Moderate+', hint: 'Watches, advisories & warnings' },
  { value: 'minor', label: 'All', hint: 'Every active notice' },
];

function severityBadgeClasses(severity: AlertSeverity): string {
  switch (severity) {
    case 'extreme':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    case 'severe':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
    case 'moderate':
      return 'bg-[#6D4AFF]/12 dark:bg-[#B8A1FF]/15 text-[#5432E8] dark:text-[#D5C6FF] border-[#6D4AFF]/25 dark:border-[#B8A1FF]/30';
    default:
      return 'bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-300/60 dark:border-white/15';
  }
}

export const AlertNotificationsModal: React.FC<AlertNotificationsModalProps> = ({
  open,
  onClose,
  favorites,
  notifications,
  onOpenCity,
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

  const {
    supported,
    permission,
    deliveryMode,
    settings,
    history,
    checking,
    busy,
    lastCheckedAt,
    statusMessage,
    monitoredCount,
    enableAlerts,
    disableAlerts,
    setMinSeverity,
    toggleCityMonitored,
    checkSavedCitiesNow,
    sendTestAlert,
    clearHistory,
  } = notifications;

  const isArmed = settings.enabled && permission === 'granted';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="alerts-modal-title"
      className="fixed inset-0 sky-modal-layer flex items-end sm:items-center justify-center p-0 sm:p-4 sky-modal-scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sky-modal-glass w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl liquid-glass p-5 sm:p-6 pb-12 sm:pb-12 max-h-[94dvh] sky-modal-scroll overflow-y-auto space-y-4 scroll-pb-12">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-white/[0.08]">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                isArmed
                  ? 'bg-[#6D4AFF]/15 dark:bg-[#C8F560]/15 text-[#6D4AFF] dark:text-[#C8F560]'
                  : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300'
              }`}
            >
              {isArmed ? (
                <BellRing className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Bell className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2
                id="alerts-modal-title"
                className="font-display text-xl font-bold text-slate-900 dark:text-[#F5F3EF]"
              >
                Weather Alert Notifications
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Push alerts for official NOAA/NWS warnings and severe Open-Meteo conditions across your saved locations
              </p>
            </div>
          </div>

          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close alert notifications"
            className="sky-pressable min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status & Primary Enable/Disable Control */}
        <div className="rounded-2xl liquid-glass-sub p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-[#F5F3EF]">
                  {isArmed
                    ? deliveryMode === 'web-push' ? 'Background alerts active' : 'In-session alerts active'
                    : permission === 'denied'
                      ? 'Notifications blocked'
                      : 'Alerts paused'}
                </span>
                {isArmed && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono-num uppercase tracking-wider bg-[#6D4AFF]/12 dark:bg-[#C8F560]/15 text-[#5432E8] dark:text-[#C8F560]">
                    <Radio className="w-3 h-3" aria-hidden="true" />
                    {deliveryMode === 'web-push' ? 'Background Web Push' : 'While SKYMODE is open'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {!supported
                  ? 'This browser does not support the Notification API.'
                  : permission === 'denied'
                    ? 'Allow notifications for SKYMODE in your browser site settings, then try again.'
                    : isArmed
                      ? `Monitoring ${monitoredCount} of ${favorites.length} saved ${favorites.length === 1 ? 'location' : 'locations'}${
                          lastCheckedAt ? ` · Last scan ${formatRelativeUpdated(lastCheckedAt).text}` : ''
                        }`
                      : 'Receive browser notifications for saved cities while SKYMODE is open. Background delivery requires a configured Web Push service.'}
              </p>
            </div>

            {supported && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void (isArmed ? disableAlerts() : enableAlerts())}
                className={`sky-pressable min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] disabled:opacity-60 ${
                  isArmed
                    ? 'border border-slate-200 dark:border-white/12 text-slate-700 dark:text-slate-200 hover:border-rose-400/60 hover:text-rose-600 dark:hover:text-rose-400'
                    : 'bg-[#6D4AFF] dark:bg-[#C8F560] text-white dark:text-[#080B13] hover:opacity-95'
                }`}
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : isArmed ? (
                  <BellOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <BellRing className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isArmed ? 'Pause alerts' : 'Enable alerts'}</span>
              </button>
            )}
          </div>

          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-slate-100/90 dark:bg-white/[0.05] px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
            >
              {statusMessage}
            </div>
          )}

          {isArmed && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={checking || busy}
                onClick={() => void checkSavedCitiesNow(true)}
                className="sky-pressable min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-white/12 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#C8F560]/50 inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{checking ? 'Scanning saved cities...' : 'Check saved cities now'}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void sendTestAlert()}
                className="sky-pressable min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-white/12 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#C8F560]/50 inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send test notification</span>
              </button>
            </div>
          )}
        </div>

        {/* Severity Filter */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-[#F5F3EF]">
              Minimum alert severity
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {SEVERITY_OPTIONS.find((o) => o.value === settings.minSeverity)?.hint}
            </span>
          </div>
          <div
            role="group"
            aria-label="Minimum alert severity"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08]"
          >
            {SEVERITY_OPTIONS.map((opt) => {
              const active = settings.minSeverity === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMinSeverity(opt.value)}
                  aria-pressed={active}
                  className={`sky-pressable min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
                    active
                      ? 'bg-white dark:bg-[#1C2338] text-slate-900 dark:text-[#C8F560] shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Saved Locations Per-City Subscription List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-[#F5F3EF]">
              Monitored saved locations
            </span>
            <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
              {monitoredCount}/{favorites.length} active
            </span>
          </div>

          {favorites.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-white/10 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
              Save cities from the Forecast or Saved tab to monitor them for weather alerts.
            </div>
          ) : (
            <div className="space-y-2 max-h-48 sky-modal-scroll overflow-y-auto pr-0.5">
              {favorites.map((city) => {
                const enabledForCity = !settings.disabledCityIds.includes(city.id);
                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => toggleCityMonitored(city.id)}
                    aria-pressed={enabledForCity}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
                      enabledForCity
                        ? 'border-[#6D4AFF]/35 dark:border-[#C8F560]/30 bg-[#6D4AFF]/[0.05] dark:bg-[#C8F560]/[0.06]'
                        : 'border-slate-200/80 dark:border-white/[0.08] bg-transparent opacity-65 hover:opacity-90'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MapPin
                        className={`w-4 h-4 shrink-0 ${
                          enabledForCity
                            ? 'text-[#6D4AFF] dark:text-[#C8F560]'
                            : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-[#F5F3EF] truncate">
                          {city.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {formatLocationSubtitle(city) || city.country}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium shrink-0 ${
                        enabledForCity
                          ? 'bg-[#6D4AFF] dark:bg-[#C8F560] text-white dark:text-[#080B13]'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {enabledForCity && <Check className="w-3 h-3" aria-hidden="true" />}
                      <span>{enabledForCity ? 'On' : 'Muted'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Delivered Notification Log */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-[#F5F3EF]">
              Recent delivered alerts
            </span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-500 transition-colors"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Clear log</span>
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Delivered notifications will appear here so you can jump straight to any affected saved city.
            </p>
          ) : (
            <div className="space-y-2 max-h-48 sky-modal-scroll overflow-y-auto pr-0.5">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onOpenCity(item.cityId);
                    onClose();
                  }}
                  className="w-full p-3 rounded-2xl liquid-glass-sub hover:border-[#6D4AFF]/45 dark:hover:border-[#B8A1FF]/45 text-left transition-colors space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono-num uppercase tracking-wider ${severityBadgeClasses(
                        item.severity
                      )}`}
                    >
                      {item.severity === 'extreme' || item.severity === 'severe' ? (
                        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      )}
                      {item.severity}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                      {formatRelativeUpdated(item.deliveredAt).text}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-[#F5F3EF] line-clamp-1">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                    {item.body}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
