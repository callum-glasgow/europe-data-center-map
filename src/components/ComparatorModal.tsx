import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { X } from 'lucide-react';
import {
  COUNTRY_NAMES,
  type Campus,
  type CellWeather,
  type Drought5YrFile,
  type GridConstraintsFile,
  type GridMix12hFile,
  type Timeline12hFile,
  type WaterRestrictionsFile,
} from '../types/schema';
import { calculateCampusAnnualCarbon } from '../lib/carbonModel';
import {
  calculateAnnualCoolingFromWeather,
  estimatePue12hFromTimeline,
} from '../lib/coolingModel';
import { loadWeatherCell } from '../lib/dataLoader';
import { findGridConstraintsAtPoint } from '../lib/geoLookup';

interface ComparatorModalProps {
  allCampuses: Campus[];
  compareIds: string[];
  gridMix: GridMix12hFile;
  timeline: Timeline12hFile | null;
  drought5yr: Drought5YrFile;
  waterRestrictions: WaterRestrictionsFile;
  gridConstraints: GridConstraintsFile;
  onChangeCompareIds: (ids: string[]) => void;
  onClose: () => void;
}

const WORKLOAD_PRESETS = [10, 50, 100, 250];

const SHORT_COOLING: Record<Campus['coolingArchetype'], string> = {
  free_air_direct_evap: 'Free air + evaporative',
  closed_loop_liquid_chiller: 'Closed-loop D2C liquid',
  dry_air_cooled: 'Dry air + chiller',
  seawater_or_river_loop: 'Seawater / river loop',
};

