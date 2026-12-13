import { describe, expect, it } from 'bun:test';
import {
  calculateCampusAnnualCarbon,
  computeIcelandBaseloadIntensity,
  computeIntensityFromFuelShares,
  computeLuxembourgBlendedIntensity,
  IPCC_LIFECYCLE_FACTORS,
  normalizeFuelLabel,
} from '../lib/carbonModel';
import type { CountryGridMix12h, FuelCategory } from '../types/schema';

describe('carbonModel', () => {
  it('maps Estonia Fossil oil shale into high-carbon coal (1,000 gCO2eq/kWh)', () => {
    expect(normalizeFuelLabel('Fossil oil shale')).toBe('coal');
    expect(normalizeFuelLabel('Fossil brown coal / lignite')).toBe('coal');
    expect(IPCC_LIFECYCLE_FACTORS[normalizeFuelLabel('Fossil oil shale')]).toBe(1000);
  });

  it('computes Iceland statistical baseload near ~28 gCO2eq/kWh (71% hydro / 29% geothermal)', () => {
    const intensity = computeIcelandBaseloadIntensity(71, 29);
    // 0.71 * 24 + 0.29 * 38 = 17.04 + 11.02 = 28.06 -> 28.1
    expect(intensity).toBeCloseTo(28.1, 1);
  });

  it('computes Luxembourg DE-LU import-adjusted blend (~80% Germany + ~20% LU domestic)', () => {
    const deIntensity = 380;
    const luDomestic = 50;
    const blended = computeLuxembourgBlendedIntensity(deIntensity, luDomestic, 0.8);
    expect(blended).toBeCloseTo(314, 1);
  });

  it('calculates day vs night physical grid emissions separately from green claims', () => {
    const emptyShares = Object.fromEntries(
      (['nuclear', 'gas', 'coal', 'oil', 'wind', 'solar', 'hydro', 'geothermal', 'biomass', 'other'] as FuelCategory[]).map(
        (k) => [k, [0, 0]]
      )
    ) as Record<FuelCategory, number[]>;

    // 1 day: sunny day (100 g/kWh) vs gas-heavy night (400 g/kWh)
    const mix: CountryGridMix12h = {
      mixSource: 'energy_charts',
      carbonIntensity: [100, 400],
      fuelShares: emptyShares,
    };

    // 10 MW explicit workload at PUE 1.15 -> 10 * 1.15 * 12 = 138 MWh per 12h period
    // Day: 138 * 100 / 1000 = 13.8 tonnes; Night: 138 * 400 / 1000 = 55.2 tonnes
    const result = calculateCampusAnnualCarbon({ capacityMw: 50 }, mix, [1.15, 1.15], {
      overrideWorkloadMw: 10,
    });

    expect(result.dayTonnesCo2).toBeCloseTo(13.8, 3);
    expect(result.nightTonnesCo2).toBeCloseTo(55.2, 3);
    expect(result.totalTonnesCo2).toBeCloseTo(69.0, 3);
    expect(result.avgDayIntensity).toBeCloseTo(100, 3);
    expect(result.avgNightIntensity).toBeCloseTo(400, 3);
  });

  it('computes weighted fuel intensity accurately', () => {
    const intensity = computeIntensityFromFuelShares({
      wind: 50,
      gas: 50,
    });
    // 0.5 * 11 + 0.5 * 490 = 250.5
    expect(intensity).toBeCloseTo(250.5, 1);
  });
});
