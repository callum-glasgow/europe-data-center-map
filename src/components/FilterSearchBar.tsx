import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  GitCompare,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  COUNTRY_NAMES,
  COVERED_COUNTRIES,
  type Campus,
  type CountryCode18,
  type Provider,
} from '../types/schema';

interface FilterSearchBarProps {
  allCampuses: Campus[];
  visibleCount: number;
  selectedProviders: Set<Provider>;
  showOperational: boolean;
  showPlanned: boolean;
  showNonGcpGoogle: boolean;
  countryFilter: CountryCode18 | 'ALL';
  compareCount: number;
  isPlacingCustomPin: boolean;
  drawerOpen: boolean;
  onToggleProvider: (p: Provider) => void;
  onToggleOperational: () => void;
  onTogglePlanned: () => void;
  onToggleNonGcpGoogle: () => void;
  onChangeCountry: (cc: CountryCode18 | 'ALL') => void;
  onJumpToCampus: (campus: Campus) => void;
  onJumpToPlace: (lon: number, lat: number, zoom: number) => void;
  onOpenComparator: () => void;
  onToggleCustomPlacement: () => void;
  onOpenMethodology: () => void;
}

const QUICK_PLACES: { label: string; lon: number; lat: number; zoom: number }[] = [
  { label: 'UK', lon: -1.4, lat: 52.3, zoom: 6.2 },
  { label: 'Ireland', lon: -6.4, lat: 53.36, zoom: 8.6 },
  { label: 'Spain', lon: -2.1, lat: 41.0, zoom: 6.4 },
  { label: 'All Europe', lon: 4.5, lat: 52.0, zoom: 4.1 },
];

const PROVIDER_META: { id: Provider; label: string; dot: string }[] = [
  { id: 'aws', label: 'AWS', dot: '#f59e0b' },
  { id: 'azure', label: 'Azure', dot: '#2563eb' },
  { id: 'gcp', label: 'Google', dot: '#10b981' },
  { id: 'custom', label: 'Custom', dot: '#7c3aed' },
];

