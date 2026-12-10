import { z } from "zod";
import { haversineKm } from "../geo";
import { resolveProducts } from "./context";
import { ToolFailure, found, tool, unwrap, zId, zPoint } from "./types";

function stockStatus(available: number, quantity: number, expiry: string | null): string {
  if (expiry && new Date(expiry).getTime() < Date.now()) return "expired";
  if (available <= 0) return "out_of_stock";
  if (expiry && new Date(expiry).getTime() - Date.now() < 30 * 86400000) return "expiring_soon";
  if (quantity > 0 && available / quantity < 0.2) return "low";
  return "in_stock";
}

export const findSuppliers = tool({
  name: "find_suppliers",
  title: "Find suppliers",
  category: "Supplier discovery",
  description: "Find suppliers that hold a resource within a distance of a location. Quantities come from recorded supplier stock only; nothing is estimated.",
  input: {
    resource_type: z.string().min(2).max(120).describe("Product id, product name or category (water, food, medicine, shelter, hygiene)."),
    required_quantity: z.number().positive(),
    location: zPoint,
    maximum_distance_km: z.number().positive().max(2000),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const products = await resolveProducts(db, input.resource_type);
    const [suppliers, inventory] = await Promise.all([
      db.from("suppliers").select("*").neq("operating_status", "closed").then(unwrap),
      db.from("inventory").select("*").not("supplier_id", "is", null).in("product_id", products.map((p) => p.id)).then(unwrap),
    ]);
    const results = inventory.flatMap((inv) => {
      const s = suppliers.find((x) => x.id === inv.supplier_id);
      const p = products.find((x) => x.id === inv.product_id);
      if (!s || !p) return [];
      const distance = haversineKm([s.lat, s.lng], [input.location.lat, input.location.lng]);
      const available = Math.max(0, inv.quantity - inv.reserved_quantity);
      if (distance > input.maximum_distance_km || available <= 0) return [];
      return [{
        supplier_id: s.id,
        supplier_name: s.name,
        product_id: p.id,
        product_name: p.name,
        unit: p.unit,
        available_quantity: available,
        covers_requirement: available >= input.required_quantity,
        distance: Number(distance.toFixed(2)),
        distance_basis: "straight line, km",
        estimated_price: Number((Math.min(available, input.required_quantity) * (inv.unit_price ?? p.unit_cost)).toFixed(2)),
        unit_price: inv.unit_price ?? p.unit_cost,
        verification_status: s.verification_status,
        operating_status: s.operating_status,
        is_simulated: s.is_simulated,
      }];
    });
    return {
      suppliers: results.toSorted((a, b) => Number(b.covers_requirement) - Number(a.covers_requirement) || a.distance - b.distance),
      total_available: results.reduce((s, r) => s + r.available_quantity, 0),
      requirement_can_be_met: results.reduce((s, r) => s + r.available_quantity, 0) >= input.required_quantity,
      note: "Prices are estimates from recorded unit prices. Supplier commitments need human approval before any order is placed.",
    };
  },
});

