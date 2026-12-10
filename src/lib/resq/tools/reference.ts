import { z } from "zod";
import { deliveryPhase } from "../delivery";
import { loadFleet } from "./context";
import { SIMULATION_NOTICE, tool, unwrap, type Db } from "./types";

/**
 * The MCP SDK used here exposes tools only, so the platform's read-only resources and its
 * reusable prompts are served through these two tools.
 */
export const RESOURCE_URIS = [
  "resqgrid://disasters/active",
  "resqgrid://weather/alerts",
  "resqgrid://suppliers/available",
  "resqgrid://inventory/summary",
  "resqgrid://fleet/locations",
  "resqgrid://deliveries/active",
  "resqgrid://operations/summary",
] as const;

async function activeDeliveries(db: Db) {
  const rows = unwrap(await db.from("deliveries").select("id, status, progress_base, progress_started_at, sim_duration_s, delay_minutes, delay_reason, vehicles(name), relief_orders(priority, relief_camps(name))").neq("status", "delivered"));
  const now = Date.now();
  return rows.map((d) => ({ delivery_id: d.id, status: deliveryPhase(d, now), vehicle: d.vehicles?.name ?? null, destination: d.relief_orders?.relief_camps?.name ?? null, priority: d.relief_orders?.priority ?? null, delay_minutes: d.delay_minutes, delay_reason: d.delay_reason }));
}

export const readResource = tool({
  name: "read_resource",
  title: "Read resource",
  category: "Resources and prompts",
  description: "Read one of the platform's read-only resources by URI: active disasters, weather alerts, available suppliers, inventory summary, fleet locations, active deliveries or the operations summary.",
  input: { uri: z.enum(RESOURCE_URIS) },
  readOnly: true,
  handler: async ({ db }, input) => {
    const generated_at = new Date().toISOString();
    switch (input.uri) {
      case "resqgrid://disasters/active":
        return { uri: input.uri, generated_at, notice: SIMULATION_NOTICE, disasters: unwrap(await db.from("disasters").select("id, name, disaster_type, severity, status, region, affected_population, is_simulated, updated_at").neq("status", "closed")) };
      case "resqgrid://weather/alerts":
        return { uri: input.uri, generated_at, note: "Call get_weather_alerts with a location for live, threshold-derived alerts.", active_flood_disasters: unwrap(await db.from("disasters").select("id, name, lat, lng, is_simulated").eq("status", "active").eq("disaster_type", "flood")) };
      case "resqgrid://suppliers/available":
        return { uri: input.uri, generated_at, notice: SIMULATION_NOTICE, suppliers: unwrap(await db.from("suppliers").select("id, name, address, operating_status, verification_status, reliability, lead_time_hours, is_simulated").neq("operating_status", "closed")) };
      case "resqgrid://inventory/summary": {
        const rows = unwrap(await db.from("inventory").select("quantity, reserved_quantity, warehouse_id, products(name, unit)"));
        const summary: Record<string, { unit: string; warehouse_available: number; supplier_available: number; reserved: number }> = {};
        for (const r of rows) {
          const name = r.products?.name ?? "unknown";
          const entry = (summary[name] ??= { unit: r.products?.unit ?? "", warehouse_available: 0, supplier_available: 0, reserved: 0 });
          const available = Math.max(0, r.quantity - r.reserved_quantity);
          if (r.warehouse_id) entry.warehouse_available += available;
          else entry.supplier_available += available;
          entry.reserved += r.reserved_quantity;
        }
        return { uri: input.uri, generated_at, summary };
      }
      case "resqgrid://fleet/locations":
        return { uri: input.uri, generated_at, notice: "GPS positions are simulated.", vehicles: await loadFleet(db) };
      case "resqgrid://deliveries/active":
        return { uri: input.uri, generated_at, deliveries: await activeDeliveries(db) };
      case "resqgrid://operations/summary": {
        const [disasters, camps, approvals, deliveries, closures, fleet] = await Promise.all([
          db.from("disasters").select("id, affected_population").neq("status", "closed").then(unwrap),
          db.from("relief_camps").select("id, population").neq("status", "closed").then(unwrap),
          db.from("approvals").select("id").eq("status", "pending").then(unwrap),
          activeDeliveries(db),
          db.from("road_closures").select("id").eq("active", true).then(unwrap),
          loadFleet(db),
        ]);
        return {
          uri: input.uri,
          generated_at,
          notice: SIMULATION_NOTICE,
          active_disasters: disasters.length,
          affected_population: disasters.reduce((s, d) => s + d.affected_population, 0),
          open_camps: camps.length,
          people_in_camps: camps.reduce((s, c) => s + c.population, 0),
          pending_approvals: approvals.length,
          active_deliveries: deliveries.length,
          blocked_deliveries: deliveries.filter((d) => d.status === "blocked").length,
          awaiting_confirmation: deliveries.filter((d) => d.status === "arrived").length,
          active_road_closures: closures.length,
          available_vehicles: fleet.filter((v) => v.current_status === "available").length,
        };
      }
      default:
        return { uri: input.uri, generated_at };
    }
  },
});

