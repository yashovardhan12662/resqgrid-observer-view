import { haversineKm, type LatLng } from "./geo";

/**
 * Deterministic allocation and vehicle assignment. The numbers here come from arithmetic,
 * never from a language model: agents only explain these results.
 *
 * Method: priority-weighted allocation with a guaranteed minimum essential share, then a
 * nearest-warehouse transport assignment. It is a heuristic, not a proven-optimal solver.
 */
export interface CampDemand {
  id: string;
  name: string;
  lat: number;
  lng: number;
  population: number;
  /** 1 (lowest) to 5 (most severe). */
  priority: number;
  demand: Readonly<Record<string, number>>;
}

export interface WarehouseStock {
  id: string;
  name: string;
  lat: number;
  lng: number;
  stock: Readonly<Record<string, number>>;
}

export interface PriorityWeights {
  severity: number;
  population: number;
  distance: number;
}

export interface AllocationLine {
  camp_id: string;
  product_id: string;
  warehouse_id: string;
  quantity: number;
  distance_km: number;
}

export interface AllocationResult {
  allocation_plan: AllocationLine[];
  quantities_per_camp: Record<string, Record<string, number>>;
  warehouse_assignments: Record<string, { camp_id: string; product_id: string; quantity: number }[]>;
  unmet_demand: { camp_id: string; product_id: string; quantity: number }[];
  fill_rate: number;
  people_fully_served: number;
  optimization_status: "all_demand_met" | "partial_shortage" | "no_supply";
  method: string;
}

export const DEFAULT_WEIGHTS: PriorityWeights = { severity: 0.5, population: 0.3, distance: 0.2 };

export function optimizeAllocation(
  camps: readonly CampDemand[],
  warehouses: readonly WarehouseStock[],
  options: { weights?: PriorityWeights; minEssentialShare?: number } = {},
): AllocationResult {
  const weights = options.weights ?? DEFAULT_WEIGHTS;
  const minShare = Math.min(1, Math.max(0, options.minEssentialShare ?? 0.5));
  const maxPop = Math.max(1, ...camps.map((c) => c.population));
  const nearest = (c: CampDemand) =>
    Math.min(Number.POSITIVE_INFINITY, ...warehouses.map((w) => haversineKm([c.lat, c.lng], [w.lat, w.lng])));
  const maxDist = Math.max(1, ...camps.map((c) => (Number.isFinite(nearest(c)) ? nearest(c) : 0)));
  const score = (c: CampDemand) =>
    weights.severity * (c.priority / 5) +
    weights.population * (c.population / maxPop) +
    weights.distance * (1 - (Number.isFinite(nearest(c)) ? nearest(c) : maxDist) / maxDist);
  const ranked = camps.toSorted((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));

  const productIds = [...new Set(camps.flatMap((c) => Object.keys(c.demand)))].toSorted();
  const remaining = new Map(warehouses.map((w) => [w.id, { ...w.stock }]));
  const plan: AllocationLine[] = [];
  const perCamp: Record<string, Record<string, number>> = {};
  const unmet: AllocationResult["unmet_demand"] = [];
  let totalDemand = 0;
  let totalGiven = 0;

  for (const productId of productIds) {
    const supply = warehouses.reduce((sum, w) => sum + Math.max(0, w.stock[productId] ?? 0), 0);
    const demands = ranked.map((c) => ({ camp: c, need: Math.max(0, c.demand[productId] ?? 0) })).filter((d) => d.need > 0);
    const need = demands.reduce((sum, d) => sum + d.need, 0);
    totalDemand += need;
    const given = new Map<string, number>();

    if (supply >= need) {
      for (const d of demands) given.set(d.camp.id, d.need);
    } else {
      // Phase 1: every camp gets its minimum essential share, scaled down if even that is short.
      const floorNeed = need * minShare;
      const floorScale = floorNeed > 0 ? Math.min(1, supply / floorNeed) : 0;
      let left = supply;
      for (const d of demands) {
        const amount = Math.floor(d.need * minShare * floorScale);
        given.set(d.camp.id, amount);
        left -= amount;
      }
      // Phase 2: the rest goes to camps in priority order until each is fully supplied.
      for (const d of demands) {
        if (left <= 0) break;
        const current = given.get(d.camp.id) ?? 0;
        const extra = Math.min(left, d.need - current);
        given.set(d.camp.id, current + extra);
        left -= extra;
      }
    }

    // Transport assignment: highest-priority camp draws from its nearest stocked warehouse first.
    for (const d of demands) {
      let toPlace = given.get(d.camp.id) ?? 0;
      const byDistance = warehouses
        .map((w) => ({ w, km: haversineKm([d.camp.lat, d.camp.lng], [w.lat, w.lng]) }))
        .toSorted((a, b) => a.km - b.km || a.w.id.localeCompare(b.w.id));
      let placed = 0;
      for (const { w, km } of byDistance) {
        if (toPlace <= 0) break;
        const stock = remaining.get(w.id);
        const available = Math.max(0, stock?.[productId] ?? 0);
        if (!stock || available <= 0) continue;
        const take = Math.min(available, toPlace);
        stock[productId] = available - take;
        toPlace -= take;
        placed += take;
        plan.push({ camp_id: d.camp.id, product_id: productId, warehouse_id: w.id, quantity: take, distance_km: Number(km.toFixed(2)) });
      }
      totalGiven += placed;
      (perCamp[d.camp.id] ??= {})[productId] = placed;
      if (placed < d.need) unmet.push({ camp_id: d.camp.id, product_id: productId, quantity: d.need - placed });
    }
  }

  const byWarehouse: AllocationResult["warehouse_assignments"] = {};
  for (const line of plan) {
    (byWarehouse[line.warehouse_id] ??= []).push({ camp_id: line.camp_id, product_id: line.product_id, quantity: line.quantity });
  }
  const unmetCamps = new Set(unmet.map((u) => u.camp_id));
  return {
    allocation_plan: plan,
    quantities_per_camp: perCamp,
    warehouse_assignments: byWarehouse,
    unmet_demand: unmet,
    fill_rate: totalDemand > 0 ? Number((totalGiven / totalDemand).toFixed(3)) : 1,
    people_fully_served: camps.filter((c) => !unmetCamps.has(c.id)).reduce((sum, c) => sum + c.population, 0),
    optimization_status: totalGiven === 0 && totalDemand > 0 ? "no_supply" : unmet.length > 0 ? "partial_shortage" : "all_demand_met",
    method: `Priority-weighted allocation (severity ${weights.severity}, population ${weights.population}, distance ${weights.distance}) with a ${Math.round(minShare * 100)}% minimum essential share per camp, then nearest-warehouse assignment. Heuristic; not a proven optimum.`,
  };
}

