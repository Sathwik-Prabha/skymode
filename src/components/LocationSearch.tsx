import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MapPin, Navigation, Search, X, Clock, AlertCircle } from 'lucide-react';
import type { GeoLocation } from '../types/weather';
import { searchLocations } from '../services/openMeteo';
import { formatLocationSubtitle } from '../utils/weather';

interface LocationSearchProps {
  onSelect: (location: GeoLocation) => void;
  onUseCurrentLocation?: () => void;
  geolocating?: boolean;
  recentLocations: GeoLocation[];
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  label?: string;
  frameless?: boolean;
}

export const LocationSearch: React.FC<LocationSearchProps> = ({
  onSelect,
  onUseCurrentLocation,
  geolocating = false,
  recentLocations,
  placeholder = 'Search any city or region...',
  autoFocus = false,
  compact = false,
  label = 'Search city',
  frameless = false,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const inputId = useId();

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  // Close on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Debounced geocoding search with AbortController
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      setError(null);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const timer = setTimeout(async () => {
      try {
        const found = await searchLocations(trimmed, controller.signal);
        setResults(found);
        setActiveIndex(found.length > 0 ? 0 : -1);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setError('Could not reach Open-Meteo search. Check your connection and try again.');
          setResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const showingRecent = query.trim().length < 2;
  const dedupedRecent = recentLocations.filter((loc, i, arr) =>
    arr.findIndex((l) => l.id === loc.id || (Math.abs(l.latitude - loc.latitude) < 0.05 && Math.abs(l.longitude - loc.longitude) < 0.05 && l.name === loc.name)) === i);
  const visibleItems = showingRecent ? dedupedRecent : results;

  const handleChoose = (loc: GeoLocation) => {
    onSelect(loc);
    setQuery('');
    setResults([]);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }
    if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (visibleItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % visibleItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (visibleItems.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? visibleItems.length - 1 : prev - 1));
      }
    } else if (e.key === 'Enter' && activeIndex >= 0 && visibleItems[activeIndex]) {
      e.preventDefault();
      handleChoose(visibleItems[activeIndex]);
    }
  };

  return (
    <div ref={containerRef} className="relative sky-search-layer isolate w-full">
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <div
        className={`flex items-center gap-2 transition-all ${
          frameless
            ? 'h-9 px-2.5 rounded-full bg-transparent border border-transparent focus-within:ring-2 focus-within:ring-white/40 dark:focus-within:ring-cyan-300/35'
            : `rounded-xl liquid-glass-search ${
                compact ? 'h-10 px-3' : 'h-11 px-3.5'
              } focus-within:border-[#6D4AFF] dark:focus-within:border-[#B8A1FF] focus-within:ring-2 focus-within:ring-[#6D4AFF]/20 dark:focus-within:ring-[#B8A1FF]/20`
        }`}
      >
        {loading ? (
          <Loader2
            className={`w-4 h-4 shrink-0 animate-spin ${
              frameless ? 'sky-nav-ink' : 'text-[#6D4AFF] dark:text-[#B8A1FF]'
            }`}
            aria-hidden="true"
          />
        ) : (
          <Search
            className={`w-4 h-4 shrink-0 ${
              frameless ? 'sky-nav-muted' : 'text-slate-400 dark:text-slate-500'
            }`}
            aria-hidden="true"
          />
        )}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`h-full w-full min-w-0 bg-transparent text-left text-sm leading-none focus:outline-none placeholder:truncate ${
            frameless
              ? 'sky-nav-ink placeholder:text-[color:var(--sky-nav-muted)]'
              : 'text-slate-900 dark:text-[#F5F3EF] placeholder:text-slate-400 dark:placeholder:text-slate-500'
          }`}
        />
        {query.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
              setError(null);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className={`p-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF] ${
              frameless
                ? 'sky-nav-muted hover:sky-nav-ink'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Location suggestions"
          className="sky-search-dropdown absolute left-0 right-0 top-[calc(100%+8px)] z-[100] rounded-[24px] border overflow-hidden p-1.5"
        >
          {onUseCurrentLocation && (
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onUseCurrentLocation();
              }}
              disabled={geolocating}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-medium text-[#6D4AFF] dark:text-[#B8A1FF] hover:bg-slate-50 dark:hover:bg-white/[0.04] border-b border-slate-100 dark:border-white/8 transition-colors focus-visible:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-white/[0.06]"
            >
              {geolocating ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Navigation className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{geolocating ? 'Requesting location...' : 'Use my current location'}</span>
            </button>
          )}

          {error && (
            <div className="flex items-start gap-2.5 px-4 py-3.5 text-xs text-rose-600 dark:text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {!error && showingRecent && recentLocations.length > 0 && (
            <div className="py-1.5">
              <div className="px-4 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Recent searches
              </div>
              {dedupedRecent.map((loc, idx) => (
                <button
                  key={`${loc.id}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={activeIndex === idx}
                  type="button"
                  onClick={() => handleChoose(loc)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                    activeIndex === idx
                      ? 'bg-slate-100 dark:bg-white/[0.08]'
                      : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-[#F5F3EF] truncate">
                        {loc.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {formatLocationSubtitle(loc) || loc.country}
                      </div>
                    </div>
                  </div>
                  {loc.countryCode && (
                    <span className="font-mono-num text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                      {loc.countryCode}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {!error && showingRecent && recentLocations.length === 0 && (
            <div className="px-4 py-3.5 text-xs text-slate-500 dark:text-slate-400">
              Type at least 2 characters to search cities worldwide.
            </div>
          )}

          {!error && !showingRecent && loading && results.length === 0 && (
            <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Searching global cities...</span>
            </div>
          )}

          {!error && !showingRecent && !loading && results.length === 0 && (
            <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
              No locations found for &ldquo;{query.trim()}&rdquo;. Try checking the spelling or adding a country name.
            </div>
          )}

          {!error && !showingRecent && results.length > 0 && (
            <div className="max-h-72 overflow-y-auto py-1.5">
              {results.map((loc, idx) => (
                <button
                  key={`${loc.id}-${loc.latitude}-${loc.longitude}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={activeIndex === idx}
                  type="button"
                  onClick={() => handleChoose(loc)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                    activeIndex === idx
                      ? 'bg-slate-100 dark:bg-white/[0.08]'
                      : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 shrink-0 text-[#6D4AFF] dark:text-[#B8A1FF]" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-[#F5F3EF] truncate">
                        {loc.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {formatLocationSubtitle(loc) || loc.country}
                        
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {loc.countryCode && (
                      <div className="font-mono-num text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {loc.countryCode}
                      </div>
                    )}
                    <div className="font-mono-num text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {loc.latitude.toFixed(1)}°, {loc.longitude.toFixed(1)}°
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
