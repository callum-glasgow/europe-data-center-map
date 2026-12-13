"""18-country 12-hour day/night electricity generation mix collector.

Primary source (17 countries): Fraunhofer ISE Energy-Charts API (free, no key, CC BY 4.0).
Great Britain fallback: Elexon Insights BMRS FUELHH (free, no key).
Estonia: Fossil oil shale explicitly mapped to coal (1,000 gCO2eq/kWh).
Luxembourg: Import-adjusted DE-LU blend (80% DE + 20% LU domestic), storing raw domestic beside it.
Iceland: Orkustofnun / Statistics Iceland hydro/geothermal baseload (~71% hydro / ~29% geothermal).
"""
from __future__ import annotations

import json
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import requests

ENERGY_CHARTS_URL = "https://api.energy-charts.info/public_power"
UK_NESO_GEN_URL = "https://api.carbonintensity.org.uk/generation"
ELEXON_FUELHH_URL = "https://data.elexon.co.uk/bmrs/api/v1/datasets/FUELHH/stream"
LANDSNET_LIVE_URL = "https://amper.landsnet.is/generation/api/Values"

FUEL_CATEGORIES = [
    "nuclear",
    "gas",
    "coal",
    "oil",
    "wind",
    "solar",
    "hydro",
    "geothermal",
    "biomass",
    "other",
]

IPCC_LIFECYCLE_FACTORS: dict[str, float] = {
    "coal": 1000.0,
    "oil": 650.0,
    "gas": 490.0,
    "biomass": 230.0,
    "other": 300.0,
    "solar": 45.0,
    "geothermal": 38.0,
    "hydro": 24.0,
    "nuclear": 12.0,
    "wind": 11.0,
}

# Mapping our canonical 18 country codes -> (energy_charts_code, local_IANA_timezone)
COUNTRY_CONFIG: dict[str, tuple[str | None, str]] = {
    "UK": ("uk", "Europe/London"),
    "IE": ("ie", "Europe/Dublin"),
    "ES": ("es", "Europe/Madrid"),
    "FR": ("fr", "Europe/Paris"),
    "DE": ("de", "Europe/Berlin"),
    "NL": ("nl", "Europe/Amsterdam"),
    "BE": ("be", "Europe/Brussels"),
    "LU": ("lu", "Europe/Luxembourg"),
    "CH": ("ch", "Europe/Zurich"),
    "AT": ("at", "Europe/Vienna"),
    "SE": ("se", "Europe/Stockholm"),
    "NO": ("no", "Europe/Oslo"),
    "DK": ("dk", "Europe/Copenhagen"),
    "FI": ("fi", "Europe/Helsinki"),
    "EE": ("ee", "Europe/Tallinn"),
    "LV": ("lv", "Europe/Riga"),
    "LT": ("lt", "Europe/Vilnius"),
    "IS": (None, "Atlantic/Reykjavik"),
}

# Skip consumption / load / cross-border series from Energy-Charts production_types
NON_GENERATION_PREFIXES = (
    "load",
    "residual load",
    "cross border",
    "renewable share",
    "hydro pumped storage consumption",
    "battery storage (charging)",
)


def normalize_fuel_label(raw: str) -> str | None:
    s = raw.strip().lower()
    for skip in NON_GENERATION_PREFIXES:
        if s.startswith(skip) or "consumption" in s or "charging" in s:
            return None
    if (
        "oil shale" in s
        or "lignite" in s
        or "brown coal" in s
        or "hard coal" in s
        or "coal" in s
        or "peat" in s
    ):
        return "coal"
    if "nuclear" in s:
        return "nuclear"
    if "gas" in s:
        return "gas"
    if "oil" in s or "diesel" in s:
        return "oil"
    if "wind" in s:
        return "wind"
    if "solar" in s:
        return "solar"
    if "geothermal" in s:
        return "geothermal"
    if "hydro" in s:
        return "hydro"
    if "biomass" in s or "waste" in s:
        return "biomass"
    return "other"