export interface DeliveryRequest {
  id: string;
  origin: LatLng;
  destination: LatLng;
  weight_kg: number;
  /** Higher is more urgent. */
  priority: number;
}

export interface FleetVehicle {
  id: string;
  name: string;
  capacity_kg: number;
  lat: number;
  lng: number;
  status: string;
}

export interface VehicleAssignmentResult {
  vehicle_assignments: {
    delivery_request_id: string;
    vehicle_id: string;
    vehicle_name: string;
    capacity_utilization: number;
    approach_km: number;
    estimated_delivery_minutes: number;
  }[];
  unassigned: { delivery_request_id: string; reason: string }[];
  method: string;
}

const AVERAGE_SPEED_KMH = 25;

/** Most urgent, heaviest loads first; each takes the closest available vehicle that fits, preferring a snug fit. */
export function assignVehicles(requests: readonly DeliveryRequest[], vehicles: readonly FleetVehicle[]): VehicleAssignmentResult {
  const free = vehicles.filter((v) => v.status === "available");
  const used = new Set<string>();
  const assignments: VehicleAssignmentResult["vehicle_assignments"] = [];
  const unassigned: VehicleAssignmentResult["unassigned"] = [];
  const ordered = requests.toSorted((a, b) => b.priority - a.priority || b.weight_kg - a.weight_kg || a.id.localeCompare(b.id));
  for (const r of ordered) {
    const candidates = free
      .filter((v) => !used.has(v.id) && v.capacity_kg >= r.weight_kg)
      .map((v) => {
        const approach = haversineKm([v.lat, v.lng], r.origin);
        const wasted = (v.capacity_kg - r.weight_kg) / v.capacity_kg;
        return { v, approach, cost: approach + wasted * 5 };
      })
      .toSorted((a, b) => a.cost - b.cost || a.v.id.localeCompare(b.v.id));
    const best = candidates[0];
    if (!best) {
      const anyFree = free.some((v) => !used.has(v.id));
      unassigned.push({ delivery_request_id: r.id, reason: anyFree ? `No available vehicle can carry ${Math.round(r.weight_kg)} kg` : "No available vehicles remain" });
      continue;
    }
    used.add(best.v.id);
    const tripKm = best.approach + haversineKm(r.origin, r.destination) * 1.3;
    assignments.push({
      delivery_request_id: r.id,
      vehicle_id: best.v.id,
      vehicle_name: best.v.name,
      capacity_utilization: Number((r.weight_kg / best.v.capacity_kg).toFixed(2)),
      approach_km: Number(best.approach.toFixed(2)),
      estimated_delivery_minutes: Math.round((tripKm / AVERAGE_SPEED_KMH) * 60),
    });
  }
  return {
    vehicle_assignments: assignments,
    unassigned,
    method: "Greedy assignment by urgency, then load; closest available vehicle with enough capacity. Times assume 25 km/h and are estimates.",
  };
}

