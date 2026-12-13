"""Schema, completeness, provenance, and gzip size validator for public/data/."""
from __future__ import annotations

import gzip
import json
import math
from pathlib import Path
from typing import Any

COVERED_18 = {
    "UK", "IE", "ES", "FR", "DE", "NL", "BE", "LU", "CH", "AT",
    "SE", "NO", "DK", "FI", "IS", "EE", "LV", "LT",
}
VALID_PROVIDERS = {"aws", "azure", "gcp", "custom"}
VALID_ARCHETYPES = {
    "free_air_direct_evap",
    "closed_loop_liquid_chiller",
    "dry_air_cooled",
    "seawater_or_river_loop",
}


def validate_public_data(output_dir: Path) -> list[str]:
    errors: list[str] = []

    required = [
        "campuses.json",
        "grid-mix-12h.json",
        "timeline-12h.json",
        "drought-5yr.json",
        "water-restrictions.json",
        "grid-constraints.json",
        "countries-50m.topojson",
        "water-stress-18.topojson",
        "manifest.json",
    ]
    for fname in required:
        if not (output_dir / fname).exists():
            errors.append(f"Missing required static file: public/data/{fname}")
    if errors:
        return errors

    campuses: list[dict[str, Any]] = json.loads((output_dir / "campuses.json").read_text(encoding="utf-8"))
    grid = json.loads((output_dir / "grid-mix-12h.json").read_text(encoding="utf-8"))
    timeline = json.loads((output_dir / "timeline-12h.json").read_text(encoding="utf-8"))
    drought = json.loads((output_dir / "drought-5yr.json").read_text(encoding="utf-8"))
    bans = json.loads((output_dir / "water-restrictions.json").read_text(encoding="utf-8"))

    seen_ids: set[str] = set()
    weather_cells_seen: set[str] = set()

    for c in campuses:
        cid = c.get("id")
        if not cid or cid in seen_ids:
            errors.append(f"Duplicate or missing campus id: {cid}")
        seen_ids.add(str(cid))

        cc = c.get("countryCode")
        if cc not in COVERED_18:
            errors.append(f"Campus {cid} has out-of-scope countryCode: {cc}")
        if c.get("provider") not in VALID_PROVIDERS:
            errors.append(f"Campus {cid} has invalid provider: {c.get('provider')}")
        if c.get("coolingArchetype") not in VALID_ARCHETYPES:
            errors.append(f"Campus {cid} has invalid coolingArchetype: {c.get('coolingArchetype')}")
        if not c.get("mwConfidence") or not c.get("coordPrecision") or not c.get("coolingSource"):
            errors.append(f"Campus {cid} missing provenance tags")
        if c.get("waterRegionId") not in bans:
            errors.append(f"Campus {cid} references unknown waterRegionId: {c.get('waterRegionId')}")
        if cid not in drought:
            errors.append(f"Campus {cid} missing from drought-5yr.json")

        wcell = c.get("weatherCellId")
        if not wcell or not (output_dir / "weather" / f"{wcell}.json").exists():
            errors.append(f"Campus {cid} missing weather cell file: {wcell}")
        else:
            weather_cells_seen.add(wcell)
            if wcell not in timeline.get("cells", {}):
                errors.append(f"Weather cell {wcell} missing from timeline-12h.json")

    # Verify all 18 countries in grid-mix-12h.json
    grid_countries = grid.get("countries", {})
    for cc in sorted(COVERED_18):
        if cc not in grid_countries:
            errors.append(f"Missing country {cc} in grid-mix-12h.json")
            continue
        ci = grid_countries[cc].get("carbonIntensity", [])
        if len(ci) != 730:
            errors.append(f"Country {cc} expected 730 12h periods, got {len(ci)}")
        if any(v is None or not math.isfinite(float(v)) or float(v) < 0 for v in ci):
            errors.append(f"Country {cc} contains invalid/NaN carbon intensity values")

    # Verify Luxembourg blend & Iceland baseload specifically
    if "LU" in grid_countries and "domesticCarbonIntensity" not in grid_countries["LU"]:
        errors.append("Luxembourg (LU) missing domesticCarbonIntensity beside DE-LU import blend")
    if "IS" in grid_countries:
        is_avg = sum(grid_countries["IS"]["carbonIntensity"]) / max(1, len(grid_countries["IS"]["carbonIntensity"]))
        if not (20 <= is_avg <= 40):
            errors.append(f"Iceland (IS) intensity {is_avg:.1f} outside expected hydro/geothermal baseload range")

    # Measure total raw and gzipped static footprint
    total_raw = 0
    total_gz = 0
    for p in sorted(output_dir.rglob("*")):
        if p.is_file():
            raw_b = p.read_bytes()
            total_raw += len(raw_b)
            total_gz += len(gzip.compress(raw_b))

    print(
        f"[validate] {len(campuses)} campuses, {len(weather_cells_seen)} weather cells, "
        f"{len(grid_countries)} countries | public/data/: {total_raw/1e6:.2f} MB raw / {total_gz/1e6:.2f} MB gzip"
    )
    if total_gz > 4_000_000:
        errors.append(f"public/data/ gzipped size ({total_gz/1e6:.2f} MB) exceeds 4 MB budget")

    for topo_name in ("countries-50m.topojson", "water-stress-18.topojson"):
        gz_kb = len(gzip.compress((output_dir / topo_name).read_bytes())) / 1024
        print(f"[validate] {topo_name}: {gz_kb:.1f} KB gzip")
        if gz_kb > 300:
            errors.append(f"{topo_name} gzipped size ({gz_kb:.1f} KB) exceeds 300 KB budget")

    return errors
