import { parseGeometry, pointAlong, type LatLng } from "./geo";

export interface DeliveryMotion {
  status: string;
  progress_base: number;
  progress_started_at: string | null;
  sim_duration_s: number;
}

/** Fraction of the route covered at `nowMs`. Mirrors public.delivery_progress in the database. */
export function deliveryProgress(d: DeliveryMotion, nowMs: number): number {
  if (d.status === "delivered") return 1;
  const base = Number(d.progress_base);
  if (!d.progress_started_at) return clamp01(base);
  const elapsed = (nowMs - new Date(d.progress_started_at).getTime()) / 1000;
  return clamp01(base + elapsed / Math.max(Number(d.sim_duration_s), 1));
}

export type DeliveryPhase = "in_transit" | "blocked" | "arrived" | "delivered" | "failed";

/** What the dashboard shows: a delivery that reached the camp waits for recipient confirmation. */
export function deliveryPhase(d: DeliveryMotion, nowMs: number): DeliveryPhase {
  if (d.status === "delivered") return "delivered";
  if (d.status === "failed") return "failed";
  if (d.status === "blocked") return "blocked";
  return deliveryProgress(d, nowMs) >= 1 ? "arrived" : "in_transit";
}

export function deliveryPosition(d: DeliveryMotion, geometry: unknown, nowMs: number): LatLng | null {
  return pointAlong(parseGeometry(geometry), deliveryProgress(d, nowMs));
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
