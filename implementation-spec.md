# Implementation Specification for Gemini 4 Neon

Detailed technical handoff for [European Data Center Environmental Explorer](./european-data-center-environment-plan.md). Background API and data source verification lives in [Research Findings](./research-findings.md).

## 1. Repository layout

```text
.
├── package.json                       # Bun scripts: dev, build, preview, test, refresh:data
├── tsconfig.json
├── vite.config.ts                     # Reads VITE_BASE_PATH for future GitHub Pages subpath
├── index.html
├── data/
│   └── curated/
│       ├── campuses.json              # Source campus registry (~90-115 AWS, Azure, GCP sites)
│       ├── water-restrictions.json    # Curated 5-year hosepipe bans & basin restrictions
│       └── grid-constraints.json      # Curated power grid bottleneck zones & policies
├── scripts/
│   ├── requirements.txt               # requests, rasterio, shapely, geopandas, topojson, pydantic
│   ├── preprocess_static_layers.py    # One-time build: countries-50m + WRI Aqueduct 4.0 -> TopoJSON
│   ├── refresh_data.py                # Local CLI: --all | --weather | --grid | --drought | --validate
│   └── collectors/
│       ├── open_meteo.py              # ERA5-Land deduplication + 3h weather + 5y averages
│       ├── energy_charts.py           # 17 countries + Elexon GB fallback + LU blend + IS baseload
│       ├── edo_drought.py             # Copernicus EDO CDI 10-day dekad WCS sampler + .cache/
│       └── validate.py                # Schema, null/NaN, and gzip bundle size checks
├── .cache/                            # Gitignored local cache for EDO GeoTIFFs & raw API pages
├── public/
│   └── data/                          # Generated static outputs committed for local app & GH Pages
│       ├── campuses.json              # Enriched with weatherCellId & WRI waterStress lookup
│       ├── grid-mix-12h.json          # 18 countries x 730 day/night buckets (~0.29 MB gzip)
│       ├── timeline-12h.json          # Per-cell 730-step summary for 60 fps map scrubbing
│       ├── drought-5yr.json           # 5-year EDO Watch/Warning/Alert days per campus
│       ├── water-restrictions.json    # Validated copy for frontend
│       ├── grid-constraints.json      # Validated GeoJSON zones + national policies
│       ├── water-stress-18.topojson   # Clipped WRI Aqueduct 4.0 (~140-220 KB gzip)
│       ├── countries-50m.topojson     # Natural Earth 18-country shapes (<150 KB gzip)
│       ├── manifest.json              # Build timestamp, date window, source versions
│       └── weather/
│           └── {cellId}.json          # ~50 deduplicated ERA5-Land cells (~10 KB gzip each)
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/schema.ts                # Shared TypeScript interfaces matching public/data/
    ├── lib/
    │   ├── dataLoader.ts              # Uses import.meta.env.BASE_URL + lazy cell cache
    │   ├── carbonModel.ts             # IPCC AR5 lifecycle 12h carbon + side-by-side claims
    │   ├── coolingModel.ts            # 4 cooling archetypes, PUE curves, evaporative hours & WUE
    │   ├── geoLookup.ts               # Point-in-polygon country, WRI basin & grid constraint checks
    │   ├── openMeteoClient.ts         # Live browser CORS fetch for custom dropped pins
    │   └── customSitesStorage.ts      # localStorage persistence + JSON import/export
    ├── components/
    │   ├── MapCanvas.tsx              # Flat 2D MapLibre GL JS + OpenFreeMap Positron + overlays
    │   ├── FilterSearchBar.tsx        # Provider, status, country filters + place/campus search
    │   ├── CampusDrawer.tsx           # Carbon, green claims, weather, cooling, drought, bans
    │   ├── ComparatorModal.tsx        # 2-3 site comparison + custom MW workload calculator
    │   ├── TimelineBar.tsx            # 730-step day/night slider + play/pause + seasonal jumps
    │   ├── CustomSiteModal.tsx        # Click-to-place or form entry + JSON export/import
    │   └── MethodologyDrawer.tsx      # Formulas, thresholds, data confidence & source credits
    └── __tests__/
        ├── carbonModel.test.ts        # Bun unit tests (incl. EE oil shale, LU DE-LU, IS baseload)
        ├── coolingModel.test.ts       # Bun unit tests across all 4 cooling archetypes
        └── geoLookup.test.ts          # Bun unit tests for 18-country boundary & out-of-scope clicks
```

