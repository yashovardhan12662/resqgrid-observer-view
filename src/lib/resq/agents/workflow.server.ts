import { z } from "zod";
import { deliveryProgress } from "../delivery";
import { hazardsOnRoute, parseGeometry } from "../geo";
import { loadClosures } from "../tools/context";
import { invokeTool } from "../tools/registry";
import { ToolFailure, found, toJson, unwrap, type Db, type JsonObject, type JsonValue, type ToolCtx } from "../tools/types";
import { agentName, workflowSteps } from "./definitions";
import { explainResults } from "./llm.server";

const stateSchema = z.object({
  mode: z.enum(["full", "monitor"]).default("full"),
  shortages: z.array(z.object({ product_id: z.string(), name: z.string(), unit: z.string(), shortfall: z.number() })).default([]),
  procurement: z.array(z.object({ supplier_id: z.string(), supplier_name: z.string(), product_id: z.string(), quantity: z.number() })).default([]),
  planned_orders: z.array(z.object({
    warehouse_id: z.string(),
    camp_id: z.string(),
    items: z.array(z.object({ product_id: z.string(), quantity: z.number() })),
    weight_kg: z.number(),
    vehicle_id: z.string().nullable(),
  })).default([]),
  orders: z.array(z.object({ order_id: z.string(), approval_id: z.string(), vehicle_id: z.string().nullable() })).default([]),
});
type RunState = z.infer<typeof stateSchema>;

const obj = (v: JsonValue | undefined): JsonObject => (v !== null && v !== undefined && typeof v === "object" && !Array.isArray(v) ? v : {});
const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: JsonValue | undefined): number => (typeof v === "number" ? v : 0);
const str = (v: JsonValue | undefined): string => (typeof v === "string" ? v : "");

interface StepContext {
  db: Db;
  runId: string;
  disaster: { id: string; name: string; lat: number; lng: number; is_simulated: boolean };
  state: RunState;
  problems: string[];
  call: (name: string, input: Record<string, unknown>) => Promise<JsonObject | null>;
}

interface StepOutcome {
  task: string;
  facts: Record<string, JsonValue>;
  fallback: string;
  wait?: boolean;
}

const PRIORITY_LABEL: Record<number, "low" | "medium" | "high" | "critical"> = { 1: "low", 2: "low", 3: "medium", 4: "high", 5: "critical" };

async function stepDisasterIntelligence(cx: StepContext): Promise<StepOutcome> {
  const d = cx.disaster;
  const status = await cx.call("get_disaster_status", { disaster_id: d.id });
  const alerts = await cx.call("get_weather_alerts", { latitude: d.lat, longitude: d.lng, radius_km: 25 });
  const forecast = await cx.call("get_weather_forecast", { latitude: d.lat, longitude: d.lng, forecast_hours: 24 });
  const areas = await cx.call("get_affected_areas", { disaster_id: d.id });
  const risk = await cx.call("assess_disaster_risk", { disaster_id: d.id });
  const areaList = list(areas?.["affected_areas"]);
  const alertList = list(alerts?.["alerts"]);
  return {
    task: "Assess the emergency: severity, affected areas, weather outlook and the immediate priorities.",
    facts: {
      disaster: list(status?.["disasters"])[0] ?? null,
      weather_alerts: alertList,
      live_rainfall_next_24h_mm: forecast ? num(forecast["total_rainfall_mm"]) : null,
      affected_areas: areaList.map((a) => ({ name: a["name"] ?? null, population: a["population"] ?? null, risk_level: a["risk_level"] ?? null })),
      risk: risk ? { risk_score: risk["risk_score"] ?? null, severity: risk["severity"] ?? null, confidence: risk["confidence"] ?? null, recommended_actions: risk["recommended_actions"] ?? null, limitations: risk["limitations"] ?? null } : null,
    },
    fallback: `Risk score ${risk ? num(risk["risk_score"]) : "unavailable"} (${risk ? str(risk["severity"]) : "unknown"}), confidence ${risk ? num(risk["confidence"]) : "n/a"}. ${areaList.length} affected area(s) and ${alertList.length} weather alert(s) on record.${d.is_simulated ? " This disaster and its rainfall figure are simulated." : ""}`,
  };
}

