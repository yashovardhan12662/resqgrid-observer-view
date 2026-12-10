import { calculateDemand } from "../demand";
import { deliveryPhase, deliveryPosition, deliveryProgress } from "../delivery";
import type { HazardZone } from "../geo";
import type { CampDemand, FleetVehicle, WarehouseStock } from "../optimizer";
import { ToolFailure, unwrap, type Db } from "./types";

export async function loadProducts(db: Db) {
  return unwrap(await db.from("products").select("*").order("name"));
}

export async function loadSettings(db: Db) {
  return unwrap(await db.from("settings").select("*").limit(1).single());
}

export async function loadClosures(db: Db): Promise<HazardZone[]> {
  const rows = unwrap(await db.from("road_closures").select("id, name, lat, lng, radius_km").eq("active", true));
  return rows.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, radius_km: r.radius_km }));
}

/** Resolves a resource given as a product id, exact name or category. */
export async function resolveProducts(db: Db, resourceType: string) {
  const products = await loadProducts(db);
  const needle = resourceType.trim().toLowerCase();
  const matches = products.filter((p) => p.id === resourceType || p.name.toLowerCase() === needle || p.category === needle || p.name.toLowerCase().includes(needle));
  if (matches.length === 0) {
    throw new ToolFailure(`Unknown resource "${resourceType}". Known resources: ${products.map((p) => p.name).join(", ")}.`);
  }
  return matches;
}

export async function loadPlanningData(db: Db, disasterId: string, days: number, campIds?: string[], warehouseIds?: string[]) {
  const [products, campsRaw, warehousesRaw, inventory, vehiclesRaw, settings] = await Promise.all([
    loadProducts(db),
    db.from("relief_camps").select("*").eq("disaster_id", disasterId).neq("status", "closed").then(unwrap),
    db.from("warehouses").select("*").then(unwrap),
    db.from("inventory").select("*").not("warehouse_id", "is", null).then(unwrap),
    db.from("vehicles").select("*").then(unwrap),
    loadSettings(db),
  ]);
  const campRows = campsRaw.filter((c) => !campIds || campIds.length === 0 || campIds.includes(c.id));
  const whRows = warehousesRaw.filter((w) => !warehouseIds || warehouseIds.length === 0 || warehouseIds.includes(w.id));
  if (campRows.length === 0) throw new ToolFailure("No open relief camps found for this disaster.");
  const camps: CampDemand[] = campRows.map((c) => ({
    id: c.id,
    name: c.name,
    lat: c.lat,
    lng: c.lng,
    population: c.population,
    priority: c.priority,
    demand: Object.fromEntries(calculateDemand(products, c.population, days).map((l) => [l.product_id, l.required_quantity])),
  }));
  const warehouses: WarehouseStock[] = whRows.map((w) => ({
    id: w.id,
    name: w.name,
    lat: w.lat,
    lng: w.lng,
    stock: Object.fromEntries(inventory.filter((i) => i.warehouse_id === w.id).map((i) => [i.product_id, Math.max(0, i.quantity - i.reserved_quantity)])),
  }));
  const vehicles: FleetVehicle[] = vehiclesRaw.map((v) => ({ id: v.id, name: v.name, capacity_kg: v.capacity_kg, lat: v.lat, lng: v.lng, status: v.status }));
  const unitWeightKg = Object.fromEntries(products.map((p) => [p.id, p.unit_weight_kg]));
  const names = {
    camps: Object.fromEntries(campRows.map((c) => [c.id, c.name])),
    warehouses: Object.fromEntries(whRows.map((w) => [w.id, w.name])),
    products: Object.fromEntries(products.map((p) => [p.id, `${p.name} (${p.unit})`])),
  };
  return { products, camps, warehouses, vehicles, unitWeightKg, settings, names };
}

/** Vehicles with their current position: en-route vehicles are placed along their route. */
export async function loadFleet(db: Db) {
  const [vehicles, deliveries] = await Promise.all([
    db.from("vehicles").select("*").order("name").then(unwrap),
    db.from("deliveries").select("*, routes(*)").in("status", ["in_transit", "blocked"]).then(unwrap),
  ]);
  const now = Date.now();
  return vehicles.map((v) => {
    const d = deliveries.find((x) => x.vehicle_id === v.id);
    const pos = d ? deliveryPosition(d, d.routes?.geometry, now) : null;
    const phase = d ? deliveryPhase(d, now) : null;
    return {
      vehicle_id: v.id,
      name: v.name,
      vehicle_type: v.vehicle_type,
      capacity_kg: v.capacity_kg,
      coordinates: { lat: pos?.[0] ?? v.lat, lng: pos?.[1] ?? v.lng },
      current_status: phase === "blocked" ? "blocked" : phase === "arrived" ? "arrived_awaiting_confirmation" : v.status,
      speed: phase === "in_transit" ? 28 : 0,
      active_delivery_id: d?.id ?? null,
      route_progress: d ? Number(deliveryProgress(d, now).toFixed(3)) : null,
      last_updated: new Date(now).toISOString(),
      is_simulated: v.is_simulated,
      position_source: d ? "Simulated GPS: interpolated along the planned route" : "Last recorded position",
    };
  });
}