## 2. Commands and tooling

- **Frontend runtime:** Bun (`bun install`, `bun run dev`, `bun run build`, `bun run preview`, `bun test`).
- **Local data refresh:** Python 3.11+ inside a local virtual environment (`.venv`), invoked directly or through `"refresh:data": "python3 scripts/refresh_data.py --all"` in `package.json`.
- **GitHub Pages readiness:** Configure `vite.config.ts` with `base: process.env.VITE_BASE_PATH ?? '/'` and fetch all static assets via `${import.meta.env.BASE_URL}data/...` so deploying later under `https://<user>.github.io/<repo>/` works with zero code changes.

## 3. Core data contracts (`src/types/schema.ts`)

### Unified `Campus` record (`public/data/campuses.json` and custom browser sites)

```ts
export type Provider = 'aws' | 'azure' | 'gcp' | 'custom';
export type CampusStatus = 'operational' | 'under_construction' | 'planned' | 'custom_scenario';
export type CoordPrecision = 'campus' | 'cluster' | 'metro';
export type MwConfidence = 'disclosed' | 'planning_max' | 'estimated' | 'user_input';
export type CoolingArchetype =
  | 'free_air_direct_evap'
  | 'closed_loop_liquid_chiller'
  | 'dry_air_cooled'
  | 'seawater_or_river_loop';

export interface Campus {
  id: string;
  name: string;
  provider: Provider;
  cloudRegion: string | null;          // null for non-GCP owned campuses (Dublin, Fredericia)
  isPublicCloudRegion: boolean;        // false triggers "Google Owned DC (non-GCP)" badge
  status: CampusStatus;
  countryCode: CountryCode18;          // UK, IE, ES, FR, DE, NL, BE, LU, CH, AT, SE, NO, DK, FI, IS, EE, LV, LT
  lat: number;
  lon: number;
  coordPrecision: CoordPrecision;
  weatherCellId: string | null;        // null on browser custom pins (live Open-Meteo)
  capacityMw: number;
  mwConfidence: MwConfidence;
  coolingArchetype: CoolingArchetype;
  coolingSource: 'disclosed' | 'provider_default' | 'user_input';
  coolingNote: string;
  greenEnergyClaim: {
    type: 'hourly_cfe' | 'annual_renewable_match' | 'unknown';
    percent: number | null;            // e.g., 79 for Google London, 100 for AWS/Azure annual
    summary: string;
    sourceUrl?: string;
  };
  waterRegionId: string;               // Links to water-restrictions.json
  waterStress: {
    basinId: string | null;
    bwsCat: -1 | 0 | 1 | 2 | 3 | 4 | null;
    bwsScore: number | null;
    bwsLabel: string;
  };
  sources: string[];
}
```

### Compact weather cell (`public/data/weather/{cellId}.json`)

- Store integer scaled parallel arrays to keep each file around ~10 KB gzipped:
  - `cellId`, `snappedLat`, `snappedLon`, `startDate` (`YYYY-MM-DD`, ending `today - 6 days` for ERA5-Land lag), `stepHours` (`3` default, configurable to `6`).
  - `temp10: number[]` (dry bulb Celsius × 10), `rh: number[]` (0–100 integer %), `wetBulb10: number[]` (wet bulb Celsius × 10).
  - `dailyPrecip10: number[]` (365 daily precipitation totals in mm × 10).
  - `fiveYearBaseline`: `{ annualMeanTemp, annualMeanRh, annualPrecipMm, monthlyMeanTemp: number[12], monthlyMeanRh: number[12], monthlyPrecipMm: number[12] }`.

### 12 hour electricity mix (`public/data/grid-mix-12h.json`)

