import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AlertFeedStatus, AlertSeverity, WeatherAlert } from '../types/weather';
import { formatAlertTimestamp } from '../utils/alerts';

interface WeatherAlertsBannerProps {
  cityName: string;
  timezone: string;
  status: AlertFeedStatus | null;
  loading: boolean;
  onRefresh: () => void;
  onAskAboutAlert?: (alert: WeatherAlert) => void;
}

const SEVERITY_META: Record<
  AlertSeverity,
  {
    iconColor: string;
    labelColor: string;
    borderTint: string;
    severityLabel: string;
  }
> = {
  extreme: {
    iconColor: 'text-rose-600 dark:text-rose-400',
    labelColor: 'text-rose-700 dark:text-rose-300',
    borderTint: 'border-rose-300/75 dark:border-rose-400/35',
    severityLabel: 'Extreme',
  },
  severe: {
    iconColor: 'text-amber-600 dark:text-amber-300',
    labelColor: 'text-amber-800 dark:text-amber-300',
    borderTint: 'border-amber-300/75 dark:border-amber-400/30',
    severityLabel: 'Severe',
  },
  moderate: {
    iconColor: 'text-orange-600 dark:text-orange-300',
    labelColor: 'text-orange-800 dark:text-orange-300',
    borderTint: 'border-orange-300/65 dark:border-orange-300/25',
    severityLabel: 'Moderate',
  },
  minor: {
    iconColor: 'text-sky-600 dark:text-sky-300',
    labelColor: 'text-sky-800 dark:text-sky-300',
    borderTint: 'border-sky-300/65 dark:border-sky-300/25',
    severityLabel: 'Minor',
  },
};

export const WeatherAlertsBanner: React.FC<WeatherAlertsBannerProps> = ({
  timezone,
  status,
  onAskAboutAlert,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});

  const allAlerts = status?.alerts ?? [];
  const visibleAlerts = allAlerts.filter((a) => !dismissedIds[a.id]);
  const dismissedCount = allAlerts.length - visibleAlerts.length;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const dismissAlert = (id: string) => {
    setDismissedIds((prev) => ({ ...prev, [id]: true }));
  };

  const restoreDismissed = () => {
    setDismissedIds({});
  };

  // Keep zero vertical footprint when there are no active weather alerts
  if (visibleAlerts.length === 0) {
    return null;
  }

  return (
    <section aria-label="Weather notices and alerts" role="region" className="space-y-2.5">
      {visibleAlerts.map((alert: WeatherAlert) => {
        const meta = SEVERITY_META[alert.severity];
        const expanded = Boolean(expandedIds[alert.id]);
        const isOfficial = alert.source === 'nws';
        const classificationLabel = isOfficial ? 'Official alert' : 'Forecast-based notice';

        return (
          <div
            key={alert.id}
            role={alert.severity === 'extreme' || alert.severity === 'severe' ? 'alert' : 'status'}
            className={`rounded-2xl border liquid-glass-bar transition-colors ${meta.borderTint}`}
          >
            {/* Compact Primary Row — readable, scannable, non-intrusive */}
            <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                {alert.severity === 'extreme' || alert.severity === 'severe' ? (
                  <ShieldAlert
                    className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${meta.iconColor}`}
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${meta.iconColor}`}
                    aria-hidden="true"
                  />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                    <span className={`text-xs font-semibold ${meta.labelColor}`}>
                      {meta.severityLabel}
                    </span>
                    <span aria-hidden="true" className="text-xs text-slate-400 dark:text-slate-500">
                      ·
                    </span>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {classificationLabel}
                    </span>
                    <span aria-hidden="true" className="hidden sm:inline text-xs text-slate-400 dark:text-slate-500">
                      ·
                    </span>
                    <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
                      {alert.senderName}
                    </span>
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h2 className="font-display text-sm sm:text-[15px] font-semibold tracking-tight text-slate-900 dark:text-[#F5F3EF]">
                      {alert.event}
                    </h2>
                    <span className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1">
                      {alert.headline}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleExpand(alert.id)}
                  aria-expanded={expanded}
                  className="min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                >
                  <span>{expanded ? 'Hide' : 'Details'}</span>
                  {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => dismissAlert(alert.id)}
                  aria-label={`Dismiss ${alert.event}`}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Expandable Full Details Panel */}
            {expanded && (
              <div className="px-3.5 sm:px-4 pb-4 pt-3 border-t border-slate-200/70 dark:border-white/[0.08] space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-slate-700 dark:text-slate-300">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isOfficial ? 'Effective' : 'Evaluated at'}
                    </span>
                    <span className="font-mono-num font-medium text-slate-900 dark:text-[#F5F3EF]">
                      {formatAlertTimestamp(alert.effective, timezone)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isOfficial ? 'Expires' : 'Forecast window'}
                    </span>
                    <span className="font-mono-num font-medium text-slate-900 dark:text-[#F5F3EF]">
                      {isOfficial
                        ? alert.expires
                          ? formatAlertTimestamp(alert.expires, timezone)
                          : 'Not specified by issuer'
                        : alert.windowLabel ?? 'Model forecast window'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Attribution</span>
                    <span className="font-medium text-slate-900 dark:text-[#F5F3EF]">
                      {isOfficial ? `${alert.senderName} (Official)` : `${alert.senderName} (Non-official)`}
                    </span>
                  </div>
                </div>

                {alert.areaDesc && (
                  <p className="text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Area: </span>
                    {alert.areaDesc}
                  </p>
                )}

                <p className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-200">
                  {alert.description}
                </p>

                {alert.instruction && (
                  <div className="rounded-xl liquid-glass-sub p-3 leading-relaxed text-slate-700 dark:text-slate-200">
                    <strong className="font-semibold text-slate-900 dark:text-[#F5F3EF] block mb-1">
                      Suggested precautions
                    </strong>
                    <span className="whitespace-pre-line">{alert.instruction}</span>
                  </div>
                )}

                {!isOfficial && (
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Forecast-based notice derived from Open-Meteo model thresholds — not an official government weather
                    warning. Always verify active warnings with your national meteorological agency.
                  </p>
                )}

                {onAskAboutAlert && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onAskAboutAlert(alert)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-slate-300/80 dark:border-white/14 bg-white/80 dark:bg-white/[0.06] hover:border-[#6D4AFF]/55 dark:hover:border-[#C8F560]/50 text-xs font-semibold text-slate-800 dark:text-[#F5F3EF] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#6D4AFF] dark:text-[#C8F560]" aria-hidden="true" />
                      <span>Ask Weather AI about this alert</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {dismissedCount > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={restoreDismissed}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-2"
          >
            Show {dismissedCount} dismissed {dismissedCount === 1 ? 'notice' : 'notices'}
          </button>
        </div>
      )}
    </section>
  );
};
