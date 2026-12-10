import { z } from "zod";
import { deliveryPosition } from "../delivery";
import { assignVehicles, buildOrders, DEFAULT_WEIGHTS, optimizeAllocation, simulateScenario } from "../optimizer";
import { findRoutes } from "../routing";
import { loadClosures, loadPlanningData } from "./context";
import { ToolFailure, found, tool, unwrap, zId, zPoint } from "./types";

const zWeights = z.object({ severity: z.number().min(0).max(1), population: z.number().min(0).max(1), distance: z.number().min(0).max(1) });

export const optimizeResourceAllocation = tool({
  name: "optimize_resource_allocation",
  title: "Optimize resource allocation",
  category: "Resource optimization",
  description: "Calculate how to distribute available warehouse stock across relief camps. Uses recorded stock and camp head counts only; weighs severity, population and distance, and guarantees each camp a minimum essential share before topping up the most severe.",
  input: {
    disaster_id: zId,
    affected_camps: z.array(zId).optional().describe("Limit to these camps. Defaults to all open camps."),
    available_warehouses: z.array(zId).optional().describe("Limit to these warehouses. Defaults to all."),
    planning_days: z.number().int().min(1).max(30).optional().describe("Days of supply to plan. Defaults to the configured planning horizon."),
    priority_weights: zWeights.optional(),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const settings = unwrap(await db.from("settings").select("*").limit(1).single());
    const days = input.planning_days ?? settings.planning_horizon_days;
    const data = await loadPlanningData(db, input.disaster_id, days, input.affected_camps, input.available_warehouses);
    const result = optimizeAllocation(data.camps, data.warehouses, { weights: input.priority_weights ?? DEFAULT_WEIGHTS, minEssentialShare: settings.min_essential_share });
    const maxCapacity = Math.max(0, ...data.vehicles.filter((v) => v.status === "available").map((v) => v.capacity_kg));
    const orders = maxCapacity > 0 ? buildOrders(result.allocation_plan, data.unitWeightKg, maxCapacity) : [];
    const fleetCapacity = data.vehicles.filter((v) => v.status === "available").reduce((s, v) => s + v.capacity_kg, 0);
    const loadKg = result.allocation_plan.reduce((s, l) => s + l.quantity * (data.unitWeightKg[l.product_id] ?? 1), 0);
    return {
      planning_days: days,
      ...result,
      suggested_orders: orders,
      vehicle_capacity: {
        load_kg: Math.round(loadKg),
        available_fleet_capacity_kg: fleetCapacity,
        largest_available_vehicle_kg: maxCapacity,
        delivery_waves_needed: fleetCapacity > 0 ? Math.ceil(loadKg / fleetCapacity) : null,
      },
      names: data.names,
      limitations: ["Stock is the last recorded warehouse inventory.", "Distances are straight-line; road access is checked separately when routes are planned."],
    };
  },
});