async function stepDemand(cx: StepContext): Promise<StepOutcome> {
  const settings = unwrap(await cx.db.from("settings").select("planning_horizon_days").limit(1).single());
  const camps = unwrap(await cx.db.from("relief_camps").select("id, name, population, priority").eq("disaster_id", cx.disaster.id).neq("status", "closed"));
  const totals = new Map<string, { name: string; unit: string; demand: number }>();
  for (const camp of camps) {
    const res = await cx.call("calculate_resource_demand", { camp_id: camp.id, emergency_duration_days: settings.planning_horizon_days });
    for (const line of list(res?.["requirements"])) {
      const id = str(line["product_id"]);
      const entry = totals.get(id) ?? { name: str(line["resource_name"]), unit: str(line["unit"]), demand: 0 };
      entry.demand += num(line["required_quantity"]);
      totals.set(id, entry);
    }
  }
  const inventory = await cx.call("check_inventory", {});
  const stock = new Map<string, number>();
  for (const item of list(inventory?.["items"])) {
    if (item["location_type"] !== "warehouse") continue;
    const id = str(item["product_id"]);
    stock.set(id, (stock.get(id) ?? 0) + num(item["available_quantity"]));
  }
  const shortages = [...totals.entries()]
    .map(([product_id, t]) => ({ product_id, name: t.name, unit: t.unit, demand: t.demand, warehouse_stock: stock.get(product_id) ?? 0, shortfall: Math.max(0, t.demand - (stock.get(product_id) ?? 0)) }))
    .filter((s) => s.shortfall > 0)
    .toSorted((a, b) => b.shortfall / b.demand - a.shortfall / a.demand);
  const area = unwrap(await cx.db.from("affected_areas").select("id, name").eq("disaster_id", cx.disaster.id).order("population", { ascending: false }).limit(1))[0];
  const forecast = area ? await cx.call("forecast_future_demand", { area_id: area.id, forecast_days: 3 }) : null;
  cx.state.shortages = shortages.map((s) => ({ product_id: s.product_id, name: s.name, unit: s.unit, shortfall: s.shortfall }));
  return {
    task: `Estimate what the camps need for ${settings.planning_horizon_days} day(s), identify shortages against warehouse stock, and prioritise.`,
    facts: {
      planning_days: settings.planning_horizon_days,
      camps: camps.map((c) => ({ name: c.name, population: c.population, priority: c.priority })),
      demand_vs_stock: [...totals.entries()].map(([id, t]) => ({ resource: t.name, unit: t.unit, demand: t.demand, warehouse_stock: stock.get(id) ?? 0 })),
      shortages: shortages.map((s) => ({ resource: s.name, unit: s.unit, shortfall: s.shortfall })),
      three_day_forecast: forecast ? { area: forecast["area_name"] ?? null, confidence_score: forecast["confidence_score"] ?? null, shortages: forecast["resource_shortages"] ?? null, assumptions: forecast["assumptions"] ?? null } : null,
    },
    fallback: shortages.length === 0
      ? `Warehouse stock covers the ${settings.planning_horizon_days}-day demand of ${camps.length} camp(s).`
      : `${shortages.length} resource(s) fall short of the ${settings.planning_horizon_days}-day demand: ${shortages.map((s) => `${s.name} (${s.shortfall} ${s.unit} short)`).join(", ")}. Figures use planning rations and recorded head counts.`,
  };
}

