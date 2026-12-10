import { AUDIT_CSV_HEADER, auditCsv, csvCell } from "@/lib/resq/audit-csv";
import { pickCurrentDisaster } from "@/lib/resq/current";
import { describe, expect, it } from "vitest";
import { calculateDemand, forecastDemand } from "@/lib/resq/demand";
import { deliveryPhase, deliveryProgress } from "@/lib/resq/delivery";
import { hazardsOnRoute, haversineKm, pointAlong } from "@/lib/resq/geo";
import { assignVehicles, buildOrders, optimizeAllocation } from "@/lib/resq/optimizer";
import { assessRisk } from "@/lib/resq/risk";
import { toJsonObject } from "@/lib/resq/tools/types";

const water = { id: "water", name: "Drinking water", category: "water", unit: "litre", per_person_per_day: 3, per_person_once: 0 };
const blankets = { id: "blanket", name: "Blankets", category: "shelter", unit: "piece", per_person_per_day: 0, per_person_once: 0.5 };

describe("demand calculation", () => {
  it("multiplies people by daily ration and days, and adds one-off items once", () => {
    const lines = calculateDemand([water, blankets], 1800, 3);
    expect(lines.find((l) => l.product_id === "water")?.required_quantity).toBe(16200);
    expect(lines.find((l) => l.product_id === "blanket")?.required_quantity).toBe(900);
  });

  it("discloses assumptions and limitations with every forecast", () => {
    const f = forecastDemand({ products: [water], population: 1000, days: 2, dailyGrowthRate: 0, available: { water: 4000 } });
    expect(f.forecasted_demand[0]?.quantity).toBe(6000);
    expect(f.resource_shortages[0]?.shortfall).toBe(2000);
    expect(f.resource_shortages[0]?.runs_out_on_day).toBe(2);
    expect(f.assumptions.length).toBeGreaterThan(0);
    expect(f.data_limitations.length).toBeGreaterThan(0);
  });
});

describe("resource allocation", () => {
  const camps = [
    { id: "a", name: "A", lat: 17.37, lng: 78.5, population: 1000, priority: 5, demand: { water: 3000 } },
    { id: "b", name: "B", lat: 17.39, lng: 78.52, population: 1000, priority: 2, demand: { water: 3000 } },
  ];
  const near = { id: "w1", name: "W1", lat: 17.38, lng: 78.5, stock: { water: 4000 } };

  it("never allocates more than the stock on hand", () => {
    const r = optimizeAllocation(camps, [near]);
    const total = r.allocation_plan.reduce((s, l) => s + l.quantity, 0);
    expect(total).toBe(4000);
    expect(r.optimization_status).toBe("partial_shortage");
  });

  it("gives every camp its minimum essential share before topping up the most severe camp", () => {
    const r = optimizeAllocation(camps, [near], { minEssentialShare: 0.5 });
    expect(r.quantities_per_camp["b"]?.["water"]).toBe(1500);
    expect(r.quantities_per_camp["a"]?.["water"]).toBe(2500);
    expect(r.unmet_demand).toEqual([
      { camp_id: "a", product_id: "water", quantity: 500 },
      { camp_id: "b", product_id: "water", quantity: 1500 },
    ]);
  });

  it("meets all demand when supply is sufficient", () => {
    const r = optimizeAllocation(camps, [{ ...near, stock: { water: 9000 } }]);
    expect(r.optimization_status).toBe("all_demand_met");
    expect(r.fill_rate).toBe(1);
  });

  it("splits an allocation into orders that fit one vehicle", () => {
    const orders = buildOrders([{ camp_id: "a", product_id: "water", warehouse_id: "w1", quantity: 2500, distance_km: 1 }], { water: 1 }, 1200);
    expect(orders.map((o) => o.weight_kg)).toEqual([1200, 1200, 100]);
  });
});

describe("vehicle assignment", () => {
  it("never assigns a load heavier than the vehicle or a vehicle that is not available", () => {
    const r = assignVehicles(
      [{ id: "d1", origin: [17.4, 78.5], destination: [17.37, 78.5], weight_kg: 3000, priority: 3 }],
      [
        { id: "van", name: "Van", capacity_kg: 1200, lat: 17.4, lng: 78.5, status: "available" },
        { id: "busy", name: "Busy truck", capacity_kg: 9000, lat: 17.4, lng: 78.5, status: "in_transit" },
      ],
    );
    expect(r.vehicle_assignments).toEqual([]);
    expect(r.unassigned[0]?.delivery_request_id).toBe("d1");
  });
});

