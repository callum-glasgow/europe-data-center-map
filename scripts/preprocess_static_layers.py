#!/usr/bin/env python3
"""
One-time static layer preprocessor for:
1. public/data/countries-50m.topojson (Natural Earth 50m Admin 0 -> 18 European countries)
2. public/data/water-stress-18.topojson (WRI Aqueduct 4.0 HydroBASINS L6 -> 18 countries)

Also saves an exact unsimplified basin lookup helper in .cache/aqueduct_18_basins.json
so scripts/refresh_data.py can run exact point-in-polygon joins for campuses.
"""
from __future__ import annotations

import gzip
import json
import sqlite3
import sys
import zipfile
from pathlib import Path
from typing import Any

import requests
from shapely import wkb
from shapely.geometry import box, shape, mapping
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from lib_topojson import encode_topojson  # noqa: E402

CACHE_DIR = ROOT / ".cache"
OUTPUT_DIR = ROOT / "public" / "data"

NE_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/"
    "master/geojson/ne_50m_admin_0_countries.geojson"
)
AQUEDUCT_ZIP_URL = "https://files.wri.org/aqueduct/aqueduct-4-0-water-risk-data.zip"

# Map Natural Earth ISO_A2 / ADM0_A3 -> our canonical 18 country codes (GB -> UK)
ISO2_TO_CODE18: dict[str, str] = {
    "GB": "UK",
    "IE": "IE",
    "ES": "ES",
    "FR": "FR",
    "DE": "DE",
    "NL": "NL",
    "BE": "BE",
    "LU": "LU",
    "CH": "CH",
    "AT": "AT",
    "SE": "SE",
    "NO": "NO",
    "DK": "DK",
    "FI": "FI",
    "IS": "IS",
    "EE": "EE",
    "LV": "LV",
    "LT": "LT",
}
ADM0_A3_FALLBACK: dict[str, str] = {
    "FRA": "FR",
    "NOR": "NO",
    "GBR": "UK",
}

COUNTRY_NAMES: dict[str, str] = {
    "UK": "United Kingdom",
    "IE": "Ireland",
    "ES": "Spain",
    "FR": "France",
    "DE": "Germany",
    "NL": "Netherlands",
    "BE": "Belgium",
    "LU": "Luxembourg",
    "CH": "Switzerland",
    "AT": "Austria",
    "SE": "Sweden",
    "NO": "Norway",
    "DK": "Denmark",
    "FI": "Finland",
    "IS": "Iceland",
    "EE": "Estonia",
    "LV": "Latvia",
    "LT": "Lithuania",
}

# Bounding box excluding overseas territories (French Guiana, Canary Islands, Svalbard)
EUROPE_CLIP_BOX = box(-25.5, 35.5, 32.0, 71.5)


