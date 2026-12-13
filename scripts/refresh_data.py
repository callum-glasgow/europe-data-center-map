#!/usr/bin/env python3
"""
Local data refresh CLI for European Data Center Environmental Explorer.

Usage:
  python3 scripts/refresh_data.py --all
  python3 scripts/refresh_data.py --weather --step-hours 3
  python3 scripts/refresh_data.py --grid
  python3 scripts/refresh_data.py --drought
  python3 scripts/refresh_data.py --validate
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from shapely.geometry import Point, shape

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from collectors.edo_drought import collect_drought_5yr  # noqa: E402
from collectors.energy_charts import collect_grid_mix_12h  # noqa: E402
from collectors.open_meteo import collect_weather_and_timeline  # noqa: E402
from collectors.validate import validate_public_data  # noqa: E402

CURATED_DIR = ROOT / "data" / "curated"
OUTPUT_DIR = ROOT / "public" / "data"
CACHE_DIR = ROOT / ".cache"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Refresh static datasets locally into public/data/."
    )
    parser.add_argument("--all", action="store_true", help="Run all collectors and validation")
    parser.add_argument("--weather", action="store_true", help="Refresh Open-Meteo weather cells & timeline")
    parser.add_argument("--grid", action="store_true", help="Refresh 18-country 12h electricity mix")
    parser.add_argument("--drought", action="store_true", help="Refresh 5-year Copernicus EDO drought days")
    parser.add_argument("--validate", action="store_true", help="Validate public/data/ schemas & gzip sizes")
    parser.add_argument("--step-hours", type=int, choices=[3, 6], default=3, help="Weather interval (3 or 6)")
    parser.add_argument("--force", action="store_true", help="Ignore local cache under .cache/")
    return parser.parse_args()


def enrich_campuses_with_aqueduct(campuses: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Run spatial join against cached WRI Aqueduct 4.0 HydroBASINS polygons."""
    basins_file = CACHE_DIR / "aqueduct_18_basins.geojson"
    if not basins_file.exists():
        print("[enrich] aqueduct_18_basins.geojson not found — run scripts/preprocess_static_layers.py first.")
        return campuses

    fc = json.loads(basins_file.read_text(encoding="utf-8"))
    prepared = [(shape(f["geometry"]), f["properties"]) for f in fc["features"]]

    matched = 0
    for c in campuses:
        pt = Point(float(c["lon"]), float(c["lat"]))
        hit = None
        for geom, props in prepared:
            bx0, by0, bx1, by1 = geom.bounds
            if bx0 <= pt.x <= bx1 and by0 <= pt.y <= by1 and geom.contains(pt):
                hit = props
                break
        if hit is None:
            # Nearest basin within 0.2 deg for coastal sites (e.g., Hamina, Dublin coast)
            best_d = 0.25
            for geom, props in prepared:
                d = geom.distance(pt)
                if d < best_d:
                    best_d = d
                    hit = props
        if hit:
            matched += 1
            c["waterStress"] = {
                "basinId": str(hit["pfaf_id"]),
                "bwsCat": int(hit["bws_cat"]),
                "bwsScore": round(float(hit["bws_score"]), 2),
                "bwsLabel": str(hit["bws_label"]),
            }
        else:
            c["waterStress"] = {
                "basinId": None,
                "bwsCat": None,
                "bwsScore": None,
                "bwsLabel": "Coastal / No Basin Data",
            }
    print(f"[enrich] WRI Aqueduct 4.0 spatial join matched {matched}/{len(campuses)} campuses")
    return campuses


def sync_curated_static_files() -> None:
    for fname in ("water-restrictions.json", "grid-constraints.json"):
        src = CURATED_DIR / fname
        if src.exists():
            shutil.copyfile(src, OUTPUT_DIR / fname)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)
    args = parse_args()
    if not any([args.all, args.weather, args.grid, args.drought, args.validate]):
        print("No action specified. Pass --all, --weather, --grid, --drought, or --validate.")
        return 1

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    run_weather = args.all or args.weather
    run_grid = args.all or args.grid
    run_drought = args.all or args.drought
    run_validate = args.all or args.validate

    campuses: list[dict[str, Any]] = json.loads(
        (CURATED_DIR / "campuses.json").read_text(encoding="utf-8")
    )

    manifest_path = OUTPUT_DIR / "manifest.json"
    manifest: dict[str, Any] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    )

    if run_weather or run_grid or run_drought:
        sync_curated_static_files()
        campuses = enrich_campuses_with_aqueduct(campuses)

    if run_weather:
        campuses, timeline, weather_window = collect_weather_and_timeline(
            campuses, OUTPUT_DIR, CACHE_DIR, step_hours=args.step_hours, force=args.force
        )
        manifest["weatherWindow"] = {**weather_window, "stepHours": args.step_hours}
        manifest["weatherCellCount"] = len(timeline["cells"])
        (OUTPUT_DIR / "campuses.json").write_text(
            json.dumps(campuses, separators=(",", ":")), encoding="utf-8"
        )
    elif (OUTPUT_DIR / "campuses.json").exists() and (run_grid or run_drought):
        # Preserve existing weatherCellId if weather wasn't re-run
        existing = {
            c["id"]: c.get("weatherCellId")
            for c in json.loads((OUTPUT_DIR / "campuses.json").read_text(encoding="utf-8"))
        }
        for c in campuses:
            if c["id"] in existing:
                c["weatherCellId"] = existing[c["id"]]
        (OUTPUT_DIR / "campuses.json").write_text(
            json.dumps(campuses, separators=(",", ":")), encoding="utf-8"
        )

    if run_grid:
        w_win = manifest.get("weatherWindow")
        if not w_win:
            raise RuntimeError("Run --weather (or --all) first so grid dates align with weatherWindow.")
        collect_grid_mix_12h(
            OUTPUT_DIR, CACHE_DIR, w_win["startDate"], w_win["endDate"], force=args.force
        )
        manifest["gridWindow"] = {"startDate": w_win["startDate"], "endDate": w_win["endDate"]}

    if run_drought:
        _, drought_window = collect_drought_5yr(campuses, OUTPUT_DIR, CACHE_DIR, force=args.force)
        manifest["droughtWindow"] = drought_window

    if run_weather or run_grid or run_drought:
        manifest["generatedAt"] = datetime.now(timezone.utc).isoformat()
        manifest["campusCount"] = len(campuses)
        manifest["countryCount"] = 18
        manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    if run_validate:
        errors = validate_public_data(OUTPUT_DIR)
        if errors:
            print("[validate] FAILED with errors:")
            for e in errors:
                print(f"  - {e}")
            return 1
        print("[validate] PASSED all schema, completeness, and size checks.")

    return 0


if __name__ == "__main__":
    sys.exit(main())
