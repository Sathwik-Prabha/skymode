import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  wideDropdown?: boolean;
}

const TAB_STOPS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]';
const isTabStop = (element: HTMLElement) => element.tabIndex >= 0 && element.getClientRects().length > 0;

export const LocationSearch: React.FC<LocationSearchProps> = ({
  onSelect,
  onUseCurrentLocation,
  geolocating = false,
  recentLocations,
  placeholder = 'Search places or coordinates…',
  autoFocus = false,
  compact = false,
  label = 'Search city',
  frameless = false,
  wideDropdown = false,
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
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties | null>(null);
  const listboxId = useId();
  const inputId = useId();

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  useLayoutEffect(() => {
    const anchor = containerRef.current;
    if (!isOpen || !anchor) return;

    const viewport = window.visualViewport;
    const gap = 8;
    let frame = 0;
    const position = () => {
      frame = 0;
      const rect = anchor.getBoundingClientRect();
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
      const viewportHeight = viewport?.height ?? document.documentElement.clientHeight;
      const viewportBottom = viewportTop + viewportHeight;
      if (!rect.width || rect.bottom <= viewportTop || rect.top >= viewportBottom) {
        setDropdownStyle(null);
        return;
      }
      const maxWidth = Math.max(0, viewportWidth - gap * 2);
      const wideWidth = Math.min(380, viewportWidth - 32);
      const width = Math.min(Math.max(rect.width, wideDropdown ? wideWidth : 0), maxWidth);
      const left = Math.max(viewportLeft + gap, Math.min(rect.right - width, viewportLeft + viewportWidth - width - gap));
      const below = viewportBottom - rect.bottom - gap * 2;
      const above = rect.top - viewportTop - gap * 2;
      const openAbove = below < 180 && above > below;
      setDropdownStyle({
        left,
        width,
        maxHeight: Math.max(0, Math.min(416, viewportHeight * .62, openAbove ? above : below)),
        ...(openAbove
          ? { bottom: document.documentElement.clientHeight - rect.top + gap }
          : { top: rect.bottom + gap }),
      });
    };
    const schedule = (event?: Event) => {
      if (event?.target instanceof Node && dropdownRef.current?.contains(event.target)) return;
      if (!frame) frame = window.requestAnimationFrame(position);
    };

    position();
    const resize = new ResizeObserver(() => schedule());
    resize.observe(anchor);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    viewport?.addEventListener('scroll', schedule);
    viewport?.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      viewport?.removeEventListener('scroll', schedule);
      viewport?.removeEventListener('resize', schedule);
    };
  }, [isOpen, wideDropdown]);

  // Both the field and the portaled popup count as inside the search.
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !containerRef.current?.contains(e.target) && !dropdownRef.current?.contains(e.target)) {
        search.cancel();
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isOpen, search]);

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

  const handlePortalKeys = (e: React.KeyboardEvent) => {
    if (!isOpen) return;
    const anchor = containerRef.current;
    const dropdown = dropdownRef.current;
    if (!anchor || !dropdown) return;
    if (e.key === 'Escape' && e.target instanceof Node && dropdown.contains(e.target)) {
      e.preventDefault();
      inputRef.current?.focus({ preventScroll: true });
      search.cancel();
      setIsOpen(false);
      return;
    }
    if (e.key !== 'Tab') return;
    const fieldStops = Array.from(anchor.querySelectorAll<HTMLElement>(TAB_STOPS)).filter(isTabStop);
    const menuStops = Array.from(dropdown.querySelectorAll<HTMLElement>(TAB_STOPS)).filter(isTabStop);
    const lastFieldStop = fieldStops.at(-1);
    if (!lastFieldStop || !menuStops.length) return;

    if (!e.shiftKey && e.target === lastFieldStop) {
      e.preventDefault();
      menuStops[0].focus();
    } else if (e.shiftKey && e.target === menuStops[0]) {
      e.preventDefault();
      lastFieldStop.focus();
    } else if (!e.shiftKey && e.target === menuStops.at(-1)) {
      // Resume normal document navigation where the popup used to sit in the DOM.
      lastFieldStop.focus({ preventScroll: true });
      search.cancel();
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} onKeyDown={handlePortalKeys} className="relative sky-search-layer isolate w-full">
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

      {isOpen && dropdownStyle && createPortal(
        <div
          ref={dropdownRef}
          id={listboxId}
          role="listbox"
          aria-label="Location suggestions"
          style={dropdownStyle}
          className="sky-search-dropdown fixed z-[100] rounded-[24px] overflow-y-auto overscroll-contain p-1.5"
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
              className="sky-search-action w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-medium transition-colors"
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
                Retry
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
                    className="sky-search-pill flex items-center justify-between gap-1 px-3 py-2.5 text-sm font-medium transition-colors"
                  >
                    {loc.name}
                    <span className="sky-search-muted text-[11px]">{loc.countryCode}</span>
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

          {(visibleItems.some(loc => loc.osmAttribution || loc.id.startsWith('osm_'))) && (
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
              className="block px-4 py-1 text-[11px] underline">© OpenStreetMap contributors</a>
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
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <Icon className="sky-search-action w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div dir="auto" className="text-sm font-medium [overflow-wrap:anywhere]">
                        {loc.name}
                      </div>
                      <div dir="auto" className="sky-search-muted text-xs [overflow-wrap:anywhere]">
                        {locationSubtitle(loc)}
                      </div>
                    </div>
                  </div>
                  <div className="sky-search-muted shrink-0 text-right tabular-nums">
                    {loc.countryCode && (
                      <div className="font-mono-num text-[11px] font-medium">
                        {loc.countryCode}
                      </div>
                    )}
                    <div className="font-mono-num text-[10px] font-medium">
                      {loc.latitude.toFixed(4)}°, {loc.longitude.toFixed(4)}°
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
};