async function stepSuppliers(cx: StepContext): Promise<StepOutcome> {
  const findings: JsonObject[] = [];
  const procurement: RunState["procurement"] = [];
  for (const shortage of cx.state.shortages.slice(0, 4)) {
    const res = await cx.call("find_suppliers", { resource_type: shortage.product_id, required_quantity: shortage.shortfall, location: { lat: cx.disaster.lat, lng: cx.disaster.lng }, maximum_distance_km: 60 });
    const suppliers = list(res?.["suppliers"]);
    const ids = [...new Set(suppliers.map((s) => str(s["supplier_id"])))].filter((id) => id.length > 0).slice(0, 5);
    if (ids.length === 0) {
      findings.push({ resource: shortage.name, shortfall: shortage.shortfall, result: "no supplier with stock within 60 km" });
      continue;
    }
    const cmp = await cx.call("compare_suppliers", { supplier_ids: ids, resource_type: shortage.product_id, required_quantity: shortage.shortfall, destination: { lat: cx.disaster.lat, lng: cx.disaster.lng } });
    const top = list(cmp?.["ranked_suppliers"])[0];
    if (!top) continue;
    const metrics = obj(top["comparison_metrics"]);
    const quantity = Math.min(shortage.shortfall, num(metrics["available_quantity"]));
    findings.push({ resource: shortage.name, unit: shortage.unit, shortfall: shortage.shortfall, recommended_supplier: top["supplier_name"] ?? null, can_supply: quantity, estimated_cost: metrics["estimated_cost"] ?? null, verification_status: metrics["verification_status"] ?? null, reason: cmp?.["recommendation_reason"] ?? null });
    if (quantity > 0) procurement.push({ supplier_id: str(top["supplier_id"]), supplier_name: str(top["supplier_name"]), product_id: shortage.product_id, quantity });
  }
  const first = procurement[0];
  if (first) await cx.call("get_supplier_details", { supplier_id: first.supplier_id });
  cx.state.procurement = procurement;
  return {
    task: "Recommend suppliers that can cover the shortages, with cost and verification status.",
    facts: { shortages_reviewed: cx.state.shortages.length, findings },
    fallback: cx.state.shortages.length === 0
      ? "No shortages to source."
      : `Reviewed ${Math.min(4, cx.state.shortages.length)} shortage(s); ${procurement.length} can be sourced from recorded supplier stock: ${procurement.map((p) => `${p.quantity} from ${p.supplier_name}`).join("; ") || "none"}. Supplier stock is simulated and must be confirmed before ordering.`,
  };
}

async function stepAllocation(cx: StepContext): Promise<StepOutcome> {
  const alloc = await cx.call("optimize_resource_allocation", { disaster_id: cx.disaster.id });
  if (!alloc) throw new ToolFailure(`Allocation could not be calculated: ${cx.problems[cx.problems.length - 1] ?? "unknown error"}`);
  const sim = await cx.call("simulate_relief_scenario", { disaster_id: cx.disaster.id, scenario_parameters: { population_multiplier: 1.5 } });
  const [warehouses, camps] = await Promise.all([
    cx.db.from("warehouses").select("id, name, lat, lng").then(unwrap),
    cx.db.from("relief_camps").select("id, name, lat, lng, priority").then(unwrap),
  ]);
  const suggested = list(alloc["suggested_orders"]).flatMap((o, index) => {
    const wh = warehouses.find((w) => w.id === o["warehouse_id"]);
    const camp = camps.find((c) => c.id === o["camp_id"]);
    if (!wh || !camp) return [];
    return [{ index, wh, camp, weight: num(o["weight_kg"]), items: list(o["items"]).map((i) => ({ product_id: str(i["product_id"]), quantity: num(i["quantity"]) })) }];
  });
  const assignment = suggested.length > 0
    ? await cx.call("optimize_vehicle_assignment", {
        delivery_requests: suggested.slice(0, 100).map((s) => ({ id: String(s.index), origin: { lat: s.wh.lat, lng: s.wh.lng }, destination: { lat: s.camp.lat, lng: s.camp.lng }, weight_kg: s.weight, priority: s.camp.priority })),
      })
    : null;
  const assigned = new Map(list(assignment?.["vehicle_assignments"]).map((a) => [str(a["delivery_request_id"]), a]));
  cx.state.planned_orders = suggested.flatMap((s) => {
    const a = assigned.get(String(s.index));
    return a ? [{ warehouse_id: s.wh.id, camp_id: s.camp.id, items: s.items, weight_kg: s.weight, vehicle_id: str(a["vehicle_id"]) }] : [];
  });
  return {
    task: "Explain the allocation the optimiser calculated: who gets what, what stays unmet and why, and how the fleet covers it. Do not change any quantity.",
    facts: {
      optimization_status: alloc["optimization_status"] ?? null,
      fill_rate: alloc["fill_rate"] ?? null,
      people_fully_served: alloc["people_fully_served"] ?? null,
      method: alloc["method"] ?? null,
      unmet_lines: list(alloc["unmet_demand"]).length,
      vehicle_capacity: alloc["vehicle_capacity"] ?? null,
      orders_suggested: suggested.length,
      orders_with_a_vehicle_this_wave: cx.state.planned_orders.length,
      unassigned: assignment?.["unassigned"] ?? null,
      if_population_rises_50_percent: sim ? sim["comparison_metrics"] ?? null : null,
    },
    fallback: `Allocation status: ${str(alloc["optimization_status"])}, fill rate ${Math.round(num(alloc["fill_rate"]) * 100)}%. ${suggested.length} vehicle-sized order(s) suggested; ${cx.state.planned_orders.length} can be carried by available vehicles in this wave.`,
  };
}

