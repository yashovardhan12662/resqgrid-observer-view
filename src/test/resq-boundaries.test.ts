import { describe, expect, it } from "vitest";
import { deliveryPhase, deliveryPosition, deliveryProgress } from "@/lib/resq/delivery";
import { pickCurrentDisaster } from "@/lib/resq/current";
import { calculateDemand, forecastDemand } from "@/lib/resq/demand";
import { distanceToPolylineKm, hazardsOnRoute, haversineKm, parseGeometry, pointAlong, polylineLengthKm, type LatLng } from "@/lib/resq/geo";
import { assessRisk, severityForScore } from "@/lib/resq/risk";

describe("distances and geometry", () => {
  const line: LatLng[] = [[17, 78], [18, 78]];

  it("measures one degree of latitude as about 111 km and zero between identical points", () => {
    expect(haversineKm([17, 78], [18, 78])).toBeCloseTo(111.19, 1);
    expect(haversineKm([17, 78], [17, 78])).toBe(0);
  });

  it("treats an empty or single-point line as having no length", () => {
    expect(polylineLengthKm([])).toBe(0);
    expect(polylineLengthKm([[17, 78]])).toBe(0);
  });

  it("keeps a position on the line when the fraction is out of range", () => {
    expect(pointAlong(line, -1)).toEqual([17, 78]);
    expect(pointAlong(line, 2)).toEqual([18, 78]);
    expect(pointAlong([], 0.5)).toBeNull();
    expect(pointAlong([[17, 78], [17, 78]], 0.5)).toEqual([17, 78]);
  });

  it("reports no distance to an empty line and the direct distance to a single point", () => {
    expect(distanceToPolylineKm([17, 78], [])).toBe(Number.POSITIVE_INFINITY);
    expect(distanceToPolylineKm([18, 78], [[17, 78]])).toBeCloseTo(111.19, 1);
  });

  it("counts a closure only when the route passes within its radius", () => {
    const zone = { id: "z", name: "Closure", lat: 17.5, lng: 78.02, radius_km: 1 };
    expect(hazardsOnRoute(line, [zone])).toEqual([]);
    expect(hazardsOnRoute(line, [{ ...zone, radius_km: 3 }]).map((z) => z.id)).toEqual(["z"]);
  });

  it("drops malformed points from a stored route", () => {
    expect(parseGeometry([[1, 2], ["a", 3], null, [4], [5, 6, 7]])).toEqual([[1, 2], [5, 6]]);
    expect(parseGeometry("not a route")).toEqual([]);
    expect(parseGeometry(null)).toEqual([]);
  });
});

describe("risk score boundaries", () => {
  const calm = { rainfall24hMm: 0, maxWindKmh: null, exposedPopulation: 0, activeRoadClosures: 0, openIncidents: 0, criticalAreas: 0, totalAreas: 0 };

  it("changes severity exactly at 25, 50 and 75", () => {
    expect([24, 25, 49, 50, 74, 75].map(severityForScore)).toEqual(["low", "moderate", "moderate", "high", "high", "critical"]);
  });

  it("never scores above 100 however extreme the inputs", () => {
    const r = assessRisk({ rainfall24hMm: 1000, maxWindKmh: 500, exposedPopulation: 1_000_000, activeRoadClosures: 10, openIncidents: 10, criticalAreas: 3, totalAreas: 3 });
    expect(r.risk_score).toBe(100);
    expect(r.severity).toBe("critical");
    expect(r.confidence).toBe(0.8);
  });

  it("scores a calm situation as zero and recommends monitoring only", () => {
    const r = assessRisk(calm);
    expect(r.risk_score).toBe(0);
    expect(r.severity).toBe("low");
    expect(r.recommended_actions).toEqual(["Continue monitoring; no immediate escalation indicated."]);
  });

  it("lowers confidence for each missing data source", () => {
    expect(assessRisk(calm).confidence).toBe(0.65);
    expect(assessRisk({ ...calm, rainfall24hMm: null }).confidence).toBe(0.35);
    expect(assessRisk({ ...calm, totalAreas: 2 }).confidence).toBe(0.8);
  });

  it("recommends verifying closures and resolving incidents when they exist", () => {
    const actions = assessRisk({ ...calm, activeRoadClosures: 1, openIncidents: 1, rainfall24hMm: 60 }).recommended_actions;
    expect(actions).toHaveLength(3);
    expect(actions.join(" ")).toMatch(/Verify reported road closures/);
    expect(actions.join(" ")).toMatch(/pre-position stock/);
    expect(actions.join(" ")).toMatch(/Resolve open delivery incidents/);
  });
});

