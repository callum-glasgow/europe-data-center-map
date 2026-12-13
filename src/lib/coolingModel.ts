import type { CellWeather, CoolingArchetype, TimelineCellSeries } from '../types/schema';
import { DEFAULT_CAMPUS_UTILIZATION } from './carbonModel';

export type ThermalBand = 0 | 1 | 2;

/**
 * ASHRAE 90.4 Electrical Loss Component (ELC): fixed UPS, MV transformer, PDU, and lighting overhead.
 * Calibrated for hyperscale eco-mode VFI UPS (~97.2%), transformer (99%), PDU (98.8%) + 0.6% lighting/BMS.
 */
export const FIXED_ELEC_LOSS_FRACTION = 0.055;
/** Seawater/flagship hyperscale campuses (e.g. Google 48V rack-battery) sit slightly lower (~0.046). */
export const SEAWATER_ELEC_LOSS_FRACTION = 0.046;
/** Conditioned indoor heat load factor (IT load + indoor PDU/UPS/lighting waste heat). */
export const CONDITIONED_HEAT_FACTOR = 1.035;
/** Latent heat of vaporization of water (~2,440 kJ/kg => 3600/2440 = 1.475 L/kWh_th) * CoC(5)/(5-1) = 1.25. */
const EVAP_WATER_FACTOR_L_PER_KWH = (3600 / 2440) * 1.25;

export interface CoolingStepEstimate {
  band: ThermalBand;
  /** Total PUE = 1 + elecLossFraction + coolingFraction */
  pue: number;
  /** Fixed electrical distribution / UPS / lighting fraction of IT load (ASHRAE 90.4 ELC) */
  elecLossFraction: number;
  /** Total weather-driven cooling electricity as fraction of IT load (ASHRAE 90.4 MLC) */
  coolingFraction: number;
  /** Chiller compressor electricity fraction of IT load */
  chillerFraction: number;
  /** Fans, pumps, and evaporative auxiliaries fraction of IT load */
  fanPumpFraction: number;
  /** Cooling share of total facility electricity (coolingFraction / pue * 100) */
  coolingShareOfFacilityPct: number;
  /** Whether direct evaporative cooling pads or cooling tower evaporation is active */
  evapActive: boolean;
  /** Water consumption intensity in L per kWh of IT load */
  wueLPerKwh: number;
}

export const COOLING_ARCHETYPE_LABELS: Record<CoolingArchetype, string> = {
  free_air_direct_evap: 'Free outside air + direct evaporative',
  closed_loop_liquid_chiller: 'Closed loop direct-to-chip liquid (zero evap)',
  dry_air_cooled: 'Dry air-side economizer + chiller (zero evap)',
  seawater_or_river_loop: 'Seawater or river heat-exchanger loop',
};

export interface CoolingThermalSpec {
  shortName: string;
  serverInletC: string;
  rackDeltaTC: string;
  hotAisleExhaustC: string;
  coolingLoopTempC: string;
  freeCoolingLimit: string;
  chillerTrigger: string;
  evapWaterSummary: string;
  typicalEuPue: string;
  humidityRole: string;
  fixedElecLossPct: number;
  /** Authentic LaTeX equations rendered via KaTeX */
  equations: { label: string; tex: string; note?: string }[];
}

/**
 * Single source of truth for thermal boundary assumptions and active LaTeX equations displayed
 * in the Weather & Cooling tab and Methodology drawer (verified against ASHRAE TC 9.9,
 * ASHRAE Standard 90.4, and the EU Code of Conduct for Data Centre Energy Efficiency).
 */
