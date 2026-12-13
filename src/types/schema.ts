export const COVERED_COUNTRIES = [
  'UK',
  'IE',
  'ES',
  'FR',
  'DE',
  'NL',
  'BE',
  'LU',
  'CH',
  'AT',
  'SE',
  'NO',
  'DK',
  'FI',
  'IS',
  'EE',
  'LV',
  'LT',
] as const;

export type CountryCode18 = (typeof COVERED_COUNTRIES)[number];

export const COUNTRY_NAMES: Record<CountryCode18, string> = {
  UK: 'United Kingdom',
  IE: 'Ireland',
  ES: 'Spain',
  FR: 'France',
  DE: 'Germany',
  NL: 'Netherlands',
  BE: 'Belgium',
  LU: 'Luxembourg',
  CH: 'Switzerland',
  AT: 'Austria',
  SE: 'Sweden',
  NO: 'Norway',
  DK: 'Denmark',
  FI: 'Finland',
  IS: 'Iceland',
  EE: 'Estonia',
  LV: 'Latvia',
  LT: 'Lithuania',
};

export const PRIORITY_COUNTRIES: readonly CountryCode18[] = ['UK', 'IE', 'ES'];

export type Provider = 'aws' | 'azure' | 'gcp' | 'custom';
export type CampusStatus = 'operational' | 'under_construction' | 'planned' | 'custom_scenario';
export type CoordPrecision = 'campus' | 'cluster' | 'metro';
export type MwConfidence = 'disclosed' | 'planning_max' | 'estimated' | 'user_input';
export type CoolingArchetype =
  | 'free_air_direct_evap'
  | 'closed_loop_liquid_chiller'
  | 'dry_air_cooled'
  | 'seawater_or_river_loop';

export type FuelCategory =
  | 'nuclear'
  | 'gas'
  | 'coal'
  | 'oil'
  | 'wind'
  | 'solar'
  | 'hydro'
  | 'geothermal'
  | 'biomass'
  | 'other';

export const FUEL_CATEGORIES: readonly FuelCategory[] = [
  'nuclear',
  'gas',
  'coal',
  'oil',
  'wind',
  'solar',
  'hydro',
  'geothermal',
  'biomass',
  'other',
];

export type BwsCategory = -1 | 0 | 1 | 2 | 3 | 4;

export interface Campus {
  id: string;
  name: string;
  city: string;
  provider: Provider;
  cloudRegion: string | null;
  isPublicCloudRegion: boolean;
  status: CampusStatus;
  countryCode: CountryCode18;
  lat: number;
  lon: number;
  coordPrecision: CoordPrecision;
  weatherCellId: string | null;
  capacityMw: number;
  mwConfidence: MwConfidence;
  coolingArchetype: CoolingArchetype;
  coolingSource: 'disclosed' | 'provider_default' | 'user_input';
  coolingNote: string;
  greenEnergyClaim: {
    type: 'hourly_cfe' | 'annual_renewable_match' | 'unknown';
    percent: number | null;
    summary: string;
    sourceUrl?: string;
  };
  waterRegionId: string;
  waterStress: {
    basinId: string | null;
    bwsCat: BwsCategory | null;
    bwsScore: number | null;
    bwsLabel: string;
  };
  sources: string[];
  /** Optional inline weather summary cached for browser custom sites */
  customWeather?: CellWeather;
  /** Optional inline ERA5 rainfall dry-spell summary for browser custom sites */
  customDrySpell?: {
    fiveYearAvgDryDaysPerYear: number;
    longestDrySpellDays: number;
    rainfallAnomalyPct: number;
    note: string;
  };
}

export interface FiveYearBaseline {
  annualMeanTemp: number;
  annualMeanRh: number;
  annualPrecipMm: number;
  monthlyMeanTemp: number[];
  monthlyMeanRh: number[];
  monthlyPrecipMm: number[];
}

