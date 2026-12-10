/** Geographic helpers. Coordinates are [latitude, longitude] pairs in degrees. */
export type LatLng = [number, number];

export interface HazardZone {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius_km: number;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polylineLengthKm(points: readonly LatLng[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    if (prev && cur) total += haversineKm(prev, cur);
  }
  return total;
}

/** Position at a fraction (0..1) of the way along a polyline. */
export function pointAlong(points: readonly LatLng[], fraction: number): LatLng | null {
  const first = points[0];
  if (!first) return null;
  const last = points[points.length - 1] ?? first;
  const f = Math.min(1, Math.max(0, fraction));
  const total = polylineLengthKm(points);
  if (total === 0 || f === 0) return first;
  if (f === 1) return last;
  let remaining = total * f;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    if (!prev || !cur) continue;
    const seg = haversineKm(prev, cur);
    if (seg >= remaining && seg > 0) {
      const t = remaining / seg;
      return [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t];
    }
    remaining -= seg;
  }
  return last;
}

/** Shortest distance from a point to a segment, on a local flat projection. */
export function distanceToSegmentKm(p: LatLng, a: LatLng, b: LatLng): number {
  const kmPerLat = 110.574;
  const kmPerLng = 111.32 * Math.cos(toRad(p[0]));
  const ax = (a[1] - p[1]) * kmPerLng;
  const ay = (a[0] - p[0]) * kmPerLat;
  const bx = (b[1] - p[1]) * kmPerLng;
  const by = (b[0] - p[0]) * kmPerLat;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + dx * t, ay + dy * t);
}

export function distanceToPolylineKm(p: LatLng, points: readonly LatLng[]): number {
  const first = points[0];
  if (!first) return Number.POSITIVE_INFINITY;
  if (points.length === 1) return haversineKm(p, first);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    if (prev && cur) best = Math.min(best, distanceToSegmentKm(p, prev, cur));
  }
  return best;
}

/** Hazard zones whose circle the polyline passes through. */
export function hazardsOnRoute<T extends HazardZone>(points: readonly LatLng[], zones: readonly T[]): T[] {
  return zones.filter((z) => distanceToPolylineKm([z.lat, z.lng], points) <= z.radius_km);
}

/** Reads a stored geometry value (array of [lat, lng]) and drops anything malformed. */
export function parseGeometry(value: unknown): LatLng[] {
  if (!Array.isArray(value)) return [];
  const out: LatLng[] = [];
  for (const item of value) {
    if (Array.isArray(item) && typeof item[0] === "number" && typeof item[1] === "number") {
      out.push([item[0], item[1]]);
    }
  }
  return out;
}
