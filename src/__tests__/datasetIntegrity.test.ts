import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'fs';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type {
  Campus,
  CellWeather,
  CountryCode18,
  Drought5YrFile,
  GridConstraintsFile,
  GridMix12hFile,
  WaterRestrictionsFile,
} from '../types/schema';
import { calculateCampusAnnualCarbon } from '../lib/carbonModel';
import { calculateAnnualCoolingFromWeather } from '../lib/coolingModel';
import {
  findCountryAtPoint,
  findGridConstraintsAtPoint,
  findWaterStressAtPoint,
  type SimpleFeatureCollection,
} from '../lib/geoLookup';

function loadPublicJson<T>(rel: string): T {
  return JSON.parse(readFileSync(`public/data/${rel}`, 'utf8')) as T;
}

describe('generated static dataset integration', () => {
  const campuses = loadPublicJson<Campus[]>('campuses.json');
  const gridMix = loadPublicJson<GridMix12hFile>('grid-mix-12h.json');
  const drought = loadPublicJson<Drought5YrFile>('drought-5yr.json');
  const bans = loadPublicJson<WaterRestrictionsFile>('water-restrictions.json');
  const constraints = loadPublicJson<GridConstraintsFile>('grid-constraints.json');
  const countriesTopo = loadPublicJson<Topology<{ countries: GeometryCollection }>>(
    'countries-50m.topojson'
  );
  const stressTopo = loadPublicJson<Topology<{ basins: GeometryCollection }>>(
    'water-stress-18.topojson'
  );

  const countriesGeo = feature(
    countriesTopo,
    countriesTopo.objects.countries
  ) as unknown as SimpleFeatureCollection<{ code: CountryCode18; name: string }>;

  const waterStressGeo = feature(
    stressTopo,
    stressTopo.objects.basins
  ) as unknown as SimpleFeatureCollection<{
    pfaf_id: string;
    bws_cat: -1 | 0 | 1 | 2 | 3 | 4;
    bws_score: number;
    bws_label: string;
  }>;

  it('loads all 70 campuses with WRI Aqueduct water stress, weather cells, and drought records', () => {
    expect(campuses.length).toBeGreaterThanOrEqual(70);
    for (const c of campuses) {
      expect(c.weatherCellId).toBeTruthy();
      expect(c.waterStress.basinId).toBeTruthy();
      expect(drought[c.id]).toBeDefined();
      expect(bans[c.waterRegionId]).toBeDefined();
    }
  });

  it('includes Google non-GCP Dublin & Fredericia campuses and Google Bissen Planned in Luxembourg', () => {
    const dublin = campuses.find((c) => c.id === 'ie-gcp-grange-castle-owned');
    const fredericia = campuses.find((c) => c.id === 'dk-gcp-fredericia-owned');
    const bissen = campuses.find((c) => c.id === 'lu-gcp-bissen');
    expect(dublin?.isPublicCloudRegion).toBe(false);
    expect(fredericia?.isPublicCloudRegion).toBe(false);
    expect(bissen?.countryCode).toBe('LU');
    expect(bissen?.status).toBe('planned');
  });

  it('validates real UK NESO, Estonia oil shale, Luxembourg DE-LU blend, and Iceland baseload', () => {
    const uk = gridMix.countries.UK;
    const ee = gridMix.countries.EE;
    const lu = gridMix.countries.LU;
    const is = gridMix.countries.IS;

    expect(uk.carbonIntensity.length).toBe(730);
    // UK NESO should contain non-zero nuclear & solar shares
    expect(uk.fuelShares.nuclear.some((v) => v > 5)).toBe(true);
    expect(uk.fuelShares.solar.some((v) => v > 2)).toBe(true);

    // Estonia oil shale yields high average intensity
    const eeAvg = ee.carbonIntensity.reduce((a, b) => a + b, 0) / ee.carbonIntensity.length;
    expect(eeAvg).toBeGreaterThan(250);

    // Luxembourg stores import-adjusted DE-LU blend > domestic reference
    expect(lu.domesticCarbonIntensity?.length).toBe(730);
    const luAvg = lu.carbonIntensity.reduce((a, b) => a + b, 0) / lu.carbonIntensity.length;
    const luDomAvg =
      lu.domesticCarbonIntensity!.reduce((a, b) => a + b, 0) / lu.domesticCarbonIntensity!.length;
    expect(luAvg).toBeGreaterThan(luDomAvg + 100);

    // Iceland statistical baseload ~28.1 gCO2eq/kWh
    expect(is.mixSource).toBe('statistical_baseload_model');
    expect(is.carbonIntensity[0]).toBeCloseTo(28.1, 1);
  });

  it('detects Oxfordshire, Iceland, and out-of-scope Italy via decoded TopoJSON', () => {
    expect(findCountryAtPoint(-1.25, 51.75, countriesGeo)).toBe('UK');
    expect(findCountryAtPoint(-21.9, 64.15, countriesGeo)).toBe('IS');
    expect(findCountryAtPoint(12.49, 41.9, countriesGeo)).toBeNull();

    // Oxfordshire WRI basin lookup works in browser geometry
    const oxStress = findWaterStressAtPoint(-1.25, 51.75, waterStressGeo);
    expect(oxStress.basinId).toBeTruthy();

    // Dublin hits EirGrid/CRU moratorium
    const dublinHits = findGridConstraintsAtPoint(-6.44, 53.32, 'IE', constraints);
    expect(dublinHits.some((h) => h.properties.id === 'ie-greater-dublin')).toBe(true);
  });

  it('computes sensible carbon and cooling figures for Zaragoza vs Dublin at 50 MW', () => {
    const esCampus = campuses.find((c) => c.id === 'es-aws-villanueva')!;
    const ieCampus = campuses.find((c) => c.id === 'ie-azure-grange-castle-north')!;
    const esWeather = loadPublicJson<CellWeather>(`weather/${esCampus.weatherCellId}.json`);
    const ieWeather = loadPublicJson<CellWeather>(`weather/${ieCampus.weatherCellId}.json`);

    const esCool = calculateAnnualCoolingFromWeather(esCampus.coolingArchetype, esWeather, 50, {
      overrideWorkloadMw: 50,
    });
    const ieCool = calculateAnnualCoolingFromWeather(ieCampus.coolingArchetype, ieWeather, 50, {
      overrideWorkloadMw: 50,
    });

    const esCarbon = calculateCampusAnnualCarbon(esCampus, gridMix.countries.ES, esCool.pue12h, {
      overrideWorkloadMw: 50,
    });
    const ieCarbon = calculateCampusAnnualCarbon(ieCampus, gridMix.countries.IE, ieCool.pue12h, {
      overrideWorkloadMw: 50,
    });

    // Zaragoza needs far more evaporative cooling hours than Dublin
    expect(esCool.evaporativeActiveHours).toBeGreaterThan(ieCool.evaporativeActiveHours * 5);
    // Spain's grid (solar + nuclear + wind) emits less annual CO2 than Ireland's gas-heavy grid
    expect(esCarbon.totalTonnesCo2).toBeLessThan(ieCarbon.totalTonnesCo2);
  });
});
