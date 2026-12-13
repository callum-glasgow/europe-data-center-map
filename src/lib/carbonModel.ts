import type {
  Campus,
  CountryGridMix12h,
  FuelCategory,
} from '../types/schema';

/**
 * IPCC AR5 (2014) Annex III median lifecycle emission factors in gCO2eq/kWh.
 * Estonia's `Fossil oil shale` is mapped into `coal` (1,000 gCO2eq/kWh).
 */
export const IPCC_LIFECYCLE_FACTORS: Record<FuelCategory, number> = {
  coal: 1000,
  oil: 650,
  gas: 490,
  biomass: 230,
  other: 300,
  solar: 45,
  geothermal: 38,
  hydro: 24,
  nuclear: 12,
  wind: 11,
};

export const DEFAULT_CAMPUS_UTILIZATION = 0.75;
export const DEFAULT_WORKLOAD_UTILIZATION = 1.0;

/**
 * Compute weighted lifecycle carbon intensity (gCO2eq/kWh) from fuel shares
 * (percentages or raw MWh weights).
 */
export function computeIntensityFromFuelShares(
  shares: Partial<Record<FuelCategory, number>>
): number {
  let totalWeight = 0;
  let weightedEmissions = 0;

  for (const [fuel, rawWeight] of Object.entries(shares) as [FuelCategory, number | undefined][]) {
    if (rawWeight === undefined || !Number.isFinite(rawWeight) || rawWeight <= 0) continue;
    const factor = IPCC_LIFECYCLE_FACTORS[fuel] ?? IPCC_LIFECYCLE_FACTORS.other;
    totalWeight += rawWeight;
    weightedEmissions += rawWeight * factor;
  }

  if (totalWeight <= 0) return 0;
  return Math.round((weightedEmissions / totalWeight) * 10) / 10;
}

/**
 * Map raw Energy-Charts / ENTSO-E fuel labels into normalized FuelCategory keys.
 * Explicitly catches Estonia's `Fossil oil shale` as high-carbon `coal`.
 */
export function normalizeFuelLabel(rawLabel: string): FuelCategory {
  const s = rawLabel.trim().toLowerCase();
  if (s.includes('oil shale') || s.includes('lignite') || s.includes('brown coal') || s.includes('hard coal') || s.includes('coal') || s.includes('peat')) {
    return 'coal';
  }
  if (s.includes('nuclear')) return 'nuclear';
  if (s.includes('gas')) return 'gas';
  if (s.includes('oil') || s.includes('diesel')) return 'oil';
  if (s.includes('wind')) return 'wind';
  if (s.includes('solar')) return 'solar';
  if (s.includes('geothermal')) return 'geothermal';
  if (s.includes('hydro') && !s.includes('pumped storage consumption')) return 'hydro';
  if (s.includes('biomass') || s.includes('waste')) return 'biomass';
  return 'other';
}

/**
 * Compute Luxembourg import-adjusted DE-LU blend (~80% Germany + ~20% Luxembourg domestic).
 */
export function computeLuxembourgBlendedIntensity(
  germanyIntensity: number,
  luxembourgDomesticIntensity: number,
  importWeight = 0.8
): number {
  const blended = germanyIntensity * importWeight + luxembourgDomesticIntensity * (1 - importWeight);
  return Math.round(blended * 10) / 10;
}

/**
 * Compute Iceland's statistical hydro/geothermal baseload intensity (~71% hydro, ~29% geothermal).
 */
export function computeIcelandBaseloadIntensity(hydroShare = 71, geothermalShare = 29): number {
  return computeIntensityFromFuelShares({
    hydro: hydroShare,
    geothermal: geothermalShare,
  });
}

export interface PeriodCarbonResult {
  periodIndex: number;
  isDay: boolean;
  intensityGPerKwh: number;
  pue: number;
  facilityMwh: number;
  tonnesCo2: number;
}

export interface AnnualCarbonSummary {
  totalTonnesCo2: number;
  dayTonnesCo2: number;
  nightTonnesCo2: number;
  totalFacilityMwh: number;
  avgGridIntensity: number;
  avgDayIntensity: number;
  avgNightIntensity: number;
  peakPeriodTonnesCo2: number;
  minPeriodTonnesCo2: number;
  itLoadMw: number;
  periods: PeriodCarbonResult[];
}

/**
 * Compute 12-hour day/night physical grid emissions across a full year (730 periods).
 * Provider green energy claims are kept strictly separate and displayed side by side.
 */
export function calculateCampusAnnualCarbon(
  campus: Pick<Campus, 'capacityMw'>,
  countryMix: CountryGridMix12h,
  puePer12hPeriod: number[],
  options?: {
    overrideWorkloadMw?: number;
    utilization?: number;
  }
): AnnualCarbonSummary {
  const itLoadMw =
    options?.overrideWorkloadMw !== undefined
      ? options.overrideWorkloadMw
      : campus.capacityMw * (options?.utilization ?? DEFAULT_CAMPUS_UTILIZATION);

  const count = countryMix.carbonIntensity.length;
  const periods: PeriodCarbonResult[] = new Array(count);

  let totalTonnesCo2 = 0;
  let dayTonnesCo2 = 0;
  let nightTonnesCo2 = 0;
  let totalFacilityMwh = 0;
  let dayIntensitySum = 0;
  let dayCount = 0;
  let nightIntensitySum = 0;
  let nightCount = 0;
  let peakPeriodTonnesCo2 = 0;
  let minPeriodTonnesCo2 = Number.POSITIVE_INFINITY;

  for (let i = 0; i < count; i++) {
    const isDay = i % 2 === 0;
    const intensity = countryMix.carbonIntensity[i] ?? 0;
    const pue = puePer12hPeriod[i] ?? puePer12hPeriod[puePer12hPeriod.length - 1] ?? 1.12;
    const facilityMwh = itLoadMw * pue * 12;
    const tonnesCo2 = (facilityMwh * intensity) / 1000;

    periods[i] = {
      periodIndex: i,
      isDay,
      intensityGPerKwh: intensity,
      pue,
      facilityMwh,
      tonnesCo2,
    };

    totalTonnesCo2 += tonnesCo2;
    totalFacilityMwh += facilityMwh;
    if (isDay) {
      dayTonnesCo2 += tonnesCo2;
      dayIntensitySum += intensity;
      dayCount += 1;
    } else {
      nightTonnesCo2 += tonnesCo2;
      nightIntensitySum += intensity;
      nightCount += 1;
    }

    if (tonnesCo2 > peakPeriodTonnesCo2) peakPeriodTonnesCo2 = tonnesCo2;
    if (tonnesCo2 < minPeriodTonnesCo2) minPeriodTonnesCo2 = tonnesCo2;
  }

  if (count === 0) {
    minPeriodTonnesCo2 = 0;
  }

  return {
    totalTonnesCo2,
    dayTonnesCo2,
    nightTonnesCo2,
    totalFacilityMwh,
    avgGridIntensity: count > 0 ? (dayIntensitySum + nightIntensitySum) / count : 0,
    avgDayIntensity: dayCount > 0 ? dayIntensitySum / dayCount : 0,
    avgNightIntensity: nightCount > 0 ? nightIntensitySum / nightCount : 0,
    peakPeriodTonnesCo2,
    minPeriodTonnesCo2,
    itLoadMw,
    periods,
  };
}