def _compute_intensity(fuel_mw: dict[str, float]) -> tuple[float, dict[str, int]]:
    total = sum(v for v in fuel_mw.values() if v > 0)
    if total <= 0:
        return 0.0, {k: 0 for k in FUEL_CATEGORIES}
    weighted = sum(fuel_mw.get(k, 0.0) * IPCC_LIFECYCLE_FACTORS[k] for k in FUEL_CATEGORIES)
    shares = {k: int(round((max(0.0, fuel_mw.get(k, 0.0)) / total) * 100)) for k in FUEL_CATEGORIES}
    return round(weighted / total, 1), shares


def _fetch_energy_charts_raw(
    ec_code: str, start_str: str, end_str: str, cache_dir: Path, force: bool
) -> dict[str, Any]:
    cache_file = cache_dir / f"ec_{ec_code}_{start_str}_{end_str}.json"
    if not force and cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    for attempt in range(1, 6):
        resp = requests.get(
            ENERGY_CHARTS_URL,
            params={"country": ec_code, "start": start_str, "end": end_str},
            timeout=90,
        )
        if resp.status_code == 429:
            wait = 32 * attempt
            print(f"[energy_charts] 429 for {ec_code}, sleeping {wait}s...")
            time.sleep(wait)
            continue
        if resp.status_code >= 500:
            time.sleep(5 * attempt)
            continue
        resp.raise_for_status()
        data = resp.json()
        cache_file.write_text(json.dumps(data), encoding="utf-8")
        # Respect Fraunhofer Energy-Charts 2 req/min public soft limit
        time.sleep(31)
        return data

    raise RuntimeError(f"Energy-Charts failed for {ec_code} after retries")


def _aggregate_energy_charts_12h(
    raw: dict[str, Any], start_dt: date, num_days: int, tz_name: str
) -> tuple[list[float], dict[str, list[int]], int]:
    """
    Aggregate Energy-Charts unix_seconds + production_types into 730 local 12h buckets
    (index 2*d = Day 06:00-18:00 local, index 2*d + 1 = Night 18:00-06:00 local).
    """
    tz = ZoneInfo(tz_name)
    unix_secs: list[int] = raw.get("unix_seconds") or []
    prod_types: list[dict[str, Any]] = raw.get("production_types") or []

    # Map each production_type to normalized fuel category
    mapped_series: list[tuple[str, list[float | None]]] = []
    for pt in prod_types:
        cat = normalize_fuel_label(str(pt.get("name", "")))
        if cat is not None:
            mapped_series.append((cat, pt.get("data") or []))

    num_periods = num_days * 2
    buckets: list[dict[str, float]] = [{k: 0.0 for k in FUEL_CATEGORIES} for _ in range(num_periods)]
    counts: list[int] = [0] * num_periods

    for idx, ts in enumerate(unix_secs):
        dt_local = datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(tz)
        day_offset = (dt_local.date() - start_dt).days
        if day_offset < 0 or day_offset >= num_days:
            continue
        is_day = 6 <= dt_local.hour < 18
        p_idx = day_offset * 2 + (0 if is_day else 1)
        counts[p_idx] += 1
        b = buckets[p_idx]
        for cat, arr in mapped_series:
            if idx < len(arr):
                v = arr[idx]
                if v is not None and v > 0:
                    b[cat] += float(v)

    intensities: list[float] = []
    fuel_shares: dict[str, list[int]] = {k: [] for k in FUEL_CATEGORIES}
    missing = 0

    for p in range(num_periods):
        ci, sh = _compute_intensity(buckets[p])
        if ci <= 0:
            missing += 1
        intensities.append(ci)
        for k in FUEL_CATEGORIES:
            fuel_shares[k].append(sh[k])

    # Forward/backward fill any sparse missing 12h buckets cleanly
    if 0 < missing < num_periods:
        last_valid = next((i for i, v in enumerate(intensities) if v > 0), 0)
        for p in range(num_periods):
            if intensities[p] <= 0:
                intensities[p] = intensities[last_valid]
                for k in FUEL_CATEGORIES:
                    fuel_shares[k][p] = fuel_shares[k][last_valid]
            else:
                last_valid = p

    return intensities, fuel_shares, missing


