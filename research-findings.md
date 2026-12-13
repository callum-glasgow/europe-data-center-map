# Research Findings: European Data Center Environmental Explorer

Supporting research for [European Data Center Environmental Explorer](./european-data-center-environment-plan.md).

## 1. AWS, Azure, and Google Cloud campuses in Northern Europe, Western Europe, and Spain

Across the 18 covered countries, operational and publicly announced AWS, Azure, and Google Cloud physical campuses sit in 14 countries (about 85 to 115 sites in total, including Google's planned Bissen site in Luxembourg). Iceland, Estonia, Latvia, and Lithuania do not currently host self-built AWS, Azure, or Google Cloud core regions, though visitors can still drop custom planned sites there in the browser.

### Priority countries

- **United Kingdom (about 16 to 22 sites):** AWS London (`eu-west-2`, including 4th availability zone launched Aug 2026) clusters around Slough, Hayes, West London, and Bracknell, with owned or planned campuses at Didcot and Swindon (~27 MW approved). Azure UK South clusters in West London and Slough, Azure UK West runs out of Newport and Cardiff in South Wales, and Microsoft has acquired land for a planned owned campus at Skelton Grange in Leeds plus AI capacity in Loughton, Essex. Google Cloud London (`europe-west2`) uses London metro facilities alongside Google's owned air cooled campus at Waltham Cross, Hertfordshire (zero evaporative cooling water).
- **Ireland (about 12 to 16 sites):** AWS Dublin (`eu-west-1`) operates 6 to 8 campus clusters across Mulhuddart, Blanchardstown, Clonshaugh, Tallaght, and Drogheda. Microsoft Azure North Europe operates a large owned campus at Grange Castle, Dublin (>283 MW live and planned critical IT capacity). Google operates a major owned air cooled campus at Grange Castle / Profile Park in Dublin (not a standalone GCP cloud region).
- **Spain (about 12 to 16 sites):** AWS Aragon (`eu-south-2`) operates campuses at Huesca (PLHUS), Villanueva de Gallego (~48 MW initial), and El Burgo de Ebro, with major expansions planned in Zaragoza, San Mateo de Gallego, La Puebla de Hijar, and La Sotonera. Azure Spain Central operates in Madrid at Algete, Meco (~48 MW), and San Sebastian de los Reyes, with a planned Aragon cluster in Zaragoza, La Muela, and Villamayor de Gallego. Google Cloud Madrid (`europe-southwest1`) operates via Madrid metro colocation hubs.

### Other active Northern and Western Europe countries

- **Germany (14 to 18 sites):** Frankfurt and Rhine Main clusters (AWS, Azure, Google Hanau and Dietzenbach), Berlin (Azure Germany North, Google `europe-west10`), AWS European Sovereign Cloud in Brandenburg, and Microsoft's planned Rhineland AI cluster (Bedburg, Bergheim, Elsdorf, Grevenbroich).
- **France (7 to 10 sites):** Paris and Ile de France clusters (AWS, Azure, Google) plus Azure France South in Marseille.
- **Netherlands (5 to 7 sites):** Microsoft Middenmeer (Agriport) and Amsterdam/Schiphol, Google Eemshaven and Middenmeer, plus AWS sovereign Local Zone announcement.
- **Belgium (4 to 6 sites):** Azure Belgium Central in Brussels, Google owned campus in St. Ghislain plus planned Farciennes, plus AWS sovereign Local Zone announcement.
- **Sweden (7 to 9 sites):** AWS Katrineholm, Eskilstuna, and Vasteras; Azure Gavle, Sandviken, and Staffanstorp; Google Stockholm (`europe-north2`) plus land in Avesta/Horndal.
- **Finland (4 to 5 sites):** Google Hamina (seawater cooled) and Microsoft's phased district heat cluster in Espoo, Kirkkonummi, and Vihti.
- **Norway (3 to 4 sites):** Azure Oslo and Stavanger, plus Google's planned hydropower campus in Skien.
- **Denmark (4 sites):** Azure Denmark East in Hoje Taastrup, Koge, and Roskilde, plus Google's owned campus in Fredericia (not a standalone GCP region).
- **Switzerland (5 to 6 sites):** Zurich clusters (AWS, Azure, Google) and Geneva (Azure Switzerland West).
- **Austria (3 to 4 sites):** Azure Austria East in Vienna and Google's planned Kronstorf campus (~150 MW designed).
- **Luxembourg (1 planned site):** Google owns a ~33.7 hectare plot in Bissen (projected up to ~950 GWh/year, under environmental review), suitable for the curated Planned list.
- **Iceland, Estonia, Latvia, and Lithuania:** Zero operational or formally announced AWS, Azure, or Google Cloud core campuses, ready for custom scenarios in the browser site builder.

### Public disclosure reality

- **Coordinates:** Owned campuses (such as Waltham Cross, Grange Castle, Aragon, St. Ghislain, Eemshaven, Hamina, Middenmeer) have public park or parcel coordinates from planning records. Leased colocation availability zones (such as London, Frankfurt, Paris, Madrid, and Zurich clusters) are kept private at street level for security and map to industrial cluster or metro centroids.
- **Power capacity (MW):** Only a minority of sites publish official MW figures in planning permits or press releases. Most campuses require labeled estimates (`disclosed`, `planning_max`, or `estimated`) paired with a user override.
- **Cooling methods:** Google publishes site level PUE, water use, and cooling type (for example, Waltham Cross dry air cooled with zero cooling water, Dublin direct outside air, St. Ghislain and Eemshaven evaporative, Hamina seawater tunnel). Microsoft reports a global WUE of 0.30 L/kWh and introduced closed loop liquid cooling with zero operational evaporative water for new AI designs from August 2024 onward. AWS reports global WUE down to 0.12 L/kWh and relies primarily on free outside air plus direct evaporative cooling during hot peak hours (about 3% to 6% of the year in temperate climates). Spain's 2026 Royal Decree also pushes new facilities over 10 MW toward ~0.1 L/kWh water efficiency.
- **Green energy disclosures:** Google publishes audited hourly 24/7 Carbon Free Energy percentages by region (ranging from 68% in Frankfurt and Berlin to 79% in London, 87% in Madrid, 96% in Paris, and 98% to 100% in Zurich, Finland, and Stockholm). AWS and Microsoft publish 100% annual renewable energy matching via PPAs and certificates rather than public hourly percentages per campus.

## 2. Historical weather and precipitation (Open-Meteo)

- **Source:** Open-Meteo Historical Weather API (`https://archive-api.open-meteo.com/v1/archive`), backed by ECMWF ERA5-Land (~11 km grid) with ERA5 coastal fallback (~5 day lag behind real time).
- **Variables confirmed:** Hourly `temperature_2m`, `relative_humidity_2m`, `wet_bulb_temperature_2m`, `dew_point_2m`, and `precipitation`; daily `temperature_2m_mean`, `temperature_2m_max`, `relative_humidity_2m_mean`, and `precipitation_sum`.
- **License and limits:** Free, no API key, CC BY 4.0 attribution, non-commercial use only. Free tier allows 10,000 weighted call units per day per IP.
- **Grid deduplication and GitHub Pages size:** Nearby campuses in the same ~11 km ERA5-Land grid cell share identical weather. Deduplicating 90 to 120 campuses yields roughly 45 to 60 unique weather cells:
  - 3 hour intervals (1 year + 5 year averages + daily rainfall): ~10.3 KB gzipped per cell (~0.51 MB gzipped across 50 cells).
  - 6 hour intervals: ~5.4 KB gzipped per cell (~0.27 MB gzipped across 50 cells).
  - Build pipeline API weight for 50 cells (1 year hourly + 5 year daily): ~3,150 call units, comfortably under the 10,000/day free cap.
- **Browser custom pins:** Open-Meteo sends `Access-Control-Allow-Origin: *`, so dropping a custom future pin in the browser can fetch 1 year hourly plus 5 year daily weather directly (~62 call units on the visitor's own IP, under 1.5 seconds) with no backend proxy.

## 3. Country electricity generation mix (12 hour day and night)

- **Primary source (17 of 18 countries):** Fraunhofer ISE Energy-Charts API (`https://api.energy-charts.info/public_power`), free, no API key, CC BY 4.0. Verified for 17 of the 18 countries: `uk`, `ie`, `es`, `fr`, `de`, `nl`, `be`, `lu`, `ch`, `at`, `se`, `no`, `dk`, `fi`, `ee`, `lv`, and `lt`. Rate limit is 2 requests per minute per IP, which rules out browser calls but takes ~10 minutes in a scheduled GitHub Actions build.
- **GB fallback:** Elexon Insights BMRS `FUELHH` API (`https://data.elexon.co.uk/bmrs/api/v1/datasets/FUELHH`), free, no key, official Great Britain half hourly generation outturn by fuel type.
- **Country specific data traps found:**
  - **Estonia (`ee`):** Primary fossil fuel is reported as `Fossil oil shale` (~950 to 1,100 gCO2eq/kWh). Pipeline mapping must explicitly assign it to the high carbon fossil/coal factor (~1,000 gCO2eq/kWh) rather than letting it fall into a generic `other` bucket.
  - **Luxembourg (`lu`):** Imports roughly 76% to 80% of its electricity (mainly via the shared DE-LU bidding zone with Germany), and domestic output is heavily distorted by the 1,296 MW Vianden pumped storage plant. Using raw domestic `lu` generation alone falsely makes Luxembourg look ultra low carbon; using an import adjusted DE-LU proxy (about 80% Germany plus 20% domestic, with an explanatory note) avoids this distortion.
  - **Iceland (`is`):** Not in Energy-Charts or ENTSO-E, and Landsnet's live endpoint only exposes current snapshots without date ranges. Because Iceland's grid is ~99.9% baseload renewable (~71% hydro and ~29% geothermal, ~28 gCO2eq/kWh lifecycle due to volcanic CO2 in geothermal steam), the build script can synthesize Iceland's 730 12 hour periods from Orkustofnun / Statistics Iceland annual hydro and geothermal splits and label it as a statistical baseload model.
- **Payload size:** Prebuilt 12 hour day and night mix across all 18 countries for 365 days (10 fuel categories, including geothermal) is ~0.68 MB raw / ~0.29 MB gzipped, small enough to load upfront.
- **Emission factors:** IPCC AR5 Annex III median lifecycle values (gCO2eq/kWh): coal 820 to 1,000, oil ~650, natural gas 490, biomass 230, solar 41 to 48, hydro 24, wind 11 to 12, nuclear 12. Direct combustion factors (as used by UK NESO) set renewables and nuclear to 0 gCO2/kWh.
- **Method note:** Energy-Charts `public_power` reflects domestic generation (production based) rather than cross border import adjusted consumption.

## 4. Drought susceptibility (5 years) and hosepipe bans

- **Automatable drought days per campus:** Copernicus / JRC European Drought Observatory (EDO) Combined Drought Indicator (CDI v4.1) via OGC WCS GeoTIFF endpoint (`https://drought.emergency.copernicus.eu/api/wcs`). Confirmed to cover all 18 countries (including Iceland, Luxembourg, Estonia, Latvia, and Lithuania) at ~5 km resolution every 10 days (36 dekads/year, 180 slices over 5 years), classifying areas into Watch (rainfall deficit), Warning (soil moisture deficit), and Alert (vegetation stress). Winter snow cover in high latitudes masks soil and vegetation indicators, which should be noted in tooltips. GitHub Actions can sample each campus coordinate and cache past dekads so monthly refreshes only fetch new slices.
- **Browser custom pins fallback:** Because EDO WCS serves whole Europe GeoTIFFs, browser custom pins cannot fetch EDO directly and instead estimate dry spells from the live 5 year Open-Meteo rainfall data plus the nearest water region's restriction history.
- **Hosepipe bans and water restrictions:** No single European API exists. France offers the open VigiEau API (`vigieau.gouv.fr`). The UK (~17 regional water companies, including major 2022 and 2026 Temporary Use Bans), Ireland (Uisce Eireann Water Conservation Orders, including the July to September 2026 order covering Dublin), Spain (river basin confederations such as CHE Ebro for Aragon and Canal de Isabel II for Madrid, plus severe 2022 to 2024 droughts and Spain's 2026 water efficiency decree), and remaining countries are best tracked in a curated, source cited `data/water-restrictions.json` keyed by water authority or river basin.

## 5. Simple 2D zoomable map for GitHub Pages

- **Recommended stack:** MapLibre GL JS locked to flat 2D (`maxPitch: 0`, `dragRotate: false`, `pitchWithRotate: false`) paired with free, keyless **OpenFreeMap** vector tiles (`Positron` light style, hosted on Cloudflare sponsored infrastructure, ~200 to 250 KB client bundle gzipped).
- **Why other options fall short for individual campuses:**
  - Self hosted Europe PMTiles exceed GitHub Pages file (100 MB) and site (1 GB) limits at street zoom (10 to 20 GB).
  - Pure GeoJSON without tiles lacks towns, roads, and rivers when zooming into tight clusters like Dublin, Slough, or Aragon.
  - Public OpenStreetMap raster tiles prohibit heavy production usage and blur on high DPI screens.
- **Country lookup helper:** Bundle a small Natural Earth 50m country boundary TopoJSON (<150 KB gzipped) so custom browser pins immediately detect their country and link to that country's prebuilt 12 hour electricity mix, with graceful offline map fallback.

## 6. Water stress and power grid limits layer (Addition 3)

### WRI Aqueduct 4.0 baseline water stress
- **Source and license:** World Resources Institute Aqueduct 4.0 (`https://www.wri.org/data/aqueduct-global-maps-40-data`, `https://github.com/wri/Aqueduct40`), CC BY 4.0 license.
- **Geometry and fields:** HydroBASINS Level 6 watershed polygons (~750 to 1,000 sub-basins across the 18 countries) with `bws_raw`, `bws_score` (0 to 5), `bws_cat` (-1 arid/low use, 0 low <10%, 1 low to medium 10 to 20%, 2 medium to high 20 to 40%, 3 high 40 to 80%, 4 extremely high >80%), and `bws_label`.
- **Static bundle size:** Clipping once to the 18 countries, keeping only `pfaf_id`, `bws_cat`, `bws_score`, and `bws_label`, simplifying, and quantizing to TopoJSON (`data/water-stress-18.topojson`) yields ~140 to 220 KB gzipped. Because Aqueduct 4.0 is static climatology, it is preprocessed once rather than fetched during every GitHub Actions run, and keeping individual basin polygons lets custom browser pins compute their exact watershed water stress locally via point in polygon lookup.

### Curated power grid bottlenecks (`data/grid-constraints.json`, ~20 KB)
- **Greater Dublin (IE, EirGrid / CRU):** `moratorium_strict` — CRU Decision `CRU/2025236` requires sites >=10 MVA to bring separately metered dispatchable generation or storage and sites >=1 MVA to match 80% annual demand with additional Irish renewables.
- **West London, Slough, and Thames Valley (UK, NESO / SSEN / UKPN):** `severe_bottleneck` — exhausted local 275/400 kV capacity and multi year queues governed by NESO Connections Reform (Gate 2 readiness gating).
- **Amsterdam, Haarlemmermeer, Noord-Holland, and Middenmeer (NL, TenneT / Liander):** `moratorium_strict` — acute grid congestion (`netcongestie`) projected through ~2036 with municipal caps and long waiting lists.
- **Madrid Metro and Aragon (ES, Red Electrica / MITECO):** `severe_bottleneck` — over 83% of Spanish grid nodes saturated; Spain's 2026 Royal Decree (>10 MW data centers) mandates up to 80% hourly matched additional renewables or active demand response plus EU "A" water efficiency (~0.1 L/kWh).
- **Frankfurt and Rhine Main (DE, TenneT / Amprion / Mainova):** `severe_bottleneck` — 6 to 10 year large load connection waits driving builds toward Hanau, Dietzenbach, Rhineland, and Brandenburg.
- **Norway (NO, Statnett):** `moratorium_strict` — Statnett paused new data center grid capacity reservations through mid 2027 after requests exceeded 31 GW against ~25 GW national peak demand.
- **Paris / Ile de France (FR, RTE / Enedis) and Stockholm SE3/SE4 (SE, Svenska kraftnat):** `constrained` — multi GW data center demand and north to south transmission limits.
- **Greater Copenhagen (DK2) and Helsinki / Espoo (FI):** `moderate_upgrade` — reinforcement queues actively managed alongside district waste heat projects.
- **Baltics (EE, LV, LT), Luxembourg (LU), and Iceland (IS):** `structural_small_grid` — small national peak grids (1.4 to 2.5 GW in Baltics), ~76% to 80% import reliance in Luxembourg, and firm hydro/geothermal allocations in Iceland.
- **MapLibre visual pairing:** Render WRI Water Stress as a low opacity fill beneath map labels, and render Power Grid Limits as dashed or hatched outlines plus zone badges above water stress and below campus pins so both overlays can be toggled independently at the same time without clashing.
