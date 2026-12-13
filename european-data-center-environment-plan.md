# European Data Center Environmental Explorer

A web application hosted on GitHub Pages that lets users inspect environmental impacts around individual AWS, Azure, and Google Cloud data center campuses across 18 countries in Northern Europe, Western Europe, and Spain, with extra depth for the UK, Ireland, and Spain. Users explore locations on a zoomable 2D map to compare estimated carbon emissions, cooling demand, energy sources, rainfall, and drought history across sites and countries.

## In scope

- Interactive 2D map covering 18 countries: UK, Ireland, Spain, France, Germany, Netherlands, Belgium, Luxembourg, Switzerland, Austria, Sweden, Norway, Denmark, Finland, Iceland, Estonia, Latvia, and Lithuania, with extra depth for the UK, Ireland, and Spain, supporting zoom, pan, and jumping to specific places.
- Individual physical data center campuses for AWS, Azure, and Google Cloud across the 18 covered countries, showing coordinates for operational and publicly announced planned sites (with a Planned filter). Where a provider keeps exact building coordinates, MW capacity, or cooling methods private, each campus record will label whether values come from public records or regional estimates.
- Browser site builder for custom future sites: visitors can click the map or enter coordinates, MW capacity, provider, and cooling type to estimate impacts for a hypothetical site anywhere in the 18 covered countries, keep it locally, and export the record as JSON for inclusion in the repository dataset.
- Local weather for each campus: temperature, relative humidity, and wet bulb temperature every 3 hours over the past year (configurable to 6 hours in the refresh script), averages over the past 5 years, and total daily rainfall.
- Electricity and carbon model per campus: estimated site power capacity in MW and country electricity generation mix split into 12 hour day and night periods for every day of the past year across all 18 countries as the primary physical carbon estimate, with researched provider green energy claims (such as Google's hourly carbon free energy scores or AWS and Azure annual renewable matching) displayed right beside it.
- Cooling assessment per campus: researched cooling method (evaporative, air cooling, or closed loop) plus estimates of cooling load and when evaporative cooling is needed based on local temperature and humidity.
- Water and drought history per campus over the past 5 years: whether the area is prone to drought, drought days per year, and recorded hosepipe bans or water restrictions.
- Site comparator and workload calculator: let visitors select 2 or 3 campuses (including custom browser sites), enter a custom power load such as 10 MW or 100 MW, and compare annual carbon, cooling overhead, and drought risk side by side.
- Year timeline playback on the map: a day and night slider across the past year that recolors all map pins by grid carbon intensity, cooling load, or drought alerts to reveal seasonal shifts across Europe.
- Water stress and power grid limits layer: overlay watershed water stress ratings and known local power grid bottlenecks (such as Dublin, West London, and Amsterdam) beside cooling methods to show local resource pressure.
- Local first workflow with static build output ready for GitHub Pages later: run a local Python script to refresh and validate the static data files, commit and push updates when ready, and deploy the static bundle later. Supporting technical and source research is tracked in [Research Findings](./research-findings.md).

## Out of scope

- European countries outside the 18 listed countries (such as Italy, Poland, Portugal, Greece, and Eastern or Southern Europe outside Spain).

## Deferred

- **Automated GitHub Actions data refreshes:** Deferred until after the app works locally and deploys cleanly to GitHub Pages. Revisit once manual local refreshes prove reliable and you want scheduled hands free updates.

## Technical design

The local first static architecture and data modeling rules are agreed.

```mermaid
flowchart LR
  subgraph LocalPipeline["Local Python Data Script (scripts/refresh_data.py, No Paid Keys)"]
    Curated["Curated JSON: Campuses, Bans, Grid Limits"]
    Aqueduct["WRI Aqueduct 4.0 (Preprocessed Once -> TopoJSON)"]
    OpenMeteo["Open-Meteo ERA5-Land (~50 Weather Cells)"]
    EnergyCharts["Energy-Charts + Elexon GB + Iceland Model"]
    EDO["Copernicus EDO CDI (5-Yr Drought, Cached Locally)"]
    Builder["Local Refresh & Validation Script"]
    Curated --> Builder
    Aqueduct --> Builder
    OpenMeteo --> Builder
    EnergyCharts --> Builder
    EDO --> Builder
  end

  subgraph StaticBundle["Static Data Folder (public/data/, ~1.8-2.8 MB gzip)"]
    CoreData["Preloaded JSON: Campuses, 12h Grid, Timeline, Drought, Overlays, TopoJSON"]
    CellWeather["Per-Cell Weather JSON (~10 KB gzip each)"]
    Builder --> CoreData
    Builder --> CellWeather
  end

  subgraph Browser["Local Dev & Future GitHub Pages App (Flat 2D MapLibre + OpenFreeMap)"]
    MapUI["2D Map, Timeline Slider, Water & Grid Overlays, Comparator"]
    SiteBuilder["Custom Future Site Builder (localStorage + Export)"]
    CoreData --> MapUI
    CellWeather -->|"Lazy load on click"| MapUI
    SiteBuilder -->|"Live CORS weather for custom pin"| OpenMeteo
    CoreData -->|"Country mix + water stress lookup"| SiteBuilder
  end
```

### Stack and local tooling

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, MapLibre GL JS, and Recharts, managed with **Bun** (`bun install`, `bun run dev`, `bun run build`, `bun test`). Vite outputs static files to `dist/` with a configurable `base` path ready for GitHub Pages later.
- **Data refresh tooling:** Python 3.11+ script (`scripts/refresh_data.py`) run locally (invokable directly or via `bun run refresh:data`) using cached downloads under `.cache/` and writing validated static JSON into `public/data/`.

### Data pipeline and static files (`public/data/`)

- **Local refresh script (`scripts/refresh_data.py`):** Runs locally with flags (`--all`, `--weather`, `--grid`, `--drought`, `--step-hours 3`) and local disk caching under `.cache/` so historical Copernicus EDO drought slices and past grid months are not redownloaded on repeat runs. Writes validated static JSON into `public/data/` and checks schema integrity before you commit and push.
- **Static files served by the web app (~1.8 to 2.8 MB gzip total):**
  - `campuses.json`: ~90 to 115 curated operational and planned campuses across 14 active countries (including Google owned campuses in Dublin Grange Castle and Fredericia badged as non-GCP owned data centers, plus Google's planned Bissen site in Luxembourg). Every record stores `id`, `name`, `provider`, `cloudRegion`, `isPublicCloudRegion`, `status`, `countryCode`, `lat`, `lon`, `coordPrecision`, `weatherCellId`, `capacityMw`, `mwConfidence`, `coolingArchetype`, `coolingSource`, `greenEnergyClaim`, `waterRegionId`, `waterStress`, and `sources`.
  - `weather/{cellId}.json`: ~50 deduplicated ERA5-Land (~11 km) cells (~10 KB gzip each, lazy loaded on campus click) storing compact integer scaled 3 hour arrays (`temp`, `rh`, `wetBulb`), daily precipitation sums, and 5 year monthly and annual averages.
  - `grid-mix-12h.json` (~0.29 MB gzip, preloaded): 730 day (`06:00-18:00` local) and night (`18:00-06:00` local) buckets across all 18 countries from Fraunhofer Energy-Charts, with automatic Elexon `FUELHH` fallback for Great Britain, explicit `Fossil oil shale` mapping for Estonia (~1,000 gCO2eq/kWh), an import adjusted DE-LU blend for Luxembourg (~80% Germany plus ~20% Luxembourg domestic, with raw domestic stored beside it), and an Orkustofnun hydro/geothermal baseload model for Iceland (~71% hydro, ~29% geothermal, ~28 gCO2eq/kWh).
  - `timeline-12h.json` (~0.35 MB gzip, preloaded): compact per cell 12 hour temperature, wet bulb peak, and cooling regime codes so the 730 step year slider recolors all map pins smoothly without fetching per cell files.
  - `drought-5yr.json` and `water-restrictions.json` (~60 KB gzip, preloaded): 5 year Copernicus EDO CDI Watch, Warning, and Alert drought days per year per campus plus curated UK water company Temporary Use Bans, Ireland Water Conservation Orders, Spanish river basin restrictions, and regional European water advisories.
  - `water-stress-18.topojson` (~140 to 220 KB gzip, preprocessed once from WRI Aqueduct 4.0 CC BY 4.0), `grid-constraints.json` (~20 KB curated zones), and `countries-50m.topojson` (<150 KB Natural Earth country shapes for custom pin detection and offline fallback).

### Carbon and cooling calculations

- **Physical carbon per 12 hour period:** Combine the country's 12 hour generation mix with IPCC AR5 median lifecycle emission factors (`coal` and `oil_shale` 1,000, `oil` 650, `gas` 490, `biomass` 230, `solar` 45, `geothermal` 38, `hydro` 24, `wind` 11, `nuclear` 12, `other` 300 gCO2eq/kWh). Multiply campus power (MW times utilization, defaulting to 0.75 for whole campuses or 1.0 for an explicit workload in the comparator) by weather adjusted PUE and 12 hours to compute tonnes CO2eq per day and night period. Display provider green energy claims (Google hourly 24/7 CFE% or AWS/Azure annual renewable matching) right beside physical grid emissions.
- **Cooling load and evaporative trigger model:** Map each campus to one of four cooling archetypes (`free_air_direct_evap`, `closed_loop_liquid_chiller`, `dry_air_cooled`, `seawater_or_river_loop`) and evaluate every 3 hour `(dryBulb, wetBulb)` reading:
  - Free outside air (`dryBulb <= 24°C` and `wetBulb <= 18°C`): baseline PUE (`1.08-1.12`), zero evaporative water.
  - Evaporative or warm peak band (`dryBulb > 24°C` or `wetBulb > 18°C`, with `wetBulb <= 22°C`): evaporative campuses activate adiabatic pads (counting evaporative cooling hours and estimating water use in L/kWh with small PUE rise of `+0.03-0.06`), while closed loop liquid and dry air campuses run mechanical chillers (zero cooling water, larger PUE rise of `+0.08-0.18`).
  - Extreme heat or humidity (`wetBulb > 22°C` or `dryBulb > 32°C`): trim mechanical chilling rises across air and evaporative campuses (`+0.12-0.22` PUE rise). Seawater and river loops stay near flat baseline PUE (`~1.09`) with near zero freshwater evaporation.
- **2D map, dual overlays, and browser custom site builder:** MapLibre GL JS locked to flat 2D (`maxPitch: 0`, `dragRotate: false`) over keyless OpenFreeMap `Positron` tiles. Water stress renders as a low opacity fill beneath map labels; grid limits render as dashed outlines and badges above water stress and below campus pins so both toggle independently. Dropping a custom pin checks `countries-50m.topojson`, `water-stress-18.topojson`, and `grid-constraints.json` locally, fetches live 1 year hourly plus 5 year daily weather from Open-Meteo via CORS (<1.5 s), stores the custom campus in `localStorage` using the exact same `Campus` schema, and supports one click JSON export.

## Implementation plan

The detailed repository layout, TypeScript and JSON contracts, calculation formulas, and acceptance checks for Gemini 4 Neon live in [Implementation Specification](./implementation-spec.md). The work runs in seven dependency ordered phases, starting with a full working vertical slice for the UK, Ireland, and Spain before expanding to the remaining countries:

1. **Scaffold and calculation core:** Set up Bun, React, TypeScript, Vite (with configurable `VITE_BASE_PATH`), Tailwind CSS, shared schemas, unit tested carbon and cooling math, and the `scripts/refresh_data.py` CLI skeleton. *Done when:* `bun test` passes all model edge cases (Estonia oil shale, Luxembourg blend, Iceland baseload, all four cooling archetypes) and `bun run build` succeeds.
2. **Priority curated data and static map layers:** Curate UK, Ireland, and Spain campuses (~40 to 54 sites), regional hosepipe bans, and power grid bottleneck zones; preprocess Natural Earth 18 country boundaries and WRI Aqueduct 4.0 water stress into compact TopoJSON files once. *Done when:* schema checks pass for every priority site and both TopoJSON files stay under 250 KB gzipped.
3. **Local Python data collectors:** Implement cached local collectors for Open-Meteo (~11 km deduplicated weather cells), 18 country 12 hour electricity mix (Energy-Charts + Elexon GB fallback + LU import blend + IS baseload), 5 year Copernicus EDO drought days, timeline summaries, and validation checks. *Done when:* `bun run refresh:data` produces complete, validated static files in `public/data/` with zero paid keys and fast cached reruns.
4. **Flat 2D map and Campus Inspector (priority vertical slice):** Build the MapLibre GL JS 2D map over OpenFreeMap `Positron` tiles, provider/status/country filters, place search, Methodology drawer, and lazy loaded Campus Inspector Drawer. *Done when:* clicking Slough, Dublin Grange Castle, and Aragon renders all carbon, cooling, weather, drought, and ban views cleanly under `bun run dev`.
5. **Remaining European campuses:** Complete curated campuses (~90 to 115 total across all active countries, including Google Bissen in Luxembourg and Google Fredericia in Denmark) and water restrictions, then rerun `bun run refresh:data`. *Done when:* validation passes and total `public/data/` stays under 3 MB gzipped.
6. **Comparator, Year Timeline Playback, and Dual Overlays:** Build the 2 to 3 site comparator with custom MW workload calculator, the 730 step day and night timeline scrubber, and independent Water Stress plus Power Grid Limits map overlays. *Done when:* side by side comparisons, 60 fps map scrubbing, and simultaneous overlays work cleanly together.
7. **Browser Custom Future Site Builder and GitHub Pages check:** Add click to place custom sites with live Open-Meteo CORS weather, `localStorage` persistence, Comparator integration, JSON export/import, and a `README.md` covering local refreshes and future deployment. *Done when:* custom pins in Oxfordshire and Iceland persist, export valid `Campus` JSON, and pass a `VITE_BASE_PATH` preview build with zero 404s.

## Open questions

None remaining. Ready to hand off to Gemini 4 Neon for implementation.