async function stepRoutes(cx: StepContext): Promise<StepOutcome> {
  const [warehouses, camps] = await Promise.all([
    cx.db.from("warehouses").select("id, name, lat, lng").then(unwrap),
    cx.db.from("relief_camps").select("id, name, lat, lng").then(unwrap),
  ]);
  const checked = new Map<string, { passable: boolean; summary: JsonObject }>();
  for (const order of cx.state.planned_orders) {
    const key = `${order.warehouse_id}|${order.camp_id}`;
    if (checked.has(key) || checked.size >= 6) continue;
    const wh = warehouses.find((w) => w.id === order.warehouse_id);
    const camp = camps.find((c) => c.id === order.camp_id);
    if (!wh || !camp) continue;
    const res = await cx.call("find_safe_routes", { origin: { lat: wh.lat, lng: wh.lng }, destination: { lat: camp.lat, lng: camp.lng }, vehicle_type: "truck" });
    const best = list(res?.["routes"])[0];
    const hazards = list(best?.["known_hazards"]);
    checked.set(key, {
      passable: Boolean(best) && hazards.length === 0,
      summary: { from: wh.name, to: camp.name, distance_km: best?.["distance_km"] ?? null, estimated_duration_min: best?.["estimated_duration_min"] ?? null, known_hazards: hazards.map((h) => h["name"] ?? null), route_confidence: best?.["route_confidence"] ?? null, provider: best?.["provider"] ?? null, alternatives: list(res?.["routes"]).length },
    });
  }
  await cx.call("get_vehicle_locations", {});
  const before = cx.state.planned_orders.length;
  cx.state.planned_orders = cx.state.planned_orders.filter((o) => checked.get(`${o.warehouse_id}|${o.camp_id}`)?.passable !== false);
  const routes = [...checked.values()].map((c) => c.summary);
  return {
    task: "Summarise the route candidates: duration, known hazards, confidence and what must be verified on the ground. Never call a route safe.",
    facts: { routes, orders_dropped_because_every_route_crosses_a_closure: before - cx.state.planned_orders.length },
    fallback: `${routes.length} route candidate(s) planned around reported closures; ${before - cx.state.planned_orders.length} order(s) dropped because every candidate crosses a closure. Routes are candidates only and need ground verification.`,
  };
}

