import { COVERED_COUNTRIES, type Campus, type CountryCode18 } from '../types/schema';

const STORAGE_KEY = 'eu-dc-explorer-custom-sites-v1';

export function loadCustomSites(): Campus[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidCampusRecord);
  } catch {
    return [];
  }
}

export function saveCustomSites(sites: Campus[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sites));
  } catch {
    // Strip large customWeather arrays if localStorage quota is hit
    const compact = sites.map(({ customWeather: _w, ...rest }) => rest);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  }
}

export function isValidCampusRecord(obj: unknown): obj is Campus {
  if (!obj || typeof obj !== 'object') return false;
  const c = obj as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    typeof c.name === 'string' &&
    typeof c.lat === 'number' &&
    typeof c.lon === 'number' &&
    typeof c.capacityMw === 'number' &&
    typeof c.countryCode === 'string' &&
    (COVERED_COUNTRIES as readonly string[]).includes(c.countryCode as CountryCode18)
  );
}

/**
 * Strip transient inline browser weather cache when exporting for data/curated/campuses.json.
 */
export function exportSiteForRepository(site: Campus): Omit<Campus, 'customWeather' | 'customDrySpell'> {
  const { customWeather: _w, customDrySpell: _d, ...repoRecord } = site;
  return {
    ...repoRecord,
    status: repoRecord.status === 'custom_scenario' ? 'planned' : repoRecord.status,
    weatherCellId: null,
  };
}

export function triggerJsonDownload(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