describe("routes and deliveries", () => {
  const line: [number, number][] = [[17.4, 78.5], [17.38, 78.5], [17.36, 78.5]];

  it("flags a closure that lies on the route and ignores one far away", () => {
    const on = { id: "c1", name: "On route", lat: 17.38, lng: 78.501, radius_km: 0.4 };
    const off = { id: "c2", name: "Far", lat: 17.38, lng: 78.56, radius_km: 0.4 };
    expect(hazardsOnRoute(line, [on, off]).map((h) => h.id)).toEqual(["c1"]);
  });

  it("places a vehicle halfway along its route at 50% progress", () => {
    const p = pointAlong(line, 0.5);
    expect(p && haversineKm(p, [17.38, 78.5])).toBeLessThan(0.05);
  });

  it("holds a blocked delivery in place and marks an arrived one as awaiting confirmation", () => {
    const start = Date.parse("2026-01-01T00:00:00Z");
    const blocked = { status: "blocked", progress_base: 0.55, progress_started_at: null, sim_duration_s: 60 };
    expect(deliveryProgress(blocked, start + 600_000)).toBe(0.55);
    const moving = { status: "in_transit", progress_base: 0, progress_started_at: "2026-01-01T00:00:00Z", sim_duration_s: 60 };
    expect(deliveryPhase(moving, start + 30_000)).toBe("in_transit");
    expect(deliveryPhase(moving, start + 61_000)).toBe("arrived");
  });
});

describe("risk assessment", () => {
  it("lowers confidence when weather data is missing", () => {
    const base = { exposedPopulation: 41500, activeRoadClosures: 1, openIncidents: 1, criticalAreas: 1, totalAreas: 4, maxWindKmh: 20 };
    const withWeather = assessRisk({ ...base, rainfall24hMm: 80 });
    const without = assessRisk({ ...base, rainfall24hMm: null });
    expect(without.confidence).toBeLessThan(withWeather.confidence);
    expect(withWeather.risk_score).toBeGreaterThanOrEqual(50);
  });
});

describe("current emergency", () => {
  const flood = { id: "flood", status: "active", severity: "high", affected_population: 41500, created_at: "2026-01-01T00:00:00Z" };
  const camps = [{ disaster_id: "flood", status: "open" }];

  it("keeps working on the emergency that has relief camps when another is registered", () => {
    const drill = { id: "drill", status: "active", severity: "critical", affected_population: 90000, created_at: "2026-02-01T00:00:00Z" };
    expect(pickCurrentDisaster([drill, flood], camps)?.id).toBe("flood");
  });

  it("prefers the more severe emergency when both have camps, and skips closed ones", () => {
    const quake = { id: "quake", status: "active", severity: "critical", affected_population: 100, created_at: "2026-02-01T00:00:00Z" };
    const closed = { id: "old", status: "closed", severity: "critical", affected_population: 999999, created_at: "2025-01-01T00:00:00Z" };
    const all = [...camps, { disaster_id: "quake", status: "open" }, { disaster_id: "old", status: "open" }];
    expect(pickCurrentDisaster([flood, closed, quake], all)?.id).toBe("quake");
  });
});

describe("tool input logging", () => {
  it("drops keys that could reach an object's prototype", () => {
    const hostile: unknown = JSON.parse('{"order_id":"x","__proto__":{"polluted":true},"nested":{"constructor":{"a":1},"ok":2}}');
    const logged = toJsonObject(hostile);
    expect(logged).toEqual({ order_id: "x", nested: { ok: 2 } });
    expect(Object.getPrototypeOf(logged)).toBe(Object.prototype);
    expect("polluted" in logged).toBe(false);
  });
});

describe("audit trail export", () => {
  const row = { id: "a1", created_at: "2026-12-10T08:00:00+05:30", action: "order.approved", actor_id: "u1", actor_label: null, entity_type: "relief_order", entity_id: "o1", details: { note: 'ok, "urgent"' } };

  it("writes one line per record with the person's name, email and UTC time", () => {
    const csv = auditCsv([row], [{ id: "u1", display_name: "Asha Rao", email: "asha@example.org" }]);
    const lines = csv.replace("\uFEFF", "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(AUDIT_CSV_HEADER.join(","));
    expect(lines[1]).toBe('2026-12-10T02:30:00.000Z,order.approved,Asha Rao,asha@example.org,u1,relief_order,o1,"{""note"":""ok, \\""urgent\\""""}",a1');
  });

  it("falls back to the recorded label when the account is not visible", () => {
    const csv = auditCsv([{ ...row, actor_id: null, actor_label: "agent:monitoring" }], []);
    expect(csv).toContain("order.approved,agent:monitoring,,,relief_order");
  });

  it("stops a spreadsheet from running typed text as a formula", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("@cmd")).toBe(`"'@cmd"`);
    expect(csvCell("-2")).toBe(`"'-2"`);
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
  });
});
