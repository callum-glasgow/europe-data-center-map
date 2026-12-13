import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { CoolingArchetype, DataManifest, FuelCategory } from '../types/schema';
import { DEFAULT_CAMPUS_UTILIZATION, IPCC_LIFECYCLE_FACTORS } from '../lib/carbonModel';
import {
  CONDITIONED_HEAT_FACTOR,
  COOLING_THERMAL_SPECS,
  FIXED_ELEC_LOSS_FRACTION,
  SEAWATER_ELEC_LOSS_FRACTION,
} from '../lib/coolingModel';
import { MathFormula } from './MathFormula';

interface MethodologyDrawerProps {
  manifest: DataManifest;
  onClose: () => void;
}

type MethodTab = 'overview' | 'cooling' | 'carbon' | 'sources';

const ARCHETYPE_ORDER: CoolingArchetype[] = [
  'free_air_direct_evap',
  'closed_loop_liquid_chiller',
  'dry_air_cooled',
  'seawater_or_river_loop',
];

const FUEL_META: { key: FuelCategory; label: string; color: string }[] = [
  { key: 'coal', label: 'Coal & oil shale', color: '#334155' },
  { key: 'oil', label: 'Oil & diesel', color: '#78350f' },
  { key: 'gas', label: 'Natural gas', color: '#f97316' },
  { key: 'other', label: 'Other / mixed', color: '#94a3b8' },
  { key: 'biomass', label: 'Biomass & waste', color: '#16a34a' },
  { key: 'solar', label: 'Solar PV', color: '#eab308' },
  { key: 'geothermal', label: 'Geothermal', color: '#0d9488' },
  { key: 'hydro', label: 'Hydropower', color: '#2563eb' },
  { key: 'nuclear', label: 'Nuclear', color: '#7c3aed' },
  { key: 'wind', label: 'Wind (on/offshore)', color: '#0ea5e9' },
];

