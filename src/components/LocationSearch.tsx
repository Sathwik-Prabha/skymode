import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MapPin, Navigation, Search, X, Clock, AlertCircle } from 'lucide-react';
import type { GeoLocation } from '../types/weather';
import { createSearchController, idleSuggestions, searchError, type SearchState } from '../services/locationSearch';
import { locationKey, locationSubtitle, normalizeQuery } from '../utils/geocoding';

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
  const [{ status, results }, setSearch] = useState<SearchState>({ status: 'idle', results: [] });

  const [isOpen, setIsOpen] = useState(false);
  const loading = isOpen && status === 'loading';
  const [activeIndex, setActiveIndex] = useState(-1);

  const [search] = useState(() => createSearchController(state => {
    setSearch(state);
    setActiveIndex(state.results.length ? 0 : -1);
  }));
  useEffect(() => search.cancel, [search]);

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
        search.cancel();
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [search]);

  const showingRecent = status === 'idle';
  const { items: visibleItems, popularCount } = showingRecent
    ? idleSuggestions(query, recentLocations, !!onUseCurrentLocation)
    : { items: results, popularCount: 0 };
  const Icon = showingRecent ? Clock : MapPin;

  const handleChoose = (loc: GeoLocation) => {
    search.start('');
    setQuery('');
    setIsOpen(false);
    inputRef.current?.blur();
    onSelect(loc);
  };

  useEffect(() => {
    if (isOpen && activeIndex >= 0) {
      const list = document.getElementById(listboxId);
      const option = document.getElementById(listboxId + '-opt-' + activeIndex);
      if (!list || !option) return;
      const bounds = list.getBoundingClientRect();
      const row = option.getBoundingClientRect();
      if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top;
      if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
    }
  }, [activeIndex, isOpen, listboxId]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      search.start(query, e.key === 'Enter');
      setIsOpen(true);
      return;
    }
    if (e.key === 'Escape') {
      search.cancel();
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
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && visibleItems[activeIndex]) handleChoose(visibleItems[activeIndex]);
      else if (!e.repeat && status !== 'idle') search.start(query, true);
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
          aria-activedescendant={isOpen && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            search.start((e.nativeEvent as InputEvent).isComposing ? '' : e.target.value);
            setIsOpen(true);
          }}
          onCompositionEnd={e => search.start(e.currentTarget.value)}
          onFocus={() => {
            search.start(query);
            setIsOpen(true);
          }}
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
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
              inputRef.current?.focus();
              search.start('');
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
          className="sky-search-dropdown absolute left-0 right-0 top-[calc(100%+8px)] z-[100] rounded-[24px] border max-h-[min(62dvh,26rem)] overflow-y-auto overscroll-contain p-1.5"
        >
          {onUseCurrentLocation && (
            <button
              type="button"
              onClick={() => {
                search.cancel();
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

          {status === 'error' && (
            <div role="alert" className="flex items-start gap-2 px-4 py-3 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{searchError}</span>
              <button type="button" className="font-semibold underline" onClick={() => search.start(query, true)}>
                Search OpenStreetMap
              </button>
            </div>
          )}

          {popularCount > 0 && (
            <div className="px-2 py-2">
              <div className="px-2 pb-2 text-xs font-semibold">Popular cities</div>
              <div className="grid grid-cols-2 gap-1.5">
                {visibleItems.slice(0, popularCount).map((loc, idx) => (
                  <button
                    key={locationKey(loc)}
                    id={listboxId + '-opt-' + idx}
                    role="option"
                    aria-selected={activeIndex === idx}
                    type="button"
                    onClick={() => handleChoose(loc)}
                    title={[loc.name, locationSubtitle(loc)].filter(Boolean).join(', ')}
                    className="flex items-center justify-between gap-1 bg-current/5 px-3 py-2.5 text-sm font-medium hover:bg-current/10 aria-selected:ring-2 aria-selected:ring-current"
                  >
                    {loc.name}
                    <span className="text-[11px] opacity-70">{loc.countryCode}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {showingRecent && (!popularCount || visibleItems.length > popularCount) && (
            <div className="px-4 py-2 text-xs">
              {visibleItems.length ? 'Recent searches' : 'Type at least 2 letters or digits to search worldwide.'}
            </div>
          )}

          {loading && (
            <div role="status" className="px-4 py-4 text-xs flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Searching global cities...</span>
            </div>
          )}

          {(status === 'submit' || visibleItems.some(loc => loc.id.startsWith('osm_'))) && (
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
              className="block px-4 py-1 text-[11px] underline">© OpenStreetMap contributors</a>
          )}
          {status === 'submit' && (
            <button type="button" onClick={() => search.start(query, true)}
              className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium [overflow-wrap:anywhere] hover:bg-white/15">
              <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
              Search OpenStreetMap for “{normalizeQuery(query)}”
            </button>
          )}

          {status === 'ready' && results.length === 0 && (
            <div role="status" className="px-4 py-4 text-xs [overflow-wrap:anywhere]">
              No locations found for “{normalizeQuery(query)}”. Try adding a region or country.
            </div>
          )}

          {visibleItems.length > popularCount && (
            <div className="py-1.5">
              {visibleItems.map((loc, idx) => idx >= popularCount && (
                <button
                  key={locationKey(loc)}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={activeIndex === idx}
                  type="button"
                  onClick={() => handleChoose(loc)}
                  title={[loc.name, locationSubtitle(loc)].filter(Boolean).join(', ')}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                    activeIndex === idx
                      ? 'bg-slate-100 dark:bg-white/[0.08]'
                      : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 shrink-0 text-[#6D4AFF] dark:text-[#B8A1FF]" aria-hidden="true" />
                    <div className="min-w-0">
                      <div dir="auto" className="text-sm font-medium text-slate-900 dark:text-[#F5F3EF] [overflow-wrap:anywhere]">
                        {loc.name}
                      </div>
                      <div dir="auto" className="text-xs text-slate-500 dark:text-slate-400 [overflow-wrap:anywhere]">
                        {locationSubtitle(loc)}
                      </div>
                    </div>
                  </div>
                  <div className="hidden sm:block text-right shrink-0">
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