def download_file(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 1000:
        if dest.suffix == ".zip":
            if zipfile.is_zipfile(dest):
                print(f"[cache hit] {dest.name} ({dest.stat().st_size / 1e6:.1f} MB)")
                return dest
            print(f"[cache invalid] removing truncated {dest.name}")
            dest.unlink()
        else:
            print(f"[cache hit] {dest.name} ({dest.stat().st_size / 1e6:.1f} MB)")
            return dest

    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    for attempt in range(1, 6):
        existing = tmp.stat().st_size if tmp.exists() else 0
        headers = {"Range": f"bytes={existing}-"} if existing > 0 else {}
        print(f"[download attempt {attempt}] {url} (offset={existing / 1e6:.1f} MB) ...")
        with requests.get(url, stream=True, headers=headers, timeout=180) as resp:
            if resp.status_code == 416:
                break
            resp.raise_for_status()
            mode = "ab" if resp.status_code == 206 and existing > 0 else "wb"
            if mode == "wb":
                existing = 0
            content_len = int(resp.headers.get("content-length", 0))
            expected_total = existing + content_len if content_len > 0 else 0
            written = existing
            with tmp.open(mode) as fh:
                for chunk in resp.iter_content(chunk_size=1024 * 512):
                    if chunk:
                        fh.write(chunk)
                        written += len(chunk)
            print(f"[download] reached {written / 1e6:.1f} MB (expected {expected_total / 1e6:.1f} MB)")
            if expected_total == 0 or written >= expected_total:
                if dest.suffix != ".zip" or zipfile.is_zipfile(tmp):
                    tmp.rename(dest)
                    return dest
                print("[download] zip verification failed, retrying cleanly...")
                tmp.unlink(missing_ok=True)
    raise RuntimeError(f"Failed to download complete file from {url}")


def build_countries_topojson() -> tuple[Path, Any]:
    ne_path = download_file(NE_URL, CACHE_DIR / "ne_50m_admin_0_countries.geojson")
    raw = json.loads(ne_path.read_text(encoding="utf-8"))

    country_features: list[tuple[Any, dict[str, Any]]] = []
    geoms_for_union = []
    seen: set[str] = set()

    for feat in raw["features"]:
        props = feat.get("properties", {})
        iso2 = props.get("ISO_A2", "")
        adm3 = props.get("ADM0_A3", "")
        code = ISO2_TO_CODE18.get(iso2) or ADM0_A3_FALLBACK.get(adm3)
        if not code or code in seen:
            continue
        geom = shape(feat["geometry"])
        if not geom.is_valid:
            geom = geom.buffer(0)
        clipped = geom.intersection(EUROPE_CLIP_BOX)
        if clipped.is_empty:
            continue
        seen.add(code)
        geoms_for_union.append(clipped)
        simplified = clipped.simplify(0.02, preserve_topology=True)
        country_features.append((simplified, {"code": code, "name": COUNTRY_NAMES[code]}))

    missing = set(COUNTRY_NAMES.keys()) - seen
    if missing:
        raise RuntimeError(f"Missing countries from Natural Earth: {sorted(missing)}")

    topo = encode_topojson(country_features, object_name="countries", quantization=10000)
    out_path = OUTPUT_DIR / "countries-50m.topojson"
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    text = json.dumps(topo, separators=(",", ":"))
    out_path.write_text(text, encoding="utf-8")
    gz_kb = len(gzip.compress(text.encode("utf-8"))) / 1024
    print(f"[ok] {out_path.name}: {len(country_features)} countries, {len(text)/1024:.1f} KB raw / {gz_kb:.1f} KB gzip")
    return out_path, unary_union(geoms_for_union)


def parse_gpkg_geom(blob: bytes):
    if not blob or len(blob) < 8 or blob[:2] != b"GP":
        return None
    flags = blob[3]
    env_type = (flags >> 1) & 0x07
    env_sizes = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}
    offset = 8 + env_sizes.get(env_type, 0)
    if offset >= len(blob):
        return None
    return wkb.loads(blob[offset:])


def extract_aqueduct_gdb(zip_path: Path) -> Path:
    gdb_dir = CACHE_DIR / "Aq40_Y2023D07M05.gdb"
    if gdb_dir.exists() and any(gdb_dir.glob("*.gdbtable")):
        print(f"[cache hit] {gdb_dir.name}")
        return gdb_dir

    gdb_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "r") as zf:
        gdb_members = [n for n in zf.namelist() if ".gdb/" in n and not n.endswith("/")]
        if not gdb_members:
            raise RuntimeError(f"No .gdb directory found inside {zip_path}")
        print(f"[extract] extracting {len(gdb_members)} FileGDB files to {gdb_dir.name}...")
        for member in gdb_members:
            rel = member.split(".gdb/", 1)[1]
            target = gdb_dir / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(member) as src, target.open("wb") as dst:
                dst.write(src.read())
    return gdb_dir