- `startDate`, `days` (365), `periodsPerDay` (2: index `2*d` = Day `06:00–18:00` local, `2*d + 1` = Night `18:00–06:00` local).
- `countries[code]`:
  - `mixSource`: `'energy_charts' | 'elexon_fallback' | 'de_lu_import_blend' | 'statistical_baseload_model'`.
  - `carbonIntensity`: `number[730]` (precomputed gCO2eq/kWh using IPCC AR5 lifecycle factors).
  - `fuelShares`: compact percentage integers (`0–100`) per period across `nuclear`, `gas`, `coal`, `oil`, `wind`, `solar`, `hydro`, `geothermal`, `biomass`, `other`.
  - For Luxembourg (`LU`), store `carbonIntensity` using the ~80% `DE` + ~20% `LU` domestic blend and store `domesticCarbonIntensity` beside it for transparent display.

### Timeline summary, drought, bans, and grid limits

- `timeline-12h.json`: per `weatherCellId`, 730 compact tuples or parallel arrays of `[meanTemp10, peakWetBulb10, maxCoolingBand]` (`0 = free air`, `1 = evaporative / warm`, `2 = extreme heat`) so MapLibre recolors every pin across all 730 steps at 60 fps without loading individual cell files.
- `drought-5yr.json`: keyed by `campus.id`, storing 5 annual records (`year`, `watchDays`, `warningDays`, `alertDays`, `snowMaskedDekads`) plus `fiveYearAvgDroughtDays` and `susceptibilityTier` (`low | moderate | high`).
- `water-restrictions.json`: keyed by `waterRegionId` (UK water companies, Ireland Uisce Eireann, Spanish river basins, and other European regions), storing recorded 5 year hosepipe bans or water restriction decrees (`year`, `startDate`, `endDate`, `authority`, `level`, `summary`, `sourceUrl`).
- `grid-constraints.json`: GeoJSON `FeatureCollection` (corridor polygons for Dublin, West London/Slough, Noord-Holland/Amsterdam, Madrid, Aragon, Frankfurt, Paris, Stockholm SE3, plus national policy entries for Norway, Baltics, Luxembourg, Iceland) with `severity` (`moratorium_strict | severe_bottleneck | constrained | moderate_upgrade | structural_small_grid`), `tso`, `typicalWaitYears`, `headline`, `lastVerified`, and `sources`.

## 4. Exact calculation rules

### Carbon model (`src/lib/carbonModel.ts`)

1. **IPCC AR5 median lifecycle emission factors (`gCO2eq/kWh`):**
   - `coal` (including Estonia `Fossil oil shale`): `1000`
   - `oil`: `650`
   - `gas`: `490`
   - `biomass`: `230`
   - `other`: `300`
   - `solar`: `45`
   - `geothermal`: `38`
   - `hydro`: `24`
   - `nuclear`: `12`
   - `wind`: `11`
2. **12 hour country intensity:** weighted sum of fuel shares × emission factor.
3. **12 hour campus physical emissions:**
   - `itLoadMw = overrideWorkloadMw ?? (campus.capacityMw * utilization)` where default `utilization = 0.75` for campus totals and `1.0` when the visitor enters an explicit workload in the Comparator.
   - `facilityMwh = itLoadMw * pue12h * 12`.
   - `tonnesCo2 = (facilityMwh * intensityGPerKwh) / 1000`.
4. **Green energy claims:** Always displayed right beside physical grid totals (never subtracted from the main physical number).

### Cooling model (`src/lib/coolingModel.ts`)

Evaluate each 3 hour sample `(dryBulbC, wetBulbC)` (or 12 hour peak on timeline playback):