describe("demand boundaries", () => {
  const water = { id: "water", name: "Water", category: "water", unit: "L", per_person_per_day: 2, per_person_once: 0 };
  const tarp = { id: "tarp", name: "Tarpaulin", category: "other", unit: "pcs", per_person_per_day: 0, per_person_once: 0.25 };

  it("needs nothing for an empty or negative population", () => {
    expect(calculateDemand([water, tarp], 0, 3)).toEqual([]);
    expect(calculateDemand([water, tarp], -50, 3)).toEqual([]);
  });

  it("plans for at least one day", () => {
    expect(calculateDemand([water], 10, 0)[0]?.required_quantity).toBe(20);
  });

  it("limits the result to the requested categories and gives unknown categories medium priority", () => {
    expect(calculateDemand([water, tarp], 100, 1, ["water"]).map((l) => l.product_id)).toEqual(["water"]);
    expect(calculateDemand([tarp], 100, 1)[0]).toMatchObject({ required_quantity: 25, priority: "medium" });
  });

  it("reports the shortfall and the day stock runs out", () => {
    const f = forecastDemand({ products: [water], population: 100, days: 2, dailyGrowthRate: 0, available: { water: 300 } });
    expect(f.forecasted_demand[0]).toMatchObject({ quantity: 400, per_day: [200, 200] });
    expect(f.resource_shortages).toEqual([{ product_id: "water", resource_name: "Water", unit: "L", shortfall: 100, runs_out_on_day: 2 }]);
    expect(f.confidence_score).toBe(0.47);
  });

  it("reports no shortage when stock covers the forecast", () => {
    const f = forecastDemand({ products: [water], population: 100, days: 2, dailyGrowthRate: 0, available: { water: 400 } });
    expect(f.resource_shortages).toEqual([]);
  });

  it("grows demand with the sheltered population", () => {
    const f = forecastDemand({ products: [water], population: 100, days: 2, dailyGrowthRate: 1 });
    expect(f.forecasted_demand[0]?.per_day).toEqual([200, 400]);
  });

  it("blends observed consumption half and half, and trusts it more", () => {
    const f = forecastDemand({ products: [water], population: 100, days: 2, dailyGrowthRate: 0, historicalDailyConsumption: { water: 100 } });
    expect(f.forecasted_demand[0]?.quantity).toBe(300);
    expect(f.confidence_score).toBe(0.67);
  });

  it("never claims less than 20% confidence on a long horizon", () => {
    expect(forecastDemand({ products: [water], population: 100, days: 30, dailyGrowthRate: 0 }).confidence_score).toBe(0.2);
  });
});

describe("delivery progress boundaries", () => {
  const start = "2026-01-01T00:00:00.000Z";
  const t0 = new Date(start).getTime();
  const moving = { status: "in_transit", progress_base: 0, progress_started_at: start, sim_duration_s: 100 };

  it("stays between the start and the end of the route", () => {
    expect(deliveryProgress(moving, t0 - 60_000)).toBe(0);
    expect(deliveryProgress(moving, t0 + 25_000)).toBe(0.25);
    expect(deliveryProgress(moving, t0 + 500_000)).toBe(1);
  });

  it("holds its saved position when it has not started moving", () => {
    expect(deliveryProgress({ ...moving, progress_started_at: null, progress_base: 0.4 }, t0 + 50_000)).toBe(0.4);
    expect(deliveryProgress({ ...moving, progress_started_at: null, progress_base: 1.5 }, t0)).toBe(1);
    expect(deliveryProgress({ ...moving, progress_started_at: null, progress_base: -1 }, t0)).toBe(0);
  });

  it("treats a zero duration as one second rather than dividing by zero", () => {
    expect(deliveryProgress({ ...moving, sim_duration_s: 0 }, t0 + 500)).toBe(0.5);
  });

  it("lets a recorded outcome override the clock", () => {
    expect(deliveryProgress({ ...moving, status: "delivered" }, t0)).toBe(1);
    expect(deliveryPhase({ ...moving, status: "delivered" }, t0)).toBe("delivered");
    expect(deliveryPhase({ ...moving, status: "failed" }, t0 + 500_000)).toBe("failed");
    expect(deliveryPhase({ ...moving, status: "blocked" }, t0 + 500_000)).toBe("blocked");
    expect(deliveryPhase(moving, t0 + 99_000)).toBe("in_transit");
    expect(deliveryPhase(moving, t0 + 100_000)).toBe("arrived");
  });

  it("has no map position without a usable route", () => {
    expect(deliveryPosition(moving, null, t0)).toBeNull();
    expect(deliveryPosition(moving, [[17, 78], [18, 78]], t0 + 100_000)).toEqual([18, 78]);
  });
});

describe("current emergency fallbacks", () => {
  const base = { status: "active", severity: "high", affected_population: 1000, created_at: "2026-01-01T00:00:00Z" };

  it("has none to show when nothing is registered", () => {
    expect(pickCurrentDisaster([], [])).toBeUndefined();
  });

  it("shows a closed emergency only when no open one exists", () => {
    const closed = { ...base, id: "closed", status: "closed" };
    expect(pickCurrentDisaster([closed], [])?.id).toBe("closed");
    expect(pickCurrentDisaster([closed, { ...base, id: "open", severity: "low" }], [])?.id).toBe("open");
  });

  it("ignores closed camps, then prefers more people affected, then the oldest", () => {
    const a = { ...base, id: "a" };
    const bigger = { ...base, id: "bigger", affected_population: 5000 };
    const older = { ...base, id: "older", created_at: "2025-06-01T00:00:00Z" };
    expect(pickCurrentDisaster([a, bigger], [{ disaster_id: "a", status: "closed" }])?.id).toBe("bigger");
    expect(pickCurrentDisaster([a, older], [])?.id).toBe("older");
    expect(pickCurrentDisaster([{ ...a, severity: "unrated" }, { ...base, id: "low", severity: "low" }], [])?.id).toBe("low");
  });
});
