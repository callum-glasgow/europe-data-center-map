import type {
  BwsCategory,
  CountryCode18,
  GridConstraintFeature,
  GridConstraintsFile,
} from '../types/schema';

export type Position = [number, number]; // [lon, lat]

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(lon: number, lat: number, rings: number[][][]): boolean {
  if (rings.length === 0) return false;
  if (!pointInRing(lon, lat, rings[0])) return false;
  // Exclude interior holes
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

export function pointInGeometry(
  lon: number,
  lat: number,
  geometry: { type: string; coordinates: unknown }
): boolean {
  if (geometry.type === 'Polygon') {
    return pointInPolygonCoords(lon, lat, geometry.coordinates as number[][][]);
  }
  if (geometry.type === 'MultiPolygon') {
    const polys = geometry.coordinates as number[][][][];
    for (const poly of polys) {
      if (pointInPolygonCoords(lon, lat, poly)) return true;
    }
  }
  return false;
}

export interface SimpleFeature<P = Record<string, unknown>> {
  type: 'Feature';
  properties: P;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

export interface SimpleFeatureCollection<P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: SimpleFeature<P>[];
}

export function findCountryAtPoint(
  lon: number,
  lat: number,
  countriesFc: SimpleFeatureCollection<{ code: CountryCode18; name: string }>
): CountryCode18 | null {
  for (const f of countriesFc.features) {
    if (pointInGeometry(lon, lat, f.geometry)) {
      return f.properties.code;
    }
  }
  return null;
}

export interface WaterStressLookupResult {
  basinId: string | null;
  bwsCat: BwsCategory | null;
  bwsScore: number | null;
  bwsLabel: string;
}

export function findWaterStressAtPoint(
  lon: number,
  lat: number,
  basinsFc: SimpleFeatureCollection<{
    pfaf_id: string | number;
    bws_cat: BwsCategory;
    bws_score: number;
    bws_label: string;
  }>
): WaterStressLookupResult {
  for (const f of basinsFc.features) {
    if (pointInGeometry(lon, lat, f.geometry)) {
      return {
        basinId: String(f.properties.pfaf_id),
        bwsCat: f.properties.bws_cat,
        bwsScore: f.properties.bws_score,
        bwsLabel: f.properties.bws_label,
      };
    }
  }
  return {
    basinId: null,
    bwsCat: null,
    bwsScore: null,
    bwsLabel: 'Unknown / Coastal',
  };
}

export function findGridConstraintsAtPoint(
  lon: number,
  lat: number,
  countryCode: CountryCode18 | null,
  constraintsFc: GridConstraintsFile
): GridConstraintFeature[] {
  const matches: GridConstraintFeature[] = [];
  for (const f of constraintsFc.features) {
    if (f.properties.scope === 'national') {
      if (countryCode && f.properties.countryCode === countryCode) {
        matches.push(f);
      }
    } else if (pointInGeometry(lon, lat, f.geometry)) {
      matches.push(f);
    }
  }
  return matches;
}

/**
 * Great-circle Haversine distance in km (used to find nearest curated water region for custom pins).
 */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