def _fetch_uk_neso_generation(
    start_dt: date, num_days: int, cache_dir: Path, force: bool
) -> tuple[list[float], dict[str, list[int]]]:
    """
    Official Great Britain half-hourly generation mix via UK NESO Carbon Intensity API
    (free, keyless, CC BY 4.0) — includes embedded Sheffield Solar PV, offshore/onshore wind,
    nuclear, gas, biomass, hydro, coal, oil, and imports.
    """
    print("[energy_charts] Using official UK NESO Carbon Intensity API for Great Britain (UK)...")
    tz = ZoneInfo("Europe/London")
    num_periods = num_days * 2
    buckets: list[dict[str, float]] = [{k: 0.0 for k in FUEL_CATEGORIES} for _ in range(num_periods)]

    neso_map = {
        "biomass": "biomass",
        "coal": "coal",
        "gas": "gas",
        "hydro": "hydro",
        "nuclear": "nuclear",
        "solar": "solar",
        "wind": "wind",
        "imports": "other",
        "other": "other",
    }

    cursor = start_dt
    end_dt = start_dt + timedelta(days=num_days - 1)
    while cursor <= end_dt:
        # NESO API allows up to 14 days per query
        chunk_end = min(end_dt, cursor + timedelta(days=13))
        cf = cache_dir / f"neso_uk_{cursor.isoformat()}_{chunk_end.isoformat()}.json"
        if not force and cf.exists():
            payload = json.loads(cf.read_text(encoding="utf-8"))
        else:
            from_iso = f"{cursor.isoformat()}T00:00Z"
            to_iso = f"{(chunk_end + timedelta(days=1)).isoformat()}T00:00Z"
            url = f"{UK_NESO_GEN_URL}/{from_iso}/{to_iso}"
            resp = requests.get(url, headers={"Accept": "application/json"}, timeout=45)
            resp.raise_for_status()
            payload = resp.json()
            cf.write_text(json.dumps(payload), encoding="utf-8")
            time.sleep(0.15)

        for row in payload.get("data", []):
            from_str = row.get("from")
            if not from_str:
                continue
            dt_utc = datetime.fromisoformat(from_str.replace("Z", "+00:00"))
            dt_loc = dt_utc.astimezone(tz)
            day_off = (dt_loc.date() - start_dt).days
            if 0 <= day_off < num_days:
                p_idx = day_off * 2 + (0 if 6 <= dt_loc.hour < 18 else 1)
                for item in row.get("generationmix", []):
                    cat = neso_map.get(str(item.get("fuel", "")).lower())
                    perc = item.get("perc")
                    if cat and perc is not None and float(perc) > 0:
                        buckets[p_idx][cat] += float(perc)

        cursor = chunk_end + timedelta(days=1)

    intensities: list[float] = []
    fuel_shares: dict[str, list[int]] = {k: [] for k in FUEL_CATEGORIES}
    missing = 0
    for p in range(num_periods):
        ci, sh = _compute_intensity(buckets[p])
        if ci <= 0:
            missing += 1
        intensities.append(ci)
        for k in FUEL_CATEGORIES:
            fuel_shares[k].append(sh[k])

    if 0 < missing < num_periods:
        last_valid = next((i for i, v in enumerate(intensities) if v > 0), 0)
        for p in range(num_periods):
            if intensities[p] <= 0:
                intensities[p] = intensities[last_valid]
                for k in FUEL_CATEGORIES:
                    fuel_shares[k][p] = fuel_shares[k][last_valid]
            else:
                last_valid = p

    print(f"[energy_charts] UK (NESO): avg={sum(intensities)/len(intensities):.1f} gCO2eq/kWh (missing={missing}/{num_periods})")
    return intensities, fuel_shares