export interface PlannedOrder {
  warehouse_id: string;
  camp_id: string;
  items: { product_id: string; quantity: number }[];
  weight_kg: number;
}

/** Groups an allocation into orders per warehouse and camp, each small enough for one vehicle. */
export function buildOrders(
  plan: readonly AllocationLine[],
  unitWeightKg: Readonly<Record<string, number>>,
  maxLoadKg: number,
): PlannedOrder[] {
  const groups = new Map<string, AllocationLine[]>();
  for (const line of plan) {
    const key = `${line.warehouse_id}|${line.camp_id}`;
    const list = groups.get(key) ?? [];
    list.push(line);
    groups.set(key, list);
  }
  const orders: PlannedOrder[] = [];
  for (const lines of groups.values()) {
    const first = lines[0];
    if (!first) continue;
    let current: PlannedOrder = { warehouse_id: first.warehouse_id, camp_id: first.camp_id, items: [], weight_kg: 0 };
    const flush = () => {
      if (current.items.length > 0) orders.push(current);
      current = { warehouse_id: first.warehouse_id, camp_id: first.camp_id, items: [], weight_kg: 0 };
    };
    for (const line of lines) {
      const unit = Math.max(0.001, unitWeightKg[line.product_id] ?? 1);
      let quantity = line.quantity;
      while (quantity > 0) {
        const room = maxLoadKg - current.weight_kg;
        const fits = Math.floor(room / unit);
        if (fits <= 0) {
          if (current.items.length === 0) break; // a single unit heavier than a vehicle cannot be shipped
          flush();
          continue;
        }
        const take = Math.min(quantity, fits);
        current.items.push({ product_id: line.product_id, quantity: take });
        current.weight_kg = Number((current.weight_kg + take * unit).toFixed(2));
        quantity -= take;
      }
    }
    flush();
  }
  return orders;
}

function scale(rec: Readonly<Record<string, number>>, m: number): Record<string, number> {
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, Math.round(v * m)]));
}

export interface ScenarioParameters {
  population_multiplier?: number;
  supply_multiplier?: number;
  vehicle_capacity_multiplier?: number;
}

export function simulateScenario(
  camps: readonly CampDemand[],
  warehouses: readonly WarehouseStock[],
  vehicles: readonly FleetVehicle[],
  unitWeightKg: Readonly<Record<string, number>>,
  params: ScenarioParameters,
  options: { weights?: PriorityWeights; minEssentialShare?: number } = {},
) {
  const popMul = params.population_multiplier ?? 1;
  const supMul = params.supply_multiplier ?? 1;
  const capMul = params.vehicle_capacity_multiplier ?? 1;
  const run = (pm: number, sm: number, cm: number) => {
    const result = optimizeAllocation(
      camps.map((c) => ({ ...c, population: Math.round(c.population * pm), demand: scale(c.demand, pm) })),
      warehouses.map((w) => ({ ...w, stock: scale(w.stock, sm) })),
      options,
    );
    const weight = result.allocation_plan.reduce((sum, l) => sum + l.quantity * (unitWeightKg[l.product_id] ?? 1), 0);
    const capacity = vehicles.filter((v) => v.status === "available").reduce((sum, v) => sum + v.capacity_kg * cm, 0);
    return {
      fill_rate: result.fill_rate,
      unmet_lines: result.unmet_demand.length,
      unmet_units: result.unmet_demand.reduce((sum, u) => sum + u.quantity, 0),
      people_fully_served: result.people_fully_served,
      load_kg: Math.round(weight),
      fleet_capacity_kg_per_wave: Math.round(capacity),
      delivery_waves_needed: capacity > 0 ? Math.ceil(weight / capacity) : null,
      shortages: result.unmet_demand,
    };
  };
  const baseline = run(1, 1, 1);
  const scenario = run(popMul, supMul, capMul);
  return {
    scenario_results: scenario,
    baseline,
    resource_shortages: scenario.shortages,
    delivery_performance: { delivery_waves_needed: scenario.delivery_waves_needed, load_kg: scenario.load_kg, fleet_capacity_kg_per_wave: scenario.fleet_capacity_kg_per_wave },
    comparison_metrics: {
      fill_rate_change: Number((scenario.fill_rate - baseline.fill_rate).toFixed(3)),
      unmet_units_change: scenario.unmet_units - baseline.unmet_units,
      people_fully_served_change: scenario.people_fully_served - baseline.people_fully_served,
    },
  };
}