export const FilterSearchBar = memo(function FilterSearchBar({
  allCampuses,
  visibleCount,
  selectedProviders,
  showOperational,
  showPlanned,
  showNonGcpGoogle,
  countryFilter,
  compareCount,
  isPlacingCustomPin,
  drawerOpen,
  onToggleProvider,
  onToggleOperational,
  onTogglePlanned,
  onToggleNonGcpGoogle,
  onChangeCountry,
  onJumpToCampus,
  onJumpToPlace,
  onOpenComparator,
  onToggleCustomPlacement,
  onOpenMethodology,
}: FilterSearchBarProps) {
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filtersOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [filtersOpen]);

  const activeFilterCount =
    (4 - selectedProviders.size) +
    (showOperational ? 0 : 1) +
    (showPlanned ? 0 : 1) +
    (showNonGcpGoogle ? 0 : 1) +
    (countryFilter !== 'ALL' ? 1 : 0);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return allCampuses
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q) ||
          (c.cloudRegion?.toLowerCase().includes(q) ?? false) ||
          COUNTRY_NAMES[c.countryCode].toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [allCampuses, query]);

  return (
    <>
      {/* Top-Left: Floating Search + Filters Popover */}
      <div
        ref={popoverRef}
        className="pointer-events-auto absolute top-4 left-4 z-30 flex flex-col gap-2"
      >
        <div className="flex items-center rounded-xl border border-slate-200/90 bg-white/95 shadow-lg shadow-slate-900/5 backdrop-blur-md">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
              placeholder={`Search ${visibleCount} campuses or places…`}
              className="w-64 rounded-l-xl bg-transparent py-2.5 pr-7 pl-10 text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none sm:w-72"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 rounded p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`flex items-center gap-1.5 rounded-r-xl px-3.5 py-2.5 text-xs font-medium transition ${
              filtersOpen || activeFilterCount > 0
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="ml-0.5 rounded-full bg-white/20 px-1.5 text-[10px] tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Search autocomplete dropdown */}
        {searchFocused && searchResults.length > 0 && (
          <div className="w-80 overflow-hidden rounded-xl border border-slate-200/90 bg-white/98 shadow-xl backdrop-blur-md sm:w-96">
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {searchResults.map((c) => {
                const dot = PROVIDER_META.find((m) => m.id === c.provider)?.dot ?? '#64748b';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={() => {
                      onJumpToCampus(c);
                      setQuery('');
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: dot }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-slate-900">
                          {c.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.city}, {COUNTRY_NAMES[c.countryCode]} ·{' '}
                          <span className="tabular-nums">{c.capacityMw} MW</span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      {c.provider}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Calm Filters Popover */}
        {filtersOpen && (
          <div className="w-80 space-y-4 rounded-xl border border-slate-200/90 bg-white/98 p-4 text-xs shadow-xl backdrop-blur-md">
            {/* Quick jump regions */}
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Jump to Region
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {QUICK_PLACES.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      onJumpToPlace(p.lon, p.lat, p.zoom);
                      setFiltersOpen(false);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 text-center font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Providers */}
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Cloud Providers
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PROVIDER_META.map((p) => {
                  const on = selectedProviders.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onToggleProvider(p.id)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-medium transition ${
                        on
                          ? 'border-slate-300 bg-white text-slate-900 shadow-2xs'
                          : 'border-slate-100 bg-slate-50 text-slate-400'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full transition-opacity"
                        style={{ backgroundColor: p.dot, opacity: on ? 1 : 0.3 }}
                      />
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Status & visibility */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Site Status
              </div>
              <label className="flex cursor-pointer items-center justify-between text-slate-700">
                <span>Operational campuses</span>
                <input
                  type="checkbox"
                  checked={showOperational}
                  onChange={onToggleOperational}
                  className="h-3.5 w-3.5 accent-slate-900"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between text-slate-700">
                <span>Planned &amp; under construction</span>
                <input
                  type="checkbox"
                  checked={showPlanned}
                  onChange={onTogglePlanned}
                  className="h-3.5 w-3.5 accent-slate-900"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between text-slate-700">
                <span>Google owned non-GCP sites</span>
                <input
                  type="checkbox"
                  checked={showNonGcpGoogle}
                  onChange={onToggleNonGcpGoogle}
                  className="h-3.5 w-3.5 accent-slate-900"
                />
              </label>
            </div>

            {/* Country filter */}
            <div className="border-t border-slate-100 pt-3">
              <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Country Filter
              </label>
              <select
                value={countryFilter}
                onChange={(e) => onChangeCountry(e.target.value as CountryCode18 | 'ALL')}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
              >
                <option value="ALL">All 18 European countries ({allCampuses.length} sites)</option>
                {COVERED_COUNTRIES.map((cc) => (
                  <option key={cc} value={cc}>
                    {COUNTRY_NAMES[cc]} ({cc})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
              <span className="tabular-nums">Showing {visibleCount} sites · 18 countries</span>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="font-medium text-slate-900 hover:underline"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top-Right: Minimalist Floating Action Pill (stacks cleanly below search on narrow viewports when drawer is open) */}
      <div
        className={`pointer-events-auto absolute z-30 flex items-center overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 text-xs shadow-lg shadow-slate-900/5 backdrop-blur-md transition-all ${
          drawerOpen
            ? 'top-[64px] left-4 xl:top-4 xl:left-auto xl:right-[460px]'
            : 'top-4 right-4'
        }`}
      >
        <button
          type="button"
          onClick={onOpenComparator}
          className="flex items-center gap-1.5 px-3 py-2.5 font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
        >
          <GitCompare className="h-3.5 w-3.5 text-slate-500" />
          <span>Compare</span>
          {compareCount > 0 && (
            <span className="rounded-full bg-slate-900 px-1.5 py-0.2 text-[10px] font-semibold text-white tabular-nums">
              {compareCount}
            </span>
          )}
        </button>

        <div className="h-5 w-px bg-slate-200" />

        <button
          type="button"
          onClick={onToggleCustomPlacement}
          className={`flex items-center gap-1.5 px-3 py-2.5 font-medium transition ${
            isPlacingCustomPin
              ? 'bg-slate-900 text-white'
              : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{isPlacingCustomPin ? 'Cancel pin' : 'Add site'}</span>
        </button>

        <div className="h-5 w-px bg-slate-200" />

        <button
          type="button"
          onClick={onOpenMethodology}
          className="flex items-center gap-1.5 px-3 py-2.5 font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-950"
          title="Methodology, cooling physics & open data credits"
        >
          <BookOpen className="h-3.5 w-3.5 text-slate-500" />
          <span className="hidden sm:inline">Method</span>
        </button>
      </div>
    </>
  );
});
