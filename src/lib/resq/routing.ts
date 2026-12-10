import { z } from "zod";
import { hazardsOnRoute, haversineKm, polylineLengthKm, type HazardZone, type LatLng } from "./geo";

/**
 * Routing adapter. Road geometry comes from the public OSRM demo server. It knows nothing about
 * floods, so every route is checked against reported closures here, and no route is ever
 * labelled safe: callers get known hazards, data freshness and a confidence figure.
 * Swap the provider by replacing `osrmRoutes`.
 */
export interface RouteCandidate {
  route_geometry: LatLng[];
  distance_km: number;
  estimated_duration_min: number;
  known_hazards: { id: string; name: string; type: string }[];
  route_confidence: number;
  provider: string;
  data_freshness: string;
  verification_note: string;
}

const osrmSchema = z.object({
  routes: z.array(
    z.object({
      distance: z.number(),
      duration: z.number(),
      geometry: z.object({ coordinates: z.array(z.tuple([z.number(), z.number()])) }),
    }),
  ),
});

const SPEED_FACTOR: Record<string, number> = { truck: 1.35, medium_truck: 1.2, van: 1.05, boat: 2.5 };

function thin(points: LatLng[], max = 120): LatLng[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  const out: LatLng[] = [];
  for (let i = 0; i < max; i += 1) {
    const p = points[Math.round(i * step)];
    if (p) out.push(p);
  }
  return out;
}

async function osrmRoutes(stops: LatLng[], alternatives: boolean): Promise<{ geometry: LatLng[]; distance_km: number; duration_min: number }[]> {
  const coords = stops.map(([lat, lng]) => `${lng},${lat}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&alternatives=${alternatives ? "3" : "false"}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Routing service returned ${res.status}`);
  const parsed = osrmSchema.parse(await res.json());
  return parsed.routes.map((r) => ({
    geometry: thin(r.geometry.coordinates.map(([lng, lat]): LatLng => [lat, lng])),
    distance_km: r.distance / 1000,
    duration_min: r.duration / 60,
  }));
}

function detourPoints(zone: HazardZone): LatLng[] {
  const offsetKm = zone.radius_km * 2.5 + 0.8;
  const dLat = offsetKm / 110.574;
  const dLng = offsetKm / (111.32 * Math.cos((zone.lat * Math.PI) / 180));
  return [
    [zone.lat + dLat, zone.lng],
    [zone.lat - dLat, zone.lng],
    [zone.lat, zone.lng + dLng],
    [zone.lat, zone.lng - dLng],
  ];
}

export async function findRoutes(origin: LatLng, destination: LatLng, vehicleType: string, zones: readonly HazardZone[]): Promise<RouteCandidate[]> {
  const freshness = new Date().toISOString();
  const factor = SPEED_FACTOR[vehicleType] ?? 1.2;
  const toCandidate = (r: { geometry: LatLng[]; distance_km: number; duration_min: number }, provider: string, baseConfidence: number): RouteCandidate => {
    const hazards = hazardsOnRoute(r.geometry, zones);
    return {
      route_geometry: r.geometry,
      distance_km: Number(r.distance_km.toFixed(2)),
      estimated_duration_min: Math.round(r.duration_min * factor),
      known_hazards: hazards.map((h) => ({ id: h.id, name: h.name, type: "reported_road_closure" })),
      route_confidence: hazards.length > 0 ? Math.min(baseConfidence, 0.15) : baseConfidence,
      provider,
      data_freshness: freshness,
      verification_note: hazards.length > 0
        ? "This route crosses a reported closure. Do not use without ground verification."
        : "No reported closures on this route, but closure data is incomplete. Verify road conditions with field teams before dispatch.",
    };
  };

  try {
    const direct = await osrmRoutes([origin, destination], true);
    let candidates = direct.map((r) => toCandidate(r, "OSRM public demo server (OpenStreetMap roads)", 0.6));
    if (candidates.length > 0 && candidates.every((c) => c.known_hazards.length > 0)) {
      const blocking = zones.filter((z) => candidates.some((c) => c.known_hazards.some((h) => h.id === z.id)));
      const vias = blocking.flatMap(detourPoints).slice(0, 8);
      const detours = await Promise.allSettled(vias.map((via) => osrmRoutes([origin, via, destination], false)));
      for (const d of detours) {
        const route = d.status === "fulfilled" ? d.value[0] : undefined;
        if (route) candidates.push(toCandidate(route, "OSRM public demo server (detour via waypoint)", 0.5));
      }
    }
    candidates = candidates.toSorted((a, b) => a.known_hazards.length - b.known_hazards.length || a.estimated_duration_min - b.estimated_duration_min);
    if (candidates.length > 0) return candidates.slice(0, 4);
  } catch {
    // fall through to the straight-line estimate
  }

  const km = haversineKm(origin, destination) * 1.35;
  const estimate = toCandidate({ geometry: [origin, destination], distance_km: km, duration_min: (km / 25) * 60 }, "Straight-line estimate (routing service unavailable)", 0.1);
  estimate.verification_note = "Routing service was unavailable. This is a straight-line estimate, not a road route. " + estimate.verification_note;
  return [estimate];
}

export function remainingLengthKm(points: readonly LatLng[]): number {
  return polylineLengthKm(points);
}
