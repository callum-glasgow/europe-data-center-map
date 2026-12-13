import { useState } from 'react';
import { AlertTriangle, Droplets, Loader2, Upload, X, Zap } from 'lucide-react';
import {
  COUNTRY_NAMES,
  type Campus,
  type CoolingArchetype,
  type CountryCode18,
  type GridConstraintFeature,
  type GridConstraintsFile,
  type GridMix12hFile,
  type Provider,
} from '../types/schema';
import { COOLING_ARCHETYPE_LABELS } from '../lib/coolingModel';
import { fetchCustomPinWeather } from '../lib/openMeteoClient';
import {
  findGridConstraintsAtPoint,
  findWaterStressAtPoint,
  haversineKm,
} from '../lib/geoLookup';
import type { WaterStressGeo } from '../lib/dataLoader';
import { isValidCampusRecord } from '../lib/customSitesStorage';

interface CustomSiteModalProps {
  initialLat: number;
  initialLon: number;
  countryCode: CountryCode18;
  allCampuses: Campus[];
  gridMix: GridMix12hFile;
  waterStressGeo: WaterStressGeo | null;
  gridConstraints: GridConstraintsFile;
  weatherWindow: { startDate: string; endDate: string };
  onCreateSite: (site: Campus) => void;
  onImportSites: (sites: Campus[]) => void;
  onClose: () => void;
}

export function CustomSiteModal({
  initialLat,
  initialLon,
  countryCode,
  allCampuses,
  gridMix,
  waterStressGeo,
  gridConstraints,
  weatherWindow,
  onCreateSite,
  onImportSites,
  onClose,
}: CustomSiteModalProps) {
  const [name, setName] = useState(`Planned AI Campus — ${COUNTRY_NAMES[countryCode]}`);
  const [city, setCity] = useState(COUNTRY_NAMES[countryCode]);
  const [provider, setProvider] = useState<Provider>('custom');
  const [capacityMw, setCapacityMw] = useState(100);
  const [coolingArchetype, setCoolingArchetype] = useState<CoolingArchetype>('closed_loop_liquid_chiller');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const waterStress = waterStressGeo
    ? findWaterStressAtPoint(initialLon, initialLat, waterStressGeo)
    : { basinId: null, bwsCat: null, bwsScore: null, bwsLabel: 'Loading WRI basin…' };
  const constraints: GridConstraintFeature[] = findGridConstraintsAtPoint(
    initialLon,
    initialLat,
    countryCode,
    gridConstraints
  );

  // Pick nearest existing campus's waterRegionId in the same country (or country fallback)
  const nearestWaterRegionId = (() => {
    const sameCountry = allCampuses.filter((c) => c.countryCode === countryCode);
    if (sameCountry.length === 0) return `${countryCode.toLowerCase()}-national`;
    let best = sameCountry[0];
    let bestD = haversineKm(initialLat, initialLon, best.lat, best.lon);
    for (const c of sameCountry.slice(1)) {
      const d = haversineKm(initialLat, initialLon, c.lat, c.lon);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
    return best.waterRegionId;
  })();

  const countrySeries = gridMix.countries[countryCode];
  const avgIntensity = countrySeries
    ? Math.round(
        countrySeries.carbonIntensity.reduce((a, b) => a + b, 0) /
          Math.max(1, countrySeries.carbonIntensity.length)
      )
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const result = await fetchCustomPinWeather(initialLat, initialLon, weatherWindow);
      const id = `custom-${countryCode.toLowerCase()}-${Date.now().toString(36)}`;
      const newSite: Campus = {
        id,
        name: name.trim() || `Custom Campus (${countryCode})`,
        city: city.trim() || COUNTRY_NAMES[countryCode],
        provider,
        cloudRegion: null,
        isPublicCloudRegion: false,
        status: 'custom_scenario',
        countryCode,
        lat: Number(initialLat.toFixed(4)),
        lon: Number(initialLon.toFixed(4)),
        coordPrecision: 'campus',
        weatherCellId: null,
        capacityMw: Math.max(1, capacityMw),
        mwConfidence: 'user_input',
        coolingArchetype,
        coolingSource: 'user_input',
        coolingNote: `User-configured scenario (${COOLING_ARCHETYPE_LABELS[coolingArchetype]}).`,
        greenEnergyClaim: {
          type: 'unknown',
          percent: null,
          summary: 'Custom hypothetical future site — modeled on actual 12-hour physical country electricity mix.',
        },
        waterRegionId: nearestWaterRegionId,
        waterStress,
        sources: [],
        customWeather: result.weather,
        customDrySpell: result.drySpell,
      };
      onCreateSite(newSite);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}. Check internet access to Open-Meteo and retry.`
          : 'Failed to fetch Open-Meteo weather.'
      );
      setLoading(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const valid = arr.filter(isValidCampusRecord).map((c) => ({
        ...c,
        status: 'custom_scenario' as const,
      }));
      if (valid.length === 0) {
        setError('Imported JSON did not contain valid Campus records inside the 18 countries.');
        return;
      }
      onImportSites(valid);
      onClose();
    } catch {
      setError('Could not parse JSON file.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Add Custom Future Data Center</h2>
            <p className="text-xs text-slate-500">
              {COUNTRY_NAMES[countryCode]} ({countryCode}) · {initialLat.toFixed(4)}, {initialLon.toFixed(4)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Instant spatial lookup summary */}
        <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-700">
            <span>
              Grid avg: <strong className="text-slate-900">{avgIntensity} gCO₂eq/kWh</strong>
            </span>
            <span className="flex items-center gap-1">
              <Droplets className="h-3.5 w-3.5 text-orange-600" />
              Water stress: <strong className="text-slate-900">{waterStress.bwsLabel}</strong>
            </span>
          </div>
          {constraints.length > 0 && (
            <div className="flex items-start gap-2 border-l-2 border-slate-900 pl-3 text-[11px] text-slate-700">
              <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-700" />
              <div>
                <strong className="text-slate-900">Grid bottleneck ({constraints[0].properties.name}):</strong>{' '}
                {constraints[0].properties.headline}
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-5 text-xs">
          <div>
            <label className="block font-medium text-slate-700">Campus Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700">Town / Area</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-slate-900"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as Provider)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
              >
                <option value="custom">Custom / Hypothetical</option>
                <option value="aws">AWS (Planned)</option>
                <option value="azure">Microsoft Azure (Planned)</option>
                <option value="gcp">Google Cloud (Planned)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700">Capacity (MW IT)</label>
              <input
                type="number"
                min={1}
                max={2000}
                required
                value={capacityMw}
                onChange={(e) => setCapacityMw(Number(e.target.value) || 50)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-slate-900"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Cooling System</label>
              <select
                value={coolingArchetype}
                onChange={(e) => setCoolingArchetype(e.target.value as CoolingArchetype)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
              >
                {(Object.keys(COOLING_ARCHETYPE_LABELS) as CoolingArchetype[]).map((k) => (
                  <option key={k} value={k}>
                    {COOLING_ARCHETYPE_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5" />
              Import JSON
              <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {loading ? 'Fetching Open-Meteo…' : 'Fetch Weather & Add Site'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
