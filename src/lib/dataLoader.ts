import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type {
  BwsCategory,
  Campus,
  CellWeather,
  CountryCode18,
  DataManifest,
  Drought5YrFile,
  GridConstraintsFile,
  GridMix12hFile,
  Timeline12hFile,
  WaterRestrictionsFile,
} from '../types/schema';
import type { SimpleFeatureCollection } from './geoLookup';

export type WaterStressGeo = SimpleFeatureCollection<{
  pfaf_id: string;
  bws_cat: BwsCategory;
  bws_score: number;
  bws_label: string;
}>;

export interface CoreAppData {
  campuses: Campus[];
  gridMix: GridMix12hFile;
  drought5yr: Drought5YrFile;
  waterRestrictions: WaterRestrictionsFile;
  gridConstraints: GridConstraintsFile;
  countriesGeo: SimpleFeatureCollection<{ code: CountryCode18; name: string }>;
  manifest: DataManifest;
}

// Module-level in-flight + resolved promise caches eliminate StrictMode 2x duplicate fetches
let coreDataPromise: Promise<CoreAppData> | null = null;
let timelinePromise: Promise<Timeline12hFile> | null = null;
let waterStressPromise: Promise<WaterStressGeo> | null = null;
const weatherCellPromises = new Map<string, Promise<CellWeather>>();

function dataUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}data/${relativePath.replace(/^\/+/, '')}`;
}

async function fetchJson<T>(relativePath: string): Promise<T> {
  const res = await fetch(dataUrl(relativePath));
  if (!res.ok) {
    throw new Error(`Failed to fetch ${relativePath}: HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

/**
 * Load only essential boot datasets (~550 KB raw / ~210 KB gzip) with strict in-flight deduplication.
 * Heavy optional datasets (1.13 MB water-stress-18.topojson and 426 KB timeline-12h.json)
 * are loaded lazily / in background so initial map paint is near-instant.
 */
export function loadCoreAppData(): Promise<CoreAppData> {
  if (coreDataPromise) return coreDataPromise;
  coreDataPromise = (async () => {
    const [
      campuses,
      gridMix,
      drought5yr,
      waterRestrictions,
      gridConstraints,
      countriesTopo,
      manifest,
    ] = await Promise.all([
      fetchJson<Campus[]>('campuses.json'),
      fetchJson<GridMix12hFile>('grid-mix-12h.json'),
      fetchJson<Drought5YrFile>('drought-5yr.json'),
      fetchJson<WaterRestrictionsFile>('water-restrictions.json'),
      fetchJson<GridConstraintsFile>('grid-constraints.json'),
      fetchJson<Topology<{ countries: GeometryCollection }>>('countries-50m.topojson'),
      fetchJson<DataManifest>('manifest.json'),
    ]);

    const countriesGeo = feature(
      countriesTopo,
      countriesTopo.objects.countries
    ) as unknown as SimpleFeatureCollection<{ code: CountryCode18; name: string }>;

    return {
      campuses,
      gridMix,
      drought5yr,
      waterRestrictions,
      gridConstraints,
      countriesGeo,
      manifest,
    };
  })().catch((err) => {
    coreDataPromise = null;
    throw err;
  });
  return coreDataPromise;
}

/** Background-loaded 730-step timeline summary (426 KB raw), deduplicated. */
export function loadTimelineData(): Promise<Timeline12hFile> {
  if (timelinePromise) return timelinePromise;
  timelinePromise = fetchJson<Timeline12hFile>('timeline-12h.json').catch((err) => {
    timelinePromise = null;
    throw err;
  });
  return timelinePromise;
}

/** Lazy-loaded WRI Aqueduct 4.0 water stress TopoJSON (1.13 MB raw) — only fetched when toggled or placing a custom pin. */
export function loadWaterStressGeo(): Promise<WaterStressGeo> {
  if (waterStressPromise) return waterStressPromise;
  waterStressPromise = fetchJson<Topology<{ basins: GeometryCollection }>>(
    'water-stress-18.topojson'
  )
    .then(
      (topo) =>
        feature(topo, topo.objects.basins) as unknown as WaterStressGeo
    )
    .catch((err) => {
      waterStressPromise = null;
      throw err;
    });
  return waterStressPromise;
}

/** Deduplicated lazy per-cell 3-hour weather loader (~10 KB gzip each). */
export function loadWeatherCell(cellId: string): Promise<CellWeather> {
  const existing = weatherCellPromises.get(cellId);
  if (existing) return existing;
  const p = fetchJson<CellWeather>(`weather/${cellId}.json`).catch((err) => {
    weatherCellPromises.delete(cellId);
    throw err;
  });
  weatherCellPromises.set(cellId, p);
  return p;
}