async function stepPrepareOrders(cx: StepContext): Promise<StepOutcome> {
  const camps = unwrap(await cx.db.from("relief_camps").select("id, name, priority").eq("disaster_id", cx.disaster.id).order("priority", { ascending: false }));
  const warehouses = unwrap(await cx.db.from("warehouses").select("id, name"));
  const products = unwrap(await cx.db.from("products").select("id, name, unit, unit_weight_kg"));
  const created: RunState["orders"] = [];
  const lines: JsonObject[] = [];
  const submit = async (orderInput: Record<string, unknown>, justification: string, vehicleId: string | null, label: string) => {
    const order = await cx.call("create_relief_order", orderInput);
    const orderId = str(order?.["order_id"]);
    if (!order || !orderId) return;
    const approval = await cx.call("request_order_approval", { order_id: orderId, justification });
    const approvalId = str(approval?.["approval_id"]);
    if (!approvalId) return;
    created.push({ order_id: orderId, approval_id: approvalId, vehicle_id: vehicleId });
    lines.push({ order: label, total_cost: order["total_cost"] ?? null, approval_status: approval?.["approval_status"] ?? null });
  };
  let index = 0;
  for (const planned of cx.state.planned_orders) {
    const camp = camps.find((c) => c.id === planned.camp_id);
    const wh = warehouses.find((w) => w.id === planned.warehouse_id);
    const itemText = planned.items.map((i) => `${i.quantity} ${products.find((p) => p.id === i.product_id)?.name ?? "items"}`).join(", ");
    await submit(
      { warehouse_id: planned.warehouse_id, destination_camp_id: planned.camp_id, items: planned.items, delivery_priority: PRIORITY_LABEL[camp?.priority ?? 3] ?? "medium", idempotency_key: `${cx.runId}:warehouse:${index}` },
      `Allocation plan: ${itemText} (${Math.round(planned.weight_kg)} kg) from ${wh?.name ?? "warehouse"} to ${camp?.name ?? "camp"}. Quantities come from the allocation optimiser using recorded stock and head counts.`,
      planned.vehicle_id,
      `${wh?.name ?? "Warehouse"} → ${camp?.name ?? "camp"}: ${itemText}`,
    );
    index += 1;
  }
  const topCamp = camps[0];
  if (topCamp) {
    let p = 0;
    for (const proc of cx.state.procurement.slice(0, 2)) {
      const product = products.find((x) => x.id === proc.product_id);
      const unitWeight = Math.max(0.001, product?.unit_weight_kg ?? 1);
      const quantity = Math.min(proc.quantity, Math.floor(8000 / unitWeight));
      if (quantity <= 0) continue;
      await submit(
        { supplier_id: proc.supplier_id, destination_camp_id: topCamp.id, items: [{ product_id: proc.product_id, quantity }], delivery_priority: "high", idempotency_key: `${cx.runId}:supplier:${p}` },
        `Procurement to cover a shortage: ${quantity} ${product?.unit ?? "units"} of ${product?.name ?? "supplies"} from ${proc.supplier_name} for ${topCamp.name}. This commits funds with an external supplier; supplier stock is simulated and should be confirmed first.`,
        null,
        `${proc.supplier_name} → ${topCamp.name}: ${quantity} ${product?.name ?? "items"}`,
      );
      p += 1;
    }
  }
  cx.state.orders = created;
  return {
    task: "Summarise the relief orders prepared and what the emergency manager must decide. Make clear nothing is reserved, bought or dispatched until approved.",
    facts: { orders_submitted_for_approval: lines, problems: cx.problems },
    fallback: `${created.length} relief order(s) prepared and submitted for approval. Nothing is reserved, bought or dispatched until an emergency manager approves.`,
  };
}

async function stepDispatch(cx: StepContext): Promise<StepOutcome> {
  const ids = cx.state.orders.map((o) => o.order_id);
  const orders = ids.length > 0 ? unwrap(await cx.db.from("relief_orders").select("id, status, total_weight_kg").in("id", ids)) : [];
  const pending = orders.filter((o) => o.status === "pending_approval" || o.status === "proposed").length;
  if (pending > 0) {
    return { wait: true, task: "", facts: {}, fallback: `Waiting for the emergency manager: ${pending} of ${orders.length} order(s) still need a decision in the Approval Centre.` };
  }
  const results: JsonObject[] = [];
  for (const planned of cx.state.orders) {
    const order = orders.find((o) => o.id === planned.order_id);
    if (!order) continue;
    if (order.status === "rejected" || order.status === "cancelled") {
      results.push({ order_id: order.id, outcome: "rejected by the emergency manager; not executed" });
      continue;
    }
    if (order.status === "dispatched" || order.status === "delivered") {
      results.push({ order_id: order.id, outcome: "already dispatched" });
      continue;
    }
    const executed = await cx.call("execute_approved_order", { order_id: order.id, approval_id: planned.approval_id });
    if (!executed) {
      results.push({ order_id: order.id, outcome: `not executed: ${cx.problems[cx.problems.length - 1] ?? "refused"}` });
      continue;
    }
    const free = unwrap(await cx.db.from("vehicles").select("id, capacity_kg").eq("status", "available").gte("capacity_kg", order.total_weight_kg).order("capacity_kg"));
    const vehicle = free.find((v) => v.id === planned.vehicle_id) ?? free[0];
    if (!vehicle) {
      results.push({ order_id: order.id, outcome: "stock reserved; no available vehicle can carry the load yet" });
      continue;
    }
    const dispatched = await cx.call("assign_vehicle", { vehicle_id: vehicle.id, delivery_id: order.id });
    results.push({ order_id: order.id, outcome: dispatched ? "dispatched" : `stock reserved; dispatch refused: ${cx.problems[cx.problems.length - 1] ?? "unknown"}` });
  }
  const dispatchedCount = results.filter((r) => r["outcome"] === "dispatched").length;
  return {
    task: "Report what was dispatched after approval, what was rejected and what could not be dispatched and why.",
    facts: { results },
    fallback: `${dispatchedCount} of ${results.length} order(s) dispatched after approval. ${results.length - dispatchedCount} not dispatched (rejected, already handled or blocked by stock, vehicles or closures).`,
  };
}