export function ComparatorModal({
  allCampuses,
  compareIds,
  gridMix,
  timeline,
  drought5yr,
  waterRestrictions,
  gridConstraints,
  onChangeCompareIds,
  onClose,
}: ComparatorModalProps) {
  const [useCustomWorkload, setUseCustomWorkload] = useState(true);
  const [workloadMw, setWorkloadMw] = useState(50);
  const [cellMap, setCellMap] = useState<Record<string, CellWeather>>({});

  const activeIds = useMemo(() => {
    if (compareIds.length >= 2) return compareIds.slice(0, 3);
    const defaults = [
      'uk-aws-slough-az1',
      'ie-azure-grange-castle-north',
      'es-aws-villanueva',
    ].filter((id) => allCampuses.some((c) => c.id === id));
    const merged = [...compareIds];
    for (const d of defaults) {
      if (merged.length < 3 && !merged.includes(d)) merged.push(d);
    }
    return merged.slice(0, 3);
  }, [compareIds, allCampuses]);

  const selectedCampuses = useMemo(
    () =>
      activeIds
        .map((id) => allCampuses.find((c) => c.id === id))
        .filter((c): c is Campus => Boolean(c)),
    [activeIds, allCampuses]
  );

  useEffect(() => {
    let cancelled = false;
    for (const c of selectedCampuses) {
      if (c.customWeather) continue;
      if (c.weatherCellId && !cellMap[c.weatherCellId]) {
        loadWeatherCell(c.weatherCellId)
          .then((w) => {
            if (!cancelled) {
              setCellMap((prev) => ({ ...prev, [w.cellId]: w }));
            }
          })
          .catch(() => {});
      }
    }
    return () => {
      cancelled = true;
    };
  }, [selectedCampuses, cellMap]);

  const comparisons = useMemo(() => {
    return selectedCampuses.map((campus) => {
      const mix = gridMix.countries[campus.countryCode];
      const weather = campus.customWeather ?? (campus.weatherCellId ? cellMap[campus.weatherCellId] : undefined);

      const override = useCustomWorkload ? workloadMw : undefined;
      let avgPue = 1.12;
      let evapHours = 0;
      let coolingElecMwh = 0;
      let coolingSharePct = 0;
      let waterMillionLitres = 0;
      let pue12h: number[];

      if (weather) {
        const cool = calculateAnnualCoolingFromWeather(campus.coolingArchetype, weather, campus.capacityMw, {
          overrideWorkloadMw: override,
        });
        avgPue = cool.avgPue;
        evapHours = cool.evaporativeNeededHours;
        coolingElecMwh = cool.annualCoolingElectricityMwh;
        coolingSharePct = cool.coolingShareOfFacilityPct;
        waterMillionLitres = cool.annualWaterMillionLitres;
        pue12h = cool.pue12h;
      } else if (campus.weatherCellId && timeline?.cells[campus.weatherCellId]) {
        pue12h = estimatePue12hFromTimeline(campus.coolingArchetype, timeline.cells[campus.weatherCellId]);
        avgPue = pue12h.reduce((a, b) => a + b, 0) / pue12h.length;
      } else {
        pue12h = new Array(mix.carbonIntensity.length).fill(1.12);
      }

      const carbon = calculateCampusAnnualCarbon(campus, mix, pue12h, {
        overrideWorkloadMw: override,
      });

      const drought = drought5yr[campus.id];
      const bans = waterRestrictions[campus.waterRegionId]?.events ?? [];
      const constraints = findGridConstraintsAtPoint(
        campus.lon,
        campus.lat,
        campus.countryCode,
        gridConstraints
      );

      return {
        campus,
        carbon,
        avgPue,
        evapHours,
        coolingElecMwh,
        coolingSharePct,
        waterMillionLitres,
        droughtDays: drought?.fiveYearAvgDroughtDays ?? campus.customDrySpell?.fiveYearAvgDryDaysPerYear ?? 0,
        banCount: bans.filter((b) => b.level !== 'advisory').length,
        gridAlert: (constraints[0]?.properties.severity ?? 'none') as string,
      };
    });
  }, [selectedCampuses, gridMix, cellMap, timeline, drought5yr, waterRestrictions, gridConstraints, useCustomWorkload, workloadMw]);

  const maxCarbon = Math.max(1, ...comparisons.map((c) => c.carbon.totalTonnesCo2));
  const minCarbon = Math.min(...comparisons.map((c) => c.carbon.totalTonnesCo2));
  const savingsTonnes = Math.max(0, Math.round(maxCarbon - minCarbon));

  const chartData = comparisons.map((row) => ({
    name: `${row.campus.city} (${row.campus.countryCode})`,
    Day: Math.round(row.carbon.dayTonnesCo2),
    Night: Math.round(row.carbon.nightTonnesCo2),
  }));

  const handleSlotChange = (slotIdx: number, newId: string) => {
    const next = [...activeIds];
    if (newId === '') {
      next.splice(slotIdx, 1);
    } else {
      next[slotIdx] = newId;
    }
    onChangeCompareIds(Array.from(new Set(next.filter(Boolean))).slice(0, 3));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Clean Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-950">
              Site Comparator
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Compare carbon, cooling electricity, water consumption, and drought risk across 2 or 3 locations.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Minimalist Workload Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={useCustomWorkload}
                onChange={() => setUseCustomWorkload((v) => !v)}
                className="accent-slate-900"
              />
              Equal workload
            </label>
            <div className="flex items-center rounded-lg border border-slate-200 bg-white px-2 py-1">
              <input
                type="number"
                min={1}
                max={1000}
                disabled={!useCustomWorkload}
                value={workloadMw}
                onChange={(e) => setWorkloadMw(Math.max(1, Number(e.target.value) || 1))}
                className="w-14 bg-transparent text-right font-semibold text-slate-900 tabular-nums focus:outline-none disabled:opacity-40"
              />
              <span className="ml-1 text-slate-400">MW</span>
            </div>
            <div className="flex items-center gap-1">
              {WORKLOAD_PRESETS.map((mw) => (
                <button
                  key={mw}
                  type="button"
                  disabled={!useCustomWorkload}
                  onClick={() => setWorkloadMw(mw)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
                    useCustomWorkload && workloadMw === mw
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {mw}
                </button>
              ))}
            </div>
          </div>

          {comparisons.length >= 2 && (
            <div className="text-xs text-slate-600 tabular-nums">
              Spread between sites:{' '}
              <strong className="font-semibold text-emerald-700">
                {savingsTonnes.toLocaleString()} tCO₂eq/yr
              </strong>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 text-xs">
          {/* Site selectors */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {[0, 1, 2].map((slot) => (
              <select
                key={slot}
                value={activeIds[slot] ?? ''}
                onChange={(e) => handleSlotChange(slot, e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
              >
                {slot === 2 && <option value="">— Optional 3rd site —</option>}
                {allCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.countryCode}] {c.name} ({c.capacityMw} MW)
                  </option>
                ))}
              </select>
            ))}
          </div>

          {/* Annual CO2 Day vs Night Bar Chart */}
          <div>
            <div className="flex items-baseline justify-between">
              <h3 className="font-semibold text-slate-900">Annual physical grid emissions</h3>
              <div className="flex items-center gap-4 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" /> Day (06–18)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" /> Night (18–06)
                </span>
              </div>
            </div>
            <div className="mt-2 h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 6, right: 10, left: 0, bottom: 0 }} barSize={56}>
                  <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                  <Bar dataKey="Day" stackId="co2" fill="#f59e0b" isAnimationActive={false} />
                  <Bar dataKey="Night" stackId="co2" fill="#4f46e5" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Editorial Matrix Comparison Table */}
          <div className="overflow-x-auto border-t border-slate-200 pt-2">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="py-2.5 pr-4 text-[11px] font-medium text-slate-400">Metric</th>
                  {comparisons.map((row) => (
                    <th key={row.campus.id} className="px-3 py-2.5 text-right align-bottom">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        {row.campus.provider} · {COUNTRY_NAMES[row.campus.countryCode]}
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-slate-900">
                        {row.campus.city}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-600">Physical grid CO₂</td>
                  {comparisons.map((r) => {
                    const isBest = Math.round(r.carbon.totalTonnesCo2) === Math.round(minCarbon);
                    return (
                      <td key={r.campus.id} className={`px-3 py-2.5 text-right font-semibold ${isBest ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {Math.round(r.carbon.totalTonnesCo2).toLocaleString()} t/yr
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Day / Night intensity</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-slate-700">
                      {Math.round(r.carbon.avgDayIntensity)} / {Math.round(r.carbon.avgNightIntensity)} g/kWh
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Provider green claim</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-emerald-700">
                      {r.campus.greenEnergyClaim.percent !== null
                        ? `${r.campus.greenEnergyClaim.percent}% ${r.campus.greenEnergyClaim.type === 'hourly_cfe' ? '24/7 CFE' : 'annual'}`
                        : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Cooling system</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-slate-700">
                      {SHORT_COOLING[r.campus.coolingArchetype]}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Cooling electricity (12h)</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right font-medium text-slate-800">
                      {(r.coolingElecMwh / 1000).toFixed(1)} GWh ({r.coolingSharePct.toFixed(1)}%)
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Weather-weighted PUE</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-slate-700">
                      {r.avgPue.toFixed(3)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Evaporative water</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-sky-700">
                      {r.waterMillionLitres.toFixed(1)} M L/yr
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">5-year drought avg</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-slate-700">
                      {r.droughtDays} d/yr
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Hosepipe bans (5y)</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-slate-700">
                      {r.banCount} recorded
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">WRI water stress</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right text-slate-700">
                      {r.campus.waterStress.bwsLabel}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-slate-500">Power grid status</td>
                  {comparisons.map((r) => (
                    <td key={r.campus.id} className="px-3 py-2.5 text-right capitalize text-slate-700">
                      {r.gridAlert === 'none' ? 'Unconstrained' : r.gridAlert.replace(/_/g, ' ')}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
