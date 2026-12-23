import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { GeoLocation } from '../types/weather';

export const WeatherSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Loading weather forecast" className="space-y-6 animate-pulse">
    <div className="rounded-3xl liquid-glass-hero p-6 sm:p-10 h-[310px] sm:h-[340px] flex flex-col justify-between">
      <div className="space-y-3">
        <div className="h-8 w-48 rounded-lg bg-slate-200 dark:bg-white/[0.08]" />
        <div className="h-4 w-64 rounded bg-slate-200/80 dark:bg-white/[0.06]" />
      </div>
      <div className="flex items-end gap-6">
        <div className="h-24 w-40 rounded-2xl bg-slate-200 dark:bg-white/[0.08]" />
        <div className="space-y-2 pb-2">
          <div className="h-6 w-32 rounded bg-slate-200 dark:bg-white/[0.08]" />
          <div className="h-4 w-44 rounded bg-slate-200/70 dark:bg-white/[0.06]" />
        </div>
      </div>
      <div className="h-4 w-full max-w-lg rounded bg-slate-200/70 dark:bg-white/[0.06]" />
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div className="h-52 rounded-3xl liquid-glass" />
      <div className="h-52 rounded-3xl liquid-glass" />
    </div>

    <div className="h-52 rounded-3xl liquid-glass" />
  </div>
);

interface WeatherErrorProps {
  location: GeoLocation;
  message: string;
  onRetry: () => void;
}

export const WeatherErrorCard: React.FC<WeatherErrorProps> = ({ location, message, onRetry }) => (
  <section
    role="alert"
    className="rounded-3xl liquid-glass border-rose-200 dark:border-rose-500/25 p-8 sm:p-10 text-center max-w-xl mx-auto my-8"
  >
    <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
      <AlertTriangle className="w-6 h-6" aria-hidden="true" />
    </div>
    <h1 className="mt-4 font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-[#F5F3EF]">
      Unable to load weather for {location.name}
    </h1>
    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{message}</p>
    <p className="mt-2 text-xs text-slate-500 dark:text-slate-500">
      SKYMODE does not substitute another city&apos;s weather or fabricated readings when live data cannot be fetched.
    </p>
    <div className="mt-6 flex items-center justify-center gap-3">
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[44px] px-5 rounded-xl bg-slate-900 dark:bg-[#B8A1FF] text-white dark:text-[#080B13] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]"
      >
        <RefreshCw className="w-4 h-4" aria-hidden="true" />
        <span>Try again</span>
      </button>
    </div>
  </section>
);
