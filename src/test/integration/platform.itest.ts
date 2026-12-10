import { mkdirSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advanceRun, startRun } from "@/lib/resq/agents/workflow.server";
import { AGENTS } from "@/lib/resq/agents/definitions";
import { TOOLS, describeTools } from "@/lib/resq/tools/registry";
import type { Db, JsonObject, ToolCtx } from "@/lib/resq/tools/types";
import { SEED, clientFor, config, ctxFor, field, list, ok, ready, refused, signedOutClient, text, until, userIdOf } from "./harness";

const suite = ready ? describe : describe.skip;
const outputs: Record<string, unknown> = {};
const called = new Set<string>();

/** Runs a tool that must succeed and records that the suite covered it. */
async function run(ctx: ToolCtx, name: string, input: unknown): Promise<JsonObject> {
  const result = await ok(ctx, name, input);
  called.add(name);
  outputs[name] = result;
  return result;
}

suite("RESQGRID platform against the live backend", () => {
  let managerDb: Db;
  let memberDb: Db;
  let manager: ToolCtx;
  let member: ToolCtx;
  const events: string[] = [];
  let orderId = "";
  let approvalId = "";
  let deliveryId = "";

  const setRole = async (role: "observer" | "logistics_coordinator" | "field_recipient") => {
    const { error } = await managerDb.rpc("set_user_role", { p_user_id: config.memberId, p_role: role });
    expect(error).toBeNull();
  };
  const reservedWater = async () => {
    const { data } = await managerDb.from("inventory").select("reserved_quantity").eq("warehouse_id", SEED.warehouses[1]).eq("product_id", SEED.water).single();
    return data?.reserved_quantity ?? 0;
  };

  beforeAll(async () => {
    managerDb = clientFor(config.managerToken);
    memberDb = clientFor(config.memberToken);
    manager = ctxFor(managerDb, await userIdOf(managerDb, config.managerToken));
    member = ctxFor(memberDb, config.memberId);
    const { error } = await managerDb.rpc("reset_simulation");
    if (error) throw new Error(`Could not reset the scenario: ${error.message}`);
    // The second account must start without a role, whatever an earlier run left behind.
    const cleared = await managerDb.rpc("revoke_user_access", { p_user_id: config.memberId });
    if (cleared.error) throw new Error(`Could not clear the second account's role: ${cleared.error.message}`);
    await new Promise<void>((resolve, reject) => {
      managerDb
        .channel("itest-notifications")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, (payload) => {
          const event: unknown = payload.new["event"];
          if (typeof event === "string") events.push(event);
        })
        .subscribe((status) => {
          const state = `${status}`;
          if (state === "SUBSCRIBED") resolve();
          if (state === "CHANNEL_ERROR" || state === "TIMED_OUT") reject(new Error(`Live updates did not connect: ${state}`));
        });
    });
  });

  afterAll(async () => {
    mkdirSync("/tmp/resq-test", { recursive: true });
    writeFileSync("/tmp/resq-test/outputs.json", JSON.stringify({ outputs, events, called: [...called] }, null, 1));
    await managerDb.rpc("reset_simulation");
    await managerDb.rpc("revoke_user_access", { p_user_id: config.memberId });
    await managerDb.removeAllChannels();
  });

  describe("authentication and authorisation", () => {
    it("grants nothing on sign-up and keeps the list of named managers out of reach", async () => {
      const { data } = await memberDb.from("user_roles").select("role").eq("user_id", config.memberId);
      expect(data ?? []).toHaveLength(0);
      for (const db of [memberDb, managerDb, signedOutClient()]) {
        const read = await db.from("manager_invites").select("email");
        expect(read.data ?? []).toHaveLength(0);
        const write = await db.from("manager_invites").insert({ email: "integration-test@example.com" }).select("email");
        expect(write.error).not.toBeNull();
      }
    });

    it("shows nothing to a signed-out caller", async () => {
      const { data, error } = await signedOutClient().from("disasters").select("id");
      expect(error === null ? data : []).toHaveLength(0);
    });

    it("shows no operational data to a new account without a role", async () => {
      for (const table of ["disasters", "relief_camps", "suppliers", "inventory", "relief_orders", "approvals", "deliveries", "user_roles", "road_closures", "warehouses", "settings", "routes", "vehicles", "vehicle_locations", "products"] as const) {
        const { data, error } = await memberDb.from(table).select("id");
        expect(error, table).toBeNull();
        expect(data, table).toHaveLength(0);
      }
      const { data: profiles } = await memberDb.from("profiles").select("id");
      expect(profiles?.map((p) => p.id)).toEqual([config.memberId]);
      const { data: audit } = await memberDb.from("audit_logs").select("actor_id");
      expect((audit ?? []).every((a) => a.actor_id === config.memberId)).toBe(true);
    });

    it("lets only an emergency manager grant roles", async () => {
      const selfGrant = await memberDb.rpc("set_user_role", { p_user_id: config.memberId, p_role: "emergency_manager" });
      expect(selfGrant.error?.message).toMatch(/Only an emergency manager/);
      const direct = await memberDb.from("user_roles").insert({ user_id: config.memberId, role: "emergency_manager" });
      expect(direct.error).not.toBeNull();
      await setRole("observer");
      const { data } = await memberDb.from("disasters").select("id");
      expect(data?.length).toBeGreaterThan(0);
    });

    it("lets only an emergency manager remove access, and never from the last manager", async () => {
      const byMember = await memberDb.rpc("revoke_user_access", { p_user_id: manager.userId });
      expect(byMember.error?.message).toMatch(/Only an emergency manager/);
      const lastManager = await managerDb.rpc("revoke_user_access", { p_user_id: manager.userId });
      expect(lastManager.error?.message).toMatch(/last emergency manager cannot be removed/);
      const removed = await managerDb.rpc("revoke_user_access", { p_user_id: config.memberId });
      expect(removed.error).toBeNull();
      const { data } = await memberDb.from("disasters").select("id");
      expect(data).toHaveLength(0);
      const ownAudit = await memberDb.from("audit_logs").select("id");
      expect(ownAudit.data ?? []).toHaveLength(0);
      const ownToolLogs = await memberDb.from("mcp_tool_logs").select("id");
      expect(ownToolLogs.data ?? []).toHaveLength(0);
      const { data: audit } = await managerDb.from("audit_logs").select("id").eq("action", "role.removed").eq("entity_id", config.memberId);
      expect(audit?.length).toBeGreaterThan(0);
      await setRole("observer");
    });

    it("does not let one account look up another account's role", async () => {
      const { data, error } = await memberDb.rpc("has_role", { _user_id: manager.userId, _role: "emergency_manager" });
      expect(error).toBeNull();
      expect(data).toBe(false);
    });

    it("keeps an observer read-only", async () => {
      expect(await refused(member, "register_disaster", { disaster_type: "flood", name: "Observer attempt", location: SEED.hyderabad, severity: "low", description: "Created by the integration tests.", source: "integration test" })).toMatch(/role|authoris|security/i);
      expect(await refused(member, "create_relief_order", { warehouse_id: SEED.warehouses[1], destination_camp_id: SEED.camps[2], items: [{ product_id: SEED.water, quantity: 1 }], delivery_priority: "low" })).toMatch(/Not authorised/);
      expect(await refused(member, "update_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.water, quantity_change: 5, transaction_type: "receive" })).toMatch(/Not authorised/);
      expect(await refused(member, "execute_approved_order", { order_id: SEED.pendingOrder, approval_id: SEED.pendingApproval })).toMatch(/Not authorised|pending/);
      expect(await refused(member, "confirm_delivery", { delivery_id: SEED.movingDelivery, received_quantity: 1, evidence_reference: "none" })).toMatch(/Only an authorised recipient/);
      const decide = await memberDb.rpc("decide_approval", { p_approval_id: SEED.pendingApproval, p_approve: true });
      expect(decide.error?.message).toMatch(/Only an emergency manager/);
      const write = await memberDb.from("relief_orders").update({ status: "approved" }).eq("id", SEED.pendingOrder).select("id");
      expect(write.data ?? []).toHaveLength(0);
      const settings = await memberDb.from("settings").update({ auto_reserve_cost_limit: 999999 }).eq("id", true).select("id");
      expect(settings.data ?? []).toHaveLength(0);
      const viaRpc = await memberDb.rpc("update_settings", { p_auto_reserve_cost_limit: 50000, p_sim_speed_factor: 30, p_min_essential_share: 0.5, p_planning_horizon_days: 1 });
      expect(viaRpc.error?.message).toMatch(/Only an emergency manager/);
    });

    it("hides other people's details and activity from an observer", async () => {
      const { data: profiles } = await memberDb.from("profiles").select("id");
      expect(profiles?.map((p) => p.id)).toEqual([config.memberId]);
      const { data: audit } = await memberDb.from("audit_logs").select("actor_id");
      expect((audit ?? []).every((a) => a.actor_id === config.memberId)).toBe(true);
      const { data: logs } = await memberDb.from("mcp_tool_logs").select("actor_id");
      expect((logs ?? []).length).toBeGreaterThan(0);
      expect((logs ?? []).every((l) => l.actor_id === config.memberId)).toBe(true);
    });
  });

  describe("tool catalogue and validation", () => {
    it("offers the 28 tools from the brief plus resources and prompts, and never an approval decision", () => {
      const names = describeTools().map((t) => t.name);
      expect(names).toHaveLength(30);
      expect(new Set(names).size).toBe(30);
      expect(names.some((n) => /decide|approve_order|grant/.test(n))).toBe(false);
    });

    it("rejects malformed input before touching data", async () => {
      expect(await refused(manager, "get_affected_areas", { disaster_id: "not-an-id" })).toBeTruthy();
      expect(await refused(manager, "get_weather_forecast", { latitude: 17.4, longitude: 78.5, forecast_hours: 9999 })).toBeTruthy();
      expect(await refused(manager, "check_inventory", { warehouse_id: SEED.warehouses[0], drop_table: "inventory" })).toBeTruthy();
      expect(await refused(manager, "no_such_tool", {})).toMatch(/Unknown tool/);
    });
  });

  describe("situation, demand and supply tools", () => {
    it("reports the flood, its areas and its risk", async () => {
      const status = await run(manager, "get_disaster_status", { disaster_type: "flood" });
      expect(JSON.stringify(status)).toContain("Musi River Flood");
      const areas = await run(manager, "get_affected_areas", { disaster_id: SEED.disaster });
      expect(JSON.stringify(areas)).toContain("Chaderghat");
      const risk = await run(manager, "assess_disaster_risk", { disaster_id: SEED.disaster });
      expect(Object.keys(risk).length).toBeGreaterThan(2);
    });

    it("returns weather alerts and a forecast with a named source and timestamp", async () => {
      const alerts = await run(manager, "get_weather_alerts", { latitude: SEED.hyderabad.lat, longitude: SEED.hyderabad.lng, radius_km: 30 });
      expect(JSON.stringify(alerts)).toMatch(/simulated/i);
      const forecast = await run(manager, "get_weather_forecast", { latitude: SEED.hyderabad.lat, longitude: SEED.hyderabad.lng, forecast_hours: 24 });
      expect(JSON.stringify(forecast)).toMatch(/Open-Meteo/);
    });

    it("calculates and forecasts demand with stated assumptions", async () => {
      const demand = await run(manager, "calculate_resource_demand", { camp_id: SEED.camps[0], emergency_duration_days: 3 });
      expect(JSON.stringify(demand)).toContain("Drinking water");
      const forecast = await run(manager, "forecast_future_demand", { area_id: SEED.area, forecast_days: 5 });
      expect(JSON.stringify(forecast)).toMatch(/assumption/i);
    });

    it("finds, compares and describes suppliers without inventing stock", async () => {
      const foundSuppliers = await run(manager, "find_suppliers", { resource_type: "water", required_quantity: 1000, location: SEED.hyderabad, maximum_distance_km: 60 });
      expect(JSON.stringify(foundSuppliers)).toContain("Golconda Aqua Bottlers");
      const none = await run(manager, "find_suppliers", { resource_type: "water", required_quantity: 1000, location: { lat: 28.6, lng: 77.2 }, maximum_distance_km: 5 });
      expect(JSON.stringify(none)).not.toContain("Golconda");
      const compared = await run(manager, "compare_suppliers", { supplier_ids: [SEED.suppliers[0], SEED.suppliers[2]], resource_type: "water", required_quantity: 500, destination: SEED.hyderabad });
      expect(Object.keys(compared).length).toBeGreaterThan(0);
      const details = await run(manager, "get_supplier_details", { supplier_id: SEED.suppliers[4] });
      expect(JSON.stringify(details)).toMatch(/unverified/);
      expect(JSON.stringify(details)).toMatch(/simulated/i);
    });

    it("reads stock levels", async () => {
      const stock = await run(manager, "check_inventory", { warehouse_id: SEED.warehouses[1], resource_type: "water" });
      expect(JSON.stringify(stock)).toContain("Drinking water");
    });
  });

  describe("planning tools", () => {
    it("allocates stock, assigns vehicles and compares scenarios", async () => {
      const plan = await run(manager, "optimize_resource_allocation", { disaster_id: SEED.disaster });
      expect(list(plan["suggested_orders"]).length).toBeGreaterThan(0);
      const fleet = await run(manager, "optimize_vehicle_assignment", {
        delivery_requests: [
          { id: "r1", origin: { lat: 17.45, lng: 78.44 }, destination: { lat: 17.39, lng: 78.5 }, weight_kg: 400, priority: 5 },
          { id: "r2", origin: { lat: 17.4, lng: 78.56 }, destination: { lat: 17.4, lng: 78.52 }, weight_kg: 999999, priority: 1 },
        ],
      });
      expect(list(fleet["assigned_deliveries"])).toContain("r1");
      expect(JSON.stringify(fleet["unassigned"])).toContain("r2");
      const scenario = await run(manager, "simulate_relief_scenario", { disaster_id: SEED.disaster, scenario_parameters: { population_multiplier: 2, supply_multiplier: 0.5 } });
      expect(Object.keys(scenario).length).toBeGreaterThan(1);
    });

    it("proposes routes, flags closures and never certifies a route safe", async () => {
      const routes = await run(manager, "find_safe_routes", { origin: { lat: 17.4575, lng: 78.4435 }, destination: { lat: 17.3713, lng: 78.5013 }, vehicle_type: "truck" });
      expect(list(routes["routes"]).length).toBeGreaterThan(0);
      expect(text(routes["safety_statement"])).toMatch(/No route is certified safe/);
    });

    it("serves the reference resources and prompts", async () => {
      const resource = await run(manager, "read_resource", { uri: "resqgrid://operations/summary" });
      expect(Object.keys(resource).length).toBeGreaterThan(0);
      const prompt = await run(manager, "get_prompt", { name: "emergency_assessment" });
      expect(Object.keys(prompt).length).toBeGreaterThan(0);
    });
  });

  describe("orders, approval, stock and delivery", () => {
    it("registers an emergency and records it in the audit trail", async () => {
      const created = await run(manager, "register_disaster", { disaster_type: "flood", name: "Integration test drill", location: { ...SEED.hyderabad, region: "Test region" }, severity: "low", description: "Created by the integration tests.", source: "integration test", is_simulated: true });
      expect(JSON.stringify(created)).toMatch(/[0-9a-f-]{36}/);
      const { data } = await managerDb.from("audit_logs").select("action").eq("action", "disaster.registered").eq("actor_id", manager.userId);
      expect(data?.length).toBeGreaterThan(0);
    });

    it("creates a proposal once per idempotency key", async () => {
      const input = { warehouse_id: SEED.warehouses[1], destination_camp_id: SEED.camps[2], items: [{ product_id: SEED.water, quantity: 10 }], delivery_priority: "high", idempotency_key: `itest-${Date.now()}` };
      const first = await run(manager, "create_relief_order", input);
      const second = await ok(manager, "create_relief_order", input);
      orderId = text(first["order_id"]);
      expect(orderId).toMatch(/[0-9a-f-]{36}/);
      expect(second["order_id"]).toBe(orderId);
      expect(second["idempotent_replay"]).toBe(true);
      expect(first["approval_required"]).toBe(true);
    });

    it("refuses to dispatch or execute before a manager approves", async () => {
      const before = await reservedWater();
      const requested = await run(manager, "request_order_approval", { order_id: orderId, justification: "Integration test: water for Uppal camp." });
      approvalId = text(requested["approval_id"]);
      expect(approvalId).toMatch(/[0-9a-f-]{36}/);
      expect(await refused(manager, "execute_approved_order", { order_id: orderId, approval_id: approvalId })).toMatch(/pending/);
      expect(await refused(manager, "assign_vehicle", { vehicle_id: SEED.vanA, delivery_id: orderId })).toMatch(/approved order/);
      expect(await refused(manager, "execute_approved_order", { order_id: orderId, approval_id: SEED.pendingApproval })).toBeTruthy();
      expect(await reservedWater()).toBe(before);
    });

    it("lets a coordinator prepare but not approve", async () => {
      await setRole("logistics_coordinator");
      const decide = await memberDb.rpc("decide_approval", { p_approval_id: approvalId, p_approve: true });
      expect(decide.error?.message).toMatch(/Only an emergency manager/);
      const stock = await ok(member, "check_inventory", { warehouse_id: SEED.warehouses[1] });
      expect(Object.keys(stock).length).toBeGreaterThan(0);
    });

    it("reserves stock exactly once after approval", async () => {
      const before = await reservedWater();
      const decided = await managerDb.rpc("decide_approval", { p_approval_id: approvalId, p_approve: true, p_note: "Integration test approval" });
      expect(decided.error).toBeNull();
      const again = await managerDb.rpc("decide_approval", { p_approval_id: approvalId, p_approve: false });
      expect(again.error?.message).toMatch(/already decided/);
      await run(manager, "execute_approved_order", { order_id: orderId, approval_id: approvalId });
      await ok(manager, "execute_approved_order", { order_id: orderId, approval_id: approvalId });
      expect(await reservedWater()).toBe(before + 10);
    });

    it("blocks direct reservations above the threshold and beyond available stock", async () => {
      const big = await ok(manager, "create_relief_order", { warehouse_id: SEED.warehouses[1], destination_camp_id: SEED.camps[2], items: [{ product_id: SEED.food, quantity: 5 }, { product_id: SEED.water, quantity: 1 }], delivery_priority: "low" });
      const bigId = text(big["order_id"]);
      expect(await refused(manager, "reserve_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.food, quantity: 100000, relief_order_id: bigId })).toMatch(/exceeds ordered quantity/);
      const small = await run(manager, "reserve_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.water, quantity: 1, relief_order_id: bigId });
      expect(Number(small["reserved_quantity"])).toBe(1);
      expect(await refused(manager, "reserve_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.water, quantity: 0.0001, relief_order_id: SEED.camps[0] })).toMatch(/not found/i);
    });

    it("caps the auto-reserve limit and counts an unapproved order's reservations together", async () => {
      const current = await managerDb.from("settings").select("*").single();
      if (!current.data) throw new Error("Settings row is missing");
      const saved = current.data;
      const setLimit = (limit: number) => managerDb.rpc("update_settings", {
        p_auto_reserve_cost_limit: limit,
        p_sim_speed_factor: saved.sim_speed_factor,
        p_min_essential_share: saved.min_essential_share,
        p_planning_horizon_days: saved.planning_horizon_days,
      });
      const tooHigh = await setLimit(50001);
      expect(tooHigh.error?.message).toMatch(/between 0 and 50000/);
      const direct = await managerDb.from("settings").update({ auto_reserve_cost_limit: 999999 }).eq("id", true).select("id");
      expect(direct.data ?? []).toHaveLength(0);
      const stock = await managerDb.from("inventory").select("unit_price, product_id").eq("warehouse_id", SEED.warehouses[1]).eq("product_id", SEED.water).single();
      const product = await managerDb.from("products").select("unit_cost").eq("id", SEED.water).single();
      const unit = stock.data?.unit_price ?? product.data?.unit_cost ?? 0;
      expect(unit).toBeGreaterThan(0);
      const split = await ok(manager, "create_relief_order", { warehouse_id: SEED.warehouses[1], destination_camp_id: SEED.camps[2], items: [{ product_id: SEED.water, quantity: 2 }], delivery_priority: "low" });
      const splitId = text(split["order_id"]);
      try {
        expect((await setLimit(unit * 1.5)).error).toBeNull();
        await ok(manager, "reserve_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.water, quantity: 1, relief_order_id: splitId });
        expect(await refused(manager, "reserve_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.water, quantity: 1, relief_order_id: splitId })).toMatch(/Approval required/);
      } finally {
        expect((await setLimit(saved.auto_reserve_cost_limit)).error).toBeNull();
      }
      const { data: audit } = await managerDb.from("audit_logs").select("id").eq("action", "settings.updated");
      expect(audit?.length).toBeGreaterThan(0);
    });

    it("records stock movements and refuses to go below zero", async () => {
      const received = await run(manager, "update_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.food, quantity_change: 5, transaction_type: "receive" });
      expect(Object.keys(received).length).toBeGreaterThan(0);
      await ok(manager, "update_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.food, quantity_change: -5, transaction_type: "adjust" });
      expect(await refused(manager, "update_inventory", { warehouse_id: SEED.warehouses[1], resource_id: SEED.food, quantity_change: -99999999, transaction_type: "dispatch" })).toBeTruthy();
    });

    it("rejects an order for good", async () => {
      const created = await ok(manager, "create_relief_order", { supplier_id: SEED.suppliers[2], destination_camp_id: SEED.camps[0], items: [{ product_id: SEED.water, quantity: 50 }], delivery_priority: "medium" });
      const id = text(created["order_id"]);
      const requested = await ok(manager, "request_order_approval", { order_id: id, justification: "Integration test: to be rejected." });
      const rejected = await managerDb.rpc("decide_approval", { p_approval_id: text(requested["approval_id"]), p_approve: false, p_note: "Not needed" });
      expect(rejected.error).toBeNull();
      expect(await refused(manager, "execute_approved_order", { order_id: id, approval_id: text(requested["approval_id"]) })).toMatch(/rejected/);
    });

    it("dispatches only available vehicles and tracks the delivery", async () => {
      expect(await refused(manager, "assign_vehicle", { vehicle_id: SEED.maintenanceVehicle, delivery_id: orderId })).toMatch(/available|maintenance/i);
      const dispatched = await run(manager, "assign_vehicle", { vehicle_id: SEED.vanA, delivery_id: orderId });
      deliveryId = text(field(dispatched["result"], "delivery_id"));
      expect(deliveryId).toMatch(/[0-9a-f-]{36}/);
      expect(await refused(manager, "assign_vehicle", { vehicle_id: SEED.vanB, delivery_id: orderId })).toBeTruthy();
      const tracked = await run(manager, "track_delivery", { delivery_id: deliveryId });
      expect(text(tracked["delivery_status"])).toMatch(/in_transit|arrived/);
      const fleet = await run(manager, "get_vehicle_locations", { vehicle_id: SEED.vanA });
      expect(JSON.stringify(fleet)).toMatch(/Simulated GPS/);
      expect(await refused(manager, "update_vehicle_status", { vehicle_id: SEED.vanA, status: "available" })).toMatch(/on a delivery/);
    });

    it("changes a free vehicle's status", async () => {
      const off = await run(manager, "update_vehicle_status", { vehicle_id: SEED.vanB, status: "maintenance" });
      expect(off["status"]).toBe("maintenance");
      await ok(manager, "update_vehicle_status", { vehicle_id: SEED.vanB, status: "available" });
    });

    it("replans a blocked delivery around the closure", async () => {
      const before = await ok(manager, "track_delivery", { delivery_id: SEED.blockedDelivery });
      expect(text(before["delivery_status"])).toBe("blocked");
      const replanned = await run(manager, "recalculate_route", { vehicle_id: SEED.blockedVehicle, reason: "Integration test: replan around the Chaderghat closure", apply: true });
      expect(replanned["applied"]).toBe(true);
      const after = await ok(manager, "track_delivery", { delivery_id: SEED.blockedDelivery });
      expect(text(after["delivery_status"])).not.toBe("blocked");
    });

    it("holds a delivery when an incident is reported on it", async () => {
      const incident = await run(manager, "report_delivery_incident", { delivery_id: SEED.movingDelivery, incident_type: "vehicle_breakdown", description: "Integration test: engine failure reported by the driver." });
      expect(Object.keys(incident).length).toBeGreaterThan(0);
      const { data } = await managerDb.from("delivery_incidents").select("id").eq("delivery_id", SEED.movingDelivery);
      expect(data?.length).toBeGreaterThan(0);
    });

    it("confirms a delivery only on arrival, only by an authorised recipient, only once", async () => {
      await setRole("observer");
      expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 10, evidence_reference: "itest" })).toMatch(/Only an authorised recipient/);
      await setRole("field_recipient");
      expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 10, evidence_reference: "itest" })).toMatch(/recipient for this camp/);
      const { data: delivery } = await managerDb.from("deliveries").select("relief_orders(camp_id)").eq("id", deliveryId).single();
      const campId = delivery?.relief_orders.camp_id ?? "";
      const otherCamp = SEED.camps.find((c) => c !== campId) ?? "";
      expect((await memberDb.rpc("set_recipient_camp", { p_user_id: config.memberId, p_camp_id: campId })).error?.message).toMatch(/Only an emergency manager/);
      expect((await managerDb.rpc("set_recipient_camp", { p_user_id: config.memberId, p_camp_id: otherCamp })).error).toBeNull();
      expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 10, evidence_reference: "itest" })).toMatch(/recipient for this camp/);
      expect((await managerDb.rpc("set_recipient_camp", { p_user_id: config.memberId, p_camp_id: campId })).error).toBeNull();
      const early = await until(() => ok(manager, "track_delivery", { delivery_id: deliveryId }), (t) => text(t["delivery_status"]) !== "in_transit", 1);
      // Only while the vehicle is clearly still on the road, so the check cannot race the arrival.
      if (text(early["delivery_status"]) === "in_transit" && Number(early["route_progress"]) < 0.5) {
        expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 10, evidence_reference: "itest" })).toMatch(/not arrived/);
      }
      const arrived = await until(() => ok(manager, "track_delivery", { delivery_id: deliveryId }), (t) => text(t["delivery_status"]).startsWith("arrived"), 240_000);
      expect(text(arrived["delivery_status"])).toMatch(/^arrived/);
      expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 11, evidence_reference: "itest" })).toMatch(/exceeds/);
      expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 10, evidence_reference: "  " })).toBeTruthy();
      const confirmed = await run(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 9, evidence_reference: "Signed receipt itest-001" });
      expect(confirmed["delivery_confirmation"]).toBe("confirmed");
      expect(Number(confirmed["remaining_quantity"])).toBe(1);
      expect(await refused(member, "confirm_delivery", { delivery_id: deliveryId, received_quantity: 9, evidence_reference: "again" })).toMatch(/already confirmed/);
      const { data: van } = await managerDb.from("vehicles").select("status").eq("id", SEED.vanA).single();
      expect(van?.status).toBe("available");
    }, 300_000);
  });

  describe("audit trail, tool history and live updates", () => {
    it("exercised every tool in the catalogue", () => {
      expect(TOOLS.map((t) => t.name).filter((n) => !called.has(n))).toEqual([]);
    });

    it("logged every tool call, including refusals", async () => {
      const { data } = await managerDb.from("mcp_tool_logs").select("tool_name, status").in("actor_id", [manager.userId, config.memberId]);
      const names = new Set((data ?? []).map((l) => l.tool_name));
      for (const t of TOOLS) expect(names.has(t.name), t.name).toBe(true);
      expect((data ?? []).some((l) => l.status === "error")).toBe(true);
    });

    it("recorded the sensitive operations in the audit trail", async () => {
      const { data } = await managerDb.from("audit_logs").select("action");
      const actions = new Set((data ?? []).map((a) => a.action));
      for (const action of ["approval.approved", "approval.rejected", "inventory.reserved", "delivery.completed", "role.changed"]) expect(actions.has(action), action).toBe(true);
      const tamper = await managerDb.from("audit_logs").update({ action: "edited" }).neq("action", "").select("id");
      expect(tamper.data ?? []).toHaveLength(0);
    });

    it("pushed live events for approvals and deliveries", async () => {
      const seen = await until(async () => events, (e) => e.includes("order.approved") && e.includes("delivery.completed"), 20_000, 1000);
      expect(seen).toContain("order.approved");
      expect(seen).toContain("delivery.completed");
    });
  });

  describe("agent workflow", () => {
    let runId = "";
    const advanceUntil = async (stop: (status: string) => boolean) => {
      let status = "";
      for (let i = 0; i < 12 && !stop(status); i += 1) {
        const step = await advanceRun(managerDb, manager.userId, runId);
        status = step.status;
        if (status === "failed") throw new Error(`Workflow step failed: ${"error" in step ? step.error : "unknown"}`);
      }
      return status;
    };

    it("runs six agents in sequence and pauses for approval before dispatch", async () => {
      runId = await startRun(managerDb, manager.userId, SEED.disaster, "full");
      const deliveriesBefore = (await managerDb.from("deliveries").select("id")).data?.length ?? 0;
      expect(await advanceUntil((s) => s === "awaiting_approval")).toBe("awaiting_approval");
      const { data: executions } = await managerDb.from("agent_executions").select("agent_key, status, summary").eq("run_id", runId).order("step");
      expect(new Set((executions ?? []).map((e) => e.agent_key)).size).toBeGreaterThanOrEqual(6);
      expect((executions ?? []).every((e) => e.summary.length > 0)).toBe(true);
      const { data: messages } = await managerDb.from("agent_messages").select("from_agent, to_agent").eq("run_id", runId);
      expect(messages?.length).toBeGreaterThanOrEqual(5);
      expect((messages ?? []).some((m) => m.to_agent === "emergency_manager")).toBe(true);
      expect(await advanceUntil((s) => s === "awaiting_approval")).toBe("awaiting_approval");
      expect((await managerDb.from("deliveries").select("id")).data?.length ?? 0).toBe(deliveriesBefore);
    }, 600_000);

    it("dispatches after a manager approves and finishes with the monitoring agent", async () => {
      const { data: orders } = await managerDb.from("relief_orders").select("id").eq("workflow_run_id", runId);
      expect(orders?.length).toBeGreaterThan(0);
      const { data: pending } = await managerDb.from("approvals").select("id").eq("status", "pending").in("order_id", (orders ?? []).map((o) => o.id));
      expect(pending?.length).toBeGreaterThan(0);
      for (const approval of pending ?? []) {
        const { error } = await managerDb.rpc("decide_approval", { p_approval_id: approval.id, p_approve: true, p_note: "Integration test approval" });
        expect(error).toBeNull();
      }
      expect(await advanceUntil((s) => s === "completed")).toBe("completed");
      const { data: executions } = await managerDb.from("agent_executions").select("agent_key, status").eq("run_id", runId);
      expect(new Set((executions ?? []).map((e) => e.agent_key))).toEqual(new Set(AGENTS.map((a) => a.key)));
      expect((executions ?? []).every((e) => e.status === "completed")).toBe(true);
      const { data: dispatched } = await managerDb.from("deliveries").select("id, order_id").in("order_id", (orders ?? []).map((o) => o.id));
      expect(dispatched?.length).toBeGreaterThan(0);
      const { data: agentCalls } = await managerDb.from("mcp_tool_logs").select("agent_key").eq("run_id", runId);
      expect(new Set((agentCalls ?? []).map((c) => c.agent_key)).size).toBeGreaterThanOrEqual(6);
    }, 600_000);

    it("treats a finished run as finished and runs a monitoring-only check", async () => {
      const again = await advanceRun(managerDb, manager.userId, runId);
      expect(again).toMatchObject({ status: "completed", done: true });
      const monitorId = await startRun(managerDb, manager.userId, SEED.disaster, "monitor");
      const step = await advanceRun(managerDb, manager.userId, monitorId);
      expect(step.status).toBe("completed");
    }, 300_000);

    it("does not let an observer start a run", async () => {
      await setRole("observer");
      await expect(startRun(memberDb, config.memberId, SEED.disaster, "full")).rejects.toThrow();
    });
  });
});
