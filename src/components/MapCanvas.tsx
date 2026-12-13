import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { ChevronDown, Layers } from 'lucide-react';
import type {
  Campus,
  CountryCode18,
  GridConstraintFeature,
  GridConstraintsFile,
  GridMix12hFile,
  Timeline12hFile,
  Drought5YrFile,
} from '../types/schema';
import type { SimpleFeatureCollection } from '../lib/geoLookup';
import type { WaterStressGeo } from '../lib/dataLoader';

export type MapColorMode = 'provider' | 'carbon' | 'cooling' | 'drought';

export interface MapCanvasHandle {
  flyTo: (lon: number, lat: number, zoom?: number) => void;
  fitEurope: () => void;
}

interface MapCanvasProps {
  campuses: Campus[];
  selectedCampusId: string | null;
  compareIds: string[];
  colorMode: MapColorMode;
  timelineIndex: number;
  showWaterStress: boolean;
  showGridLimits: boolean;
  isPlacingCustomPin: boolean;
  drawerOpen: boolean;
  countriesGeo: SimpleFeatureCollection<{ code: CountryCode18; name: string }>;
  waterStressGeo: WaterStressGeo | null;
  gridConstraints: GridConstraintsFile;
  gridMix: GridMix12hFile;
  timeline: Timeline12hFile | null;
  drought5yr: Drought5YrFile;
  onChangeColorMode: (mode: MapColorMode) => void;
  onToggleWaterStress: () => void;
  onToggleGridLimits: () => void;
  onSelectCampus: (campus: Campus) => void;
  onPlaceCustomPoint: (lon: number, lat: number) => void;
}

const OPENFREEMAP_POSITRON = 'https://tiles.openfreemap.org/styles/positron';

function buildOfflineStyle(
  countriesGeo: SimpleFeatureCollection<{ code: CountryCode18; name: string }>
): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      'offline-countries': {
        type: 'geojson',
        data: countriesGeo as unknown as GeoJSON.GeoJSON,
      },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#e2e8f0' } },
      {
        id: 'offline-land',
        type: 'fill',
        source: 'offline-countries',
        paint: { 'fill-color': '#f8fafc' },
      },
      {
        id: 'offline-borders',
        type: 'line',
        source: 'offline-countries',
        paint: { 'line-color': '#94a3b8', 'line-width': 1 },
      },
    ],
  };
}

function carbonColor(intensity: number): string {
  if (intensity <= 60) return '#059669';
  if (intensity <= 160) return '#65a30d';
  if (intensity <= 280) return '#d97706';
  if (intensity <= 420) return '#ea580c';
  return '#dc2626';
}

function coolingColor(band: number): string {
  if (band <= 0) return '#0284c7';
  if (band === 1) return '#f59e0b';
  return '#dc2626';
}

function droughtColor(tier: string): string {
  if (tier === 'high') return '#dc2626';
  if (tier === 'moderate') return '#f59e0b';
  return '#10b981';
}

function providerColor(provider: Campus['provider']): string {
  if (provider === 'aws') return '#f59e0b';
  if (provider === 'azure') return '#2563eb';
  if (provider === 'gcp') return '#10b981';
  return '#7c3aed';
}