export const compareSuppliers = tool({
  name: "compare_suppliers",
  title: "Compare suppliers",
  category: "Supplier discovery",
  description: "Rank suppliers for a resource by availability, cost, distance, delivery time and reliability, and explain the ranking.",
  input: {
    supplier_ids: z.array(zId).min(1).max(20),
    resource_type: z.string().min(2).max(120),
    required_quantity: z.number().positive(),
    destination: zPoint.optional().describe("Where the supplies are needed. Distance is omitted from scoring when absent."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const products = await resolveProducts(db, input.resource_type);
    const [suppliers, inventory] = await Promise.all([
      db.from("suppliers").select("*").in("id", input.supplier_ids).then(unwrap),
      db.from("inventory").select("*").in("supplier_id", input.supplier_ids).in("product_id", products.map((p) => p.id)).then(unwrap),
    ]);
    if (suppliers.length === 0) throw new ToolFailure("None of the supplier ids were found.");
    const rows = suppliers.map((s) => {
      const invs = inventory.filter((i) => i.supplier_id === s.id);
      const available = invs.reduce((sum, i) => sum + Math.max(0, i.quantity - i.reserved_quantity), 0);
      const priced = invs.filter((i) => i.unit_price !== null);
      const unitPrice = priced.length > 0 ? priced.reduce((sum, i) => sum + (i.unit_price ?? 0), 0) / priced.length : null;
      const distance = input.destination ? haversineKm([s.lat, s.lng], [input.destination.lat, input.destination.lng]) : null;
      return { s, available, unitPrice, distance, coverage: Math.min(1, available / input.required_quantity) };
    });
    const prices = rows.flatMap((r) => (r.unitPrice === null ? [] : [r.unitPrice]));
    const minPrice = prices.length > 0 ? Math.min(...prices) : null;
    const maxDistance = Math.max(1, ...rows.map((r) => r.distance ?? 0));
    const maxLead = Math.max(1, ...rows.map((r) => r.s.lead_time_hours));
    const ranked = rows
      .map((r) => {
        const priceScore = r.unitPrice === null || minPrice === null ? 0 : minPrice / r.unitPrice;
        const distanceScore = r.distance === null ? 0.5 : 1 - r.distance / maxDistance;
        const leadScore = 1 - r.s.lead_time_hours / maxLead / 2;
        const verified = r.s.verification_status === "verified" ? 1 : r.s.verification_status === "pending" ? 0.5 : 0.2;
        const score = 0.35 * r.coverage + 0.2 * priceScore + 0.15 * distanceScore + 0.1 * leadScore + 0.2 * r.s.reliability * verified;
        return {
          supplier_id: r.s.id,
          supplier_name: r.s.name,
          score: Number(score.toFixed(3)),
          comparison_metrics: {
            available_quantity: r.available,
            coverage_of_requirement: Number(r.coverage.toFixed(2)),
            unit_price: r.unitPrice,
            estimated_cost: r.unitPrice === null ? null : Number((Math.min(r.available, input.required_quantity) * r.unitPrice).toFixed(2)),
            distance_km: r.distance === null ? null : Number(r.distance.toFixed(2)),
            lead_time_hours: r.s.lead_time_hours,
            reliability: r.s.reliability,
            verification_status: r.s.verification_status,
            operating_status: r.s.operating_status,
          },
        };
      })
      .toSorted((a, b) => b.score - a.score);
    const top = ranked[0];
    return {
      ranked_suppliers: ranked,
      scoring_weights: { coverage: 0.35, price: 0.2, distance: 0.15, lead_time: 0.1, reliability_and_verification: 0.2 },
      recommendation_reason: top
        ? `${top.supplier_name} ranks first: it covers ${Math.round(top.comparison_metrics.coverage_of_requirement * 100)}% of the requirement, is ${top.comparison_metrics.verification_status}, and has reliability ${top.comparison_metrics.reliability}.${top.comparison_metrics.verification_status === "verified" ? "" : " It is not verified: confirm stock by phone before ordering."}`
        : "No supplier could be ranked.",
    };
  },
});

export const getSupplierDetails = tool({
  name: "get_supplier_details",
  title: "Get supplier details",
  category: "Supplier discovery",
  description: "Retrieve a supplier's address, contact details, stock, operating status and verification status.",
  input: { supplier_id: zId },
  readOnly: true,
  handler: async ({ db }, input) => {
    const s = found(await db.from("suppliers").select("*").eq("id", input.supplier_id).maybeSingle(), "Supplier");
    const inventory = unwrap(await db.from("inventory").select("*, products(name, unit)").eq("supplier_id", s.id));
    return {
      supplier_id: s.id,
      supplier_name: s.name,
      address: s.address,
      contact_information: { phone: s.contact_phone, email: s.contact_email },
      operating_status: s.operating_status,
      verification_status: s.verification_status,
      reliability: s.reliability,
      lead_time_hours: s.lead_time_hours,
      location: { lat: s.lat, lng: s.lng },
      is_simulated: s.is_simulated,
      inventory: inventory.map((i) => ({ product_id: i.product_id, item_name: i.products?.name ?? "", unit: i.products?.unit ?? "", available_quantity: Math.max(0, i.quantity - i.reserved_quantity), unit_price: i.unit_price, expiry_date: i.expiry_date })),
    };
  },
});

export const checkInventory = tool({
  name: "check_inventory",
  title: "Check inventory",
  category: "Inventory",
  description: "Retrieve current stock at warehouses and suppliers: available, reserved, expiry and stock status. Filter by supplier, warehouse or resource.",
  input: {
    supplier_id: zId.optional(),
    warehouse_id: zId.optional(),
    resource_type: z.string().min(2).max(120).optional().describe("Product id, name or category."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    let query = db.from("inventory").select("*, products(name, unit, category), warehouses(name), suppliers(name)");
    if (input.supplier_id) query = query.eq("supplier_id", input.supplier_id);
    if (input.warehouse_id) query = query.eq("warehouse_id", input.warehouse_id);
    if (input.resource_type) query = query.in("product_id", (await resolveProducts(db, input.resource_type)).map((p) => p.id));
    const rows = unwrap(await query);
    return {
      items: rows.map((i) => {
        const available = Math.max(0, i.quantity - i.reserved_quantity);
        return {
          inventory_id: i.id,
          product_id: i.product_id,
          item_name: i.products?.name ?? "",
          category: i.products?.category ?? "",
          unit: i.products?.unit ?? "",
          location_type: i.warehouse_id ? "warehouse" : "supplier",
          location_id: i.warehouse_id ?? i.supplier_id,
          location_name: i.warehouses?.name ?? i.suppliers?.name ?? "",
          available_quantity: available,
          reserved_quantity: i.reserved_quantity,
          total_quantity: i.quantity,
          expiry_date: i.expiry_date,
          stock_status: stockStatus(available, i.quantity, i.expiry_date),
          is_simulated: i.is_simulated,
          last_updated: i.updated_at,
        };
      }),
    };
  },
});

async function findInventoryId(db: Parameters<typeof resolveProducts>[0], productId: string, where: { warehouse_id?: string | undefined; supplier_id?: string | undefined }) {
  if (Boolean(where.warehouse_id) === Boolean(where.supplier_id)) throw new ToolFailure("Give exactly one of warehouse_id or supplier_id.");
  let query = db.from("inventory").select("id").eq("product_id", productId);
  query = where.warehouse_id ? query.eq("warehouse_id", where.warehouse_id) : query.eq("supplier_id", where.supplier_id ?? "");
  return found(await query.maybeSingle(), "Stock record for that resource at that location").id;
}

export const reserveInventory = tool({
  name: "reserve_inventory",
  title: "Reserve inventory",
  category: "Inventory",
  description: "Reserve stock for a relief order. The database refuses to reserve more than is available, and refuses reservations above the configured value threshold unless the order has been approved by an emergency manager.",
  input: {
    supplier_id: zId.optional(),
    warehouse_id: zId.optional(),
    resource_id: zId.describe("Product id."),
    quantity: z.number().positive(),
    relief_order_id: zId,
  },
  readOnly: false,
  sensitive: true,
  handler: async ({ db }, input) => {
    const inventoryId = await findInventoryId(db, input.resource_id, { warehouse_id: input.warehouse_id, supplier_id: input.supplier_id });
    return unwrap(await db.rpc("reserve_inventory", { p_inventory_id: inventoryId, p_quantity: input.quantity, p_order_id: input.relief_order_id }));
  },
});

export const updateInventory = tool({
  name: "update_inventory",
  title: "Update inventory",
  category: "Inventory",
  description: "Record stock received at, dispatched from or adjusted in a warehouse. Stock can never drop below the reserved quantity.",
  input: {
    warehouse_id: zId,
    resource_id: zId.describe("Product id."),
    quantity_change: z.number().describe("Positive to add stock, negative to remove it."),
    transaction_type: z.enum(["receive", "dispatch", "adjust"]),
    reference_id: zId.optional(),
  },
  readOnly: false,
  sensitive: true,
  handler: async ({ db }, input) => {
    const inventoryId = await findInventoryId(db, input.resource_id, { warehouse_id: input.warehouse_id });
    return unwrap(await db.rpc("update_inventory", {
      p_inventory_id: inventoryId,
      p_quantity_change: input.quantity_change,
      p_transaction_type: input.transaction_type,
      ...(input.reference_id ? { p_reference_id: input.reference_id } : {}),
    }));
  },
});
