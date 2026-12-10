import { describe, expect, it } from "vitest";
import { assignVehicles, buildOrders, optimizeAllocation, simulateScenario } from "@/lib/resq/optimizer";

const campA = { id: "a", name: "A", lat: 17.37, lng: 78.5, population: 1000, priority: 5, demand: { water: 3000 } };
const campB = { id: "b", name: "B", lat: 17.39, lng: 78.52, population: 1000, priority: 2, demand: { water: 3000 } };
const depot = { id: "w1", name: "W1", lat: 17.38, lng: 78.5, stock: { water: 4000 } };
const sum = (lines: readonly { quantity: number }[]) => lines.reduce((s, l) => s + l.quantity, 0);

const line = (camp: string, product: string, quantity: number) => ({ camp_id: camp, product_id: product, warehouse_id: "w1", quantity, distance_km: 1 });

describe("allocation edge cases", () => {
  it("returns an empty, fully met plan when there are no camps", () => {
    const r = optimizeAllocation([], [depot]);
    expect(r.allocation_plan).toEqual([]);
    expect(r.fill_rate).toBe(1);
    expect(r.optimization_status).toBe("all_demand_met");
    expect(r.people_fully_served).toBe(0);
  });

  it("reports no supply and all demand unmet when there are no warehouses or no stock", () => {
    for (const warehouses of [[], [{ ...depot, stock: { water: 0 } }]]) {
      const r = optimizeAllocation([campA, campB], warehouses);
      expect(r.optimization_status).toBe("no_supply");
      expect(r.fill_rate).toBe(0);
      expect(sum(r.unmet_demand)).toBe(6000);
      expect(r.people_fully_served).toBe(0);
    }
  });

  it("shares stock evenly when it cannot cover even the minimum share", () => {
    const r = optimizeAllocation([campA, campB], [{ ...depot, stock: { water: 1500 } }], { minEssentialShare: 0.5 });
    expect(r.quantities_per_camp).toEqual({ a: { water: 750 }, b: { water: 750 } });
  });

  it("gives a rounding leftover to the most severe camp and wastes nothing", () => {
    const r = optimizeAllocation([campA, campB], [{ ...depot, stock: { water: 1501 } }], { minEssentialShare: 0.5 });
    expect(r.quantities_per_camp).toEqual({ a: { water: 751 }, b: { water: 750 } });
    expect(sum(r.allocation_plan)).toBe(1501);
  });

  it("breaks ties between equal camps and equidistant warehouses by id, whatever the input order", () => {
    const twin = { ...campA, id: "b", name: "B" };
    const w2 = { ...depot, id: "w2", name: "W2", stock: { water: 1500 } };
    const w1 = { ...depot, stock: { water: 1500 } };
    const r = optimizeAllocation([twin, campA], [w2, w1], { minEssentialShare: 0 });
    expect(r.quantities_per_camp).toEqual({ a: { water: 3000 }, b: { water: 0 } });
    expect(r.allocation_plan.map((l) => l.warehouse_id)).toEqual(["w1", "w2"]);
  });

  it("allocates each product on its own stock and leaves the inputs untouched", () => {
    const camps = [{ ...campA, demand: { water: 1000, food: 500 } }];
    const warehouses = [{ ...depot, stock: { water: 5000, food: 200 } }];
    const before = structuredClone({ camps, warehouses });
    const r = optimizeAllocation(camps, warehouses);
    expect(r.quantities_per_camp).toEqual({ a: { food: 200, water: 1000 } });
    expect(r.unmet_demand).toEqual([{ camp_id: "a", product_id: "food", quantity: 300 }]);
    expect(r.fill_rate).toBe(0.8);
    expect({ camps, warehouses }).toEqual(before);
  });

  it("draws from a second warehouse when the nearest runs out", () => {
    const far = { id: "w2", name: "W2", lat: 17.6, lng: 78.5, stock: { water: 5000 } };
    const r = optimizeAllocation([campA], [far, { ...depot, stock: { water: 1000 } }]);
    expect(r.allocation_plan.map((l) => [l.warehouse_id, l.quantity])).toEqual([["w1", 1000], ["w2", 2000]]);
    expect(r.warehouse_assignments["w2"]).toEqual([{ camp_id: "a", product_id: "water", quantity: 2000 }]);
  });
});

describe("order packing", () => {
  it("fills one vehicle exactly with mixed products", () => {
    const orders = buildOrders([line("a", "water", 600), line("a", "food", 300)], { water: 1, food: 2 }, 1200);
    expect(orders).toEqual([{ warehouse_id: "w1", camp_id: "a", weight_kg: 1200, items: [{ product_id: "water", quantity: 600 }, { product_id: "food", quantity: 300 }] }]);
  });

  it("keeps each camp's goods in separate orders", () => {
    const orders = buildOrders([line("a", "water", 100), line("b", "water", 100)], { water: 1 }, 1200);
    expect(orders.map((o) => o.camp_id)).toEqual(["a", "b"]);
  });

  it("ships every allocated unit when splitting across vehicles", () => {
    const orders = buildOrders([line("a", "water", 2500), line("a", "food", 700)], { water: 1, food: 2 }, 1200);
    expect(orders.every((o) => o.weight_kg <= 1200)).toBe(true);
    const shipped = orders.flatMap((o) => o.items);
    expect(sum(shipped.filter((i) => i.product_id === "water"))).toBe(2500);
    expect(sum(shipped.filter((i) => i.product_id === "food"))).toBe(700);
  });

  it("leaves out an item heavier than any vehicle instead of looping forever", () => {
    expect(buildOrders([line("a", "generator", 2)], { generator: 2000 }, 1200)).toEqual([]);
  });

  it("returns no orders for an empty plan", () => {
    expect(buildOrders([], {}, 1200)).toEqual([]);
  });
});