export interface CellWeather {
  cellId: string;
  snappedLat: number;
  snappedLon: number;
  startDate: string;
  endDate: string;
  stepHours: 3 | 6;
  /** Dry bulb temperature in Celsius * 10 */
  temp10: number[];
  /** Relative humidity integer 0..100 */
  rh: number[];
  /** Wet bulb temperature in Celsius * 10 */
  wetBulb10: number[];
  /** Daily total precipitation in mm * 10 (length 365) */
  dailyPrecip10: number[];
  fiveYearBaseline: FiveYearBaseline;
}

export type GridMixSource =
  | 'energy_charts'
  | 'elexon_fallback'
  | 'de_lu_import_blend'
  | 'statistical_baseload_model';

export interface CountryGridMix12h {
  mixSource: GridMixSource;
  note?: string;
  /** Length 730 (365 days * [day 06-18, night 18-06]), gCO2eq/kWh */
  carbonIntensity: number[];
  /** Optional domestic-only reference for Luxembourg (LU) */
  domesticCarbonIntensity?: number[];
  /** Compact integer percent 0..100 per fuel category, length 730 each */
  fuelShares: Record<FuelCategory, number[]>;
}

export interface GridMix12hFile {
  startDate: string;
  endDate: string;
  days: number;
  periodsPerDay: 2;
  countries: Record<CountryCode18, CountryGridMix12h>;
}

export interface TimelineCellSeries {
  /** Mean dry bulb C * 10, length 730 */
  meanTemp10: number[];
  /** Peak wet bulb C * 10, length 730 */
  peakWetBulb10: number[];
  /** Max thermal cooling band 0 | 1 | 2, length 730 */
  maxCoolingBand: number[];
}

export interface Timeline12hFile {
  startDate: string;
  endDate: string;
  days: number;
  periodsPerDay: 2;
  cells: Record<string, TimelineCellSeries>;
}

export interface DroughtYearRecord {
  year: number;
  watchDays: number;
  warningDays: number;
  alertDays: number;
  snowMaskedDekads: number;
}

export interface CampusDrought5Yr {
  campusId: string;
  years: DroughtYearRecord[];
  fiveYearAvgDroughtDays: number;
  fiveYearAvgWarningAlertDays: number;
  susceptibilityTier: 'low' | 'moderate' | 'high';
  source: string;
}

export type Drought5YrFile = Record<string, CampusDrought5Yr>;

export interface WaterRestrictionEvent {
  year: number;
  startDate: string;
  endDate: string;
  authority: string;
  level: 'hosepipe_ban' | 'water_conservation_order' | 'basin_emergency' | 'advisory';
  summary: string;
  sourceUrl: string;
}

export interface WaterRegionRestrictions {
  waterRegionId: string;
  regionName: string;
  countryCode: CountryCode18;
  authority: string;
  events: WaterRestrictionEvent[];
}

export type WaterRestrictionsFile = Record<string, WaterRegionRestrictions>;

export type GridConstraintSeverity =
  | 'moratorium_strict'
  | 'severe_bottleneck'
  | 'constrained'
  | 'moderate_upgrade'
  | 'structural_small_grid';

export interface GridConstraintProperties {
  id: string;
  name: string;
  countryCode: CountryCode18;
  tso: string;
  severity: GridConstraintSeverity;
  typicalWaitYears: string;
  headline: string;
  lastVerified: string;
  sources: string[];
  scope: 'corridor' | 'national';
  centroid: [number, number];
}

export interface GridConstraintFeature {
  type: 'Feature';
  properties: GridConstraintProperties;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

export interface GridConstraintsFile {
  type: 'FeatureCollection';
  features: GridConstraintFeature[];
}

export interface DataManifest {
  generatedAt: string;
  weatherWindow: { startDate: string; endDate: string; stepHours: number };
  gridWindow: { startDate: string; endDate: string };
  droughtWindow: { startYear: number; endYear: number };
  campusCount: number;
  weatherCellCount: number;
  countryCount: number;
}