export const COOLING_THERMAL_SPECS: Record<CoolingArchetype, CoolingThermalSpec> = {
  free_air_direct_evap: {
    shortName: 'Free air + direct evap',
    serverInletC: '24–27 °C (slides >30 °C outdoor)',
    rackDeltaTC: '14 K (EU containment: 12–16 K)',
    hotAisleExhaustC: '38–41 °C',
    coolingLoopTempC: 'Direct evap pad (ε = 85%) · 16 °C CHWS trim',
    freeCoolingLimit: '≤ 24 °C dry-bulb',
    chillerTrigger: 'Post-evap > 27 °C or wet-bulb > 20 °C',
    evapWaterSummary: '1.84 L/kWh thermal (CoC = 5)',
    typicalEuPue: '1.09 – 1.18',
    humidityRole:
      'Direct: higher relative humidity raises wet-bulb temperature, reducing evaporative cooling and triggering water-cooled trim chillers above 20 °C wet-bulb.',
    fixedElecLossPct: 5.5,
    equations: [
      {
        label: 'Evaporative pad outlet temperature',
        tex: String.raw`T_{\text{evap}} = T_{\text{db}} - 0.85 \max\!\left(0,\; T_{\text{db}} - T_{\text{wb}}\right)`,
        note: 'Active whenever outdoor air exceeds sliding setpoint 24 → 27 °C',
      },
      {
        label: 'VFD air-handler fans & evaporative auxiliaries',
        tex: String.raw`f_{\text{fan}} = 0.038\,r_{\text{flow}}^{2.5} + f_{\text{evap,aux}}`,
        note: 'Pad pump adds 0.8–1.3% of IT load when direct evaporation runs',
      },
      {
        label: 'Wet-bulb trim chiller & Carnot COP',
        tex: String.raw`\begin{aligned} f_{\text{chiller}} &= \frac{1.035\,\phi_{\text{trim}}}{\mathrm{COP}_{w}} \\[10pt] \mathrm{COP}_{w} &= 0.46 \cdot \frac{286.15}{\max\!\left(14,\; T_{\text{wb}} - 1\right)} \end{aligned}`,
        note: 'Triggers if post-evap air > 27 °C or wet-bulb > 20 °C (16 °C CHWS)',
      },
    ],
  },
  closed_loop_liquid_chiller: {
    shortName: 'Closed-loop D2C liquid',
    serverInletC: '24–27 °C air (20%) · 32 °C liquid (80%)',
    rackDeltaTC: '10 K liquid · 14 K air',
    hotAisleExhaustC: '42 °C liquid return · ~38 °C air',
    coolingLoopTempC: '32 °C → 42 °C ASHRAE W32 (next-gen EU AI: W40–W45)',
    freeCoolingLimit: '≤ 27 °C dry-bulb (5 K approach)',
    chillerTrigger: 'Liquid trim > 27 °C · Air trim > 11 °C',
    evapWaterSummary: 'Zero (closed loop)',
    typicalEuPue: '1.10 – 1.19',
    humidityRole:
      'Minimal: heat rejects across dry coolers and air-cooled condensers, so outdoor dry-bulb temperature dominates cooling power.',
    fixedElecLossPct: 5.5,
    equations: [
      {
        label: '80% W32 liquid & 20% room-air chiller shares',
        tex: String.raw`\begin{aligned} \phi_{\text{liq}} &= \operatorname{clamp}\!\left(\frac{T_{\text{db}} + 5 - 32}{10},\; 0,\; 1\right) \\[10pt] \phi_{\text{air}} &= \operatorname{clamp}\!\left(\frac{T_{\text{db}} + 5 - 16}{8},\; 0,\; 1\right) \end{aligned}`,
        note: 'Zero liquid refrigeration up to 27 °C outdoor dry-bulb (5 K dry-cooler approach)',
      },
      {
        label: 'Hybrid air-cooled Carnot trim chiller',
        tex: String.raw`f_{\text{chiller}} = 1.035\left(\frac{0.8\,\phi_{\text{liq}}}{\mathrm{COP}_{32}} + \frac{0.2\,\phi_{\text{air}}}{\mathrm{COP}_{16}}\right)`,
      },
      {
        label: 'Lift-dependent air-cooled chiller COP',
        tex: String.raw`\mathrm{COP}_{\text{air}} = \eta \cdot \frac{T_{\text{evap}} + 273.15}{\max\!\left(14,\; T_{\text{db}} + \Delta T_{\text{cond}} - T_{\text{evap}}\right)}`,
        note: 'Warm-water trim uses η = 0.40, 32 °C supply; room air uses η = 0.39, 16 °C supply',
      },
    ],
  },
  dry_air_cooled: {
    shortName: 'Dry economizer + chiller',
    serverInletC: '24–26 °C cold aisle',
    rackDeltaTC: '14 K (EU containment: 12–16 K)',
    hotAisleExhaustC: '38–40 °C',
    coolingLoopTempC: '15 °C CHWS air-cooled chiller',
    freeCoolingLimit: '≤ 18 °C dry-bulb',
    chillerTrigger: 'Partial 18–26 °C · Full ≥ 26 °C',
    evapWaterSummary: 'Zero (dry heat rejection)',
    typicalEuPue: '1.11 – 1.32',
    humidityRole:
      'Minimal: sensible dry-bulb temperature controls economizer bypass and air-cooled condenser lift (COP ≈ 5.6 at 15 °C → 2.8 at 40 °C).',
    fixedElecLossPct: 5.5,
    equations: [
      {
        label: 'Mechanical chiller load fraction',
        tex: String.raw`\phi_{\text{mech}} = \operatorname{clamp}\!\left(\frac{T_{\text{db}} - 18}{26 - 18},\; 0,\; 1\right)`,
        note: 'Full dry free cooling ≤ 18 °C; full mechanical cooling ≥ 26 °C',
      },
      {
        label: 'AHU fans & chilled-water loop pumps',
        tex: String.raw`f_{\text{fan/pump}} = 0.042\,r_{\text{flow}}^{2.5} + 0.018\,\phi_{\text{mech}}`,
      },
      {
        label: 'Air-cooled chiller & Carnot COP (15 °C CHWS)',
        tex: String.raw`\begin{aligned} f_{\text{chiller}} &= \frac{1.035\,\phi_{\text{mech}}}{\mathrm{COP}_{\text{air}}} \\[10pt] \mathrm{COP}_{\text{air}} &= 0.39 \cdot \frac{285.15}{\max\!\left(14,\; T_{\text{db}} - 1\right)} \end{aligned}`,
      },
    ],
  },
  seawater_or_river_loop: {
    shortName: 'Seawater / river loop',
    serverInletC: '24–27 °C cold aisle',
    rackDeltaTC: '14 K (EU containment: 12–16 K)',
    hotAisleExhaustC: '38–41 °C',
    coolingLoopTempC: '2.0–19.5 °C damped marine/river heat exchanger',
    freeCoolingLimit: 'Year-round (chiller-less)',
    chillerTrigger: 'None (variable-flow intake pumps)',
    evapWaterSummary: 'Zero evaporative loss',
    typicalEuPue: '1.08 – 1.11',
    humidityRole:
      'None: deep seawater or river water thermal inertia damps air temperature swings and eliminates evaporative towers.',
    fixedElecLossPct: 4.6,
    equations: [
      {
        label: 'Thermally damped water sink temperature',
        tex: String.raw`T_{\text{sink}} = \operatorname{clamp}\!\left(0.35\,T_{\text{db}} + 4.5,\; 2.0,\; 19.5\right)\;^\circ\mathrm{C}`,
      },
      {
        label: 'Variable-flow intake pump ratio',
        tex: String.raw`r_{\text{flow}} = \operatorname{clamp}\!\left(\frac{12.0}{\max\!\left(6.5,\; 26.0 - T_{\text{sink}}\right)},\; 0.80,\; 1.45\right)`,
      },
      {
        label: 'Total chiller-less cooling power',
        tex: String.raw`f_{\text{cool}} = 0.023\,r_{\text{flow}}^{2.2} + 0.024 \qquad \left(f_{\text{chiller}} = 0\right)`,
      },
    ],
  },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Lift-dependent real Carnot COP for an air-cooled mechanical chiller.
 * T_chws = chilled-water supply temp (°C), e.g., 15°C for room air, 32°C for ASHRAE W32 liquid trim.
 */
export function airCooledChillerCop(dryBulbC: number, chilledWaterSupplyC = 15): number {
  const tEvap = chilledWaterSupplyC - 3;
  const isWarmWater = chilledWaterSupplyC >= 28;
  const tCond = dryBulbC + (isWarmWater ? 10 : 11);
  const eta = isWarmWater ? 0.4 : 0.39;
  const lift = Math.max(14, tCond - tEvap);
  const cop = eta * ((tEvap + 273.15) / lift);
  return clamp(cop, 1.8, 8.0);
}

/**
 * Lift-dependent real Carnot COP for a water-cooled / evaporative-condenser trim chiller.
 */
export function waterCooledChillerCop(wetBulbC: number, chilledWaterSupplyC = 16): number {
  const tEvap = chilledWaterSupplyC - 3;
  // Tower approach (3.5K) + tower range (5.5K) + condenser approach (3.0K) = 12K
  const tCond = wetBulbC + 12;
  const lift = Math.max(14, tCond - tEvap);
  const cop = 0.46 * ((tEvap + 273.15) / lift);
  return clamp(cop, 2.5, 9.0);
}

/**
 * Classify outdoor (dryBulbC, wetBulbC) into thermal operating band 0, 1, or 2:
 * - Band 0: Free outside air sufficient (dryBulb <= 24°C and wetBulb <= 18°C)
 * - Band 1: Evaporative / warm peak (dryBulb > 24°C or wetBulb > 18°C, up to 32°C DB / 22°C WB)
 * - Band 2: Extreme heat or humid peak (wetBulb > 22°C or dryBulb > 32°C)
 */
export function classifyThermalBand(dryBulbC: number, wetBulbC: number): ThermalBand {
  if (wetBulbC > 22 || dryBulbC > 32) {
    return 2;
  }
  if (dryBulbC > 24 || wetBulbC > 18) {
    return 1;
  }
  return 0;
}

/**
 * Physics-based thermodynamic cooling electricity & PUE model grounded in
 * Lei & Masanet (2020/2022), ASHRAE TC 9.9 (5th Ed.), ASHRAE 90.4, and LBNL (2024).
 */
export function evaluateCoolingStep(
  archetype: CoolingArchetype,
  dryBulbC: number,
  wetBulbC: number
): CoolingStepEstimate {
  const band = classifyThermalBand(dryBulbC, wetBulbC);
  const qHeat = CONDITIONED_HEAT_FACTOR;

  if (archetype === 'seawater_or_river_loop') {
    const fElec = SEAWATER_ELEC_LOSS_FRACTION;
    // Damped marine/river sink temperature (high thermal inertia vs diurnal air spikes)
    const tSink = clamp(0.35 * dryBulbC + 4.5, 2.0, 19.5);
    const pumpFlow = clamp(12.0 / Math.max(6.5, 26.0 - tSink), 0.8, 1.45);
    const fIntakePump = 0.023 * Math.pow(pumpFlow, 2.2);
    const fInternalLoop = 0.024;
    const fCool = fIntakePump + fInternalLoop;
    const pue = 1 + fElec + fCool;
    return {
      band,
      pue,
      elecLossFraction: fElec,
      coolingFraction: fCool,
      chillerFraction: 0,
      fanPumpFraction: fCool,
      coolingShareOfFacilityPct: (fCool / pue) * 100,
      evapActive: false,
      wueLPerKwh: 0.0,
    };
  }

  const fElec = FIXED_ELEC_LOSS_FRACTION;

  if (archetype === 'free_air_direct_evap') {
    // Supply setpoint slides 24->27°C in heatwaves per ASHRAE A2 recommended band
    const tSet = 24 + 3 * clamp((dryBulbC - 30) / 10, 0, 1);
    const tSupplyMax = 27;
    const deltaTIt = 14;

    // VFD AHU fan affinity law (practical exponent 2.5)
    const flowRatio = 1 + 0.18 * clamp((dryBulbC - 18) / 16, 0, 1);
    const fFan = 0.038 * Math.pow(flowRatio, 2.5);

    // Direct evaporative cooling stage (saturation effectiveness = 0.85)
    const tEvapOut = dryBulbC - 0.85 * Math.max(0, dryBulbC - wetBulbC);
    let deltaTEvap = 0;
    let fEvapAux = 0;
    let wueDec = 0;

    if (dryBulbC > tSet) {
      deltaTEvap = Math.min(dryBulbC - tSet, Math.max(0, dryBulbC - tEvapOut));
      fEvapAux = 0.008 + 0.005 * clamp(deltaTEvap / deltaTIt, 0, 1);
      wueDec = EVAP_WATER_FACTOR_L_PER_KWH * qHeat * (deltaTEvap / deltaTIt);
    }

    // Trim mechanical chiller activates when post-evap temp exceeds 27°C or high humidity (T_wb > 20°C)
    const postEvapTemp = dryBulbC - deltaTEvap;
    const fracSensible = clamp((postEvapTemp - tSupplyMax) / deltaTIt, 0, 1);
    const fracHumid = 0.7 * clamp((wetBulbC - 20.0) / 5.5, 0, 1);
    const fracTrim = Math.max(fracSensible, fracHumid);

    let fChiller = 0;
    let fPumpCt = 0;
    let wueCt = 0;
    if (fracTrim > 0) {
      const copW = waterCooledChillerCop(wetBulbC, 16);
      fChiller = (qHeat * fracTrim) / copW;
      fPumpCt = 0.028 * fracTrim;
      // 78% latent heat rejection share in wet cooling tower
      wueCt = (qHeat * fracTrim + fChiller) * EVAP_WATER_FACTOR_L_PER_KWH * 0.78;
    }

    const fFanPump = fFan + fEvapAux + fPumpCt;
    const fCool = fFanPump + fChiller;
    const pue = 1 + fElec + fCool;
    const totalWue = wueDec + wueCt;

    return {
      band,
      pue,
      elecLossFraction: fElec,
      coolingFraction: fCool,
      chillerFraction: fChiller,
      fanPumpFraction: fFanPump,
      coolingShareOfFacilityPct: (fCool / pue) * 100,
      evapActive: deltaTEvap > 0 || fracTrim > 0,
      wueLPerKwh: totalWue,
    };
  }

  if (archetype === 'closed_loop_liquid_chiller') {
    // 80/20 Hybrid Direct-to-Chip Warm-Water (ASHRAE W32: 32°C supply, 42°C return, 5K dry-cooler approach)
    // Full dry free cooling up to 27°C ambient; partial pre-cooling 27..37°C; zero evaporative water.
    const alphaLiq = 0.8;
    const alphaAir = 0.2;

    const fracTrimLiq = clamp((dryBulbC + 5 - 32) / 10, 0, 1);
    const copLiq = airCooledChillerCop(dryBulbC, 32);
    const fChillerLiq = fracTrimLiq > 0 ? (qHeat * alphaLiq * fracTrimLiq) / copLiq : 0;
    const rDc = 0.58 + 0.42 * clamp((dryBulbC - 8) / 24, 0, 1);
    const fAuxLiq = alphaLiq * (0.022 + 0.032 * Math.pow(rDc, 2.5));

    // Residual 20% room air loop (16°C CHWS, 24°C CHWR, 5K approach)
    const fracMechAir = clamp((dryBulbC + 5 - 16) / 8, 0, 1);
    const copAir = airCooledChillerCop(dryBulbC, 16);
    const fChillerAir = fracMechAir > 0 ? (qHeat * alphaAir * fracMechAir) / copAir : 0;
    const fAuxAir = alphaAir * (0.038 + 0.02 * fracMechAir);

    const fChiller = fChillerLiq + fChillerAir;
    const fFanPump = fAuxLiq + fAuxAir;
    const fCool = fChiller + fFanPump;
    const pue = 1 + fElec + fCool;

    return {
      band,
      pue,
      elecLossFraction: fElec,
      coolingFraction: fCool,
      chillerFraction: fChiller,
      fanPumpFraction: fFanPump,
      coolingShareOfFacilityPct: (fCool / pue) * 100,
      evapActive: false,
      wueLPerKwh: 0.0,
    };
  }

  // dry_air_cooled: Air-side economizer + air-cooled chiller (15°C CHWS, zero evap water)
  // Full dry free cooling below 18°C; partial mechanical trim 18..26°C; full chiller >=26°C
  const fracMech = clamp((dryBulbC - 18) / (26 - 18), 0, 1);
  const flowRatio = 1 + 0.2 * clamp((dryBulbC - 14) / 18, 0, 1);
  const fFanPump = 0.042 * Math.pow(flowRatio, 2.5) + 0.018 * fracMech;
  const fChiller = fracMech > 0 ? (qHeat * fracMech) / airCooledChillerCop(dryBulbC, 15) : 0;
  const fCool = fFanPump + fChiller;
  const pue = 1 + fElec + fCool;

  return {
    band,
    pue,
    elecLossFraction: fElec,
    coolingFraction: fCool,
    chillerFraction: fChiller,
    fanPumpFraction: fFanPump,
    coolingShareOfFacilityPct: (fCool / pue) * 100,
    evapActive: false,
    wueLPerKwh: 0.0,
  };
}

/**
 * Stull (2011) empirical wet-bulb approximation (MAE < 0.3°C for -20..50°C, 5..99% RH).
 */
export function approximateWetBulbC(tempC: number, rhPercent: number): number {
  const rh = Math.max(5, Math.min(100, rhPercent));
  const t = tempC;
  return (
    t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(t + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  );
}

export interface AnnualCoolingSummary {
  avgPue: number;
  peakPue: number;
  avgCoolingFraction: number;
  coolingShareOfFacilityPct: number;
  freeAirHours: number;
  evaporativeNeededHours: number;
  extremeHeatHours: number;
  evaporativeActiveHours: number;
  /** Pure weather-driven cooling electricity (MWh/yr, excluding fixed UPS/PDU losses) */
  annualCoolingElectricityMwh: number;
  /** Chiller compressor share of cooling electricity (MWh/yr) */
  annualChillerMwh: number;
  /** Fans, pumps, and evap auxiliaries share of cooling electricity (MWh/yr) */
  annualFanPumpMwh: number;
  /** Fixed UPS/PDU/transformer/lighting losses (MWh/yr) */
  annualElecLossMwh: number;
  /** Total non-IT facility overhead = cooling + electrical losses (MWh/yr) */
  annualCoolingOverheadMwh: number;
  /** Day (06:00-18:00) cooling electricity (MWh/yr) */
  dayCoolingMwh: number;
  /** Night (18:00-06:00) cooling electricity (MWh/yr) */
  nightCoolingMwh: number;
  /** Peak instantaneous cooling power draw (MW) */
  peakCoolingMw: number;
  annualWaterMillionLitres: number;
  avgWueLPerKwh: number;
  /** PUE averaged into 730 12-hour Day/Night periods matching grid-mix-12h.json */
  pue12h: number[];
  /** Cooling electricity (MWh) per 12-hour Day/Night period (length 730) */
  coolingMwh12h: number[];
  /** Average cooling power draw (MW) per 12-hour Day/Night period (length 730) */
  coolingMw12h: number[];
}

/**
 * Evaluate cooling electricity & PUE over a full year of 3h or 6h cell weather,
 * aggregating accurately into 730 12-hour Day (06-18) / Night (18-06) windows.
 */
export function calculateAnnualCoolingFromWeather(
  archetype: CoolingArchetype,
  weather: CellWeather,
  capacityMw: number,
  options?: { overrideWorkloadMw?: number; utilization?: number }
): AnnualCoolingSummary {
  const itLoadMw =
    options?.overrideWorkloadMw !== undefined
      ? options.overrideWorkloadMw
      : capacityMw * (options?.utilization ?? DEFAULT_CAMPUS_UTILIZATION);

  const stepHours = weather.stepHours;
  const n = weather.temp10.length;
  const stepsPer12h = Math.max(1, Math.round(12 / stepHours));
  const numPeriods12h = Math.ceil(n / stepsPer12h);

  const pue12h = new Array<number>(numPeriods12h).fill(1.1);
  const pue12hSums = new Array<number>(numPeriods12h).fill(0);
  const pue12hCounts = new Array<number>(numPeriods12h).fill(0);
  const coolingMwh12h = new Array<number>(numPeriods12h).fill(0);
  const coolingMw12h = new Array<number>(numPeriods12h).fill(0);

  let pueSum = 0;
  let peakPue = 0;
  let coolingFracSum = 0;
  let peakCoolingMw = 0;
  let freeAirHours = 0;
  let evaporativeNeededHours = 0;
  let extremeHeatHours = 0;
  let evaporativeActiveHours = 0;
  let totalCoolingMwh = 0;
  let totalChillerMwh = 0;
  let totalFanPumpMwh = 0;
  let totalElecLossMwh = 0;
  let dayCoolingMwh = 0;
  let nightCoolingMwh = 0;
  let totalWaterLitres = 0;
  let wueSum = 0;

  for (let i = 0; i < n; i++) {
    const dryBulbC = weather.temp10[i] / 10;
    const wetBulbC = weather.wetBulb10[i] / 10;
    const res = evaluateCoolingStep(archetype, dryBulbC, wetBulbC);

    pueSum += res.pue;
    coolingFracSum += res.coolingFraction;
    wueSum += res.wueLPerKwh;
    if (res.pue > peakPue) peakPue = res.pue;

    const stepCoolingMw = itLoadMw * res.coolingFraction;
    if (stepCoolingMw > peakCoolingMw) peakCoolingMw = stepCoolingMw;

    if (res.band === 0) {
      freeAirHours += stepHours;
    } else if (res.band === 1) {
      evaporativeNeededHours += stepHours;
    } else {
      evaporativeNeededHours += stepHours;
      extremeHeatHours += stepHours;
    }

    if (res.evapActive) {
      evaporativeActiveHours += stepHours;
    }

    const stepItMwh = itLoadMw * stepHours;
    const stepCoolingMwh = stepItMwh * res.coolingFraction;
    const stepChillerMwh = stepItMwh * res.chillerFraction;
    const stepFanPumpMwh = stepItMwh * res.fanPumpFraction;
    const stepElecLossMwh = stepItMwh * res.elecLossFraction;

    totalCoolingMwh += stepCoolingMwh;
    totalChillerMwh += stepChillerMwh;
    totalFanPumpMwh += stepFanPumpMwh;
    totalElecLossMwh += stepElecLossMwh;
    totalWaterLitres += stepItMwh * 1000 * res.wueLPerKwh;

    // Day = 06:00-18:00, Night = 18:00-06:00
    const hourOfDay = (i * stepHours) % 24;
    const dayIndex = Math.floor((i * stepHours) / 24);
    const isDay = hourOfDay >= 6 && hourOfDay < 18;
    const periodIndex = Math.min(numPeriods12h - 1, dayIndex * 2 + (isDay ? 0 : 1));
    pue12hSums[periodIndex] += res.pue;
    pue12hCounts[periodIndex] += 1;
    coolingMwh12h[periodIndex] += stepCoolingMwh;

    if (isDay) dayCoolingMwh += stepCoolingMwh;
    else nightCoolingMwh += stepCoolingMwh;
  }

  for (let p = 0; p < numPeriods12h; p++) {
    pue12h[p] = pue12hCounts[p] > 0 ? pue12hSums[p] / pue12hCounts[p] : pueSum / Math.max(1, n);
    coolingMw12h[p] = coolingMwh12h[p] / 12;
  }

  const avgPue = n > 0 ? pueSum / n : 1.12;
  const avgCoolingFraction = n > 0 ? coolingFracSum / n : 0.05;

  return {
    avgPue,
    peakPue: peakPue || 1.12,
    avgCoolingFraction,
    coolingShareOfFacilityPct: (avgCoolingFraction / avgPue) * 100,
    freeAirHours,
    evaporativeNeededHours,
    extremeHeatHours,
    evaporativeActiveHours,
    annualCoolingElectricityMwh: totalCoolingMwh,
    annualChillerMwh: totalChillerMwh,
    annualFanPumpMwh: totalFanPumpMwh,
    annualElecLossMwh: totalElecLossMwh,
    annualCoolingOverheadMwh: totalCoolingMwh + totalElecLossMwh,
    dayCoolingMwh,
    nightCoolingMwh,
    peakCoolingMw,
    annualWaterMillionLitres: totalWaterLitres / 1_000_000,
    avgWueLPerKwh: n > 0 ? wueSum / n : 0,
    pue12h,
    coolingMwh12h,
    coolingMw12h,
  };
}

/**
 * Fast 12-hour PUE series derived from preloaded timeline-12h.json
 * (used before individual cell weather is fetched).
 */
export function estimatePue12hFromTimeline(
  archetype: CoolingArchetype,
  series: TimelineCellSeries
): number[] {
  const n = series.meanTemp10.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const dryC = series.meanTemp10[i] / 10;
    const wetC = series.peakWetBulb10[i] / 10;
    out[i] = evaluateCoolingStep(archetype, dryC, wetC).pue;
  }
  return out;
}