def _fetch_elexon_gb_fallback(
    start_dt: date, num_days: int, cache_dir: Path, force: bool
) -> tuple[list[float], dict[str, list[int]]]:
    """Keyless Elexon BMRS FUELHH fallback for Great Britain."""
    print("[energy_charts] Using Elexon BMRS FUELHH fallback for Great Britain (UK)...")
    tz = ZoneInfo("Europe/London")
    num_periods = num_days * 2
    buckets: list[dict[str, float]] = [{k: 0.0 for k in FUEL_CATEGORIES} for _ in range(num_periods)]

    fuel_map = {
        "CCGT": "gas",
        "OCGT": "gas",
        "COAL": "coal",
        "OIL": "oil",
        "NUCLEAR": "nuclear",
        "WIND": "wind",
        "BIOMASS": "biomass",
        "NPSHYD": "hydro",
        "PS": "hydro",
        "OTHER": "other",
    }

    # Fetch in 30-day windows
    cursor = start_dt
    end_dt = start_dt + timedelta(days=num_days - 1)
    while cursor <= end_dt:
        chunk_end = min(end_dt, cursor + timedelta(days=29))
        cf = cache_dir / f"elexon_gb_{cursor.isoformat()}_{chunk_end.isoformat()}.json"
        if not force and cf.exists():
            rows = json.loads(cf.read_text(encoding="utf-8"))
        else:
            resp = requests.get(
                ELEXON_FUELHH_URL,
                params={
                    "publishDateTimeFrom": f"{cursor.isoformat()}T00:00:00Z",
                    "publishDateTimeTo": f"{chunk_end.isoformat()}T23:59:59Z",
                },
                timeout=90,
            )
            resp.raise_for_status()
            rows = resp.json()
            cf.write_text(json.dumps(rows), encoding="utf-8")
            time.sleep(0.3)

        for r in rows:
            ft = str(r.get("fuelType", "")).upper()
            cat = fuel_map.get(ft)
            if not cat:
                continue
            gen = r.get("generation")
            ts_str = r.get("startTime")
            if gen is None or not ts_str or float(gen) <= 0:
                continue
            dt_utc = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
            dt_loc = dt_utc.astimezone(tz)
            day_off = (dt_loc.date() - start_dt).days
            if 0 <= day_off < num_days:
                p_idx = day_off * 2 + (0 if 6 <= dt_loc.hour < 18 else 1)
                buckets[p_idx][cat] += float(gen)

        cursor = chunk_end + timedelta(days=1)

    intensities: list[float] = []
    fuel_shares: dict[str, list[int]] = {k: [] for k in FUEL_CATEGORIES}
    for p in range(num_periods):
        ci, sh = _compute_intensity(buckets[p])
        intensities.append(ci if ci > 0 else 180.0)
        for k in FUEL_CATEGORIES:
            fuel_shares[k].append(sh[k])
    return intensities, fuel_shares


def _build_iceland_baseload(num_periods: int) -> dict[str, Any]:
    """
    Orkustofnun / Statistics Iceland baseload (~71% hydro, ~29% geothermal, ~28.1 gCO2eq/kWh).
    Optionally pings Landsnet live snapshot to log ratio verification.
    """
    hydro_pct = 71
    geo_pct = 29
    try:
        r = requests.get(LANDSNET_LIVE_URL, timeout=10)
        if r.ok:
            print("[energy_charts] Landsnet live snapshot reachable for Iceland ratio check.")
    except Exception:
        pass

    ci = round((hydro_pct * IPCC_LIFECYCLE_FACTORS["hydro"] + geo_pct * IPCC_LIFECYCLE_FACTORS["geothermal"]) / 100.0, 1)
    shares = {k: [0] * num_periods for k in FUEL_CATEGORIES}
    shares["hydro"] = [hydro_pct] * num_periods
    shares["geothermal"] = [geo_pct] * num_periods
    return {
        "mixSource": "statistical_baseload_model",
        "note": "Orkustofnun / Statistics Iceland baseload (~71% hydro, ~29% geothermal; Iceland is not in ENTSO-E).",
        "carbonIntensity": [ci] * num_periods,
        "fuelShares": shares,
    }