export const PROMPTS = {
  emergency_assessment: {
    title: "Emergency assessment",
    description: "Analyse an emergency and identify the immediate operational priorities.",
    template: "You are assessing the emergency {{disaster_id}}. Call get_disaster_status, get_affected_areas, assess_disaster_risk and get_weather_alerts. Then list the three most urgent operational priorities, the evidence for each, and what is unknown. State clearly which inputs are simulated. Do not recommend any action that spends money or dispatches vehicles without human approval.",
  },
  supply_shortage_analysis: {
    title: "Supply shortage analysis",
    description: "Identify shortages and recommend supplier sourcing.",
    template: "For disaster {{disaster_id}}, call calculate_resource_demand for each camp and check_inventory for warehouse stock. For every resource where demand exceeds stock, call find_suppliers and compare_suppliers. Report each shortage with the quantity short, candidate suppliers, their verification status and estimated cost. Never state a supplier quantity that the tools did not return.",
  },
  resource_allocation_planning: {
    title: "Resource allocation planning",
    description: "Generate a fair and feasible supply distribution plan.",
    template: "Call optimize_resource_allocation for disaster {{disaster_id}}. Explain the plan in plain language: what each camp receives, from which warehouse, what remains unmet and why. Use only the quantities the tool returned; do not adjust them. Note the minimum essential share rule and any vehicle capacity limits.",
  },
  delivery_route_analysis: {
    title: "Delivery route analysis",
    description: "Analyse delivery routes and known hazards.",
    template: "Call find_safe_routes from {{origin}} to {{destination}}. Compare the candidates by duration, distance, known hazards and confidence. Never describe a route as safe: say what is known, how fresh the data is, and what must be verified on the ground before dispatch.",
  },
  emergency_operations_report: {
    title: "Emergency operations report",
    description: "Generate a summary of ongoing relief operations.",
    template: "Call read_resource for resqgrid://operations/summary, resqgrid://deliveries/active and resqgrid://inventory/summary. Write a short situation report: status, deliveries in progress, delays and their causes, pending approvals, critical shortages and the next decisions the emergency manager must take. Mark simulated data as simulated.",
  },
  disaster_response_simulation: {
    title: "Disaster response simulation",
    description: "Simulate emergency scenarios and compare response plans.",
    template: "Call simulate_relief_scenario for disaster {{disaster_id}} with at least two scenarios (for example 50% more people; half the warehouse stock). Compare fill rate, unmet demand and delivery waves against the baseline, and recommend preparations. These are simulations of recorded data, not predictions.",
  },
} as const;

const promptNames = ["emergency_assessment", "supply_shortage_analysis", "resource_allocation_planning", "delivery_route_analysis", "emergency_operations_report", "disaster_response_simulation"] as const;

export const getPrompt = tool({
  name: "get_prompt",
  title: "Get reusable prompt",
  category: "Resources and prompts",
  description: "Return one of the platform's reusable prompts with its placeholders filled in: emergency_assessment, supply_shortage_analysis, resource_allocation_planning, delivery_route_analysis, emergency_operations_report or disaster_response_simulation.",
  input: {
    name: z.enum(promptNames),
    arguments: z.record(z.string(), z.string().max(300)).optional().describe("Values for placeholders such as disaster_id, origin and destination."),
  },
  readOnly: true,
  handler: async (_ctx, input) => {
    const prompt = PROMPTS[input.name];
    const args = input.arguments ?? {};
    const text = prompt.template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => args[key] ?? match);
    return { name: input.name, title: prompt.title, description: prompt.description, prompt: text };
  },
});
