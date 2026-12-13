import { describe, expect, it } from 'bun:test';
import katex from 'katex';
import {
  airCooledChillerCop,
  calculateAnnualCoolingFromWeather,
  classifyThermalBand,
  COOLING_THERMAL_SPECS,
  evaluateCoolingStep,
  FIXED_ELEC_LOSS_FRACTION,
  SEAWATER_ELEC_LOSS_FRACTION,
  waterCooledChillerCop,
} from '../lib/coolingModel';
import type { CellWeather } from '../types/schema';

describe('coolingModel (thermodynamic Lei & Masanet / ASHRAE 90.4)', () => {
  it('classifies free outside air, evaporative warm peak, and extreme heat bands', () => {
    expect(classifyThermalBand(15, 12)).toBe(0);
    expect(classifyThermalBand(24, 18)).toBe(0);
    expect(classifyThermalBand(28, 19)).toBe(1);
    expect(classifyThermalBand(23, 19.5)).toBe(1);
    expect(classifyThermalBand(35, 20)).toBe(2);
    expect(classifyThermalBand(29, 23)).toBe(2);
  });

  it('degrades Carnot chiller COP smoothly as outdoor ambient rises and rewards warm-water W32', () => {
    const cop15 = airCooledChillerCop(15, 15);
    const cop35 = airCooledChillerCop(35, 15);
    const copWarm35 = airCooledChillerCop(35, 32);
    const copWater20 = waterCooledChillerCop(20, 16);

    expect(cop15).toBeGreaterThan(5.0);
    expect(cop35).toBeGreaterThan(3.0);
    expect(cop35).toBeLessThan(cop15);
    expect(copWarm35).toBeGreaterThan(cop35 + 2.0);
    expect(copWater20).toBeGreaterThan(6.0);
  });

  it('separates fixed electrical losses from cooling electricity and distinguishes all 4 archetypes', () => {
    const evap = evaluateCoolingStep('free_air_direct_evap', 35, 20); // Hot dry Madrid
    const evapHumid = evaluateCoolingStep('free_air_direct_evap', 35, 24); // Hot humid heatwave
    const closedLiquid = evaluateCoolingStep('closed_loop_liquid_chiller', 35, 20);
    const dryAir = evaluateCoolingStep('dry_air_cooled', 35, 20);
    const seawater = evaluateCoolingStep('seawater_or_river_loop', 30, 20);

    // PUE = 1 + elecLossFraction + coolingFraction
    expect(evap.pue).toBeCloseTo(1 + FIXED_ELEC_LOSS_FRACTION + evap.coolingFraction, 6);
    expect(closedLiquid.pue).toBeCloseTo(1 + FIXED_ELEC_LOSS_FRACTION + closedLiquid.coolingFraction, 6);

    // Hot-dry evaporative uses water but very low chiller power; hot-humid forces trim chiller
    expect(evap.evapActive).toBe(true);
    expect(evap.wueLPerKwh).toBeGreaterThan(1.0);
    expect(evapHumid.chillerFraction).toBeGreaterThan(evap.chillerFraction + 0.05);

    // Warm-water D2C closed-loop beats dry air-cooled chiller significantly while keeping 0 water
    expect(closedLiquid.wueLPerKwh).toBe(0);
    expect(dryAir.wueLPerKwh).toBe(0);
    expect(closedLiquid.coolingFraction).toBeLessThan(dryAir.coolingFraction * 0.65);
    expect(dryAir.pue).toBeGreaterThan(closedLiquid.pue);
    expect(closedLiquid.pue).toBeGreaterThan(evap.pue);

    // Seawater stays ultra-efficient near ~1.09-1.10 with zero evaporation
    expect(seawater.pue).toBeCloseTo(1.098, 2);
    expect(seawater.wueLPerKwh).toBe(0);
  });

  it('computes 12-hour Day vs Night cooling electricity (MWh) accurately from 3h readings', () => {
    // 1 full day (8 x 3h readings): cool night (12-16C), hot dry afternoon (28-34C)
    const weather: CellWeather = {
      cellId: 'test_cell',
      snappedLat: 41.65,
      snappedLon: -0.88,
      startDate: '2025-12-01',
      endDate: '2025-12-01',
      stepHours: 3,
      temp10: [120, 140, 180, 220, 280, 340, 210, 160],
      rh: [70, 65, 55, 45, 35, 25, 45, 60],
      wetBulb10: [90, 100, 120, 140, 190, 210, 140, 110],
      dailyPrecip10: [0],
      fiveYearBaseline: {
        annualMeanTemp: 15,
        annualMeanRh: 55,
        annualPrecipMm: 350,
        monthlyMeanTemp: new Array(12).fill(15),
        monthlyMeanRh: new Array(12).fill(55),
        monthlyPrecipMm: new Array(12).fill(30),
      },
    };

    const evapSummary = calculateAnnualCoolingFromWeather('free_air_direct_evap', weather, 100, {
      overrideWorkloadMw: 100,
    });
    const closedSummary = calculateAnnualCoolingFromWeather(
      'closed_loop_liquid_chiller',
      weather,
      100,
      { overrideWorkloadMw: 100 }
    );
    const dryAirSummary = calculateAnnualCoolingFromWeather('dry_air_cooled', weather, 100, {
      overrideWorkloadMw: 100,
    });

    // Day cooling MWh exceeds night cooling MWh due to afternoon heat
    expect(evapSummary.dayCoolingMwh).toBeGreaterThan(evapSummary.nightCoolingMwh);
    expect(closedSummary.dayCoolingMwh).toBeGreaterThan(closedSummary.nightCoolingMwh);
    expect(evapSummary.coolingMwh12h.length).toBe(2);
    expect(evapSummary.coolingMwh12h[0]).toBeCloseTo(evapSummary.dayCoolingMwh, 4);
    expect(evapSummary.coolingMwh12h[1]).toBeCloseTo(evapSummary.nightCoolingMwh, 4);

    // Pure cooling electricity excludes fixed electrical loss
    expect(evapSummary.annualCoolingElectricityMwh + evapSummary.annualElecLossMwh).toBeCloseTo(
      evapSummary.annualCoolingOverheadMwh,
      4
    );

    // Ordering: evaporative < closed-loop D2C liquid < dry air-cooled chiller
    expect(evapSummary.annualCoolingElectricityMwh).toBeLessThan(
      closedSummary.annualCoolingElectricityMwh
    );
    expect(closedSummary.annualCoolingElectricityMwh).toBeLessThan(
      dryAirSummary.annualCoolingElectricityMwh
    );
    expect(evapSummary.annualWaterMillionLitres).toBeGreaterThan(0);
    expect(closedSummary.annualWaterMillionLitres).toBe(0);
  });

  it('keeps displayed thermal specs synchronized with live model constants', () => {
    expect(COOLING_THERMAL_SPECS.free_air_direct_evap.fixedElecLossPct).toBeCloseTo(
      FIXED_ELEC_LOSS_FRACTION * 100,
      4
    );
    expect(COOLING_THERMAL_SPECS.closed_loop_liquid_chiller.fixedElecLossPct).toBeCloseTo(
      FIXED_ELEC_LOSS_FRACTION * 100,
      4
    );
    expect(COOLING_THERMAL_SPECS.dry_air_cooled.fixedElecLossPct).toBeCloseTo(
      FIXED_ELEC_LOSS_FRACTION * 100,
      4
    );
    expect(COOLING_THERMAL_SPECS.seawater_or_river_loop.fixedElecLossPct).toBeCloseTo(
      SEAWATER_ELEC_LOSS_FRACTION * 100,
      4
    );
    for (const spec of Object.values(COOLING_THERMAL_SPECS)) {
      expect(spec.equations.length).toBeGreaterThanOrEqual(3);
      expect(spec.serverInletC.length).toBeGreaterThan(0);
      for (const eq of spec.equations) {
        const rendered = katex.renderToString(eq.tex, { displayMode: true, throwOnError: true, strict: false });
        expect(rendered).toContain('katex');
      }
    }
  });
});