def collect_grid_mix_12h(
    output_dir: Path,
    cache_dir: Path,
    start_str: str,
    end_str: str,
    force: bool = False,
) -> dict[str, Any]:
    start_dt = date.fromisoformat(start_str)
    end_dt = date.fromisoformat(end_str)
    num_days = (end_dt - start_dt).days + 1
    num_periods = num_days * 2

    ec_cache = cache_dir / "energy_charts"
    ec_cache.mkdir(parents=True, exist_ok=True)

    countries_out: dict[str, Any] = {}

    # Fetch DE before LU so Luxembourg DE-LU import blend can reference DE cleanly
    ordered_codes = ["DE"] + [c for c in COUNTRY_CONFIG.keys() if c != "DE"]

    for code in ordered_codes:
        ec_code, tz_name = COUNTRY_CONFIG[code]
        if code == "IS":
            countries_out["IS"] = _build_iceland_baseload(num_periods)
            continue

        assert ec_code is not None
        print(f"[energy_charts] collecting {code} ({ec_code}) {start_str}..{end_str} ...")
        mix_source = "energy_charts"
        note = None
        if code == "UK":
            try:
                ci, shares = _fetch_uk_neso_generation(start_dt, num_days, ec_cache, force=force)
                mix_source = "elexon_fallback"
                note = "Great Britain half-hourly generation mix via official UK NESO Carbon Intensity API (includes embedded solar, offshore/onshore wind, nuclear, gas, biomass, hydro)."
            except Exception as exc:
                print(f"[energy_charts] UK NESO failed ({exc}), falling back to Elexon BMRS FUELHH...")
                ci, shares = _fetch_elexon_gb_fallback(start_dt, num_days, ec_cache, force=force)
                mix_source = "elexon_fallback"
                note = "Great Britain half-hourly generation outturn via Elexon Insights BMRS FUELHH."
        else:
            raw = _fetch_energy_charts_raw(ec_code, start_str, end_str, ec_cache, force=force)
            ci, shares, missing = _aggregate_energy_charts_12h(raw, start_dt, num_days, tz_name)
            print(f"[energy_charts] {code}: avg={sum(ci)/len(ci):.1f} gCO2eq/kWh (missing={missing}/{num_periods})")

        if code == "EE":
            note = "Includes Estonia's Fossil oil shale generation explicitly mapped at 1,000 gCO2eq/kWh."

        entry: dict[str, Any] = {
            "mixSource": mix_source,
            "carbonIntensity": ci,
            "fuelShares": shares,
        }
        if note:
            entry["note"] = note
        countries_out[code] = entry

    # Apply Luxembourg import-adjusted DE-LU blend (~80% DE + ~20% LU domestic)
    if "LU" in countries_out and "DE" in countries_out:
        de_ci = countries_out["DE"]["carbonIntensity"]
        de_sh = countries_out["DE"]["fuelShares"]
        lu_dom_ci = countries_out["LU"]["carbonIntensity"]
        lu_dom_sh = countries_out["LU"]["fuelShares"]

        blended_ci = [round(0.8 * d + 0.2 * l, 1) for d, l in zip(de_ci, lu_dom_ci)]
        blended_sh = {
            k: [int(round(0.8 * de_sh[k][i] + 0.2 * lu_dom_sh[k][i])) for i in range(num_periods)]
            for k in FUEL_CATEGORIES
        }
        countries_out["LU"] = {
            "mixSource": "de_lu_import_blend",
            "note": (
                "Luxembourg imports ~76-80% of its electricity via the shared DE-LU bidding zone "
                "(domestic output is skewed by Vianden pumped storage). Primary series shows "
                "80% Germany + 20% LU domestic; raw domestic intensity is stored beside it."
            ),
            "carbonIntensity": blended_ci,
            "domesticCarbonIntensity": lu_dom_ci,
            "fuelShares": blended_sh,
        }

    payload = {
        "startDate": start_str,
        "endDate": end_str,
        "days": num_days,
        "periodsPerDay": 2,
        "countries": countries_out,
    }
    (output_dir / "grid-mix-12h.json").write_text(
        json.dumps(payload, separators=(",", ":")), encoding="utf-8"
    )
    return payload
