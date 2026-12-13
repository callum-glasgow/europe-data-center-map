import type { CellWeather, FiveYearBaseline } from '../types/schema';
import { approximateWetBulbC } from './coolingModel';

const OPEN_METEO_ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';

interface OpenMeteo1YResponse {
  latitude: number;
  longitude: number;
  hourly: {
    time: string[];
    temperature_2m: (number | null)[];
    relative_humidity_2m: (number | null)[];
    wet_bulb_temperature_2m?: (number | null)[];
  };
  daily: {
    time: string[];
    precipitation_sum: (number | null)[];
  };
}

interface OpenMeteo5YResponse {
  daily: {
    time: string[];
    temperature_2m_mean: (number | null)[];
    relative_humidity_2m_mean: (number | null)[];
    precipitation_sum: (number | null)[];
  };
}

export interface CustomPinWeatherResult {
  weather: CellWeather;
  drySpell: {
    fiveYearAvgDryDaysPerYear: number;
    longestDrySpellDays: number;
    rainfallAnomalyPct: number;
    note: string;
  };
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function fetchCustomPinWeather(
  lat: number,
  lon: number,
  windowDates?: { startDate: string; endDate: string }
): Promise<CustomPinWeatherResult> {
  const endDt = windowDates
    ? new Date(`${windowDates.endDate}T00:00:00Z`)
    : new Date(Date.now() - 7 * 86400_000);
  const startDt = windowDates
    ? new Date(`${windowDates.startDate}T00:00:00Z`)
    : new Date(endDt.getTime() - 364 * 86400_000);
  const start5yDt = new Date(
    Date.UTC(endDt.getUTCFullYear() - 5, endDt.getUTCMonth(), Math.min(endDt.getUTCDate(), 28))
  );

  const startStr = isoDate(startDt);
  const endStr = isoDate(endDt);
  const start5yStr = isoDate(start5yDt);

  const url1y =
    `${OPEN_METEO_ARCHIVE}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&start_date=${startStr}&end_date=${endStr}` +
    `&hourly=temperature_2m,relative_humidity_2m,wet_bulb_temperature_2m` +
    `&daily=precipitation_sum&timezone=UTC`;

  const url5y =
    `${OPEN_METEO_ARCHIVE}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&start_date=${start5yStr}&end_date=${endStr}` +
    `&daily=temperature_2m_mean,relative_humidity_2m_mean,precipitation_sum&timezone=UTC`;

  const [res1y, res5y] = await Promise.all([fetch(url1y), fetch(url5y)]);
  if (!res1y.ok) throw new Error(`Open-Meteo 1-year weather failed (HTTP ${res1y.status})`);
  if (!res5y.ok) throw new Error(`Open-Meteo 5-year baseline failed (HTTP ${res5y.status})`);

  const d1 = (await res1y.json()) as OpenMeteo1YResponse;
  const d5 = (await res5y.json()) as OpenMeteo5YResponse;

  const temp10: number[] = [];
  const rh: number[] = [];
  const wetBulb10: number[] = [];
  let lastT = 12;
  let lastRh = 70;

  const hT = d1.hourly.temperature_2m;
  const hRh = d1.hourly.relative_humidity_2m;
  const hWb = d1.hourly.wet_bulb_temperature_2m;

  for (let i = 0; i < hT.length; i += 3) {
    const t = hT[i] ?? lastT;
    const r = hRh[i] ?? lastRh;
    const w = hWb?.[i] ?? approximateWetBulbC(t, r);
    lastT = t;
    lastRh = r;
    temp10.push(Math.round(t * 10));
    rh.push(Math.round(Math.max(0, Math.min(100, r))));
    wetBulb10.push(Math.round(w * 10));
  }

  const dailyPrecip10 = d1.daily.precipitation_sum
    .slice(0, 365)
    .map((p) => Math.round((p ?? 0) * 10));

  // Compute 5-year monthly/annual baseline + meteorological dry spells
  const mTemp: number[][] = Array.from({ length: 12 }, () => []);
  const mRh: number[][] = Array.from({ length: 12 }, () => []);
  const mPrecipByYm = new Map<string, number>();

  let longestDry = 0;
  let currentDry = 0;
  let totalDryDays = 0;
  let allTempSum = 0;
  let allTempCnt = 0;
  let allRhSum = 0;
  let allRhCnt = 0;

  for (let i = 0; i < d5.daily.time.length; i++) {
    const ts = d5.daily.time[i];
    const ym = ts.slice(0, 7);
    const mo = Number(ts.slice(5, 7)) - 1;
    const t = d5.daily.temperature_2m_mean[i];
    const r = d5.daily.relative_humidity_2m_mean[i];
    const p = d5.daily.precipitation_sum[i] ?? 0;

    if (t !== null && t !== undefined) {
      mTemp[mo].push(t);
      allTempSum += t;
      allTempCnt += 1;
    }
    if (r !== null && r !== undefined) {
      mRh[mo].push(r);
      allRhSum += r;
      allRhCnt += 1;
    }
    mPrecipByYm.set(ym, (mPrecipByYm.get(ym) ?? 0) + p);

    if (p < 1.0) {
      currentDry += 1;
      if (currentDry > longestDry) longestDry = currentDry;
      if (currentDry >= 14) {
        totalDryDays += 1;
      }
    } else {
      currentDry = 0;
    }
  }

  const monthlyMeanTemp = mTemp.map((arr) =>
    arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0
  );
  const monthlyMeanRh = mRh.map((arr) =>
    arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0
  );
  const monthlyPrecipMm = Array.from({ length: 12 }, (_, mo) => {
    const mmStr = String(mo + 1).padStart(2, '0');
    const vals: number[] = [];
    for (const [ym, sum] of mPrecipByYm.entries()) {
      if (ym.endsWith(`-${mmStr}`)) vals.push(sum);
    }
    return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
  });

  const annualPrecipMm = Math.round(monthlyPrecipMm.reduce((a, b) => a + b, 0) * 10) / 10;
  const lastYearPrecipMm = dailyPrecip10.reduce((a, b) => a + b, 0) / 10;
  const rainfallAnomalyPct =
    annualPrecipMm > 0
      ? Math.round(((lastYearPrecipMm - annualPrecipMm) / annualPrecipMm) * 100)
      : 0;

  const fiveYearBaseline: FiveYearBaseline = {
    annualMeanTemp: allTempCnt ? Math.round((allTempSum / allTempCnt) * 10) / 10 : 0,
    annualMeanRh: allRhCnt ? Math.round((allRhSum / allRhCnt) * 10) / 10 : 0,
    annualPrecipMm,
    monthlyMeanTemp,
    monthlyMeanRh,
    monthlyPrecipMm,
  };

  return {
    weather: {
      cellId: `custom_${lat.toFixed(2)}_${lon.toFixed(2)}`,
      snappedLat: Math.round(d1.latitude * 10000) / 10000,
      snappedLon: Math.round(d1.longitude * 10000) / 10000,
      startDate: startStr,
      endDate: endStr,
      stepHours: 3,
      temp10,
      rh,
      wetBulb10,
      dailyPrecip10,
      fiveYearBaseline,
    },
    drySpell: {
      fiveYearAvgDryDaysPerYear: Math.round((totalDryDays / 5) * 10) / 10,
      longestDrySpellDays: longestDry,
      rainfallAnomalyPct,
      note: 'Estimated live in browser from 5-year Open-Meteo ERA5 daily rainfall (<1 mm/day consecutive runs >= 14 days).',
    },
  };
}