async function stepMonitoring(cx: StepContext): Promise<StepOutcome> {
  await cx.call("get_vehicle_locations", {});
  const closures = await loadClosures(cx.db);
  const deliveries = unwrap(await cx.db.from("deliveries").select("*, routes(geometry), vehicles(name)").in("status", ["in_transit", "blocked"]));
  const tracked: JsonObject[] = [];
  const now = Date.now();
  for (const d of deliveries.slice(0, 10)) {
    let status = d.status;
    const progress = deliveryProgress(d, now);
    if (status === "in_transit" && progress < 1) {
      const geometry = parseGeometry(d.routes?.geometry);
      const ahead = geometry.slice(Math.floor(progress * Math.max(0, geometry.length - 1)));
      const hazards = hazardsOnRoute(ahead, closures);
      const first = hazards[0];
      if (first) {
        const incident = await cx.call("report_delivery_incident", { delivery_id: d.id, incident_type: "road_blocked", location: { lat: first.lat, lng: first.lng }, description: `Reported closure "${first.name}" lies ahead on the planned route.` });
        if (incident) status = "blocked";
      }
    }
    let action = "none";
    if (status === "blocked") {
      const replanned = await cx.call("recalculate_route", { vehicle_id: d.vehicle_id, reason: `Replanned around a reported closure${d.delay_reason ? ` (${d.delay_reason})` : ""}`, apply: true });
      action = replanned ? "rerouted and resumed" : `replanning failed: ${cx.problems[cx.problems.length - 1] ?? "unknown"}`;
    }
    const t = await cx.call("track_delivery", { delivery_id: d.id });
    tracked.push({ vehicle: d.vehicles?.name ?? null, destination: t?.["destination"] ?? null, status: t?.["delivery_status"] ?? null, delay: t?.["delay_information"] ?? null, estimated_arrival: t?.["estimated_arrival"] ?? null, action });
  }
  const rerouted = tracked.filter((t) => t["action"] === "rerouted and resumed").length;
  const waiting = tracked.filter((t) => t["status"] === "arrived_awaiting_confirmation").length;
  return {
    task: "Report delivery status: what is moving, what was delayed and replanned, and what awaits recipient confirmation.",
    facts: { deliveries: tracked, active_closures: closures.map((c) => c.name) },
    fallback: `${tracked.length} active delivery(ies) checked: ${rerouted} rerouted around closures, ${waiting} arrived and awaiting recipient confirmation. Vehicle positions are simulated.`,
  };
}

const FULL_STEPS = [stepDisasterIntelligence, stepDemand, stepSuppliers, stepAllocation, stepRoutes, stepPrepareOrders, stepDispatch, stepMonitoring];

export async function startRun(db: Db, userId: string, disasterId: string, mode: "full" | "monitor") {
  found(await db.from("disasters").select("id").eq("id", disasterId).maybeSingle(), "Disaster");
  const state: RunState = { mode, shortages: [], procurement: [], planned_orders: [], orders: [] };
  const run = unwrap(await db.from("workflow_runs").insert({ disaster_id: disasterId, started_by: userId, state: toJson(state) ?? {} }).select("id").single());
  await db.from("audit_logs").insert({ actor_id: userId, action: "workflow.started", entity_type: "workflow_run", entity_id: run.id, details: { mode } });
  return run.id;
}

