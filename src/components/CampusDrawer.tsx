import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Check,
  Download,
  ExternalLink,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  COUNTRY_NAMES,
  type Campus,
  type CampusDrought5Yr,
  type CellWeather,
  type CountryGridMix12h,
  type FuelCategory,
  type GridConstraintFeature,
  type WaterRegionRestrictions,
} from '../types/schema';
import { calculateCampusAnnualCarbon, DEFAULT_CAMPUS_UTILIZATION } from '../lib/carbonModel';
import {
  calculateAnnualCoolingFromWeather,
  CONDITIONED_HEAT_FACTOR,
  COOLING_ARCHETYPE_LABELS,
  COOLING_THERMAL_SPECS,
} from '../lib/coolingModel';
import { loadWeatherCell } from '../lib/dataLoader';
import { exportSiteForRepository, triggerJsonDownload } from '../lib/customSitesStorage';
import { MathFormula } from './MathFormula';

interface CampusDrawerProps {
  campus: Campus;
  countryMix: CountryGridMix12h;
  drought?: CampusDrought5Yr;
  waterRestrictions?: WaterRegionRestrictions;
  gridConstraints: GridConstraintFeature[];
  isCompared: boolean;
  onToggleCompare: (campusId: string) => void;
  onDeleteCustom?: (campusId: string) => void;
  onClose: () => void;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PROVIDER_DOT: Record<Campus['provider'], string> = {
  aws: '#f59e0b',
  azure: '#2563eb',
  gcp: '#10b981',
  custom: '#7c3aed',
};

const FUEL_COLORS: Record<FuelCategory, string> = {
  nuclear: '#7c3aed',
  wind: '#0ea5e9',
  solar: '#eab308',
  hydro: '#2563eb',
  geothermal: '#0d9488',
  biomass: '#16a34a',
  gas: '#f97316',
  coal: '#334155',
  oil: '#78350f',
  other: '#94a3b8',
};

function LineSwatch({ color, dashed }: { color: string; dashed?: boolean }) {
  return (
    <span
      className="inline-block w-3.5 align-middle"
      style={{
        borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}`,
      }}
    />
  );
}

export const CampusDrawer = memo(function CampusDrawer({
  campus,
  countryMix,
  drought,
  waterRestrictions,
  gridConstraints,
  isCompared,
  onToggleCompare,
  onDeleteCustom,
  onClose,
}: CampusDrawerProps) {
  const [tab, setTab] = useState<'carbon' | 'cooling' | 'water'>('carbon');
  const [weather, setWeather] = useState<CellWeather | null>(campus.customWeather ?? null);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [sampleMonthIdx, setSampleMonthIdx] = useState(6);
  const [tempViewMode, setTempViewMode] = useState<'day_night' | 'average'>('day_night');
  const [coolingUnitMode, setCoolingUnitMode] = useState<'mwh' | 'pct'>('mwh');
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bodyScrollRef.current?.scrollTo({ top: 0 });
  }, [tab, campus.id]);

  useEffect(() => {
    setWeatherError(null);
    if (campus.customWeather) {
      setWeather(campus.customWeather);
      setLoadingWeather(false);
      return;
    }
    if (!campus.weatherCellId) {
      setWeather(null);
      return;
    }
    let cancelled = false;
    setLoadingWeather(true);
    loadWeatherCell(campus.weatherCellId)
      .then((data) => {
        if (!cancelled) {
          setWeather(data);
          setLoadingWeather(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setWeatherError(err instanceof Error ? err.message : 'Failed to load weather cell');
          setLoadingWeather(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [campus]);

  const coolingSummary = useMemo(() => {
    if (!weather) return null;
    return calculateAnnualCoolingFromWeather(campus.coolingArchetype, weather, campus.capacityMw);
  }, [campus.coolingArchetype, campus.capacityMw, weather]);

  const carbonSummary = useMemo(() => {
    const pueSeries = coolingSummary?.pue12h ?? new Array(countryMix.carbonIntensity.length).fill(1.12);
    return calculateCampusAnnualCarbon(campus, countryMix, pueSeries);
  }, [campus, countryMix, coolingSummary]);

  const monthlyGridData = useMemo(() => {
    const buckets = Array.from({ length: 12 }, (_, m) => ({
      month: MONTH_LABELS[m],
      daySum: 0,
      dayCnt: 0,
      nightSum: 0,
      nightCnt: 0,
      domSum: 0,
      domCnt: 0,
    }));

    const startDt = new Date(`${weather?.startDate ?? '2025-12-01'}T00:00:00Z`);
    const n = countryMix.carbonIntensity.length;
    for (let i = 0; i < n; i++) {
      const dayOff = Math.floor(i / 2);
      const dt = new Date(startDt.getTime() + dayOff * 86400_000);
      const m = dt.getUTCMonth();
      const ci = countryMix.carbonIntensity[i];
      if (i % 2 === 0) {
        buckets[m].daySum += ci;
        buckets[m].dayCnt += 1;
      } else {
        buckets[m].nightSum += ci;
        buckets[m].nightCnt += 1;
      }
      if (countryMix.domesticCarbonIntensity) {
        buckets[m].domSum += countryMix.domesticCarbonIntensity[i];
        buckets[m].domCnt += 1;
      }
    }

    return buckets.map((b) => ({
      month: b.month,
      dayIntensity: b.dayCnt ? Math.round(b.daySum / b.dayCnt) : 0,
      nightIntensity: b.nightCnt ? Math.round(b.nightSum / b.nightCnt) : 0,
      domesticIntensity: b.domCnt ? Math.round(b.domSum / b.domCnt) : undefined,
    }));
  }, [countryMix, weather?.startDate]);

  const dayNightMixData = useMemo(() => {
    const makeRow = (label: string, parity: 0 | 1) => {
      const row: Record<string, string | number> = { period: label };
      for (const fuel of Object.keys(countryMix.fuelShares) as FuelCategory[]) {
        const arr = countryMix.fuelShares[fuel] ?? [];
        let sum = 0;
        let cnt = 0;
        for (let i = parity; i < arr.length; i += 2) {
          sum += arr[i];
          cnt += 1;
        }
        row[fuel] = cnt ? Math.round(sum / cnt) : 0;
      }
      return row;
    };
    return [makeRow('Day', 0), makeRow('Night', 1)];
  }, [countryMix.fuelShares]);

  const activeFuels = useMemo(() => {
    return (Object.keys(FUEL_COLORS) as FuelCategory[]).filter((f) =>
      dayNightMixData.some((row) => Number(row[f]) >= 2)
    );
  }, [dayNightMixData]);

  const monthlyWeatherData = useMemo(() => {
    if (!weather) return [];
    const startDt = new Date(`${weather.startDate}T00:00:00Z`);
    const tSums = new Array(12).fill(0);
    const tCnts = new Array(12).fill(0);
    const tDaySums = new Array(12).fill(0);
    const tDayCnts = new Array(12).fill(0);
    const tNightSums = new Array(12).fill(0);
    const tNightCnts = new Array(12).fill(0);
    const pSums = new Array(12).fill(0);

    const stepMs = weather.stepHours * 3600_000;
    for (let i = 0; i < weather.temp10.length; i++) {
      const dt = new Date(startDt.getTime() + i * stepMs);
      const m = dt.getUTCMonth();
      const hour = dt.getUTCHours();
      const tempC = weather.temp10[i] / 10;
      tSums[m] += tempC;
      tCnts[m] += 1;
      if (hour >= 6 && hour < 18) {
        tDaySums[m] += tempC;
        tDayCnts[m] += 1;
      } else {
        tNightSums[m] += tempC;
        tNightCnts[m] += 1;
      }
    }
    for (let d = 0; d < weather.dailyPrecip10.length; d++) {
      const dt = new Date(startDt.getTime() + d * 86400_000);
      pSums[dt.getUTCMonth()] += weather.dailyPrecip10[d] / 10;
    }

    return MONTH_LABELS.map((label, m) => {
      const lastYrTemp = tCnts[m] ? tSums[m] / tCnts[m] : 0;
      const lastYrDayTemp = tDayCnts[m] ? tDaySums[m] / tDayCnts[m] : lastYrTemp;
      const lastYrNightTemp = tNightCnts[m] ? tNightSums[m] / tNightCnts[m] : lastYrTemp;
      const avg5YrTemp = weather.fiveYearBaseline.monthlyMeanTemp[m] ?? 0;
      const dayOffset = lastYrDayTemp - lastYrTemp;
      const nightOffset = lastYrNightTemp - lastYrTemp;

      return {
        month: label,
        avg5YrTemp: Math.round(avg5YrTemp * 10) / 10,
        lastYrTemp: Math.round(lastYrTemp * 10) / 10,
        avg5YrDayTemp: Math.round((avg5YrTemp + dayOffset) * 10) / 10,
        lastYrDayTemp: Math.round(lastYrDayTemp * 10) / 10,
        avg5YrNightTemp: Math.round((avg5YrTemp + nightOffset) * 10) / 10,
        lastYrNightTemp: Math.round(lastYrNightTemp * 10) / 10,
        lastYrPrecip: Math.round(pSums[m]),
        avg5YrPrecip: Math.round(weather.fiveYearBaseline.monthlyPrecipMm[m] ?? 0),
      };
    });
  }, [weather]);

  const monthlyCoolingElecData = useMemo(() => {
    if (!weather || !coolingSummary) return [];
    const startDt = new Date(`${weather.startDate}T00:00:00Z`);
    const dayMwh = new Array(12).fill(0);
    const nightMwh = new Array(12).fill(0);
    const dayFacMwh = new Array(12).fill(0);
    const nightFacMwh = new Array(12).fill(0);
    const itLoadMw = campus.capacityMw * DEFAULT_CAMPUS_UTILIZATION;

    for (let p = 0; p < coolingSummary.coolingMwh12h.length; p++) {
      const dayOff = Math.floor(p / 2);
      const dt = new Date(startDt.getTime() + dayOff * 86400_000);
      const m = dt.getUTCMonth();
      const facMwh = itLoadMw * (coolingSummary.pue12h[p] ?? 1.12) * 12;
      if (p % 2 === 0) {
        dayMwh[m] += coolingSummary.coolingMwh12h[p];
        dayFacMwh[m] += facMwh;
      } else {
        nightMwh[m] += coolingSummary.coolingMwh12h[p];
        nightFacMwh[m] += facMwh;
      }
    }

    return MONTH_LABELS.map((label, m) => ({
      month: label,
      dayCoolingMwh: Math.round(dayMwh[m]),
      nightCoolingMwh: Math.round(nightMwh[m]),
      dayCoolingPct: dayFacMwh[m] > 0 ? Math.round((dayMwh[m] / dayFacMwh[m]) * 1000) / 10 : 0,
      nightCoolingPct: nightFacMwh[m] > 0 ? Math.round((nightMwh[m] / nightFacMwh[m]) * 1000) / 10 : 0,
    }));
  }, [weather, coolingSummary, campus.capacityMw]);

  const threeHourSampleData = useMemo(() => {
    if (!weather) return [];
    const startDt = new Date(`${weather.startDate}T00:00:00Z`);
    const stepMs = weather.stepHours * 3600_000;
    const pts: { time: string; dryBulb: number; wetBulb: number; rh: number }[] = [];
    for (let i = 0; i < weather.temp10.length; i++) {
      const dt = new Date(startDt.getTime() + i * stepMs);
      if (dt.getUTCMonth() === sampleMonthIdx && dt.getUTCDate() >= 10 && dt.getUTCDate() <= 16) {
        pts.push({
          time: `${dt.getUTCDate()}/${String(dt.getUTCHours()).padStart(2, '0')}h`,
          dryBulb: weather.temp10[i] / 10,
          wetBulb: weather.wetBulb10[i] / 10,
          rh: weather.rh[i],
        });
      }
    }
    return pts;
  }, [weather, sampleMonthIdx]);

  const totalRainLastYearMm = useMemo(() => {
    if (!weather) return 0;
    return Math.round(weather.dailyPrecip10.reduce((a, b) => a + b, 0) / 10);
  }, [weather]);

  const handleExportCustom = () => {
    triggerJsonDownload(`${campus.id}.json`, exportSiteForRepository(campus));
  };

  const latLabel = `${Math.abs(campus.lat).toFixed(2)}°${campus.lat >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(campus.lon).toFixed(2)}°${campus.lon >= 0 ? 'E' : 'W'}`;
  const thermalSpec = COOLING_THERMAL_SPECS[campus.coolingArchetype];
  const siteItLoadMw = campus.capacityMw * DEFAULT_CAMPUS_UTILIZATION;

  return (
    <aside className="pointer-events-auto absolute top-4 right-4 bottom-4 z-30 flex w-[436px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/98 shadow-2xl shadow-slate-900/10 backdrop-blur-md">
      {/* Clean Editorial Header */}
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: PROVIDER_DOT[campus.provider] }}
              />
              <span>{campus.provider}</span>
              <span className="text-slate-300">·</span>
              <span>{campus.cloudRegion ?? 'Owned DC (non-GCP)'}</span>
              <span className="text-slate-300">·</span>
              <span className={campus.status === 'operational' ? 'text-slate-600' : 'text-amber-700'}>
                {campus.status.replace(/_/g, ' ')}
              </span>
            </div>

            <h2 className="mt-1.5 text-[17px] font-semibold leading-snug tracking-tight text-slate-950">
              {campus.name}
            </h2>

            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {campus.city}, {COUNTRY_NAMES[campus.countryCode]} · {campus.capacityMw} MW ({campus.mwConfidence.replace(/_/g, ' ')}) · {latLabel}, {lonLabel}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close site panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Minimalist action row */}
        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleCompare(campus.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              isCompared
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            {isCompared ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {isCompared ? 'In Comparator' : 'Compare'}
          </button>

          {campus.status === 'custom_scenario' && (
            <>
              <button
                type="button"
                onClick={handleExportCustom}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              {onDeleteCustom && (
                <button
                  type="button"
                  onClick={() => onDeleteCustom(campus.id)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Hairline Tabs */}
      <div className="flex border-y border-slate-100 px-5 text-xs font-medium">
        {(
          [
            { id: 'carbon', label: 'Carbon & Grid' },
            { id: 'cooling', label: 'Weather & Cooling' },
            { id: 'water', label: 'Drought & Water' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`mr-5 border-b-2 py-2.5 transition ${
              tab === t.id
                ? 'border-slate-900 text-slate-950'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Editorial Body */}
      <div ref={bodyScrollRef} className="flex-1 overflow-y-auto px-5 py-5 text-xs">
        {loadingWeather && (
          <div className="mb-4 text-xs text-slate-400">Loading 3-hour weather cell…</div>
        )}
        {weatherError && (
          <div className="mb-4 rounded-lg bg-red-50 p-3 text-red-700">{weatherError}</div>
        )}

        {/* TAB 1: CARBON & GRID */}
        {tab === 'carbon' && (
          <div className="space-y-6">
            {/* Hero KPI pair (clean hairline split, no boxed cards) */}
            <div className="grid grid-cols-2 divide-x divide-slate-100">
              <div className="pr-4">
                <div className="text-[11px] text-slate-500">Physical grid emissions</div>
                <div className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
                  {Math.round(carbonSummary.totalTonnesCo2).toLocaleString()}
                  <span className="ml-1 text-xs font-normal text-slate-400">tCO₂eq/yr</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  {carbonSummary.itLoadMw.toFixed(0)} MW IT (75% util) · {(carbonSummary.totalFacilityMwh / 1000).toFixed(0)} GWh/yr
                </div>
              </div>

              <div className="pl-4">
                <div className="text-[11px] text-slate-500">Day / Night grid intensity</div>
                <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  <span className="text-amber-600">{Math.round(carbonSummary.avgDayIntensity)}</span>
                  <span className="mx-1.5 font-normal text-slate-300">/</span>
                  <span className="text-indigo-700">{Math.round(carbonSummary.avgNightIntensity)}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">gCO₂eq/kWh (06–18 / 18–06)</div>
              </div>
            </div>

            {/* Subtle left-rule callout for provider green energy claim */}
            <div className="border-l-2 border-emerald-600 pl-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-slate-900">Provider green energy disclosure</span>
                {campus.greenEnergyClaim.percent !== null && (
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    {campus.greenEnergyClaim.percent}%{' '}
                    {campus.greenEnergyClaim.type === 'hourly_cfe' ? '24/7 CFE' : 'annual match'}
                  </span>
                )}
              </div>
              <p className="mt-1 leading-relaxed text-slate-600">{campus.greenEnergyClaim.summary}</p>
              {campus.greenEnergyClaim.sourceUrl && (
                <a
                  href={campus.greenEnergyClaim.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
                >
                  Source report <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {countryMix.note && (
              <div className="border-l-2 border-amber-500 pl-3.5 text-[11px] leading-relaxed text-slate-600">
                <span className="font-medium text-slate-800">{campus.countryCode} grid note: </span>
                {countryMix.note}
              </div>
            )}

            {/* Monthly Day vs Night Carbon Intensity */}
            <section className="border-t border-slate-100 pt-5">
              <div className="flex items-baseline justify-between">
                <h3 className="font-semibold text-slate-900">Monthly carbon intensity</h3>
                <span className="text-[11px] text-slate-400">gCO₂eq/kWh</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5"><LineSwatch color="#d97706" /> Day (06–18)</span>
                <span className="flex items-center gap-1.5"><LineSwatch color="#3730a3" /> Night (18–06)</span>
                {countryMix.domesticCarbonIntensity && (
                  <span className="flex items-center gap-1.5"><LineSwatch color="#94a3b8" dashed /> LU domestic</span>
                )}
              </div>
              <div className="mt-2 h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyGridData} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                    <Line type="monotone" dataKey="dayIntensity" name="Day" stroke="#d97706" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="nightIntensity" name="Night" stroke="#3730a3" strokeWidth={2} dot={false} isAnimationActive={false} />
                    {countryMix.domesticCarbonIntensity && (
                      <Line type="monotone" dataKey="domesticIntensity" name="LU Domestic" stroke="#94a3b8" strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Average Day vs Night Country Fuel Mix */}
            <section className="border-t border-slate-100 pt-5">
              <div className="flex items-baseline justify-between">
                <h3 className="font-semibold text-slate-900">Country electricity generation mix</h3>
                <span className="text-[11px] text-slate-400">Share (%)</span>
              </div>
              <div className="mt-2 h-24 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dayNightMixData} layout="vertical" margin={{ top: 0, right: 6, left: 0, bottom: 0 }} barSize={18}>
                    <XAxis type="number" domain={[0, 100]} hide />
                    <YAxis type="category" dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} width={42} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                    {activeFuels.map((fuel) => (
                      <Bar key={fuel} dataKey={fuel} stackId="mix" fill={FUEL_COLORS[fuel]} isAnimationActive={false} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-slate-500">
                {activeFuels.map((fuel) => (
                  <span key={fuel} className="flex items-center gap-1.5 capitalize">
                    <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: FUEL_COLORS[fuel] }} />
                    {fuel}
                  </span>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: WEATHER & COOLING */}
        {tab === 'cooling' && (
          <div className="space-y-6">
            {/* Cooling architecture summary */}
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {COOLING_ARCHETYPE_LABELS[campus.coolingArchetype]}
                </span>
                <span className="text-[11px] text-slate-400">
                  {campus.coolingSource.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="mt-1 leading-relaxed text-slate-500">{campus.coolingNote}</p>
            </div>

            {coolingSummary && weather && (
              <>
                {/* Clean 2x2 typographic metric table with hairlines */}
                <div className="grid grid-cols-2 border-y border-slate-100 py-4 gap-y-4">
                  <div className="pr-4 border-r border-slate-100">
                    <div className="text-[11px] text-slate-500">Cooling electricity (12h)</div>
                    <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-950 tabular-nums">
                      {(coolingSummary.annualCoolingElectricityMwh / 1000).toFixed(1)}
                      <span className="ml-1 text-xs font-normal text-slate-400">GWh/yr</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      {coolingSummary.coolingShareOfFacilityPct.toFixed(1)}% of power · Peak {coolingSummary.peakCoolingMw.toFixed(1)} MW
                    </div>
                  </div>

                  <div className="pl-4">
                    <div className="text-[11px] text-slate-500">Weather-weighted PUE</div>
                    <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-950 tabular-nums">
                      {coolingSummary.avgPue.toFixed(3)}
                      <span className="ml-1.5 text-xs font-normal text-slate-400">
                        (peak {coolingSummary.peakPue.toFixed(2)})
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      Fixed UPS/PDU: {(coolingSummary.annualElecLossMwh / 1000).toFixed(1)} GWh/yr
                    </div>
                  </div>

                  <div className="pr-4 border-r border-slate-100 border-t border-slate-100 pt-3.5">
                    <div className="text-[11px] text-slate-500">Chiller vs fans &amp; pumps</div>
                    <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                      {(coolingSummary.annualChillerMwh / 1000).toFixed(1)} / {(coolingSummary.annualFanPumpMwh / 1000).toFixed(1)} GWh
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      Day {(coolingSummary.dayCoolingMwh / 1000).toFixed(1)} · Night {(coolingSummary.nightCoolingMwh / 1000).toFixed(1)} GWh
                    </div>
                  </div>

                  <div className="pl-4 border-t border-slate-100 pt-3.5">
                    <div className="text-[11px] text-slate-500">Evaporative water</div>
                    <div className="mt-0.5 text-base font-semibold text-sky-700 tabular-nums">
                      {coolingSummary.annualWaterMillionLitres > 0
                        ? `${coolingSummary.annualWaterMillionLitres.toFixed(1)} M L/yr`
                        : '0.0 M L/yr'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      {coolingSummary.evaporativeNeededHours.toLocaleString()} warm h/yr · {coolingSummary.avgWueLPerKwh.toFixed(2)} L/kWh
                    </div>
                  </div>
                </div>

                {/* Chart 1: Cooling Electricity Day vs Night (MWh or % of total MW toggle) */}
                <section>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">Cooling electricity by month</h3>
                      <div className="text-[11px] text-slate-400">
                        {coolingUnitMode === 'mwh' ? 'Monthly total (MWh) · Carnot COP' : 'Share of total facility MW (%) · Carnot COP'}
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
                      <button
                        type="button"
                        onClick={() => setCoolingUnitMode('mwh')}
                        className={`rounded-md px-2.5 py-1 transition ${
                          coolingUnitMode === 'mwh'
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        MWh
                      </button>
                      <button
                        type="button"
                        onClick={() => setCoolingUnitMode('pct')}
                        className={`rounded-md px-2.5 py-1 transition ${
                          coolingUnitMode === 'pct'
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        % of MW
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-4 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" /> Day (06–18)
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" /> Night (18–06)
                    </span>
                  </div>
                  <div className="mt-2 h-40 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyCoolingElecData} margin={{ top: 6, right: 6, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          unit={coolingUnitMode === 'pct' ? '%' : ''}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                        {coolingUnitMode === 'mwh' && (
                          <Bar dataKey="dayCoolingMwh" name="Day (06–18) MWh" stackId="cool" fill="#f59e0b" isAnimationActive={false} />
                        )}
                        {coolingUnitMode === 'mwh' && (
                          <Bar dataKey="nightCoolingMwh" name="Night (18–06) MWh" stackId="cool" fill="#4f46e5" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                        )}
                        {coolingUnitMode === 'pct' && (
                          <Bar dataKey="dayCoolingPct" name="Day (06–18) % of MW" fill="#f59e0b" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                        )}
                        {coolingUnitMode === 'pct' && (
                          <Bar dataKey="nightCoolingPct" name="Night (18–06) % of MW" fill="#4f46e5" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Chart 2: Temperature (5-Yr Solid Main Line vs Current 12m Dotted + Day/Night Toggle) */}
                <section className="border-t border-slate-100 pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">Temperature (°C)</h3>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        5y avg {weather.fiveYearBaseline.annualMeanTemp}°C · {weather.fiveYearBaseline.annualMeanRh}% RH
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
                      <button
                        type="button"
                        onClick={() => setTempViewMode('day_night')}
                        className={`rounded-md px-2.5 py-1 transition ${
                          tempViewMode === 'day_night'
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Day / Night
                      </button>
                      <button
                        type="button"
                        onClick={() => setTempViewMode('average')}
                        className={`rounded-md px-2.5 py-1 transition ${
                          tempViewMode === 'average'
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Average
                      </button>
                    </div>
                  </div>

                  {/* Crisp inline legend — never clips or wraps awkwardly */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    {tempViewMode === 'day_night' ? (
                      <>
                        <span className="flex items-center gap-1.5"><LineSwatch color="#dc2626" /> 5-yr Day</span>
                        <span className="flex items-center gap-1.5"><LineSwatch color="#f97316" dashed /> 12m Day</span>
                        <span className="flex items-center gap-1.5"><LineSwatch color="#1d4ed8" /> 5-yr Night</span>
                        <span className="flex items-center gap-1.5"><LineSwatch color="#60a5fa" dashed /> 12m Night</span>
                      </>
                    ) : (
                      <>
                        <span className="flex items-center gap-1.5"><LineSwatch color="#0f172a" /> 5-yr Average</span>
                        <span className="flex items-center gap-1.5"><LineSwatch color="#dc2626" dashed /> Last 12 months</span>
                      </>
                    )}
                  </div>

                  <div className="mt-2 h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={monthlyWeatherData} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} unit="°" axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                        {tempViewMode === 'day_night' && (
                          <Line type="monotone" dataKey="avg5YrDayTemp" name="5-Yr Day Avg (°C)" stroke="#dc2626" strokeWidth={2.4} dot={false} isAnimationActive={false} />
                        )}
                        {tempViewMode === 'day_night' && (
                          <Line type="monotone" dataKey="lastYrDayTemp" name="Last 12m Day (°C)" stroke="#f97316" strokeWidth={1.8} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                        )}
                        {tempViewMode === 'day_night' && (
                          <Line type="monotone" dataKey="avg5YrNightTemp" name="5-Yr Night Avg (°C)" stroke="#1d4ed8" strokeWidth={2.4} dot={false} isAnimationActive={false} />
                        )}
                        {tempViewMode === 'day_night' && (
                          <Line type="monotone" dataKey="lastYrNightTemp" name="Last 12m Night (°C)" stroke="#60a5fa" strokeWidth={1.8} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                        )}
                        {tempViewMode === 'average' && (
                          <Line type="monotone" dataKey="avg5YrTemp" name="5-Yr Avg (°C)" stroke="#0f172a" strokeWidth={2.4} dot={false} isAnimationActive={false} />
                        )}
                        {tempViewMode === 'average' && (
                          <Line type="monotone" dataKey="lastYrTemp" name="Last 12m (°C)" stroke="#dc2626" strokeWidth={2} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Chart 3: Monthly Rainfall */}
                <section className="border-t border-slate-100 pt-5">
                  <div className="flex items-baseline justify-between">
                    <h3 className="font-semibold text-slate-900">Monthly rainfall</h3>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      5y {Math.round(weather.fiveYearBaseline.annualPrecipMm)} mm · 12m {totalRainLastYearMm} mm
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-4 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5"><LineSwatch color="#0369a1" /> 5-yr Avg</span>
                    <span className="flex items-center gap-1.5"><LineSwatch color="#0ea5e9" dashed /> Last 12 months</span>
                  </div>
                  <div className="mt-2 h-36 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={monthlyWeatherData} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                        <Bar dataKey="lastYrPrecip" fill="#bae6fd" fillOpacity={0.35} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                        <Line type="monotone" dataKey="avg5YrPrecip" name="5-Yr Avg (mm)" stroke="#0369a1" strokeWidth={2.4} dot={false} isAnimationActive={false} />
                        <Line type="monotone" dataKey="lastYrPrecip" name="Last 12m (mm)" stroke="#0ea5e9" strokeWidth={1.8} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Chart 4: 3-Hour Dry Bulb, Wet Bulb & Humidity */}
                <section className="border-t border-slate-100 pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-slate-900">3-hour temperature &amp; humidity</h3>
                    <select
                      value={sampleMonthIdx}
                      onChange={(e) => setSampleMonthIdx(Number(e.target.value))}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700"
                    >
                      {MONTH_LABELS.map((m, idx) => (
                        <option key={m} value={idx}>
                          Mid-{m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mt-1.5 flex items-center gap-4 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5"><LineSwatch color="#ea580c" /> Dry bulb</span>
                    <span className="flex items-center gap-1.5"><LineSwatch color="#0284c7" /> Wet bulb</span>
                    <span className="flex items-center gap-1.5"><LineSwatch color="#94a3b8" dashed /> Humidity %</span>
                  </div>
                  <div className="mt-2 h-36 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={threeHourSampleData} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="time" tick={{ fontSize: 9, fill: '#64748b' }} interval={7} axisLine={false} tickLine={false} />
                        <YAxis yAxisId="t" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis yAxisId="rh" orientation="right" domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                        <Line yAxisId="t" type="monotone" dataKey="dryBulb" name="Dry Bulb (°C)" stroke="#ea580c" dot={false} strokeWidth={1.8} isAnimationActive={false} />
                        <Line yAxisId="t" type="monotone" dataKey="wetBulb" name="Wet Bulb (°C)" stroke="#0284c7" dot={false} strokeWidth={1.8} isAnimationActive={false} />
                        <Line yAxisId="rh" type="monotone" dataKey="rh" name="RH (%)" stroke="#94a3b8" dot={false} strokeDasharray="3 3" isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </>
            )}

            {/* Cooling Power Equations & Thermal Input Assumptions */}
            <section className="border-t border-slate-100 pt-5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-semibold text-slate-900">Power equation &amp; thermal assumptions</h3>
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  ASHRAE 90.4 · EU CoC
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Evaluated every 3 hours from outdoor dry-bulb <span className="whitespace-nowrap">(<MathFormula tex="T_{\text{db}}" />)</span> and relative humidity <span className="whitespace-nowrap">(<MathFormula tex="\mathrm{RH}" />)</span> via wet-bulb <span className="whitespace-nowrap">(<MathFormula tex="T_{\text{wb}}" />)</span>, then summed into 12-hour Day/Night totals.
              </p>

              {/* Master + Active Archetype KaTeX Formula Card */}
              <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/75 p-4 space-y-3.5">
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    1 · Ambient temperature &amp; humidity → cooling power
                  </div>
                  <MathFormula
                    display
                    className="text-[12.5px]"
                    tex={String.raw`\begin{aligned} T_{\text{wb}} &= f_{\text{Stull}}\!\left(T_{\text{db}},\; \mathrm{RH}\right) \\[4pt] P_{\text{cool}} &= P_{\text{IT}} \cdot \left(f_{\text{fan/pump}} + f_{\text{chiller}}\right) \\[4pt] \mathrm{PUE} &= 1 + f_{\text{elec}} + f_{\text{cool}} \end{aligned}`}
                  />
                  <div className="text-[10px] text-slate-500">
                    Fixed electrical distribution loss <MathFormula tex={`f_{\\text{elec}} = ${thermalSpec.fixedElecLossPct.toFixed(1)}\\%`} /> is separated from weather-driven cooling power.
                  </div>
                </div>

                <div className="border-t border-slate-200/70 pt-3 space-y-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    2 · Active equations · {thermalSpec.shortName}
                  </div>
                  {thermalSpec.equations.map((eq) => (
                    <div key={eq.label} className="space-y-0.5">
                      <div className="text-[11px] font-medium text-slate-600">{eq.label}</div>
                      <MathFormula display className="text-[12.5px]" tex={eq.tex} />
                      {eq.note && (
                        <div className="text-[10px] leading-snug text-slate-400">{eq.note}</div>
                      )}
                    </div>
                  ))}
                </div>

                {coolingSummary && (
                  <div className="border-t border-slate-200/70 pt-2.5 text-[11px] leading-relaxed text-slate-600 tabular-nums">
                    <span className="font-medium text-slate-900">This campus: </span>
                    <MathFormula tex={`P_{\\text{IT}} = ${siteItLoadMw.toFixed(1)}\\,\\text{MW}`} /> (75% of {campus.capacityMw} MW) · avg{' '}
                    <MathFormula tex={`f_{\\text{cool}} = ${(coolingSummary.avgCoolingFraction * 100).toFixed(1)}\\%`} /> →{' '}
                    <span className="font-medium text-slate-900">
                      {(siteItLoadMw * coolingSummary.avgCoolingFraction).toFixed(1)} MW avg
                    </span>{' '}
                    ({(coolingSummary.annualCoolingElectricityMwh / 1000).toFixed(1)} GWh/yr)
                  </div>
                )}
              </div>

              {/* Input Heat & Thermal Boundary Assumptions */}
              <div className="mt-4">
                <div className="text-[11px] font-semibold text-slate-900">
                  Input heat &amp; European thermal assumptions
                </div>
                <dl className="mt-2 divide-y divide-slate-100 text-[11px]">
                  <div className="grid grid-cols-[128px_1fr] gap-2 py-2 first:pt-0">
                    <dt className="text-slate-500">Server inlet (<MathFormula tex="T_{\text{inlet}}" />)</dt>
                    <dd className="font-medium text-slate-900">{thermalSpec.serverInletC}</dd>
                  </div>
                  <div className="grid grid-cols-[128px_1fr] gap-2 py-2">
                    <dt className="text-slate-500">Rack rise (<MathFormula tex="\Delta T_{\text{IT}}" />)</dt>
                    <dd className="text-slate-800">
                      <span className="font-medium text-slate-900">{thermalSpec.rackDeltaTC}</span>
                      <span className="text-slate-400"> → </span>
                      <span>{thermalSpec.hotAisleExhaustC}</span>
                    </dd>
                  </div>
                  <div className="grid grid-cols-[128px_1fr] gap-2 py-2">
                    <dt className="text-slate-500">Indoor heat (<MathFormula tex="\dot{Q}_{\text{heat}}" />)</dt>
                    <dd className="text-slate-800">
                      <span className="font-medium text-slate-900">
                        <MathFormula tex={`${CONDITIONED_HEAT_FACTOR}\\,P_{\\text{IT}}`} />
                      </span>{' '}
                      <span className="text-slate-500">(100% IT → heat + 3.5% indoor UPS/PDU)</span>
                    </dd>
                  </div>
                  <div className="grid grid-cols-[128px_1fr] gap-2 py-2">
                    <dt className="text-slate-500">Cooling loop temp</dt>
                    <dd className="text-slate-800">{thermalSpec.coolingLoopTempC}</dd>
                  </div>
                  <div className="grid grid-cols-[128px_1fr] gap-2 py-2">
                    <dt className="text-slate-500">Fixed losses (<MathFormula tex="f_{\text{elec}}" />)</dt>
                    <dd className="text-slate-800">
                      <span className="font-medium text-slate-900">{thermalSpec.fixedElecLossPct.toFixed(1)}% of IT</span>{' '}
                      <span className="text-slate-500">(UPS, transformer, PDU, lighting)</span>
                    </dd>
                  </div>
                  <div className="grid grid-cols-[128px_1fr] gap-2 py-2 last:pb-0">
                    <dt className="text-slate-500">Humidity role</dt>
                    <dd className="leading-relaxed text-slate-600">{thermalSpec.humidityRole}</dd>
                  </div>
                </dl>
                <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400">
                  Calibrated to ASHRAE TC 9.9 (18–27 °C recommended), EU Code of Conduct (24–27 °C cold aisle), Lei &amp; Masanet (2020/2022), and LBNL (2024).
                </p>
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: DROUGHT, WATER BANS & GRID LIMITS */}
        {tab === 'water' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 divide-x divide-slate-100">
              <div className="pr-4">
                <div className="text-[11px] text-slate-500">WRI water stress</div>
                <div className="mt-1 text-lg font-semibold text-slate-950">
                  {campus.waterStress.bwsLabel}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  Score {campus.waterStress.bwsScore !== null ? `${campus.waterStress.bwsScore}/5.0` : 'N/A'} · Basin {campus.waterStress.basinId ?? 'Coastal'}
                </div>
              </div>

              <div className="pl-4">
                <div className="text-[11px] text-slate-500">5-year drought exposure</div>
                {drought ? (
                  <>
                    <div className="mt-1 text-lg font-semibold capitalize text-slate-950 tabular-nums">
                      {drought.susceptibilityTier} · {drought.fiveYearAvgDroughtDays} d/yr
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      Warning &amp; Alert: {drought.fiveYearAvgWarningAlertDays} d/yr
                    </div>
                  </>
                ) : campus.customDrySpell ? (
                  <>
                    <div className="mt-1 text-lg font-semibold text-slate-950 tabular-nums">
                      {campus.customDrySpell.fiveYearAvgDryDaysPerYear} dry d/yr
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      Max spell {campus.customDrySpell.longestDrySpellDays} d (ERA5 est.)
                    </div>
                  </>
                ) : (
                  <div className="mt-1 text-slate-400">Unavailable</div>
                )}
              </div>
            </div>

            {drought && (
              <section className="border-t border-slate-100 pt-5">
                <div className="flex items-baseline justify-between">
                  <h3 className="font-semibold text-slate-900">Drought days per year</h3>
                  <span className="text-[11px] text-slate-400">Copernicus EDO CDI</span>
                </div>
                <div className="mt-1.5 flex items-center gap-4 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-yellow-300" /> Watch</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-orange-400" /> Warning</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-red-600" /> Alert</span>
                </div>
                <div className="mt-2 h-36 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={drought.years} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="2 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="year" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' }} />
                      <Bar dataKey="watchDays" name="Watch" stackId="d" fill="#fde047" isAnimationActive={false} />
                      <Bar dataKey="warningDays" name="Warning" stackId="d" fill="#fb923c" isAnimationActive={false} />
                      <Bar dataKey="alertDays" name="Alert" stackId="d" fill="#dc2626" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

            <section className="border-t border-slate-100 pt-5">
              <h3 className="font-semibold text-slate-900">Hosepipe bans &amp; water restrictions</h3>
              {waterRestrictions ? (
                <>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {waterRestrictions.regionName} · {waterRestrictions.authority}
                  </div>
                  {waterRestrictions.events.length === 0 ? (
                    <p className="mt-2.5 text-slate-500">
                      No statutory municipal hosepipe bans recorded over the past 5 years.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-slate-100">
                      {waterRestrictions.events.map((ev, idx) => (
                        <div key={idx} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-medium text-slate-900">
                              {ev.year} · {ev.authority}
                            </span>
                            <span className="text-[11px] capitalize text-amber-700">
                              {ev.level.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {ev.startDate} to {ev.endDate}
                          </div>
                          <p className="mt-1 leading-relaxed text-slate-600">{ev.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-2 text-slate-400">No regional restriction history linked.</p>
              )}
            </section>

            <section className="border-t border-slate-100 pt-5">
              <h3 className="font-semibold text-slate-900">Power grid constraints</h3>
              {gridConstraints.length === 0 ? (
                <p className="mt-1.5 text-slate-500">
                  No major transmission moratorium or severe bottleneck zone overlays this site.
                </p>
              ) : (
                <div className="mt-2.5 space-y-3">
                  {gridConstraints.map((g) => (
                    <div key={g.properties.id} className="border-l-2 border-slate-900 pl-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-900">{g.properties.name}</span>
                        <span className="text-[11px] capitalize text-slate-500">
                          {g.properties.severity.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {g.properties.tso} · Wait: {g.properties.typicalWaitYears}
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-600">{g.properties.headline}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {campus.sources.length > 0 && (
              <section className="border-t border-slate-100 pt-4">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Sources
                </div>
                <ul className="mt-1.5 space-y-1">
                  {campus.sources.map((src, i) => (
                    <li key={i} className="truncate">
                      <a
                        href={src}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 hover:underline"
                      >
                        {src} <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </aside>
  );
});