def build_water_stress_topojson(europe_union: Any) -> Path:
    import pyogrio
    from pyogrio import raw as pyogrio_raw

    zip_path = download_file(AQUEDUCT_ZIP_URL, CACHE_DIR / "aqueduct-4-0-water-risk-data.zip")
    gdb_path = extract_aqueduct_gdb(zip_path)

    layers = pyogrio.list_layers(str(gdb_path))
    layer_names = [str(row[0]) for row in layers]
    print(f"[gdb] available layers: {layer_names}")
    target_layer = next(
        (n for n in layer_names if "baseline" in n.lower() and "annual" in n.lower()),
        layer_names[0],
    )
    info = pyogrio.read_info(str(gdb_path), layer=target_layer)
    fields = list(info["fields"])
    print(f"[gdb] layer={target_layer}, features={info['features']}, bws_fields={[f for f in fields if 'bws' in f.lower() or 'pfaf' in f.lower()]}")

    pfaf_col = next((f for f in fields if f.lower() == "pfaf_id"), "pfaf_id")
    bws_cat_col = next((f for f in fields if f.lower() == "bws_cat"), "bws_cat")
    bws_score_col = next((f for f in fields if f.lower() == "bws_score"), "bws_score")
    bws_label_col = next((f for f in fields if f.lower() == "bws_label"), "bws_label")

    minx, miny, maxx, maxy = europe_union.bounds
    meta, _, wkb_geoms, field_data = pyogrio_raw.read(
        str(gdb_path),
        layer=target_layer,
        columns=[pfaf_col, bws_cat_col, bws_score_col, bws_label_col],
        bbox=(minx, miny, maxx, maxy),
    )
    col_names = list(meta["fields"])
    col_map = {name: field_data[idx] for idx, name in enumerate(col_names)}

    basin_features: list[tuple[Any, dict[str, Any]]] = []
    exact_lookup_features: list[dict[str, Any]] = []

    for i in range(len(wkb_geoms)):
        blob = wkb_geoms[i]
        if blob is None:
            continue
        geom = wkb.loads(bytes(blob))
        if geom is None or geom.is_empty:
            continue
        if not geom.is_valid:
            geom = geom.buffer(0)
        if not geom.intersects(europe_union):
            continue
        clipped = geom.intersection(europe_union)
        if clipped.is_empty:
            continue

        raw_pfaf = col_map[pfaf_col][i]
        raw_cat = col_map[bws_cat_col][i]
        raw_score = col_map[bws_score_col][i]
        raw_label = col_map[bws_label_col][i]

        cat_int = -1 if raw_cat is None or str(raw_cat) == "nan" else int(float(raw_cat))
        score_flt = 0.0 if raw_score is None or str(raw_score) == "nan" else round(float(raw_score), 2)
        label_str = "No Data" if raw_label is None or str(raw_label) == "nan" else str(raw_label)

        props = {
            "pfaf_id": str(raw_pfaf),
            "bws_cat": cat_int,
            "bws_score": score_flt,
            "bws_label": label_str,
        }
        if clipped.area < 0.003:
            continue
        simp = clipped.simplify(0.055, preserve_topology=True)
        if not simp.is_empty and simp.area >= 0.003:
            basin_features.append((simp, props))
            exact_lookup_features.append(
                {
                    "type": "Feature",
                    "properties": props,
                    "geometry": mapping(clipped.simplify(0.015, preserve_topology=True)),
                }
            )

    print(f"[aqueduct] retained {len(basin_features)} basins inside 18 European countries")

    topo = encode_topojson(basin_features, object_name="basins", quantization=10000)
    out_path = OUTPUT_DIR / "water-stress-18.topojson"
    text = json.dumps(topo, separators=(",", ":"))
    out_path.write_text(text, encoding="utf-8")
    gz_kb = len(gzip.compress(text.encode("utf-8"))) / 1024
    print(f"[ok] {out_path.name}: {len(basin_features)} basins, {len(text)/1024:.1f} KB raw / {gz_kb:.1f} KB gzip")

    lookup_cache = CACHE_DIR / "aqueduct_18_basins.geojson"
    lookup_cache.write_text(
        json.dumps({"type": "FeatureCollection", "features": exact_lookup_features}), encoding="utf-8"
    )
    return out_path


def main() -> int:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    _, europe_union = build_countries_topojson()
    build_water_stress_topojson(europe_union)
    return 0


if __name__ == "__main__":
    sys.exit(main())
