import React from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  BellRing,
  Bookmark,
  Box,
  Compass,
  GitCompareArrows,
  Navigation,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { ActiveView, GeoLocation, TemperatureUnit } from '../types/weather';
import { LocationSearch } from './LocationSearch';

interface HeaderProps {
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  onSelectLocation: (loc: GeoLocation) => void;
  onUseCurrentLocation: () => void;
  geolocating: boolean;
  recentLocations: GeoLocation[];
  favoritesCount: number;
  tempUnit: TemperatureUnit;
  onToggleTempUnit: () => void;
  onOpenSettings: () => void;
  alertsEnabled?: boolean;
  onOpenAlerts: () => void;
  chatOpen?: boolean;
  onOpenChat: () => void;
  mobileSearchOpen: boolean;
  onSetMobileSearchOpen: (open: boolean) => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeView,
  onChangeView,
  onSelectLocation,
  onUseCurrentLocation,
  geolocating,
  recentLocations,
  favoritesCount,
  tempUnit,
  onToggleTempUnit,
  onOpenSettings,
  alertsEnabled = false,
  onOpenAlerts,
  mobileSearchOpen,
  onSetMobileSearchOpen,
}) => {
  const navItems: Array<{ id: ActiveView; label: string; icon: React.ReactNode }> = [
    { id: 'forecast', label: 'Forecast', icon: <Compass className="w-[18px] h-[18px]" /> },
    { id: 'sky3d', label: '3D Sky', icon: <Box className="w-[18px] h-[18px]" /> },
    { id: 'compare', label: 'Compare', icon: <GitCompareArrows className="w-[18px] h-[18px]" /> },
    {
      id: 'saved',
      label: favoritesCount > 0 ? `Saved (${favoritesCount})` : 'Saved',
      icon: <Bookmark className="w-[18px] h-[18px]" />,
    },
  ];

  const pillIconBtnCls =
    'sky-pressable min-h-[32px] min-w-[32px] lg:min-h-[40px] lg:min-w-[40px] flex items-center justify-center rounded-full sky-nav-ink hover:bg-white/25 dark:hover:bg-white/12 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60';

  return (
    <>
      {/* Floating 3-pill flexbox header: zero overlap across desktop/tablet widths */}
      <header className="sticky top-0 lg:relative lg:top-auto z-40 pt-3 sm:pt-5 lg:pt-6 pb-2 pointer-events-none">
        <div className="w-full mx-auto px-2 sm:px-6 lg:px-[4.2%] flex items-center justify-between gap-1.5 sm:gap-[2%] pointer-events-auto">
          {/* Pill 1: Brand + Primary Nav Links */}
          <div className="lg-nav-pill rounded-full h-11 lg:h-12 px-2 sm:pl-4 sm:pr-2 lg:px-4 flex items-center gap-2 sm:gap-3 lg:gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onChangeView('forecast')}
              aria-label="SKYMODE Home"
              className="sky-pressable group flex items-center gap-2 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-full py-0.5"
            >
              <svg
                width="26"
                height="26"
                viewBox="0 0 32 32"
                fill="none"
                aria-hidden="true"
                className="shrink-0 drop-shadow-sm transition-transform duration-200 group-hover:scale-105"
              >
                <defs>
                  <radialGradient id="skymode-pill-sun" cx="40%" cy="35%" r="60%">
                    <stop offset="0%" stopColor="#FFF5B8" />
                    <stop offset="55%" stopColor="#FFBC52" />
                    <stop offset="100%" stopColor="#FF8547" />
                  </radialGradient>
                  <linearGradient id="skymode-pill-cloud" x1="8" y1="14" x2="25" y2="26" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="55%" stopColor="#9ED8FF" />
                    <stop offset="100%" stopColor="#A98DFF" />
                  </linearGradient>
                </defs>
                <circle cx="19.5" cy="12" r="6" fill="url(#skymode-pill-sun)" />
                <path
                  d="M7.5 22C7.5 18.4 10.4 15.5 14 15.5C16.9 15.5 19.3 17.5 20 20.1C22 20.3 23.6 21.6 23.6 23.4C23.6 25.1 22.1 26.2 20.3 26.2H10.3C8.7 26.2 7.5 24.4 7.5 22Z"
                  fill="url(#skymode-pill-cloud)"
                />
              </svg>
              <span className="font-display font-bold text-[15px] lg:text-[16px] tracking-[0.02em] sky-nav-ink whitespace-nowrap">
                SKYMODE
              </span>
            </button>

            <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-1 shrink-0">
              {navItems.map((item) => {
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeView(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative h-9 px-3.5 rounded-full inline-flex items-center text-[13.5px] xl:text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                      active
                        ? 'text-[var(--sky-pill-active-ink)] font-semibold'
                        : 'sky-nav-muted hover:text-[var(--sky-nav-ink)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="header-nav-indicator"
                        aria-hidden="true"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-[var(--sky-pill-active-bg)] border border-white/45 shadow-sm -z-10"
                      />
                    )}
                    <span className="relative z-10 whitespace-nowrap">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Pill 2: Center Floating Search Bar */}
          <div className="sky-header-search hidden md:flex flex-1 min-w-[180px] max-w-[420px] lg-nav-pill rounded-full h-11 lg:h-12 items-center px-3">
            <LocationSearch
              onSelect={(loc) => {
                onSelectLocation(loc);
                if (activeView !== 'sky3d') {
                  onChangeView('forecast');
                }
              }}
              onUseCurrentLocation={onUseCurrentLocation}
              geolocating={geolocating}
              recentLocations={recentLocations}
              compact
              frameless
            />
          </div>

          {/* Pill 3: Right Utility Capsule — desktop shows ONLY location, °C/°F, bell, settings */}
          <div className="lg-nav-pill lg-controls-pill rounded-full h-11 lg:h-12 px-1.5 lg:px-2.5 flex items-center justify-end gap-0.5 lg:gap-1 shrink-0">
            {/* Mobile Search Toggle (< md only) */}
            <button
              type="button"
              onClick={() => onSetMobileSearchOpen(!mobileSearchOpen)}
              aria-label={mobileSearchOpen ? 'Close city search' : 'Open city search'}
              aria-expanded={mobileSearchOpen}
              className={`md:hidden ${pillIconBtnCls}`}
            >
              {mobileSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            </button>

            {/* 1. Current Location */}
            <button
              type="button"
              onClick={onUseCurrentLocation}
              disabled={geolocating}
              aria-label="Use current location"
              title="Use current location"
              className={`hidden sm:flex ${pillIconBtnCls} disabled:opacity-50`}
            >
              <Navigation
                className={`w-4 h-4 lg:w-[18px] lg:h-[18px] ${
                  geolocating ? 'text-[#5B35F5] dark:text-[#C8F560]' : ''
                }`}
              />
            </button>

            {/* 2. Temperature Unit Switch */}
            <button
              type="button"
              onClick={onToggleTempUnit}
              aria-label={`Switch temperature unit to ${tempUnit === 'C' ? 'Fahrenheit' : 'Celsius'}`}
              className="sky-pressable min-h-[34px] lg:min-h-[38px] px-2 lg:px-2.5 flex items-center gap-0.5 rounded-full sky-nav-ink hover:bg-white/25 dark:hover:bg-white/12 font-mono-num text-[12px] lg:text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <span className={tempUnit === 'C' ? 'font-bold opacity-100' : 'opacity-60'}>°C</span>
              <span className="opacity-45" aria-hidden="true">/</span>
              <span className={tempUnit === 'F' ? 'font-bold opacity-100' : 'opacity-60'}>°F</span>
            </button>

            {/* 3. Weather Alert Notifications Bell */}
            <button
              type="button"
              onClick={onOpenAlerts}
              aria-label={alertsEnabled ? 'Manage active weather alert notifications' : 'Configure weather alert notifications'}
              title={alertsEnabled ? 'Weather alerts active' : 'Weather alert notifications'}
              className={`relative ${pillIconBtnCls}`}
            >
              {alertsEnabled ? (
                <BellRing className="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
              ) : (
                <Bell className="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
              )}
              {alertsEnabled && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 ring-1 ring-white/80"
                />
              )}
            </button>


            {/* 4. Settings */}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              title="Settings"
              className={pillIconBtnCls}
            >
              <Settings className="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
            </button>
          </div>
        </div>

        {/* Tablet Nav Pill (md to lg) */}
        <div className="hidden md:flex lg:hidden justify-center mt-2 pointer-events-auto">
          <div className="lg-nav-pill rounded-full h-10 px-1.5 flex items-center gap-1">
            {navItems.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeView(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative h-7 px-3.5 rounded-full inline-flex items-center text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'text-[var(--sky-pill-active-ink)] font-semibold'
                      : 'sky-nav-muted hover:text-[var(--sky-nav-ink)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="tablet-nav-indicator"
                      aria-hidden="true"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-[var(--sky-pill-active-bg)] border border-white/50 shadow-sm -z-10"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Expandable Search Sheet */}
        {mobileSearchOpen && (
          <div className="sky-header-search md:hidden mt-2 mx-4 pointer-events-auto rounded-2xl border border-white/50 dark:border-white/15 sky-modal-glass p-3 shadow-xl">
            <LocationSearch
              onSelect={(loc) => {
                onSelectLocation(loc);
                onChangeView('forecast');
                onSetMobileSearchOpen(false);
              }}
              onUseCurrentLocation={() => {
                onSetMobileSearchOpen(false);
                onUseCurrentLocation();
              }}
              geolocating={geolocating}
              recentLocations={recentLocations}
              autoFocus
            />
          </div>
        )}
      </header>

      {/* Mobile Floating Pill Bottom Navigation (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-2.5 left-3 right-3 z-40 pb-safe pointer-events-none"
      >
        <div className="lg-nav-pill rounded-full h-14 max-w-md mx-auto grid grid-cols-4 px-1.5 pointer-events-auto">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onChangeView(item.id);
                  onSetMobileSearchOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`sky-pressable relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-full transition-colors ${
                  active
                    ? 'text-[var(--sky-pill-active-ink)] font-semibold'
                    : 'sky-nav-muted'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-indicator"
                    aria-hidden="true"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-y-1.5 inset-x-1 rounded-full bg-[var(--sky-pill-active-bg)] border border-white/50 dark:border-white/20 shadow-sm -z-10"
                  />
                )}
                <span className="relative z-10">{item.icon}</span>
                <span className="relative z-10 text-[10px] font-medium leading-none whitespace-nowrap">
                  {item.id === 'saved' ? 'Saved' : item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