export const optimizeVehicleAssignment = tool({
  name: "optimize_vehicle_assignment",
  title: "Optimize vehicle assignment",
  category: "Resource optimization",
  description: "Assign available vehicles to delivery requests by urgency, load and distance. Never assigns a vehicle that is busy or too small for the load. This plans only; dispatch needs an approved order.",
  input: {
    delivery_requests: z.array(z.object({
      id: z.string().min(1).max(80),
      origin: zPoint,
      destination: zPoint,
      weight_kg: z.number().positive(),
      priority: z.number().int().min(1).max(5),
    })).min(1).max(100),
    available_vehicles: z.array(zId).optional().describe("Limit to these vehicles. Defaults to every available vehicle."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const vehicles = unwrap(await db.from("vehicles").select("*"));
    const pool = vehicles.filter((v) => !input.available_vehicles || input.available_vehicles.includes(v.id));
    const result = assignVehicles(
      input.delivery_requests.map((r) => ({ id: r.id, origin: [r.origin.lat, r.origin.lng], destination: [r.destination.lat, r.destination.lng], weight_kg: r.weight_kg, priority: r.priority })),
      pool.map((v) => ({ id: v.id, name: v.name, capacity_kg: v.capacity_kg, lat: v.lat, lng: v.lng, status: v.status })),
    );
    return {
      vehicle_assignments: result.vehicle_assignments,
      assigned_deliveries: result.vehicle_assignments.map((a) => a.delivery_request_id),
      vehicle_capacity_utilization: Object.fromEntries(result.vehicle_assignments.map((a) => [a.vehicle_id, a.capacity_utilization])),
      estimated_delivery_times: Object.fromEntries(result.vehicle_assignments.map((a) => [a.delivery_request_id, `${a.estimated_delivery_minutes} min (estimate)`])),
      unassigned: result.unassigned,
      method: result.method,
    };
  },
});

export const simulateReliefScenario = tool({
  name: "simulate_relief_scenario",
  title: "Simulate relief scenario",
  category: "Resource optimization",
  description: "Simulate a what-if scenario (more people, less stock, fewer vehicles) and compare shortages and delivery load against the current baseline. Changes nothing.",
  input: {
    disaster_id: zId,
    scenario_parameters: z.object({
      population_multiplier: z.number().min(0.1).max(10).optional().describe("1.5 means 50% more people in camps."),
      supply_multiplier: z.number().min(0).max(10).optional().describe("0.5 means half the warehouse stock."),
      vehicle_capacity_multiplier: z.number().min(0).max(10).optional(),
    }),
    planning_days: z.number().int().min(1).max(30).optional(),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const settings = unwrap(await db.from("settings").select("*").limit(1).single());
    const data = await loadPlanningData(db, input.disaster_id, input.planning_days ?? settings.planning_horizon_days);
    const p = input.scenario_parameters;
    return {
      ...simulateScenario(data.camps, data.warehouses, data.vehicles, data.unitWeightKg, {
        ...(p.population_multiplier === undefined ? {} : { population_multiplier: p.population_multiplier }),
        ...(p.supply_multiplier === undefined ? {} : { supply_multiplier: p.supply_multiplier }),
        ...(p.vehicle_capacity_multiplier === undefined ? {} : { vehicle_capacity_multiplier: p.vehicle_capacity_multiplier }),
      }, { minEssentialShare: settings.min_essential_share }),
      names: data.names,
      note: "A simulation of recorded stock and head counts. It does not change any data.",
    };
  },
});

export const findSafeRoutes = tool({
  name: "find_safe_routes",
  title: "Find route candidates",
  category: "Route planning",
  description: "Find feasible delivery routes that avoid reported road closures and hazard zones. Routes are candidates, never guaranteed safe: each carries its known hazards, data freshness and a confidence figure, and needs ground verification.",
  input: {
    origin: zPoint,
    destination: zPoint,
    vehicle_type: z.enum(["truck", "medium_truck", "van", "boat"]).optional(),
    hazard_zones: z.array(zPoint.extend({ name: z.string().max(120), radius_km: z.number().positive().max(50) })).max(20).optional().describe("Extra hazard zones to avoid, in addition to recorded closures."),
    road_closures: z.array(zId).optional().describe("Limit recorded closures to these ids. Defaults to every active closure."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const recorded = (await loadClosures(db)).filter((c) => !input.road_closures || input.road_closures.includes(c.id));
    const extra = (input.hazard_zones ?? []).map((h, i) => ({ id: `caller-${i}`, name: h.name, lat: h.lat, lng: h.lng, radius_km: h.radius_km }));
    const routes = await findRoutes([input.origin.lat, input.origin.lng], [input.destination.lat, input.destination.lng], input.vehicle_type ?? "truck", [...recorded, ...extra]);
    return {
      routes,
      closures_considered: recorded.length + extra.length,
      safety_statement: "No route is certified safe. Closure data is limited to reports received by this platform; verify conditions with field teams before dispatch.",
    };
  },
});

export const recalculateRoute = tool({
  name: "recalculate_route",
  title: "Recalculate route",
  category: "Route planning",
  description: "Recalculate the route of a vehicle's active delivery after a closure, incident or new hazard. Returns alternatives; with apply=true (coordinator or manager) the delivery switches to the best alternative and resumes.",
  input: {
    vehicle_id: zId,
    current_location: zPoint.optional().describe("Defaults to the vehicle's current tracked position."),
    updated_hazards: z.array(zPoint.extend({ name: z.string().max(120), radius_km: z.number().positive().max(50) })).max(20).optional(),
    reason: z.string().min(3).max(300),
    apply: z.boolean().optional().describe("Switch the delivery to the best alternative. Defaults to false."),
  },
  readOnly: false,
  handler: async ({ db }, input) => {
    const delivery = found(await db.from("deliveries").select("*, routes(*), vehicles(vehicle_type), relief_orders(camp_id, relief_camps(lat, lng, name))").eq("vehicle_id", input.vehicle_id).in("status", ["in_transit", "blocked"]).maybeSingle(), "Active delivery for this vehicle");
    const camp = delivery.relief_orders?.relief_camps;
    if (!camp) throw new ToolFailure("The delivery has no destination camp.");
    const tracked = deliveryPosition(delivery, delivery.routes?.geometry, Date.now());
    const origin = input.current_location ? ([input.current_location.lat, input.current_location.lng] satisfies [number, number]) : tracked;
    if (!origin) throw new ToolFailure("The vehicle's position is unknown; supply current_location.");
    const zones = [...(await loadClosures(db)), ...(input.updated_hazards ?? []).map((h, i) => ({ id: `caller-${i}`, name: h.name, lat: h.lat, lng: h.lng, radius_km: h.radius_km }))];
    const alternatives = await findRoutes(origin, [camp.lat, camp.lng], delivery.vehicles?.vehicle_type ?? "truck", zones);
    const best = alternatives[0];
    if (!best) throw new ToolFailure("No alternative route could be calculated.");
    let applied = false;
    if (input.apply) {
      if (best.known_hazards.length > 0) throw new ToolFailure("Every alternative crosses a reported closure. The route was not changed; escalate to the emergency manager.");
      const previous = delivery.routes?.duration_min ?? 0;
      unwrap(await db.rpc("reroute_delivery", {
        p_delivery_id: delivery.id,
        p_geometry: best.route_geometry,
        p_distance_km: best.distance_km,
        p_duration_min: best.estimated_duration_min,
        p_hazards: best.known_hazards,
        p_confidence: best.route_confidence,
        p_provider: best.provider,
        p_reason: input.reason,
        p_origin_lat: origin[0],
        p_origin_lng: origin[1],
        p_added_delay_min: Math.max(5, Math.round(best.estimated_duration_min - previous * (1 - Number(delivery.progress_base)))),
      }));
      applied = true;
    }
    return {
      delivery_id: delivery.id,
      destination: camp.name,
      alternative_routes: alternatives,
      updated_eta: `${best.estimated_duration_min} min from current position (estimate)`,
      route_change_reason: input.reason,
      applied,
      safety_statement: "Alternatives avoid reported closures only. Verify conditions with field teams.",
    };
  },
});
