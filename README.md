# European Data Center Environmental Explorer

Local-first static web application (ready to push to GitHub Pages) for inspecting physical environmental factors around AWS, Microsoft Azure, and Google Cloud data center campuses across 18 countries in Northern Europe, Western Europe, and Spain, with extra depth in the UK, Ireland, and Spain.

## What is included

- **Flat 2D interactive map (MapLibre GL JS + OpenFreeMap Positron)** locked to 2D with zoom, pan, search/jump, provider/status/country filters, and offline 18-country vector fallback.
- **Physical grid carbon vs. provider green claims:** 730 12-hour Day (`06:00–18:00` local) and Night (`18:00–06:00` local) electricity mix intervals across all 18 countries using IPCC AR5 lifecycle emission factors (including Estonia `Fossil oil shale` at 1,000 gCO2eq/kWh, Luxembourg import-adjusted DE-LU blend alongside raw domestic output, and Iceland's Orkustofnun hydro/geothermal baseload), with provider green energy claims displayed right beside physical grid emissions.
- **3-hour weather & cooling assessment:** 1 year of 3-hour temperature, relative humidity, and wet-bulb temperature against 5-year averages plus daily rainfall via deduplicated Open-Meteo ERA5-Land cells, driving four cooling archetypes (`free_air_direct_evap`, `closed_loop_liquid_chiller`, `dry_air_cooled`, `seawater_or_river_loop`).
- **5-year drought & hosepipe bans:** Copernicus EDO CDI 5-year drought days (Watch/Warning/Alert) alongside curated UK water company Temporary Use Bans, Ireland Uisce Eireann Water Conservation Orders, Spanish river basin restrictions, and regional European advisories.
- **Site Comparator & Workload Calculator:** Compare 2 or 3 campuses (including custom sites) at any custom MW load.
- **Year Timeline Playback:** 730-step Day/Night scrubber animating map markers by carbon intensity or cooling demand.
- **Dual Overlays:** Independent toggles for WRI Aqueduct 4.0 baseline water stress polygons and curated local power grid bottleneck zones.
- **Browser Custom Future Site Builder:** Click anywhere inside the 18 countries to test a hypothetical future site with live Open-Meteo CORS weather, `localStorage` persistence, Comparator integration, and repository-ready JSON export/import.

## Quick start (local development)

```bash
# 1. Install frontend dependencies with Bun
bun install

# 2. Start local dev server
bun run dev

# 3. Run calculation & geo unit tests
bun test
```

## Updating static data locally (before pushing)

Zero paid API keys are required. All downloads cache locally under `.cache/` (gitignored) so repeat refreshes are fast:

```bash
# One-time Python environment setup
python3 -m venv .venv
.venv/bin/pip install -r scripts/requirements.txt

# One-time static map layers (Natural Earth 50m + WRI Aqueduct 4.0)
bun run preprocess:layers

# Refresh all dynamic datasets (Open-Meteo weather, 18-country Energy-Charts grid mix, 5-yr EDO drought)
bun run refresh:data

# Or refresh individual pieces:
bun run refresh:weather
bun run refresh:grid
bun run refresh:drought
bun run refresh:validate
```

Once `bun run refresh:validate` passes, commit `public/data/` and `data/curated/` and push your branch.

## Live Site

Hosted on GitHub Pages: https://callum-glasgow.github.io/europe-data-center-map/

## Updating & Redeploying to GitHub Pages

After refreshing local static data (`bun run refresh:data`) and validating (`bun run refresh:validate`), commit your changes to `main` and publish the built static bundle to the `gh-pages` branch with one command (no GitHub Actions required):

```bash
git add public/data data/curated
git commit -m "Refresh environmental datasets"
git push origin main

# Build with VITE_BASE_PATH=/europe-data-center-map/ and force-push dist/ to gh-pages
bun run deploy:pages
```

## Data Attributions

- **OpenStreetMap contributors & OpenFreeMap** (basemap tiles)
- **Open-Meteo Historical Weather API / ECMWF ERA5-Land** (CC BY 4.0, non-commercial use)
- **Fraunhofer ISE Energy-Charts** (CC BY 4.0), **Elexon Insights BMRS** (GB fallback), **Orkustofnun** (Iceland)
- **Copernicus / JRC European Drought Observatory (EDO CDI v4.1)**
- **World Resources Institute Aqueduct 4.0** (CC BY 4.0)
- **Natural Earth** (public domain)
