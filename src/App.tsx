import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Campus, CountryCode18, Provider, Timeline12hFile } from './types/schema';
import {
  loadCoreAppData,
  loadTimelineData,
  loadWaterStressGeo,
  type CoreAppData,
  type WaterStressGeo,
} from './lib/dataLoader';
import { findCountryAtPoint, findGridConstraintsAtPoint } from './lib/geoLookup';
import { loadCustomSites, saveCustomSites } from './lib/customSitesStorage';
import { MapCanvas, type MapCanvasHandle, type MapColorMode } from './components/MapCanvas';
import { FilterSearchBar } from './components/FilterSearchBar';
import { TimelineBar } from './components/TimelineBar';

const CampusDrawer = lazy(() =>
  import('./components/CampusDrawer').then((m) => ({ default: m.CampusDrawer }))
);
const ComparatorModal = lazy(() =>
  import('./components/ComparatorModal').then((m) => ({ default: m.ComparatorModal }))
);
const CustomSiteModal = lazy(() =>
  import('./components/CustomSiteModal').then((m) => ({ default: m.CustomSiteModal }))
);
const MethodologyDrawer = lazy(() =>
  import('./components/MethodologyDrawer').then((m) => ({ default: m.MethodologyDrawer }))
);

export default function App() {
  const [data, setData] = useState<CoreAppData | null>(null);
  const [timeline, setTimeline] = useState<Timeline12hFile | null>(null);
  const [waterStressGeo, setWaterStressGeo] = useState<WaterStressGeo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [customSites, setCustomSites] = useState<Campus[]>(() => loadCustomSites());

  // Filters & view state
  const [selectedProviders, setSelectedProviders] = useState<Set<Provider>>(
    () => new Set(['aws', 'azure', 'gcp', 'custom'])
  );
  const [showOperational, setShowOperational] = useState(true);
  const [showPlanned, setShowPlanned] = useState(true);
  const [showNonGcpGoogle, setShowNonGcpGoogle] = useState(true);
  const [countryFilter, setCountryFilter] = useState<CountryCode18 | 'ALL'>('ALL');
  const [colorMode, setColorMode] = useState<MapColorMode>('provider');
  const [timelineIndex, setTimelineIndex] = useState(420);
  const [showWaterStress, setShowWaterStress] = useState(false);
  const [showGridLimits, setShowGridLimits] = useState(false);

  // Interactive panels
  const [selectedCampusId, setSelectedCampusId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparatorOpen, setComparatorOpen] = useState(false);
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [isPlacingCustomPin, setIsPlacingCustomPin] = useState(false);
  const [pendingCustomCoord, setPendingCustomCoord] = useState<{
    lat: number;
    lon: number;
    countryCode: CountryCode18;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const mapRef = useRef<MapCanvasHandle | null>(null);

  useEffect(() => {
    let active = true;
    loadCoreAppData()
      .then((loaded) => {
        if (!active) return;
        setData(loaded);
        setTimelineIndex(Math.min(loaded.gridMix.days * 2 - 2, 420));
        loadTimelineData()
          .then((tl) => {
            if (active) setTimeline(tl);
          })
          .catch(() => {});
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load static datasets');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!showWaterStress && !isPlacingCustomPin && !pendingCustomCoord) return;
    if (waterStressGeo) return;
    let active = true;
    loadWaterStressGeo()
      .then((geo) => {
        if (active) setWaterStressGeo(geo);
      })
      .catch(() => {
        if (active) setToast('Failed to load WRI water stress overlay.');
      });
    return () => {
      active = false;
    };
  }, [showWaterStress, isPlacingCustomPin, pendingCustomCoord, waterStressGeo]);

  useEffect(() => {
    saveCustomSites(customSites);
  }, [customSites]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const allCampuses = useMemo(
    () => [...(data?.campuses ?? []), ...customSites],
    [data?.campuses, customSites]
  );

  const visibleCampuses = useMemo(() => {
    return allCampuses.filter((c) => {
      if (!selectedProviders.has(c.provider)) return false;
      if (countryFilter !== 'ALL' && c.countryCode !== countryFilter) return false;
      if (!showNonGcpGoogle && c.provider === 'gcp' && !c.isPublicCloudRegion) return false;
      if (c.status === 'operational' && !showOperational) return false;
      if ((c.status === 'planned' || c.status === 'under_construction') && !showPlanned) return false;
      return true;
    });
  }, [allCampuses, selectedProviders, countryFilter, showNonGcpGoogle, showOperational, showPlanned]);

  const selectedCampus = useMemo(
    () => allCampuses.find((c) => c.id === selectedCampusId) ?? null,
    [allCampuses, selectedCampusId]
  );

  const handleToggleProvider = useCallback((p: Provider) => {
    setSelectedProviders((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }, []);

  const handleToggleOperational = useCallback(() => setShowOperational((v) => !v), []);
  const handleTogglePlanned = useCallback(() => setShowPlanned((v) => !v), []);
  const handleToggleNonGcpGoogle = useCallback(() => setShowNonGcpGoogle((v) => !v), []);
  const handleToggleWaterStress = useCallback(() => setShowWaterStress((v) => !v), []);
  const handleToggleGridLimits = useCallback(() => setShowGridLimits((v) => !v), []);
  const handleOpenComparator = useCallback(() => setComparatorOpen(true), []);
  const handleToggleCustomPlacement = useCallback(() => setIsPlacingCustomPin((v) => !v), []);
  const handleOpenMethodology = useCallback(() => setMethodologyOpen(true), []);
  const handleCloseDrawer = useCallback(() => setSelectedCampusId(null), []);

  const handleJumpToCampus = useCallback((c: Campus) => {
    setSelectedCampusId(c.id);
    mapRef.current?.flyTo(c.lon, c.lat, 10);
  }, []);

  const handleJumpToPlace = useCallback((lon: number, lat: number, zoom: number) => {
    mapRef.current?.flyTo(lon, lat, zoom);
  }, []);

  const handleSelectCampus = useCallback((c: Campus) => setSelectedCampusId(c.id), []);

  const handleToggleCompare = useCallback((id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        setToast('Comparator holds up to 3 sites. Open Compare to swap a slot.');
        return prev;
      }
      return [...prev, id];
    });
  }, []);

  const handlePlaceCustomPoint = useCallback((lon: number, lat: number) => {
    if (!data) return;
    const country = findCountryAtPoint(lon, lat, data.countriesGeo);
    if (!country) {
      setToast('Click inside one of the 18 covered European countries.');
      return;
    }
    setIsPlacingCustomPin(false);
    setPendingCustomCoord({ lat, lon, countryCode: country });
  }, [data]);

  const handleCreateCustomSite = useCallback((site: Campus) => {
    setCustomSites((prev) => [...prev, site]);
    setPendingCustomCoord(null);
    setSelectedCampusId(site.id);
    mapRef.current?.flyTo(site.lon, site.lat, 8.5);
    setToast(`Added custom site "${site.name}".`);
  }, []);

  const handleDeleteCustomSite = useCallback((id: string) => {
    setCustomSites((prev) => prev.filter((s) => s.id !== id));
    setCompareIds((prev) => prev.filter((x) => x !== id));
    setSelectedCampusId((curr) => (curr === id ? null : curr));
  }, []);

  const selectedCampusGridConstraints = useMemo(() => {
    if (!selectedCampus || !data) return [];
    return findGridConstraintsAtPoint(
      selectedCampus.lon,
      selectedCampus.lat,
      selectedCampus.countryCode,
      data.gridConstraints
    );
  }, [selectedCampus, data]);

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-red-200 bg-white p-5 text-sm shadow-sm">
          <h1 className="font-semibold text-red-800">Static data not found</h1>
          <p className="mt-2 text-slate-600">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-50 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin text-slate-800" />
        <div className="text-xs font-medium">Loading European data centers…</div>
      </div>
    );
  }

  const drawerOpen = Boolean(selectedCampus);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-100">
      {/* Full-bleed edge-to-edge 2D map */}
      <MapCanvas
        ref={mapRef}
        campuses={visibleCampuses}
        selectedCampusId={selectedCampusId}
        compareIds={compareIds}
        colorMode={colorMode}
        timelineIndex={timelineIndex}
        showWaterStress={showWaterStress}
        showGridLimits={showGridLimits}
        isPlacingCustomPin={isPlacingCustomPin}
        drawerOpen={drawerOpen}
        countriesGeo={data.countriesGeo}
        waterStressGeo={waterStressGeo}
        gridConstraints={data.gridConstraints}
        gridMix={data.gridMix}
        timeline={timeline}
        drought5yr={data.drought5yr}
        onChangeColorMode={setColorMode}
        onToggleWaterStress={handleToggleWaterStress}
        onToggleGridLimits={handleToggleGridLimits}
        onSelectCampus={handleSelectCampus}
        onPlaceCustomPoint={handlePlaceCustomPoint}
      />

      {/* Floating search, filters popover, and right-side actions */}
      <FilterSearchBar
        allCampuses={allCampuses}
        visibleCount={visibleCampuses.length}
        selectedProviders={selectedProviders}
        showOperational={showOperational}
        showPlanned={showPlanned}
        showNonGcpGoogle={showNonGcpGoogle}
        countryFilter={countryFilter}
        compareCount={compareIds.length}
        isPlacingCustomPin={isPlacingCustomPin}
        drawerOpen={drawerOpen}
        onToggleProvider={handleToggleProvider}
        onToggleOperational={handleToggleOperational}
        onTogglePlanned={handleTogglePlanned}
        onToggleNonGcpGoogle={handleToggleNonGcpGoogle}
        onChangeCountry={setCountryFilter}
        onJumpToCampus={handleJumpToCampus}
        onJumpToPlace={handleJumpToPlace}
        onOpenComparator={handleOpenComparator}
        onToggleCustomPlacement={handleToggleCustomPlacement}
        onOpenMethodology={handleOpenMethodology}
      />

      {/* Floating sleek timeline pill */}
      <TimelineBar
        gridMix={data.gridMix}
        timelineIndex={timelineIndex}
        colorMode={colorMode}
        drawerOpen={drawerOpen}
        onChangeIndex={setTimelineIndex}
        onChangeColorMode={setColorMode}
      />

      {toast && (
        <div className="pointer-events-none absolute top-16 left-1/2 z-40 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-1.5 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      {/* Floating editorial right-hand inspector sheet */}
      {selectedCampus && (
        <Suspense
          fallback={
            <aside className="pointer-events-auto absolute top-4 right-4 bottom-4 z-30 flex w-[436px] items-center justify-center rounded-2xl border border-slate-200 bg-white/95 text-xs text-slate-400 shadow-2xl">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading site data…
            </aside>
          }
        >
          <CampusDrawer
            campus={selectedCampus}
            countryMix={data.gridMix.countries[selectedCampus.countryCode]}
            drought={data.drought5yr[selectedCampus.id]}
            waterRestrictions={data.waterRestrictions[selectedCampus.waterRegionId]}
            gridConstraints={selectedCampusGridConstraints}
            isCompared={compareIds.includes(selectedCampus.id)}
            onToggleCompare={handleToggleCompare}
            onDeleteCustom={
              selectedCampus.status === 'custom_scenario' ? handleDeleteCustomSite : undefined
            }
            onClose={handleCloseDrawer}
          />
        </Suspense>
      )}

      {comparatorOpen && (
        <Suspense fallback={null}>
          <ComparatorModal
            allCampuses={allCampuses}
            compareIds={compareIds}
            gridMix={data.gridMix}
            timeline={timeline}
            drought5yr={data.drought5yr}
            waterRestrictions={data.waterRestrictions}
            gridConstraints={data.gridConstraints}
            onChangeCompareIds={setCompareIds}
            onClose={() => setComparatorOpen(false)}
          />
        </Suspense>
      )}

      {pendingCustomCoord && (
        <Suspense fallback={null}>
          <CustomSiteModal
            initialLat={pendingCustomCoord.lat}
            initialLon={pendingCustomCoord.lon}
            countryCode={pendingCustomCoord.countryCode}
            allCampuses={allCampuses}
            gridMix={data.gridMix}
            waterStressGeo={waterStressGeo}
            gridConstraints={data.gridConstraints}
            weatherWindow={{
              startDate: data.manifest.weatherWindow.startDate,
              endDate: data.manifest.weatherWindow.endDate,
            }}
            onCreateSite={handleCreateCustomSite}
            onImportSites={(sites) => {
              setCustomSites((prev) => [...prev, ...sites]);
              setToast(`Imported ${sites.length} custom site(s).`);
            }}
            onClose={() => setPendingCustomCoord(null)}
          />
        </Suspense>
      )}

      {methodologyOpen && (
        <Suspense fallback={null}>
          <MethodologyDrawer manifest={data.manifest} onClose={() => setMethodologyOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
