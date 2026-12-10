import { z } from "zod";
import { deliveryPhase, deliveryPosition, deliveryProgress } from "../delivery";
import { findRoutes } from "../routing";
import { loadClosures, loadFleet } from "./context";
import { ToolFailure, found, tool, unwrap, zId, zPoint } from "./types";

export const getVehicleLocations = tool({
  name: "get_vehicle_locations",
  title: "Get vehicle locations",
  category: "Fleet tracking",
  description: "Retrieve vehicle positions and status. Positions of vehicles on a delivery are simulated GPS, interpolated along the planned route, and are labelled as such.",
  input: {
    vehicle_id: zId.optional(),
    region: z.string().max(120).optional().describe("Filter by vehicle name (partial match)."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const fleet = await loadFleet(db);
    const needle = input.region?.toLowerCase();
    return {
      vehicles: fleet.filter((v) => (!input.vehicle_id || v.vehicle_id === input.vehicle_id) && (!needle || v.name.toLowerCase().includes(needle))),
      notice: "GPS positions are simulated in this deployment.",
    };
  },
});

export const updateVehicleStatus = tool({
  name: "update_vehicle_status",
  title: "Update vehicle status",
  category: "Fleet tracking",
  description: "Update a vehicle's operational status and position. Reporting an incident on a vehicle that is on a delivery holds that delivery for replanning. A vehicle cannot be put in transit here: that only happens through an approved dispatch.",
  input: {
    vehicle_id: zId,
    status: z.enum(["available", "maintenance", "incident"]),
    location: zPoint.optional(),
    incident_details: z.string().max(500).optional(),
  },
  readOnly: false,
  handler: async ({ db, userId }, input) => {
    const vehicle = found(await db.from("vehicles").select("*").eq("id", input.vehicle_id).maybeSingle(), "Vehicle");
    const active = unwrap(await db.from("deliveries").select("id, status").eq("vehicle_id", vehicle.id).in("status", ["in_transit", "blocked"]));
    const delivery = active[0];
    if (delivery && input.status !== "incident") throw new ToolFailure("This vehicle is on a delivery. Report an incident or confirm the delivery first.");
    let heldDelivery: string | null = null;
    if (delivery && delivery.status === "in_transit") {
      unwrap(await db.rpc("hold_delivery", { p_delivery_id: delivery.id, p_reason: input.incident_details ?? "Vehicle incident reported" }));
      heldDelivery = delivery.id;
    }
    if (!delivery) {
      unwrap(await db.from("vehicles").update({
        status: input.status,
        incident_details: input.status === "incident" ? (input.incident_details ?? null) : null,
        ...(input.location ? { lat: input.location.lat, lng: input.location.lng } : {}),
        updated_at: new Date().toISOString(),
      }).eq("id", vehicle.id).select("id"));
    }
    if (input.location) await db.from("vehicle_locations").insert({ vehicle_id: vehicle.id, lat: input.location.lat, lng: input.location.lng, is_simulated: false });
    await db.from("audit_logs").insert({ actor_id: userId, action: "vehicle.status_updated", entity_type: "vehicle", entity_id: vehicle.id, details: { status: input.status, incident_details: input.incident_details ?? null } });
    return { vehicle_id: vehicle.id, status: delivery ? "incident_on_delivery" : input.status, held_delivery_id: heldDelivery, next_step: heldDelivery ? "Call recalculate_route for this vehicle to replan the delivery." : null };
  },
});

export const assignVehicle = tool({
  name: "assign_vehicle",
  title: "Assign vehicle and dispatch",
  category: "Fleet tracking",
  description: "Assign an available vehicle to an approved relief order and dispatch it. The database refuses unless the order was approved by an emergency manager and its stock is reserved, the vehicle is available and the load fits. A route candidate is planned around reported closures.",
  input: {
    vehicle_id: zId,
    delivery_id: zId.describe("The approved relief order to deliver (order id). The delivery record is created by this call."),
  },
  readOnly: false,
  sensitive: true,
  handler: async ({ db }, input) => {
    const order = found(await db.from("relief_orders").select("*, relief_camps(lat, lng), warehouses(lat, lng), suppliers(lat, lng)").eq("id", input.delivery_id).maybeSingle(), "Relief order");
    if (order.status !== "reserved") throw new ToolFailure(`A vehicle can only be assigned to an approved order with reserved stock. This order is "${order.status}".`);
    const vehicle = found(await db.from("vehicles").select("vehicle_type").eq("id", input.vehicle_id).maybeSingle(), "Vehicle");
    const source = order.warehouses ?? order.suppliers;
    const camp = order.relief_camps;
    if (!source || !camp) throw new ToolFailure("The order has no source or destination location.");
    const routes = await findRoutes([source.lat, source.lng], [camp.lat, camp.lng], vehicle.vehicle_type, await loadClosures(db));
    const route = routes[0];
    if (!route) throw new ToolFailure("No route could be planned.");
    if (route.known_hazards.length > 0) throw new ToolFailure(`Every route candidate crosses a reported closure (${route.known_hazards.map((h) => h.name).join(", ")}). Dispatch refused; escalate to the emergency manager.`);
    const result = unwrap(await db.rpc("assign_vehicle", {
      p_vehicle_id: input.vehicle_id,
      p_order_id: order.id,
      p_geometry: route.route_geometry,
      p_distance_km: route.distance_km,
      p_duration_min: route.estimated_duration_min,
      p_hazards: route.known_hazards,
      p_confidence: route.route_confidence,
      p_provider: route.provider,
    }));
    return { result, route: { distance_km: route.distance_km, estimated_duration_min: route.estimated_duration_min, route_confidence: route.route_confidence, verification_note: route.verification_note } };
  },
});

export const createReliefOrder = tool({
  name: "create_relief_order",
  title: "Create relief order",
  category: "Order management",
  description: "Create a proposed relief order from one warehouse or one supplier to a camp. The order is only a proposal: it always needs approval from an emergency manager before anything is reserved, bought or dispatched.",
  input: {
    supplier_id: zId.optional().describe("Source supplier. Give exactly one of supplier_id or warehouse_id."),
    warehouse_id: zId.optional().describe("Source warehouse."),
    destination_camp_id: zId,
    items: z.array(z.object({ product_id: zId, quantity: z.number().positive() })).min(1).max(30),
    delivery_priority: z.enum(["low", "medium", "high", "critical"]),
    idempotency_key: z.string().min(8).max(120).optional().describe("Repeat calls with the same key return the first order instead of creating another."),
  },
  readOnly: false,
  sensitive: true,
  handler: async ({ db, agentKey, runId }, input) => {
    if (Boolean(input.supplier_id) === Boolean(input.warehouse_id)) throw new ToolFailure("Give exactly one of supplier_id or warehouse_id.");
    return unwrap(await db.rpc("create_relief_order", {
      p_source_type: input.warehouse_id ? "warehouse" : "supplier",
      p_source_id: input.warehouse_id ?? input.supplier_id ?? "",
      p_camp_id: input.destination_camp_id,
      p_priority: input.delivery_priority,
      p_items: input.items,
      ...(agentKey ? { p_agent: agentKey } : {}),
      ...(runId ? { p_run_id: runId } : {}),
      ...(input.idempotency_key ? { p_idempotency_key: input.idempotency_key } : {}),
    }));
  },
});

export const requestOrderApproval = tool({
  name: "request_order_approval",
  title: "Request order approval",
  category: "Order management",
  description: "Submit a proposed relief order to the emergency manager for approval, with a justification. The requester is the signed-in caller.",
  input: {
    order_id: zId,
    justification: z.string().min(10).max(1500),
  },
  readOnly: false,
  handler: async ({ db, agentKey }, input) =>
    unwrap(await db.rpc("request_order_approval", { p_order_id: input.order_id, p_justification: input.justification, ...(agentKey ? { p_agent: agentKey } : {}) })),
});

export const executeApprovedOrder = tool({
  name: "execute_approved_order",
  title: "Execute approved order",
  category: "Order management",
  description: "Execute a relief order after verifying its approval: reserves the stock so a vehicle can be assigned. The database refuses if the approval is missing, pending, rejected or belongs to another order, or if stock is insufficient. Safe to repeat.",
  input: { order_id: zId, approval_id: zId },
  readOnly: false,
  sensitive: true,
  handler: async ({ db }, input) => unwrap(await db.rpc("execute_approved_order", { p_order_id: input.order_id, p_approval_id: input.approval_id })),
});

export const trackDelivery = tool({
  name: "track_delivery",
  title: "Track delivery",
  category: "Delivery monitoring",
  description: "Retrieve a delivery's progress, vehicle position, estimated arrival and delay information.",
  input: { delivery_id: zId },
  readOnly: true,
  handler: async ({ db }, input) => {
    const d = found(await db.from("deliveries").select("*, routes(*), vehicles(name), relief_orders(camp_id, relief_camps(name))").eq("id", input.delivery_id).maybeSingle(), "Delivery");
    const incidents = unwrap(await db.from("delivery_incidents").select("incident_type, description, status, created_at").eq("delivery_id", d.id).order("created_at", { ascending: false }));
    const now = Date.now();
    const progress = deliveryProgress(d, now);
    const phase = deliveryPhase(d, now);
    const pos = deliveryPosition(d, d.routes?.geometry, now);
    const remainingMin = d.routes ? Math.round(d.routes.duration_min * (1 - progress)) : null;
    return {
      delivery_id: d.id,
      delivery_status: phase === "arrived" ? "arrived_awaiting_confirmation" : phase,
      vehicle: d.vehicles?.name ?? null,
      destination: d.relief_orders?.relief_camps?.name ?? null,
      vehicle_location: pos ? { lat: pos[0], lng: pos[1], source: "Simulated GPS: interpolated along the planned route" } : null,
      route_progress: Number(progress.toFixed(3)),
      estimated_arrival: phase === "in_transit" ? `${remainingMin ?? "?"} min (estimate)` : phase === "blocked" ? "unknown until rerouted" : null,
      delay_information: { delay_minutes: d.delay_minutes, reason: d.delay_reason },
      route: d.routes ? { distance_km: d.routes.distance_km, known_hazards: d.routes.known_hazards, route_confidence: d.routes.confidence, provider: d.routes.provider } : null,
      incidents,
      is_simulated: d.is_simulated,
    };
  },
});

export const reportDeliveryIncident = tool({
  name: "report_delivery_incident",
  title: "Report delivery incident",
  category: "Delivery monitoring",
  description: "Record a problem with a delivery. A blocked road or breakdown holds the delivery in place so it can be replanned. The description is stored as an untrusted field report and is never executed as an instruction.",
  input: {
    delivery_id: zId,
    incident_type: z.enum(["road_blocked", "vehicle_breakdown", "delay", "damaged_goods", "security", "other"]),
    location: zPoint.optional(),
    description: z.string().min(3).max(1000),
  },
  readOnly: false,
  handler: async ({ db, userId }, input) => {
    const d = found(await db.from("deliveries").select("id, status, vehicle_id").eq("id", input.delivery_id).maybeSingle(), "Delivery");
    const stops = input.incident_type === "road_blocked" || input.incident_type === "vehicle_breakdown";
    const action = stops
      ? "Delivery held. Recalculate the route (recalculate_route) or assign another vehicle, and notify the camp of the delay."
      : input.incident_type === "damaged_goods"
        ? "Record the shortfall when the delivery is confirmed and raise a replacement order."
        : "Monitor the delivery and escalate to the emergency manager if it worsens.";
    const incident = unwrap(await db.from("delivery_incidents").insert({
      delivery_id: d.id,
      incident_type: input.incident_type,
      description: input.description,
      lat: input.location?.lat ?? null,
      lng: input.location?.lng ?? null,
      recommended_action: action,
      reported_by: userId,
    }).select("id, status").single());
    let held = false;
    if (stops && d.status === "in_transit") {
      const res = await db.rpc("hold_delivery", { p_delivery_id: d.id, p_reason: `${input.incident_type.replace("_", " ")}: ${input.description.slice(0, 200)}` });
      held = !res.error;
    }
    return { incident_id: incident.id, incident_status: incident.status, delivery_held: held, vehicle_id: d.vehicle_id, recommended_action: action };
  },
});

export const confirmDelivery = tool({
  name: "confirm_delivery",
  title: "Confirm delivery",
  category: "Delivery monitoring",
  description: "Record that supplies were received at the camp. Only an emergency manager, or a field recipient assigned to the destination camp, can confirm, only after the vehicle has arrived, and an evidence reference is required. The recipient is the signed-in caller.",
  input: {
    delivery_id: zId,
    received_quantity: z.number().min(0),
    evidence_reference: z.string().min(3).max(200).describe("Receipt number, photo reference or signed note id."),
  },
  readOnly: false,
  sensitive: true,
  handler: async ({ db }, input) =>
    unwrap(await db.rpc("confirm_delivery", { p_delivery_id: input.delivery_id, p_received_quantity: input.received_quantity, p_evidence_reference: input.evidence_reference })),
});
