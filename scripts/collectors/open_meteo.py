"""Open-Meteo ERA5-Land weather cell deduplicator and collector."""
from __future__ import annotations

import json
import math
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import requests

OPEN_METEO_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"


def _cell_key_from_coords(lat: float, lon: float) -> tuple[str, float, float]:
    """Group campuses into ~0.1 deg (~11 km) ERA5-Land buckets before fetching."""
    qlat = round(lat, 1)
    qlon = round(lon, 1)
    lat_s = f"{qlat:.1f}".replace("-", "m").replace(".", "p")
    lon_s = f"{qlon:.1f}".replace("-", "m").replace(".", "p")
    return f"c_{lat_s}_{lon_s}", qlat, qlon


def _classify_cooling_band(dry_c: float, wet_c: float) -> int:
    if wet_c > 22.0 or dry_c > 32.0:
        return 2
    if dry_c > 24.0 or wet_c > 18.0:
        return 1
    return 0


def _stull_wet_bulb(temp_c: float, rh: float) -> float:
    rh_c = max(5.0, min(100.0, rh))
    t = temp_c
    return (
        t * math.atan(0.151977 * math.sqrt(rh_c + 8.313659))
        + math.atan(t + rh_c)
        - math.atan(rh_c - 1.676331)
        + 0.00391838 * (rh_c ** 1.5) * math.atan(0.023101 * rh_c)
        - 4.686035
    )


def _fetch_json_with_retry(url: str, params: dict[str, Any], max_retries: int = 5) -> dict[str, Any]:
    for attempt in range(1, max_retries + 1):
        resp = requests.get(url, params=params, timeout=60)
        if resp.status_code == 429:
            wait = min(60, 5 * attempt)
            print(f"[open_meteo] 429 rate-limited, sleeping {wait}s...")
            time.sleep(wait)
            continue
        if resp.status_code >= 500:
            wait = min(30, 3 * attempt)
            print(f"[open_meteo] {resp.status_code} server error, retrying in {wait}s...")
            time.sleep(wait)
            continue
        resp.raise_for_status()
        return resp.json()
    raise RuntimeError(f"Open-Meteo request failed after {max_retries} attempts: {params}")


def _compute_five_year_baseline(daily: dict[str, Any]) -> dict[str, Any]:
    times: list[str] = daily["time"]
    temps: list[float | None] = daily["temperature_2m_mean"]
    rhs: list[float | None] = daily["relative_humidity_2m_mean"]
    precips: list[float | None] = daily["precipitation_sum"]

    m_temp = [[] for _ in range(12)]
    m_rh = [[] for _ in range(12)]
    m_precip_by_ym: dict[tuple[int, int], float] = {}

    for ts, t, r, p in zip(times, temps, rhs, precips):
        y = int(ts[0:4])
        m = int(ts[5:7]) - 1
        if t is not None:
            m_temp[m].append(float(t))
        if r is not None:
            m_rh[m].append(float(r))
        if p is not None:
            m_precip_by_ym[(y, m)] = m_precip_by_ym.get((y, m), 0.0) + float(p)

    monthly_temp = [round(sum(v) / len(v), 1) if v else 0.0 for v in m_temp]
    monthly_rh = [round(sum(v) / len(v), 1) if v else 0.0 for v in m_rh]
    monthly_precip = []
    for m in range(12):
        vals = [val for (yr, mo), val in m_precip_by_ym.items() if mo == m]
        monthly_precip.append(round(sum(vals) / len(vals), 1) if vals else 0.0)

    all_t = [float(x) for x in temps if x is not None]
    all_r = [float(x) for x in rhs if x is not None]
    return {
        "annualMeanTemp": round(sum(all_t) / len(all_t), 1) if all_t else 0.0,
        "annualMeanRh": round(sum(all_r) / len(all_r), 1) if all_r else 0.0,
        "annualPrecipMm": round(sum(monthly_precip), 1),
        "monthlyMeanTemp": monthly_temp,
        "monthlyMeanRh": monthly_rh,
        "monthlyPrecipMm": monthly_precip,
    }


