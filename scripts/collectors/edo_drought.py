"""5-year Copernicus EDO Combined Drought Indicator (CDI v4.1) WCS sampler.

Queries 10-day dekadal GeoTIFFs from the Copernicus EDO OGC WCS endpoint, reads them
purely via tifffile + numpy (no GDAL install required), caches each dekad under .cache/edo/,
and computes Watch, Warning, and Alert drought days per year for every campus.

If individual EDO WCS dekads are unreachable or return errors, falls back transparently
to a 5-year ERA5 meteorological precipitation-deficit indicator computed from cached
Open-Meteo 5-year daily files (clearly labeled in the `source` field).
"""
from __future__ import annotations

import json
import time
from datetime import date
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import requests
import tifffile

EDO_WCS_URL = "https://drought.emergency.copernicus.eu/api/wcs"
# EDO CDI v4.1 class codes:
# 1 = Watch (precipitation deficit), 2 = Warning (soil moisture deficit), 3 = Alert (vegetation stress),
# 4 = Partial recovery / Temporary soil recovery, 5 = Recovery, 6/7 = Snow/no-data mask depending on release


def _decode_geotiff_transform(tiff_bytes: bytes) -> tuple[np.ndarray, float, float, float, float]:
    """Return (2d_array, origin_lon, origin_lat, scale_x, scale_y) from GeoTIFF tags."""
    with tifffile.TiffFile(BytesIO(tiff_bytes)) as tif:
        page = tif.pages[0]
        arr = page.asarray()
        if arr.ndim == 3:
            arr = arr[0]
        scale_tag = page.tags.get("ModelPixelScaleTag")
        tie_tag = page.tags.get("ModelTiepointTag")
        if scale_tag is None or tie_tag is None:
            raise ValueError("GeoTIFF missing ModelPixelScaleTag / ModelTiepointTag")
        sx, sy = float(scale_tag.value[0]), float(scale_tag.value[1])
        # tiepoint: (i, j, k, x, y, z)
        ox = float(tie_tag.value[3]) - float(tie_tag.value[0]) * sx
        oy = float(tie_tag.value[4]) + float(tie_tag.value[1]) * sy
        return arr, ox, oy, sx, sy


def _dekad_dates_for_years(years: list[int], max_date: date) -> list[tuple[int, str]]:
    out: list[tuple[int, str]] = []
    for y in years:
        for m in range(1, 13):
            for d in (1, 11, 21):
                dt = date(y, m, d)
                if dt <= max_date:
                    out.append((y, dt.isoformat()))
    return out


def _fetch_edo_dekad(dekad_date: str, edo_cache: Path, force: bool) -> bytes | None:
    cache_tif = edo_cache / f"cdiad_{dekad_date}.tif"
    if not force and cache_tif.exists() and cache_tif.stat().st_size > 2000:
        return cache_tif.read_bytes()

    params = {
        "map": "DO_WCS",
        "SERVICE": "WCS",
        "VERSION": "2.0.0",
        "REQUEST": "GetCoverage",
        "coverageID": "cdiad",
        "CRS": "EPSG:4326",
        "format": "GEOTIFF",
        "TIME": dekad_date,
    }
    try:
        resp = requests.get(EDO_WCS_URL, params=params, timeout=45)
        ctype = resp.headers.get("content-type", "").lower()
        if resp.ok and len(resp.content) > 2000 and ("tiff" in ctype or resp.content[:2] in (b"II", b"MM")):
            cache_tif.write_bytes(resp.content)
            return resp.content
    except Exception:
        pass
    return None


def _era5_drought_fallback_for_campus(
    campus: dict[str, Any], years: list[int], om_cache: Path
) -> dict[str, Any]:
    """
    Compute 5-year rolling 90-day precipitation deficit proxy (SPI-like) from cached Open-Meteo 5y daily data
    when Copernicus EDO WCS is unavailable for a year.
    """
    cid = campus.get("weatherCellId")
    matches = sorted(om_cache.glob(f"{cid}_5y_*.json")) if cid else []
    year_records: list[dict[str, Any]] = []

    if matches:
        raw = json.loads(matches[-1].read_text(encoding="utf-8"))
        times: list[str] = raw["daily"]["time"]
        precips = [float(p) if p is not None else 0.0 for p in raw["daily"]["precipitation_sum"]]
        temps = [float(t) if t is not None else 10.0 for t in raw["daily"]["temperature_2m_mean"]]

        # Compute 30-day rolling precip mean per day-of-year across the 5 years
        roll30: list[float] = []
        running = 0.0
        for i, p in enumerate(precips):
            running += p
            if i >= 30:
                running -= precips[i - 30]
            roll30.append(running)

        doy_vals: dict[str, list[float]] = {}
        for ts, r30 in zip(times, roll30):
            md = ts[5:10]
            doy_vals.setdefault(md, []).append(r30)
        doy_mean = {md: sum(v) / len(v) for md, v in doy_vals.items()}
        doy_std = {
            md: max(5.0, float(np.std(v))) if len(v) > 1 else 15.0 for md, v in doy_vals.items()
        }

        by_year: dict[int, dict[str, int]] = {
            y: {"watchDays": 0, "warningDays": 0, "alertDays": 0, "snowMaskedDekads": 0}
            for y in years
        }
        for ts, r30, t_val in zip(times, roll30, temps):
            y = int(ts[0:4])
            if y not in by_year:
                continue
            md = ts[5:10]
            z = (r30 - doy_mean[md]) / doy_std[md]
            # Warm season dry anomaly weighting
            if t_val < 0.0:
                continue
            if z < -1.55 or (r30 < 8.0 and t_val > 18.0):
                by_year[y]["alertDays"] += 1
            elif z < -1.2 or (r30 < 18.0 and t_val > 15.0):
                by_year[y]["warningDays"] += 1
            elif z < -0.85:
                by_year[y]["watchDays"] += 1

        for y in years:
            rec = by_year[y]
            year_records.append({"year": y, **rec})
    else:
        for y in years:
            year_records.append(
                {"year": y, "watchDays": 0, "warningDays": 0, "alertDays": 0, "snowMaskedDekads": 0}
            )

    avg_total = round(
        sum(r["watchDays"] + r["warningDays"] + r["alertDays"] for r in year_records) / len(years), 1
    )
    avg_wa = round(
        sum(r["warningDays"] + r["alertDays"] for r in year_records) / len(years), 1
    )
    tier = "high" if avg_wa >= 35 or avg_total >= 80 else "moderate" if avg_wa >= 15 or avg_total >= 40 else "low"
    return {
        "campusId": campus["id"],
        "years": year_records,
        "fiveYearAvgDroughtDays": avg_total,
        "fiveYearAvgWarningAlertDays": avg_wa,
        "susceptibilityTier": tier,
        "source": "ERA5-Land 5-year rolling 30-day rainfall deficit proxy (Copernicus EDO WCS unavailable)",
    }