/** Runs the next step of a workflow. Each step is checkpointed, so a failed step can be retried. */
export async function advanceRun(db: Db, userId: string, runId: string) {
  const run = found(await db.from("workflow_runs").select("*, disasters(id, name, lat, lng, is_simulated)").eq("id", runId).maybeSingle(), "Workflow run");
  if (run.status === "completed" || run.status === "cancelled") return { status: run.status, step: run.current_step, done: true };
  if (!run.disasters) throw new ToolFailure("The disaster for this run no longer exists.");
  const state = stateSchema.parse(run.state);
  const steps = workflowSteps(state.mode);
  const index = run.current_step;
  const def = steps[index];
  const fn = state.mode === "monitor" ? stepMonitoring : FULL_STEPS[index];
  if (!def || !fn) {
    await db.from("workflow_runs").update({ status: "completed", updated_at: new Date().toISOString() }).eq("id", runId);
    return { status: "completed", step: index, done: true };
  }
  const existing = unwrap(await db.from("agent_executions").select("status, attempts, started_at").eq("run_id", runId).eq("step", index))[0];
  if (existing?.status === "running" && Date.now() - new Date(existing.started_at).getTime() < 120_000) {
    throw new ToolFailure("This step is already running. Wait for it to finish.");
  }
  unwrap(await db.from("agent_executions").upsert({ run_id: runId, step: index, agent_key: def.agent, status: "running", attempts: (existing?.attempts ?? 0) + 1, started_at: new Date().toISOString(), finished_at: null, error: null, summary: "" }, { onConflict: "run_id,step" }).select("id"));
  await db.from("workflow_runs").update({ status: "running", error: null, updated_at: new Date().toISOString() }).eq("id", runId);

  const toolCtx: ToolCtx = { db, userId, source: "agent", agentKey: def.agent, runId };
  const problems: string[] = [];
  const cx: StepContext = {
    db,
    runId,
    disaster: run.disasters,
    state,
    problems,
    call: async (name, input) => {
      const outcome = await invokeTool(toolCtx, name, input);
      if (outcome.ok) return outcome.result;
      problems.push(`${name}: ${outcome.error}`);
      return null;
    },
  };

  let outcome: StepOutcome;
  try {
    outcome = await fn(cx);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Step failed";
    await db.from("agent_executions").update({ status: "failed", error: message, finished_at: new Date().toISOString() }).eq("run_id", runId).eq("step", index);
    await db.from("workflow_runs").update({ status: "failed", error: message, updated_at: new Date().toISOString() }).eq("id", runId);
    return { status: "failed", step: index, done: false, error: message };
  }

  if (outcome.wait) {
    await db.from("agent_executions").update({ status: "waiting", summary: outcome.fallback, finished_at: new Date().toISOString() }).eq("run_id", runId).eq("step", index);
    await db.from("workflow_runs").update({ status: "awaiting_approval", updated_at: new Date().toISOString() }).eq("id", runId);
    return { status: "awaiting_approval", step: index, done: false };
  }

  const facts = problems.length > 0 ? { ...outcome.facts, tool_problems: problems } : outcome.facts;
  const explained = await explainResults(agentName(def.agent), outcome.task, facts);
  const summary = explained ?? outcome.fallback;
  await db.from("agent_executions").update({ status: "completed", summary, llm_used: explained !== null, output: { facts, deterministic_summary: outcome.fallback }, finished_at: new Date().toISOString() }).eq("run_id", runId).eq("step", index);
  const next = steps[index + 1];
  await db.from("agent_messages").insert({ run_id: runId, from_agent: def.agent, to_agent: next ? (next.needsApproval ? "emergency_manager" : next.agent) : "emergency_manager", content: outcome.fallback });
  const status = !next ? "completed" : next.needsApproval ? "awaiting_approval" : "running";
  await db.from("workflow_runs").update({ current_step: index + 1, state: toJson(state) ?? {}, status, updated_at: new Date().toISOString() }).eq("id", runId);
  await db.from("notifications").insert({ event: "agent.status.updated", title: `${agentName(def.agent)}: ${def.label}`, body: outcome.fallback.slice(0, 240), entity_type: "workflow_run", entity_id: runId });
  return { status, step: index + 1, done: !next };
}