| Thermal band | Condition | `free_air_direct_evap` | `closed_loop_liquid_chiller` / `dry_air_cooled` | `seawater_or_river_loop` |
| --- | --- | --- | --- | --- |
| **0. Free outside air** | `dryBulb <= 24` and `wetBulb <= 18` | PUE `1.10`, evap OFF, `0.00 L/kWh` | PUE `1.12`, chillers idle, `0.00 L/kWh` | PUE `1.09`, `0.01 L/kWh` |
| **1. Evaporative / warm peak** | (`dryBulb > 24` or `wetBulb > 18`) and `wetBulb <= 22` and `dryBulb <= 32` | PUE `1.10 + 0.006*(dryBulb-24)` (cap `1.16`), **evap ON**, `0.45 + 0.06*(dryBulb-24)` L/kWh | PUE `1.12 + 0.016*(dryBulb-24)` (cap `1.30`), **0.00 L/kWh** | PUE `1.09`, `0.01 L/kWh` |
| **2. Extreme heat / humid peak** | `wetBulb > 22` or `dryBulb > 32` | PUE `1.18 + 0.014*max(0, dryBulb-32)` (cap `1.34`), **evap + trim chiller ON**, `1.15 L/kWh` | PUE `1.28 + 0.018*max(0, dryBulb-32)` (cap `1.44`), **0.00 L/kWh** | PUE `1.10`, `0.02 L/kWh` |

- Report annual **evaporative cooling hours** (count of 3 hour intervals in Band 1 or 2 × 3), **annual cooling electricity overhead (MWh)**, **annual estimated cooling water (million litres)**, and **weather weighted average PUE**.
- For browser custom pins, Open-Meteo `/v1/archive` returns `wet_bulb_temperature_2m` directly for 1 year hourly; compute the 5 year meteorological dry spell count from daily `precipitation_sum` (<1 mm/day consecutive runs and rainfall deficit vs 5 year mean) clearly labeled as an ERA5 rainfall estimate.

## 5. Ordered implementation phases and verification

Build in 7 dependency ordered phases. Phases 2 through 4 deliver a full working vertical slice for the priority countries (UK, Ireland, Spain) before scaling curated campus entries to the remaining European countries in Phase 5.

### Phase 1: Scaffold, shared types, and unit tested calculation core
- **Deliverables:** Initialize Bun + Vite + React + TypeScript + Tailwind project; configure `VITE_BASE_PATH`; create `src/types/schema.ts`, `src/lib/carbonModel.ts`, `src/lib/coolingModel.ts`, `src/lib/geoLookup.ts`, and `scripts/refresh_data.py` CLI skeleton with `.gitignore` entry for `.cache/`.
- **Verification:** `bun test` passes unit tests for IPCC lifecycle carbon math (including Estonia oil shale at 1,000 g/kWh, Luxembourg DE-LU blend, Iceland 28 g/kWh baseload) and all four cooling archetypes across free air, evaporative, and extreme heat bands; `bun run build` succeeds cleanly.

### Phase 2: Priority curated data (UK, Ireland, Spain) and one-time static map layers
- **Deliverables:** Populate `data/curated/campuses.json` for UK (~16–22 sites), Ireland (~12–16 sites, including Google Grange Castle badged as non-GCP owned), and Spain (~12–16 sites across Aragon and Madrid); populate `data/curated/water-restrictions.json` for UK water companies, Ireland Uisce Eireann, and Spain river basins; populate `data/curated/grid-constraints.json` across the major constraint zones; run `scripts/preprocess_static_layers.py` once to generate `public/data/countries-50m.topojson` and `public/data/water-stress-18.topojson` (WRI Aqueduct 4.0 CC BY 4.0).
- **Verification:** Validation script verifies 100% of priority campuses pass schema validation, carry provenance tags and source URLs, and resolve a WRI Aqueduct basin via spatial join; both TopoJSON files stay under 250 KB gzipped.

### Phase 3: Local Python refresh collectors (`scripts/refresh_data.py`)
- **Deliverables:** Implement Open-Meteo ERA5-Land weather cell deduplication (`--weather`), 18 country 12 hour day/night grid collector using Energy-Charts + Elexon `FUELHH` GB fallback + LU import blend + IS Orkustofnun baseload (`--grid`), 5 year Copernicus EDO CDI dekad WCS sampler with `.cache/` (`--drought`), `timeline-12h.json` generator, and `--validate` audit report.
- **Verification:** Running `bun run refresh:data` locally completes cleanly with zero paid keys, writes all 18 countries × 730 grid periods with zero NaN/null gaps, produces deduplicated `public/data/weather/{cellId}.json` files (~10 KB gzip each), caches EDO GeoTIFFs so a second run finishes in under 2 minutes, and passes `--validate`.