describe("vehicle assignment edge cases", () => {
  const at = { lat: 17.4, lng: 78.5, status: "available" };
  const van = { id: "van", name: "Van", capacity_kg: 1200, ...at };
  const truck = { id: "truck", name: "Truck", capacity_kg: 9000, ...at };

  it("serves the most urgent request first and uses each vehicle once", () => {
    const r = assignVehicles([{ id: "routine", origin: [17.4, 78.5], destination: [17.37, 78.5], weight_kg: 1000, priority: 1 }, { id: "urgent", origin: [17.4, 78.5], destination: [17.37, 78.5], weight_kg: 200, priority: 5 }], [van]);
    expect(r.vehicle_assignments.map((a) => a.delivery_request_id)).toEqual(["urgent"]);
    expect(r.unassigned).toEqual([{ delivery_request_id: "routine", reason: "No available vehicles remain" }]);
  });

  it("explains when free vehicles are too small", () => {
    const r = assignVehicles([{ id: "d1", origin: [17.4, 78.5], destination: [17.37, 78.5], weight_kg: 3000, priority: 3 }], [van]);
    expect(r.unassigned).toEqual([{ delivery_request_id: "d1", reason: "No available vehicle can carry 3000 kg" }]);
  });

  it("accepts a load that exactly fills a vehicle and prefers the snug fit", () => {
    const exact = assignVehicles([{ id: "d1", origin: [17.4, 78.5], destination: [17.37, 78.5], weight_kg: 1200, priority: 3 }], [truck, van]);
    expect(exact.vehicle_assignments[0]).toMatchObject({ vehicle_id: "van", capacity_utilization: 1, approach_km: 0 });
  });

  it("picks between identical vehicles by id", () => {
    const r = assignVehicles([{ id: "d1", origin: [17.4, 78.5], destination: [17.37, 78.5], weight_kg: 500, priority: 3 }], [{ ...van, id: "v2" }, { ...van, id: "v1" }]);
    expect(r.vehicle_assignments[0]?.vehicle_id).toBe("v1");
  });
});

describe("what-if scenarios", () => {
  const fleet = [{ id: "van", name: "Van", capacity_kg: 1200, lat: 17.4, lng: 78.5, status: "available" }];
  const weights = { water: 1 };

  it("matches the baseline when nothing is changed", () => {
    const r = simulateScenario([campA, campB], [depot], fleet, weights, {});
    expect(r.scenario_results).toEqual(r.baseline);
    expect(r.comparison_metrics).toEqual({ fill_rate_change: 0, unmet_units_change: 0, people_fully_served_change: 0 });
    expect(r.baseline).toMatchObject({ load_kg: 4000, fleet_capacity_kg_per_wave: 1200, delivery_waves_needed: 4 });
  });

  it("shows every unit as short when supply is lost", () => {
    const r = simulateScenario([campA, campB], [depot], fleet, weights, { supply_multiplier: 0 });
    expect(r.scenario_results.fill_rate).toBe(0);
    expect(r.scenario_results.unmet_units).toBe(6000);
    expect(r.comparison_metrics.unmet_units_change).toBe(4000);
  });

  it("doubles demand when the sheltered population doubles", () => {
    const r = simulateScenario([campA, campB], [depot], fleet, weights, { population_multiplier: 2 });
    expect(r.scenario_results.unmet_units).toBe(8000);
  });

  it("changes delivery waves, not the allocation, when vehicle capacity changes", () => {
    const r = simulateScenario([campA, campB], [depot], fleet, weights, { vehicle_capacity_multiplier: 2 });
    expect(r.delivery_performance).toEqual({ delivery_waves_needed: 2, load_kg: 4000, fleet_capacity_kg_per_wave: 2400 });
    expect(r.comparison_metrics.fill_rate_change).toBe(0);
  });

  it("cannot estimate delivery waves without an available vehicle", () => {
    const r = simulateScenario([campA, campB], [depot], [{ ...fleet[0], id: "van", name: "Van", capacity_kg: 1200, lat: 17.4, lng: 78.5, status: "maintenance" }], weights, {});
    expect(r.delivery_performance.delivery_waves_needed).toBeNull();
  });

  it("leaves the supplied camps, stock and fleet unchanged", () => {
    const input = { camps: [campA, campB], warehouses: [depot], fleet };
    const before = structuredClone(input);
    simulateScenario(input.camps, input.warehouses, input.fleet, weights, { population_multiplier: 3, supply_multiplier: 0.5 });
    expect(input).toEqual(before);
  });
});
