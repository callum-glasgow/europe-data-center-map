import { describe, expect, it } from 'bun:test';
import {
  findCountryAtPoint,
  findGridConstraintsAtPoint,
  haversineKm,
  type SimpleFeatureCollection,
} from '../lib/geoLookup';
import type { CountryCode18, GridConstraintsFile } from '../types/schema';

describe('geoLookup', () => {
  const sampleCountries: SimpleFeatureCollection<{ code: CountryCode18; name: string }> = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { code: 'IE', name: 'Ireland' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-10.5, 51.4],
              [-5.9, 51.4],
              [-5.9, 55.4],
              [-10.5, 55.4],
              [-10.5, 51.4],
            ],
          ],
        },
      },
    ],
  };

  it('detects inside-country vs out-of-scope coordinates accurately', () => {
    expect(findCountryAtPoint(-6.45, 53.32, sampleCountries)).toBe('IE');
    // Rome, Italy (out of scope)
    expect(findCountryAtPoint(12.49, 41.9, sampleCountries)).toBeNull();
  });

  it('matches both corridor polygon constraints and national policy constraints', () => {
    const constraints: GridConstraintsFile = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            id: 'ie-dublin',
            name: 'Greater Dublin',
            countryCode: 'IE',
            tso: 'EirGrid / CRU',
            severity: 'moratorium_strict',
            typicalWaitYears: '5-10+',
            headline: 'CRU/2025236',
            lastVerified: '2026-12',
            sources: [],
            scope: 'corridor',
            centroid: [-6.35, 53.35],
          },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-6.7, 53.15],
                [-6.05, 53.15],
                [-6.05, 53.55],
                [-6.7, 53.55],
                [-6.7, 53.15],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          properties: {
            id: 'no-national',
            name: 'Norway National Pause',
            countryCode: 'NO',
            tso: 'Statnett',
            severity: 'moratorium_strict',
            typicalWaitYears: 'Paused',
            headline: 'Paused through mid-2027',
            lastVerified: '2026-12',
            sources: [],
            scope: 'national',
            centroid: [10.75, 59.91],
          },
          geometry: {
            type: 'Polygon',
            coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
          },
        },
      ],
    };

    const dublinHits = findGridConstraintsAtPoint(-6.45, 53.32, 'IE', constraints);
    expect(dublinHits.map((h) => h.properties.id)).toEqual(['ie-dublin']);

    const osloHits = findGridConstraintsAtPoint(10.75, 59.91, 'NO', constraints);
    expect(osloHits.map((h) => h.properties.id)).toEqual(['no-national']);
  });

  it('calculates haversine distance reasonably (London to Dublin ~464 km)', () => {
    const km = haversineKm(51.5074, -0.1278, 53.3498, -6.2603);
    expect(km).toBeGreaterThan(450);
    expect(km).toBeLessThan(480);
  });
});