### Phase 4: Flat 2D map, filters, place search, and Campus Inspector Drawer (Priority vertical slice)
- **Deliverables:** Build `MapCanvas.tsx` (flat 2D MapLibre GL JS locked with `maxPitch: 0`, `dragRotate: false`, OpenFreeMap `Positron` style, offline `countries-50m.topojson` fallback), `FilterSearchBar.tsx` (AWS/Azure/GCP, Operational/Planned, Non-GCP Google toggle, country filter, jump-to-place search), `CampusDrawer.tsx` (lazy loads `weather/{cellId}.json`, renders day/night carbon + green claims, 3h weather vs 5yr baseline, daily rainfall, cooling archetype + PUE + evap hours, 5yr EDO drought breakdown, hosepipe bans, WRI water stress, and grid constraint card), and `MethodologyDrawer.tsx` (all attributions: OpenStreetMap, OpenFreeMap, Open-Meteo, Energy-Charts, Elexon, Copernicus EDO, WRI Aqueduct 4.0).
- **Verification:** Run `bun run dev`, zoom to Slough, Dublin Grange Castle, and Aragon, click campuses across AWS, Azure, and GCP, confirm <200 ms drawer chart rendering, accurate provenance badges, and zero console errors.

### Phase 5: Complete remaining European campuses and water restrictions
- **Deliverables:** Add curated campuses across France, Germany, Netherlands, Belgium, Luxembourg (including Google Bissen Planned), Switzerland, Austria, Sweden, Norway, Denmark (including Google Fredericia badged as non-GCP owned), and Finland (~90 to 115 sites total) plus regional water restriction entries; rerun `bun run refresh:data`.
- **Verification:** `--validate` passes across all ~90 to 115 campuses (~45 to 60 deduplicated weather cells), total `public/data/` stays under 3 MB gzipped, and spot checks in Frankfurt, Paris, Middenmeer, St. Ghislain, Hamina, Zurich, Vienna, and Bissen display full metrics.

### Phase 6: Site Comparator & Workload Calculator, Year Timeline Playback, and Dual Overlays
- **Deliverables:** Build `ComparatorModal.tsx` (compare 2 or 3 campuses at custom MW load and utilization), `TimelineBar.tsx` (730 step day/night slider with play/pause and Winter Night / Summer Heatwave presets recoloring pins via WebGL expressions from `timeline-12h.json` and `grid-mix-12h.json`), and independent checkbox toggles for WRI Aqueduct 4.0 fill (below labels) plus power grid bottleneck dashed outlines and badges (above water stress, below pins) with clickable policy cards.
- **Verification:** Compare AWS Villanueva de Gallego vs MS Grange Castle at 50 MW; scrub the timeline smoothly at 60 fps between July daytime heatwaves and January windy nights; toggle both overlays simultaneously and confirm legible labels and clickable policy cards.

### Phase 7: Browser Custom Future Site Builder, polish, and GitHub Pages subpath check
- **Deliverables:** Build `CustomSiteModal.tsx` (click anywhere inside the 18 countries, block out of scope clicks clearly, auto detect country + WRI water stress + grid bottleneck locally, fetch live Open-Meteo CORS weather in <1.5 s with retry handling, compute cooling + 5 year rainfall baseline, save to `localStorage`, integrate into Comparator, export/import unified `Campus` JSON); add `README.md` with local run, `bun run refresh:data`, commit/push workflow, and future GitHub Pages deploy instructions.
- **Verification:** Drop custom 100 MW pins in Oxfordshire and Iceland, verify live weather loads under 2 s and persists across page reload, validate exported JSON against `scripts/collectors/validate.py`, and run `VITE_BASE_PATH=/dc-explorer/ bun run build && bun run preview` confirming zero 404s on static data fetches.