export function MethodologyDrawer({ manifest, onClose }: MethodologyDrawerProps) {
  const [tab, setTab] = useState<MethodTab>('overview');
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const snapshotDate = new Date(manifest.generatedAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 p-3 sm:p-4 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl">
        {/* Clean Editorial Header */}
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-950">
              Methodology &amp; Physics Models
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Snapshot {snapshotDate} · {manifest.campusCount} sites · {manifest.weatherCellCount} ERA5 weather cells · {manifest.countryCount} countries
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close methodology"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hairline Section Tabs */}
        <div className="flex border-y border-slate-100 px-6 text-xs font-medium">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'cooling', label: 'Cooling Physics' },
              { id: 'carbon', label: 'Carbon & Grid' },
              { id: 'sources', label: 'Data & Sources' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`mr-6 border-b-2 py-2.5 transition ${
                tab === t.id
                  ? 'border-slate-950 text-slate-950'
                  : 'border-transparent text-slate-400 hover:text-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Spacious Scrollable Body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto px-6 py-6 text-[13px] leading-relaxed text-slate-600">
          {/* TAB 1: OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-7">
              {/* Visual 4-Step Pipeline */}
              <section>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  How each site estimate is calculated
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                  {[
                    {
                      step: '01',
                      title: '3-hour weather',
                      body: 'Outdoor temperature, humidity & rainfall from ERA5-Land.',
                    },
                    {
                      step: '02',
                      title: 'Cooling physics',
                      body: 'Wet-bulb, free cooling & Carnot COP → 12h cooling MWh & PUE.',
                    },
                    {
                      step: '03',
                      title: '12-hour grid mix',
                      body: 'Day (06–18) & Night (18–06) national fuels × IPCC AR5 factors.',
                    },
                    {
                      step: '04',
                      title: 'Site footprint',
                      body: 'Annual CO₂eq, cooling power, water use & 5-yr drought risk.',
                    },
                  ].map((item, idx) => (
                    <div
                      key={item.step}
                      className="relative rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold text-slate-400">
                          {item.step}
                        </span>
                        {idx < 3 && (
                          <ArrowRight className="hidden h-3.5 w-3.5 text-slate-300 sm:block" />
                        )}
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-slate-900">
                        {item.title}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-500">
                        {item.body}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Key Reference Numbers */}
              <section className="grid grid-cols-2 divide-x divide-slate-100 border-y border-slate-100 py-4 sm:grid-cols-4">
                <div className="pr-3">
                  <div className="text-[11px] text-slate-400">Default IT load</div>
                  <div className="mt-0.5 text-lg font-semibold text-slate-950 tabular-nums">
                    {Math.round(DEFAULT_CAMPUS_UTILIZATION * 100)}%
                  </div>
                  <div className="text-[11px] text-slate-500">of campus MW</div>
                </div>
                <div className="px-3">
                  <div className="text-[11px] text-slate-400">Server inlet air</div>
                  <div className="mt-0.5 text-lg font-semibold text-slate-950 tabular-nums">
                    24–27 °C
                  </div>
                  <div className="text-[11px] text-slate-500">EU CoC / ASHRAE</div>
                </div>
                <div className="pr-3 pt-3 sm:px-3 sm:pt-0">
                  <div className="text-[11px] text-slate-400">Fixed elec loss</div>
                  <div className="mt-0.5 text-lg font-semibold text-slate-950 tabular-nums">
                    {(FIXED_ELEC_LOSS_FRACTION * 100).toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {(SEAWATER_ELEC_LOSS_FRACTION * 100).toFixed(1)}% seawater
                  </div>
                </div>
                <div className="pl-3 pt-3 sm:pt-0">
                  <div className="text-[11px] text-slate-400">Time resolution</div>
                  <div className="mt-0.5 text-lg font-semibold text-slate-950 tabular-nums">
                    3h → 12h
                  </div>
                  <div className="text-[11px] text-slate-500">730 windows / yr</div>
                </div>
              </section>

              {/* Three Core Modeling Principles */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">Core modeling principles</h3>
                <div className="mt-3 divide-y divide-slate-100">
                  <div className="py-3 first:pt-0">
                    <div className="text-xs font-semibold text-slate-900">
                      Physical local grids come first; green claims sit beside them
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Headline emissions reflect actual electricity generated in each country across Day and Night windows. Provider 100% annual PPA/REC matching and Google&apos;s hourly 24/7 CFE% appear alongside physical emissions rather than zeroing out local grids.
                    </p>
                  </div>
                  <div className="py-3">
                    <div className="text-xs font-semibold text-slate-900">
                      Cooling is solved every 3 hours to capture hot, humid afternoon peaks
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Chiller power rises nonlinearly during warm or humid afternoons. Evaluating physics at 3-hour ERA5 steps (2,920 steps/year) before summing into 12-hour Day/Night blocks preserves peak power spikes that daily averages would hide.
                    </p>
                  </div>
                  <div className="py-3 last:pb-0">
                    <div className="text-xs font-semibold text-slate-900">
                      Transparent location precision and MW confidence
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Self-built hyperscale campuses are tagged <span className="font-medium text-slate-800">exact</span> with disclosed MW where filings exist. Leased colocation Availability Zones are tagged <span className="font-medium text-slate-800">cluster</span> or <span className="font-medium text-slate-800">metro</span> with estimated MW, and Google&apos;s owned non-GCP sites in Dublin and Fredericia are labeled explicitly.
                    </p>
                  </div>
                </div>
              </section>

              {/* Quick Deep-Dive Jump Row */}
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-xs">
                <span className="text-slate-400">Dive into:</span>
                <button
                  type="button"
                  onClick={() => setTab('cooling')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-800 transition hover:bg-slate-50"
                >
                  Cooling equations <ArrowRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setTab('carbon')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-800 transition hover:bg-slate-50"
                >
                  Grid emission factors <ArrowRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setTab('sources')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-800 transition hover:bg-slate-50"
                >
                  Data sources <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: COOLING PHYSICS */}
          {tab === 'cooling' && (
            <div className="space-y-7">
              {/* Master Thermodynamic Equations */}
              <section>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold text-slate-950">
                    Thermodynamic power equations
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Lei &amp; Masanet · ASHRAE 90.4
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Total facility overhead separates fixed electrical losses (<MathFormula tex="f_{\text{elec}}" />) from weather-driven cooling electricity (<MathFormula tex="f_{\text{cool}}" />).
                </p>

                <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/75 p-4 space-y-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        1 · Humidity → wet-bulb
                      </div>
                      <div className="mt-1">
                        <MathFormula
                          display
                          className="text-[13px]"
                          tex={String.raw`T_{\text{wb}} = f_{\text{Stull}}\!\left(T_{\text{db}},\; \mathrm{RH}\right)`}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        2 · Cooling &amp; total power
                      </div>
                      <div className="mt-1">
                        <MathFormula
                          display
                          className="text-[13px]"
                          tex={String.raw`P_{\text{cool}} = P_{\text{IT}} \cdot f_{\text{cool}}, \quad \mathrm{PUE} = 1 + f_{\text{elec}} + f_{\text{cool}}`}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-slate-200/70 pt-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      3 · Mechanical chiller work (lift-dependent real Carnot COP)
                    </div>
                    <div className="mt-1.5">
                      <MathFormula
                        display
                        className="text-[13px]"
                        tex={String.raw`\begin{aligned} f_{\text{chiller}} &= \frac{\dot{Q}_{\text{heat}} \cdot \phi_{\text{mech}}}{P_{\text{IT}} \cdot \mathrm{COP}_{\text{real}}} = \frac{1.035\,\phi_{\text{mech}}}{\mathrm{COP}_{\text{real}}} \\[12pt] \mathrm{COP}_{\text{real}} &= \eta \cdot \frac{T_{\text{evap}} + 273.15}{\max\!\left(14,\; T_{\text{cond}} - T_{\text{evap}}\right)} \end{aligned}`}
                      />
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                      Air-cooled condensers reject heat at{' '}
                      <MathFormula tex="T_{\text{cond}} = T_{\text{db}} + 10\text{–}11\,\text{K}" /> (
                      <MathFormula tex="\eta = 0.39\text{–}0.40" />); water/evaporative condensers reject at{' '}
                      <MathFormula tex="T_{\text{cond}} = T_{\text{wb}} + 12\,\text{K}" /> (
                      <MathFormula tex="\eta = 0.46" />), linking outdoor humidity directly to chiller efficiency.
                    </p>
                  </div>

                  {/* Plain-English Symbol Key */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-200/70 pt-3 text-[11px] text-slate-600 sm:grid-cols-3">
                    <div><MathFormula tex="T_{\text{db}}" /> — Outdoor dry-bulb (°C)</div>
                    <div><MathFormula tex="T_{\text{wb}}" /> — Wet-bulb from T + RH (°C)</div>
                    <div><MathFormula tex="P_{\text{IT}}" /> — Active IT server load (MW)</div>
                    <div><MathFormula tex="\dot{Q}_{\text{heat}}" /> — <MathFormula tex={`${CONDITIONED_HEAT_FACTOR}\\,P_{\\text{IT}}`} /> indoor heat</div>
                    <div><MathFormula tex="f_{\text{elec}}" /> — 5.5% fixed UPS/PDU loss</div>
                    <div><MathFormula tex="f_{\text{cool}}" /> — Fans, pumps &amp; chillers</div>
                  </div>
                </div>
              </section>

              {/* European Thermal Assumptions Table */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">
                  Input heat &amp; European thermal assumptions
                </h3>
                <dl className="mt-2.5 divide-y divide-slate-100 text-xs">
                  <div className="grid grid-cols-[155px_1fr] gap-3 py-2.5 first:pt-0">
                    <dt className="font-medium text-slate-500">Server cold-aisle inlet</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold text-slate-950">24 – 27 °C</span> — ASHRAE TC 9.9 recommends 18–27 °C; the EU Code of Conduct advises operating at 24–27 °C to maximize European free-cooling hours.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[155px_1fr] gap-3 py-2.5">
                    <dt className="font-medium text-slate-500">Server rack <MathFormula tex="\Delta T_{\text{IT}}" /> &amp; exhaust</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold text-slate-950">+14 K → 38 – 41 °C hot aisle</span> — matches standard European hot/cold aisle containment (12–16 K rise across servers).
                    </dd>
                  </div>
                  <div className="grid grid-cols-[155px_1fr] gap-3 py-2.5">
                    <dt className="font-medium text-slate-500">Liquid-cooling supply</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold text-slate-950">32 °C supply / 42 °C return (ASHRAE W32)</span> for 80% direct-to-chip heat capture (conservative baseline; newer EU AI &amp; district-heat builds push toward W40–W45).
                    </dd>
                  </div>
                  <div className="grid grid-cols-[155px_1fr] gap-3 py-2.5">
                    <dt className="font-medium text-slate-500">Indoor waste heat</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold text-slate-950">
                        <MathFormula tex={`\\dot{Q}_{\\text{heat}} = ${CONDITIONED_HEAT_FACTOR}\\,P_{\\text{IT}}`} />
                      </span>{' '}
                      — 100% of server electricity converts to heat plus ~3.5% indoor PDU, UPS, and lighting waste heat.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[155px_1fr] gap-3 py-2.5 last:pb-0">
                    <dt className="font-medium text-slate-500">Evaporative water</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold text-slate-950">
                        <MathFormula tex="1.84\;\text{L}/\text{kWh}_{\text{th}}" />
                      </span>{' '}
                      — latent heat of vaporization (<MathFormula tex="h_{fg} = 2{,}440\;\text{kJ/kg}" />) with 5 cycles of concentration (25% blowdown allowance).
                    </dd>
                  </div>
                </dl>
              </section>

              {/* 4 Cooling Archetypes Comparison Table */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">
                  Comparison of the 4 cooling archetypes
                </h3>
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-100">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                        <th className="px-3.5 py-2.5">Archetype</th>
                        <th className="px-3 py-2.5">Free cooling</th>
                        <th className="px-3 py-2.5">Chiller / sink</th>
                        <th className="px-3 py-2.5">Evap water</th>
                        <th className="px-3 py-2.5 text-right">EU PUE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ARCHETYPE_ORDER.map((key) => {
                        const s = COOLING_THERMAL_SPECS[key];
                        return (
                          <tr key={key} className="align-top">
                            <td className="px-3.5 py-2.5 font-medium text-slate-950">
                              {s.shortName}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700">
                              {s.freeCoolingLimit}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {s.chillerTrigger}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {s.evapWaterSummary}
                            </td>
                            <td className="px-3 py-2.5 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                              {s.typicalEuPue}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: CARBON & GRID */}
          {tab === 'carbon' && (
            <div className="space-y-7">
              {/* 12-Hour Emissions Formula */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">
                  12-hour Day / Night physical emissions
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Each year is split into 730 local 12-hour windows — Day (06:00–18:00) and Night (18:00–06:00) — so solar daytime dips and overnight wind or gas profiles are preserved.
                </p>
                <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/75 p-4">
                  <MathFormula
                    display
                    className="text-[13px]"
                    tex={String.raw`E_{12\text{h}} = \frac{P_{\text{IT}} \cdot \mathrm{PUE}_{12\text{h}} \cdot 12\,\text{h} \cdot \mathrm{CI}_{12\text{h}}}{1000} \quad \left[\text{tCO}_2\text{eq}\right]`}
                  />
                  <p className="mt-2 text-[11px] text-slate-500">
                    <MathFormula tex="\mathrm{CI}_{12\text{h}}" /> is the generation-weighted lifecycle carbon intensity (gCO₂eq/kWh) of the host country&apos;s fuel mix during that exact 12-hour window.
                  </p>
                </div>
              </section>

              {/* Visual IPCC AR5 Emission Factors */}
              <section>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold text-slate-950">
                    IPCC AR5 lifecycle emission factors
                  </h3>
                  <span className="text-[11px] text-slate-400">gCO₂eq / kWh</span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                  {FUEL_META.map((fuel) => {
                    const val = IPCC_LIFECYCLE_FACTORS[fuel.key];
                    const widthPct = Math.max(2, (val / 1000) * 100);
                    return (
                      <div key={fuel.key} className="space-y-1">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="flex items-center gap-2 text-slate-700">
                            <span
                              className="h-2 w-2 rounded-xs shrink-0"
                              style={{ backgroundColor: fuel.color }}
                            />
                            {fuel.label}
                          </span>
                          <span className="font-semibold text-slate-950 tabular-nums">
                            {val.toLocaleString()}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${widthPct}%`, backgroundColor: fuel.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Country-Specific Grid Handling */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">
                  Country-specific grid adjustments
                </h3>
                <dl className="mt-2.5 divide-y divide-slate-100 text-xs">
                  <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5 first:pt-0">
                    <dt className="font-semibold text-slate-900">United Kingdom</dt>
                    <dd className="text-slate-600">
                      Uses the official keyless UK NESO Carbon Intensity API (Elexon BMRS fallback) to capture GB nuclear, offshore wind, solar, and biomass accurately.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5">
                    <dt className="font-semibold text-slate-900">Estonia (EE)</dt>
                    <dd className="text-slate-600">
                      Maps <span className="font-medium text-slate-800">Fossil oil shale</span> explicitly at 1,000 gCO₂eq/kWh instead of grouping it into low-weight &ldquo;other&rdquo;.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5">
                    <dt className="font-semibold text-slate-900">Luxembourg (LU)</dt>
                    <dd className="text-slate-600">
                      Defaults to an import-adjusted DE-LU blend (80% Germany + 20% LU domestic) to avoid Vianden pumped-storage distortion, with raw domestic plotted beside it.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5 last:pb-0">
                    <dt className="font-semibold text-slate-900">Iceland (IS)</dt>
                    <dd className="text-slate-600">
                      Uses Orkustofnun baseload statistics (~71% hydro / ~29% geothermal ≈ 28.1 gCO₂eq/kWh lifecycle) since Iceland operates outside ENTSO-E.
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          )}

          {/* TAB 4: DATA & SOURCES */}
          {tab === 'sources' && (
            <div className="space-y-7">
              {/* Confidence & Precision Key */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">
                  Site confidence &amp; precision labels
                </h3>
                <dl className="mt-2.5 divide-y divide-slate-100 text-xs">
                  <div className="grid grid-cols-[140px_1fr] gap-3 py-2.5 first:pt-0">
                    <dt className="font-semibold text-slate-900">Exact / Cluster / Metro</dt>
                    <dd className="text-slate-600">
                      <span className="font-medium text-slate-800">Exact</span> marks verified self-built parcels; <span className="font-medium text-slate-800">cluster</span> marks a known industrial park or AZ cluster; <span className="font-medium text-slate-800">metro</span> marks leased colocation regions without disclosed street addresses.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[140px_1fr] gap-3 py-2.5">
                    <dt className="font-semibold text-slate-900">Disclosed / Estimated</dt>
                    <dd className="text-slate-600">
                      <span className="font-medium text-slate-800">Disclosed</span> MW comes from operator filings, grid permits, or planning documents; <span className="font-medium text-slate-800">estimated</span> MW reflects typical European hyperscale AZ sizing.
                    </dd>
                  </div>
                  <div className="grid grid-cols-[140px_1fr] gap-3 py-2.5 last:pb-0">
                    <dt className="font-semibold text-slate-900">Drought &amp; water layers</dt>
                    <dd className="text-slate-600">
                      5-year drought exposure sums Copernicus EDO CDI v4.1 Watch, Warning, and Alert dekads; basin water stress uses WRI Aqueduct 4.0 HydroBASINS Level 6 scores (0–5) paired with curated 5-year statutory hosepipe bans.
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Academic & Open Data References */}
              <section>
                <h3 className="text-sm font-semibold text-slate-950">
                  Open data &amp; academic references
                </h3>
                <div className="mt-3 overflow-hidden rounded-xl border border-slate-100">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                        <th className="px-3.5 py-2.5 w-36">Layer</th>
                        <th className="px-3.5 py-2.5">Source &amp; attribution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-600">
                      <tr>
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">Cooling physics</td>
                        <td className="px-3.5 py-2.5">
                          Lei &amp; Masanet (<em>Energy</em> 2020; <em>Resour. Conserv. Recycl.</em> 2022); Shehabi et al. (LBNL 2024); ASHRAE TC 9.9 (5th Ed.) &amp; Standard 90.4; EU Code of Conduct; Stull (2011).
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">Weather &amp; rain</td>
                        <td className="px-3.5 py-2.5">
                          Open-Meteo Historical Weather API (ECMWF ERA5-Land, CC BY 4.0, non-commercial use).
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">Electricity mix</td>
                        <td className="px-3.5 py-2.5">
                          UK NESO Carbon Intensity API, Fraunhofer ISE Energy-Charts (CC BY 4.0), Elexon BMRS, Orkustofnun (Iceland), IPCC AR5 Annex III.
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">Drought &amp; water</td>
                        <td className="px-3.5 py-2.5">
                          Copernicus / JRC European Drought Observatory (EDO CDI v4.1) &amp; WRI Aqueduct 4.0 (CC BY 4.0).
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">Map &amp; borders</td>
                        <td className="px-3.5 py-2.5">
                          OpenStreetMap contributors, OpenFreeMap (Positron vector style), Natural Earth 50m Admin 0 Countries (public domain).
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