def collect_weather_and_timeline(
    campuses: list[dict[str, Any]],
    output_dir: Path,
    cache_dir: Path,
    step_hours: int = 3,
    force: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, str]]:
    """
    Deduplicate campuses into ~11 km ERA5-Land cells, fetch 1yr hourly + 5yr daily weather
    from Open-Meteo, write public/data/weather/{cellId}.json and public/data/timeline-12h.json.
    """
    end_dt = date.today() - timedelta(days=7)
    start_dt = end_dt - timedelta(days=364)  # exact 365 days inclusive
    start_5y = date(end_dt.year - 5, end_dt.month, min(end_dt.day, 28))

    start_str = start_dt.isoformat()
    end_str = end_dt.isoformat()
    start_5y_str = start_5y.isoformat()

    weather_out = output_dir / "weather"
    weather_out.mkdir(parents=True, exist_ok=True)
    om_cache = cache_dir / "open_meteo"
    om_cache.mkdir(parents=True, exist_ok=True)

    # Group campuses by rounded 0.1 deg weather cell
    cells: dict[str, tuple[float, float]] = {}
    for c in campuses:
        cid, qlat, qlon = _cell_key_from_coords(float(c["lat"]), float(c["lon"]))
        c["weatherCellId"] = cid
        if cid not in cells:
            cells[cid] = (qlat, qlon)

    print(
        f"[open_meteo] {len(campuses)} campuses deduplicated into {len(cells)} ERA5-Land cells "
        f"({start_str} to {end_str}, step={step_hours}h)"
    )

    timeline_cells: dict[str, Any] = {}
    cell_items = sorted(cells.items())

    for idx, (cid, (lat, lon)) in enumerate(cell_items, start=1):
        cache_1y = om_cache / f"{cid}_1y_{start_str}_{end_str}.json"
        cache_5y = om_cache / f"{cid}_5y_{start_5y_str}_{end_str}.json"

        if not force and cache_1y.exists():
            data_1y = json.loads(cache_1y.read_text(encoding="utf-8"))
        else:
            data_1y = _fetch_json_with_retry(
                OPEN_METEO_ARCHIVE_URL,
                {
                    "latitude": lat,
                    "longitude": lon,
                    "start_date": start_str,
                    "end_date": end_str,
                    "hourly": "temperature_2m,relative_humidity_2m,wet_bulb_temperature_2m",
                    "daily": "precipitation_sum",
                    "timezone": "UTC",
                },
            )
            cache_1y.write_text(json.dumps(data_1y), encoding="utf-8")
            time.sleep(0.25)

        if not force and cache_5y.exists():
            data_5y = json.loads(cache_5y.read_text(encoding="utf-8"))
        else:
            data_5y = _fetch_json_with_retry(
                OPEN_METEO_ARCHIVE_URL,
                {
                    "latitude": lat,
                    "longitude": lon,
                    "start_date": start_5y_str,
                    "end_date": end_str,
                    "daily": "temperature_2m_mean,relative_humidity_2m_mean,precipitation_sum",
                    "timezone": "UTC",
                },
            )
            cache_5y.write_text(json.dumps(data_5y), encoding="utf-8")
            time.sleep(0.25)

        hourly = data_1y["hourly"]
        h_temps = hourly["temperature_2m"]
        h_rhs = hourly["relative_humidity_2m"]
        h_wbs = hourly.get("wet_bulb_temperature_2m") or [None] * len(h_temps)

        # Clean nulls via nearest neighbor / Stull approximation
        clean_t: list[float] = []
        clean_rh: list[float] = []
        clean_wb: list[float] = []
        last_t = 12.0
        last_rh = 70.0
        for t_val, r_val, w_val in zip(h_temps, h_rhs, h_wbs):
            tv = float(t_val) if t_val is not None else last_t
            rv = float(r_val) if r_val is not None else last_rh
            wv = float(w_val) if w_val is not None else _stull_wet_bulb(tv, rv)
            last_t, last_rh = tv, rv
            clean_t.append(tv)
            clean_rh.append(rv)
            clean_wb.append(wv)

        # Subsample every step_hours (3 or 6)
        temp10 = [int(round(clean_t[i] * 10)) for i in range(0, len(clean_t), step_hours)]
        rh_int = [int(round(max(0.0, min(100.0, clean_rh[i])))) for i in range(0, len(clean_rh), step_hours)]
        wb10 = [int(round(clean_wb[i] * 10)) for i in range(0, len(clean_wb), step_hours)]

        daily_p_raw = data_1y["daily"]["precipitation_sum"]
        daily_precip10 = [int(round((float(p) if p is not None else 0.0) * 10)) for p in daily_p_raw[:365]]

        baseline = _compute_five_year_baseline(data_5y["daily"])

        cell_payload = {
            "cellId": cid,
            "snappedLat": round(float(data_1y.get("latitude", lat)), 4),
            "snappedLon": round(float(data_1y.get("longitude", lon)), 4),
            "startDate": start_str,
            "endDate": end_str,
            "stepHours": step_hours,
            "temp10": temp10,
            "rh": rh_int,
            "wetBulb10": wb10,
            "dailyPrecip10": daily_precip10,
            "fiveYearBaseline": baseline,
        }
        (weather_out / f"{cid}.json").write_text(
            json.dumps(cell_payload, separators=(",", ":")), encoding="utf-8"
        )

        # Build 730-period 12h timeline summary (Day 06-18 UTC, Night 18-06 UTC)
        num_days = min(365, len(clean_t) // 24)
        mean_t10: list[int] = []
        peak_wb10: list[int] = []
        max_band: list[int] = []

        for d in range(num_days):
            base = d * 24
            # Day: hours 06..17
            day_t = clean_t[base + 6 : base + 18]
            day_wb = clean_wb[base + 6 : base + 18]
            mean_t10.append(int(round((sum(day_t) / len(day_t)) * 10)))
            peak_wb10.append(int(round(max(day_wb) * 10)))
            max_band.append(max(_classify_cooling_band(t, w) for t, w in zip(day_t, day_wb)))

            # Night: hours 00..05 + 18..23 of day d
            night_t = clean_t[base : base + 6] + clean_t[base + 18 : base + 24]
            night_wb = clean_wb[base : base + 6] + clean_wb[base + 18 : base + 24]
            mean_t10.append(int(round((sum(night_t) / len(night_t)) * 10)))
            peak_wb10.append(int(round(max(night_wb) * 10)))
            max_band.append(max(_classify_cooling_band(t, w) for t, w in zip(night_t, night_wb)))

        timeline_cells[cid] = {
            "meanTemp10": mean_t10,
            "peakWetBulb10": peak_wb10,
            "maxCoolingBand": max_band,
        }
        if idx % 10 == 0 or idx == len(cell_items):
            print(f"[open_meteo] processed {idx}/{len(cell_items)} cells")

    timeline_payload = {
        "startDate": start_str,
        "endDate": end_str,
        "days": 365,
        "periodsPerDay": 2,
        "cells": timeline_cells,
    }
    (output_dir / "timeline-12h.json").write_text(
        json.dumps(timeline_payload, separators=(",", ":")), encoding="utf-8"
    )
    return campuses, timeline_payload, {"startDate": start_str, "endDate": end_str}