function buildCampusGeoJson(
  campuses: Campus[],
  colorMode: MapColorMode,
  timelineIndex: number,
  selectedCampusId: string | null,
  compareIds: string[],
  gridMix: GridMix12hFile,
  timeline: Timeline12hFile | null,
  drought5yr: Drought5YrFile
): GeoJSON.FeatureCollection {
  const compareSet = new Set(compareIds);
  const features: GeoJSON.Feature[] = campuses.map((c) => {
    const countrySeries = gridMix.countries[c.countryCode];
    const ci = countrySeries?.carbonIntensity[timelineIndex] ?? 200;
    const cellSeries = c.weatherCellId ? timeline?.cells[c.weatherCellId] : undefined;
    const band = cellSeries?.maxCoolingBand[timelineIndex] ?? 0;
    const tempC = cellSeries ? cellSeries.meanTemp10[timelineIndex] / 10 : null;
    const dr = drought5yr[c.id];
    const dTier = dr?.susceptibilityTier ?? 'low';

    let fillColor = providerColor(c.provider);
    if (colorMode === 'carbon') fillColor = carbonColor(ci);
    else if (colorMode === 'cooling') fillColor = coolingColor(band);
    else if (colorMode === 'drought') fillColor = droughtColor(dTier);

    const isPlanned = c.status === 'planned' || c.status === 'under_construction';
    const isCustom = c.status === 'custom_scenario';
    const isSelected = c.id === selectedCampusId;
    const isCompared = compareSet.has(c.id);

    const radius = Math.max(5.5, Math.min(13, 4.2 + Math.sqrt(c.capacityMw) * 0.62));

    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: {
        id: c.id,
        name: c.name,
        city: c.city,
        provider: c.provider,
        status: c.status,
        countryCode: c.countryCode,
        capacityMw: c.capacityMw,
        fillColor,
        radius: isSelected ? radius + 3 : radius,
        strokeColor: isSelected ? '#0f172a' : isCompared ? '#4f46e5' : isPlanned ? '#0f172a' : '#ffffff',
        strokeWidth: isSelected ? 3 : isCompared ? 2.5 : isPlanned ? 1.8 : 1.5,
        fillOpacity: isPlanned ? 0.68 : isCustom ? 0.94 : 0.92,
        carbonIntensity: Math.round(ci),
        coolingBand: band,
        tempC: tempC !== null ? tempC.toFixed(1) : 'Live',
        droughtTier: dTier,
      },
    };
  });

  return { type: 'FeatureCollection', features };
}