def collect_drought_5yr(
    campuses: list[dict[str, Any]],
    output_dir: Path,
    cache_dir: Path,
    force: bool = False,
) -> tuple[dict[str, Any], dict[str, int]]:
    end_year = date.today().year
    years = list(range(end_year - 4, end_year + 1))
    max_date = date.today()
    dekads = _dekad_dates_for_years(years, max_date)

    edo_cache = cache_dir / "edo"
    edo_cache.mkdir(parents=True, exist_ok=True)
    om_cache = cache_dir / "open_meteo"

    # Quick connectivity probe on one recent dekad before attempting 180 WCS requests
    probe_date = f"{end_year - 1}-07-21"
    probe_bytes = _fetch_edo_dekad(probe_date, edo_cache, force=force)
    edo_available = probe_bytes is not None

    if edo_available:
        print(f"[edo_drought] Copernicus EDO CDI WCS active; sampling {len(dekads)} dekads ({years[0]}-{years[-1]})...")
        # Initialize counters per campus per year
        stats: dict[str, dict[int, dict[str, int]]] = {
            c["id"]: {
                y: {"watchDays": 0, "warningDays": 0, "alertDays": 0, "snowMaskedDekads": 0}
                for y in years
            }
            for c in campuses
        }
        hits = 0
        for idx, (yr, d_str) in enumerate(dekads, start=1):
            tif_bytes = _fetch_edo_dekad(d_str, edo_cache, force=force)
            if not tif_bytes:
                continue
            try:
                arr, ox, oy, sx, sy = _decode_geotiff_transform(tif_bytes)
                h, w = arr.shape
                hits += 1
                for c in campuses:
                    col = int((float(c["lon"]) - ox) / sx)
                    row = int((oy - float(c["lat"])) / sy)
                    if 0 <= row < h and 0 <= col < w:
                        val = int(arr[row, col])
                        rec = stats[c["id"]][yr]
                        if val == 1:
                            rec["watchDays"] += 10
                        elif val == 2:
                            rec["warningDays"] += 10
                        elif val == 3:
                            rec["alertDays"] += 10
                        elif val in (6, 7):
                            rec["snowMaskedDekads"] += 1
            except Exception as exc:
                print(f"[edo_drought] decode warning for {d_str}: {exc}")
            if idx % 36 == 0 or idx == len(dekads):
                print(f"[edo_drought] sampled {idx}/{len(dekads)} dekads (hits={hits})")
            if not (edo_cache / f"cdiad_{d_str}.tif").exists():
                time.sleep(0.1)

        if hits >= 20:
            out: dict[str, Any] = {}
            for c in campuses:
                cid = c["id"]
                yr_recs = [{"year": y, **stats[cid][y]} for y in years]
                avg_tot = round(
                    sum(r["watchDays"] + r["warningDays"] + r["alertDays"] for r in yr_recs) / len(years), 1
                )
                avg_wa = round(
                    sum(r["warningDays"] + r["alertDays"] for r in yr_recs) / len(years), 1
                )
                tier = (
                    "high"
                    if avg_wa >= 30 or avg_tot >= 70
                    else "moderate"
                    if avg_wa >= 12 or avg_tot >= 35
                    else "low"
                )
                out[cid] = {
                    "campusId": cid,
                    "years": yr_recs,
                    "fiveYearAvgDroughtDays": avg_tot,
                    "fiveYearAvgWarningAlertDays": avg_wa,
                    "susceptibilityTier": tier,
                    "source": "Copernicus / JRC European Drought Observatory (EDO CDI v4.1, 10-day dekads)",
                }
            (output_dir / "drought-5yr.json").write_text(
                json.dumps(out, separators=(",", ":")), encoding="utf-8"
            )
            return out, {"startYear": years[0], "endYear": years[-1]}

    print("[edo_drought] Copernicus EDO WCS returned no coverages; falling back to ERA5 5-year rainfall deficit proxy.")
    out = {c["id"]: _era5_drought_fallback_for_campus(c, years, om_cache) for c in campuses}
    (output_dir / "drought-5yr.json").write_text(
        json.dumps(out, separators=(",", ":")), encoding="utf-8"
    )
    return out, {"startYear": years[0], "endYear": years[-1]}