const COLOR_MODES: { id: MapColorMode; label: string }[] = [
  { id: 'provider', label: 'Provider' },
  { id: 'carbon', label: 'Carbon' },
  { id: 'cooling', label: 'Cooling' },
  { id: 'drought', label: 'Drought' },
];

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    campuses,
    selectedCampusId,
    compareIds,
    colorMode,
    timelineIndex,
    showWaterStress,
    showGridLimits,
    isPlacingCustomPin,
    drawerOpen,
    countriesGeo,
    waterStressGeo,
    gridConstraints,
    gridMix,
    timeline,
    drought5yr,
    onChangeColorMode,
    onToggleWaterStress,
    onToggleGridLimits,
    onSelectCampus,
    onPlaceCustomPoint,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const layersReadyRef = useRef(false);
  const campusesRef = useRef(campuses);
  campusesRef.current = campuses;
  const placingRef = useRef(isPlacingCustomPin);
  placingRef.current = isPlacingCustomPin;
  const onSelectRef = useRef(onSelectCampus);
  onSelectRef.current = onSelectCampus;
  const onPlaceRef = useRef(onPlaceCustomPoint);
  onPlaceRef.current = onPlaceCustomPoint;

  const [activeConstraint, setActiveConstraint] = useState<GridConstraintFeature | null>(null);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [layersExpanded, setLayersExpanded] = useState(true);

  useImperativeHandle(ref, () => ({
    flyTo(lon: number, lat: number, zoom = 9.5) {
      mapRef.current?.flyTo({ center: [lon, lat], zoom, duration: 700 });
    },
    fitEurope() {
      mapRef.current?.fitBounds(
        [
          [-11.5, 36.2],
          [28.5, 65.5],
        ],
        { padding: 48, duration: 650 }
      );
    },
  }));

  // Initialize MapLibre once, locked strictly to flat 2D
  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_POSITRON,
      center: [-1.5, 51.0],
      zoom: 4.5,
      minZoom: 3,
      maxZoom: 16,
      pitch: 0,
      maxPitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
    });

    const installCustomLayers = () => {
      if (map.getSource('campuses-src')) return;

      const styleLayers = map.getStyle()?.layers ?? [];
      const firstSymbolLayer = styleLayers.find((l) => l.type === 'symbol')?.id;

      // 1. 18-country subtle boundary outline
      map.addSource('countries-18-src', {
        type: 'geojson',
        data: countriesGeo as unknown as GeoJSON.GeoJSON,
      });
      map.addLayer(
        {
          id: 'countries-18-outline',
          type: 'line',
          source: 'countries-18-src',
          paint: {
            'line-color': '#64748b',
            'line-width': 1,
            'line-opacity': 0.4,
          },
        },
        firstSymbolLayer
      );

      // 2. WRI Aqueduct 4.0 Baseline Water Stress fill (added lazily when loaded)
      if (waterStressGeo) {
        map.addSource('water-stress-src', {
          type: 'geojson',
          data: waterStressGeo as unknown as GeoJSON.GeoJSON,
        });
        map.addLayer(
          {
            id: 'water-stress-fill',
            type: 'fill',
            source: 'water-stress-src',
            layout: { visibility: showWaterStress ? 'visible' : 'none' },
            paint: {
              'fill-opacity': 0.34,
              'fill-color': [
                'match',
                ['get', 'bws_cat'],
                0, '#fef9c3',
                1, '#fde047',
                2, '#fb923c',
                3, '#ef4444',
                4, '#991b1b',
                '#cbd5e1',
              ],
            },
          },
          firstSymbolLayer
        );
      }

      // 3. Curated Power Grid Limits (above water stress, below campus pins)
      map.addSource('grid-limits-src', {
        type: 'geojson',
        data: gridConstraints as unknown as GeoJSON.GeoJSON,
      });
      map.addLayer({
        id: 'grid-limits-fill',
        type: 'fill',
        source: 'grid-limits-src',
        layout: { visibility: showGridLimits ? 'visible' : 'none' },
        paint: {
          'fill-opacity': 0.12,
          'fill-color': [
            'match',
            ['get', 'severity'],
            'moratorium_strict', '#6d28d9',
            'severe_bottleneck', '#b45309',
            'constrained', '#0369a1',
            'moderate_upgrade', '#0f766e',
            '#475569',
          ],
        },
      });
      map.addLayer({
        id: 'grid-limits-line',
        type: 'line',
        source: 'grid-limits-src',
        layout: { visibility: showGridLimits ? 'visible' : 'none' },
        paint: {
          'line-width': 1.8,
          'line-dasharray': [3, 2],
          'line-color': [
            'match',
            ['get', 'severity'],
            'moratorium_strict', '#5b21b6',
            'severe_bottleneck', '#b45309',
            'constrained', '#0284c7',
            'moderate_upgrade', '#0f766e',
            '#475569',
          ],
        },
      });

      // 4. Campus pins (top layer)
      map.addSource('campuses-src', {
        type: 'geojson',
        data: buildCampusGeoJson(
          campusesRef.current,
          colorMode,
          timelineIndex,
          selectedCampusId,
          compareIds,
          gridMix,
          timeline,
          drought5yr
        ),
      });
      map.addLayer({
        id: 'campuses-circle',
        type: 'circle',
        source: 'campuses-src',
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'fillColor'],
          'circle-opacity': ['get', 'fillOpacity'],
          'circle-stroke-color': ['get', 'strokeColor'],
          'circle-stroke-width': ['get', 'strokeWidth'],
        },
      });

      layersReadyRef.current = true;
    };

    map.on('style.load', installCustomLayers);

    let styleFailed = false;
    map.on('error', (ev) => {
      if (!styleFailed && !layersReadyRef.current && ev?.error) {
        styleFailed = true;
        setOfflineFallback(true);
        map.setStyle(buildOfflineStyle(countriesGeo));
      }
    });

    map.on('mouseenter', 'campuses-circle', (e) => {
      if (placingRef.current) return;
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      if (!feat || feat.geometry.type !== 'Point') return;
      const p = feat.properties as Record<string, string | number>;
      const coords = feat.geometry.coordinates as [number, number];
      popup
        .setLngLat(coords)
        .setHTML(
          `<div style="font-family:-apple-system,system-ui,sans-serif;line-height:1.35">
            <div style="font-size:12px;font-weight:600;color:#0f172a">${p.name}</div>
            <div style="font-size:11px;color:#64748b;margin-top:2px;font-variant-numeric:tabular-nums">${String(p.provider).toUpperCase()} · ${p.capacityMw} MW · ${p.carbonIntensity} gCO₂/kWh</div>
          </div>`
        )
        .addTo(map);
    });

    map.on('mouseleave', 'campuses-circle', () => {
      map.getCanvas().style.cursor = placingRef.current ? 'crosshair' : '';
      popup.remove();
    });

    map.on('click', (e) => {
      if (placingRef.current) {
        onPlaceRef.current(e.lngLat.lng, e.lngLat.lat);
        return;
      }
      const campusHits = map.queryRenderedFeatures(e.point, { layers: ['campuses-circle'] });
      if (campusHits.length > 0) {
        const hitId = campusHits[0].properties?.id;
        const found = campusesRef.current.find((c) => c.id === hitId);
        if (found) {
          setActiveConstraint(null);
          onSelectRef.current(found);
          return;
        }
      }
      const gridHits = map.queryRenderedFeatures(e.point, { layers: ['grid-limits-fill'] });
      if (gridHits.length > 0) {
        const gid = gridHits[0].properties?.id;
        const zone = gridConstraints.features.find((f) => f.properties.id === gid) ?? null;
        setActiveConstraint(zone);
        return;
      }
      setActiveConstraint(null);
    });

    mapRef.current = map;
    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
      layersReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = isPlacingCustomPin ? 'crosshair' : '';
  }, [isPlacingCustomPin]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    const src = map.getSource('campuses-src') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData(
      buildCampusGeoJson(
        campuses,
        colorMode,
        timelineIndex,
        selectedCampusId,
        compareIds,
        gridMix,
        timeline,
        drought5yr
      )
    );
  }, [campuses, colorMode, timelineIndex, selectedCampusId, compareIds, gridMix, timeline, drought5yr]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    if (waterStressGeo && !map.getSource('water-stress-src')) {
      const styleLayers = map.getStyle()?.layers ?? [];
      const firstSymbolLayer = styleLayers.find((l) => l.type === 'symbol')?.id;
      map.addSource('water-stress-src', {
        type: 'geojson',
        data: waterStressGeo as unknown as GeoJSON.GeoJSON,
      });
      map.addLayer(
        {
          id: 'water-stress-fill',
          type: 'fill',
          source: 'water-stress-src',
          layout: { visibility: showWaterStress ? 'visible' : 'none' },
          paint: {
            'fill-opacity': 0.34,
            'fill-color': [
              'match',
              ['get', 'bws_cat'],
              0, '#fef9c3',
              1, '#fde047',
              2, '#fb923c',
              3, '#ef4444',
              4, '#991b1b',
              '#cbd5e1',
            ],
          },
        },
        firstSymbolLayer
      );
      return;
    }
    if (map.getLayer('water-stress-fill')) {
      map.setLayoutProperty('water-stress-fill', 'visibility', showWaterStress ? 'visible' : 'none');
    }
  }, [showWaterStress, waterStressGeo]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    const vis = showGridLimits ? 'visible' : 'none';
    if (map.getLayer('grid-limits-fill')) map.setLayoutProperty('grid-limits-fill', 'visibility', vis);
    if (map.getLayer('grid-limits-line')) map.setLayoutProperty('grid-limits-line', 'visibility', vis);
    if (!showGridLimits) setActiveConstraint(null);
  }, [showGridLimits]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {isPlacingCustomPin && (
        <div className="pointer-events-none absolute top-20 left-1/2 z-20 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-1.5 text-xs font-medium text-white shadow-lg">
          Click anywhere inside the 18 European countries to drop a custom site
        </div>
      )}

      {offlineFallback && (
        <div className="absolute top-16 left-4 z-10 rounded-lg border border-amber-200 bg-white/95 px-3 py-1.5 text-xs text-amber-900 shadow-sm">
          Offline basemap active
        </div>
      )}

      {/* Unified Bottom-Left Map Layers & Legend Card (sits cleanly above bottom Timeline pill at all widths) */}
      <div className="pointer-events-auto absolute bottom-[76px] left-4 z-20 w-60 overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 text-xs shadow-lg shadow-slate-900/5 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setLayersExpanded((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-slate-50/80"
        >
          <span className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Layers className="h-3.5 w-3.5 text-slate-500" />
            Map Layers
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
              layersExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        {layersExpanded && (
          <div className="space-y-2.5 border-t border-slate-100 px-3 pt-2.5 pb-3">
            {/* Color mode segmented bar */}
            <div className="grid grid-cols-4 rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
              {COLOR_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeColorMode(m.id)}
                  className={`rounded-md py-1 text-center transition ${
                    colorMode === m.id
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Active color key */}
            <div className="text-[11px] text-slate-600">
              {colorMode === 'provider' && (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> AWS</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-blue-600" /> Azure</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Google</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-violet-600" /> Custom</span>
                </div>
              )}
              {colorMode === 'carbon' && (
                <div>
                  <div className="mb-1 text-[10px] text-slate-400">12h Grid Carbon (gCO₂eq/kWh)</div>
                  <div className="flex items-center gap-1 text-[10px] tabular-nums">
                    <span>&le;60</span>
                    <span className="h-2 flex-1 rounded-xs bg-emerald-600" />
                    <span className="h-2 flex-1 rounded-xs bg-lime-600" />
                    <span className="h-2 flex-1 rounded-xs bg-amber-600" />
                    <span className="h-2 flex-1 rounded-xs bg-orange-600" />
                    <span className="h-2 flex-1 rounded-xs bg-red-600" />
                    <span>420+</span>
                  </div>
                </div>
              )}
              {colorMode === 'cooling' && (
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-600" /> Free air</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> Warm</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-600" /> Extreme</span>
                </div>
              )}
              {colorMode === 'drought' && (
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Low</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> Moderate</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-600" /> High</span>
                </div>
              )}
            </div>

            {/* Clean independent overlay toggles */}
            <div className="space-y-1.5 border-t border-slate-100 pt-2">
              <label className="flex cursor-pointer items-center justify-between text-[11px] text-slate-700">
                <span>Water stress basins (WRI)</span>
                <input
                  type="checkbox"
                  checked={showWaterStress}
                  onChange={onToggleWaterStress}
                  className="h-3.5 w-3.5 accent-slate-900"
                />
              </label>
              {showWaterStress && (
                <div className="flex items-center gap-1 pb-1 text-[10px] text-slate-400">
                  <span>Low</span>
                  <span className="h-1.5 flex-1 rounded-xs bg-yellow-100 ring-1 ring-slate-200" />
                  <span className="h-1.5 flex-1 rounded-xs bg-yellow-300" />
                  <span className="h-1.5 flex-1 rounded-xs bg-orange-400" />
                  <span className="h-1.5 flex-1 rounded-xs bg-red-500" />
                  <span className="h-1.5 flex-1 rounded-xs bg-red-800" />
                  <span>Extreme</span>
                </div>
              )}
              <label className="flex cursor-pointer items-center justify-between text-[11px] text-slate-700">
                <span>Power grid bottlenecks</span>
                <input
                  type="checkbox"
                  checked={showGridLimits}
                  onChange={onToggleGridLimits}
                  className="h-3.5 w-3.5 accent-slate-900"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Clickable Grid Bottleneck Policy Card */}
      {activeConstraint && (
        <div
          className={`pointer-events-auto absolute bottom-[76px] z-20 w-80 rounded-xl border border-slate-200 bg-white/98 p-4 text-xs shadow-xl backdrop-blur-md transition-all ${
            drawerOpen ? 'right-[460px]' : 'right-4'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Grid Bottleneck · {activeConstraint.properties.tso}
              </div>
              <div className="mt-0.5 text-sm font-semibold text-slate-900">
                {activeConstraint.properties.name}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveConstraint(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              ✕
            </button>
          </div>
          <div className="mt-1.5 text-[11px] font-medium text-slate-600">
            <span className="capitalize text-slate-900">
              {activeConstraint.properties.severity.replace(/_/g, ' ')}
            </span>{' '}
            · Queue: {activeConstraint.properties.typicalWaitYears}
          </div>
          <p className="mt-2 leading-relaxed text-slate-600">{activeConstraint.properties.headline}</p>
        </div>
      )}
    </div>
  );
});
