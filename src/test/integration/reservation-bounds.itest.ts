import { mkdirSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db, ToolCtx } from "@/lib/resq/tools/types";
import { SEED, clientFor, config, ctxFor, ok, refused, text, userIdOf } from "./harness";

const suite = config.managerToken && config.memberToken && config.memberId ? describe : describe.skip;
const input = (id: string, quantity: number) => ({ warehouse_id: SEED.warehouses[1], resource_id: SEED.water, quantity, relief_order_id: id });

suite("reservation quantities and sources against the live backend", () => {
  let managerDb: Db;
  let coordinatorDb: Db;
  let manager: ToolCtx;
  let coordinator: ToolCtx;
  let grantedCoordinator = false;
  const orders: string[] = [];

  beforeAll(async () => {
    managerDb = clientFor(config.managerToken);
    coordinatorDb = clientFor(config.memberToken);
    manager = ctxFor(managerDb, await userIdOf(managerDb, config.managerToken));
    coordinator = ctxFor(coordinatorDb, config.memberId);
    const roles = await coordinatorDb.from("user_roles").select("role").eq("user_id", config.memberId);
    expect(roles.error).toBeNull();
    if (!roles.data?.some((row) => row.role === "logistics_coordinator")) {
      expect(roles.data ?? []).toHaveLength(0);
      const granted = await managerDb.rpc("set_user_role", { p_user_id: config.memberId, p_role: "logistics_coordinator" });
      expect(granted.error).toBeNull();
      grantedCoordinator = true;
    }
  });

  afterAll(async () => {
    // The runner removes only these orders and reverses only their reservations.
    mkdirSync("/tmp/reservation-check", { recursive: true });
    writeFileSync("/tmp/reservation-check/orders.json", JSON.stringify(orders));
    if (grantedCoordinator) {
      const revoked = await managerDb.rpc("revoke_user_access", { p_user_id: config.memberId });
      expect(revoked.error).toBeNull();
    }
  });

  async function create(approved = false) {
    const order = await ok(manager, "create_relief_order", {
      warehouse_id: SEED.warehouses[1], destination_camp_id: SEED.camps[2],
      items: [{ product_id: SEED.water, quantity: 2 }], delivery_priority: "low",
    });
    const id = text(order["order_id"]);
    expect(id).not.toBe("");
    orders.push(id);
    let approvalId = "";
    if (approved) {
      const approval = await ok(manager, "request_order_approval", { order_id: id, justification: "Reservation bounds regression test" });
      approvalId = text(approval["approval_id"]);
      const decided = await managerDb.rpc("decide_approval", { p_approval_id: approvalId, p_approve: true });
      expect(decided.error).toBeNull();
    }
    return { id, approvalId };
  }

  async function inventoryId(warehouse: string, product: string) {
    const stock = await coordinatorDb.from("inventory").select("id").eq("warehouse_id", warehouse).eq("product_id", product).single();
    expect(stock.error).toBeNull();
    if (!stock.data) throw new Error("Test stock record is missing");
    return stock.data.id;
  }

  async function reserved(id: string) {
    const stock = await coordinatorDb.from("inventory").select("reserved_quantity").eq("id", id).single();
    expect(stock.error).toBeNull();
    if (!stock.data) throw new Error("Test stock record is missing");
    return stock.data.reserved_quantity;
  }

  it("rejects a product not listed in the order through a direct call", async () => {
    const { id } = await create(true);
    const stockId = await inventoryId(SEED.warehouses[1], SEED.food);
    const before = await reserved(stockId);
    const rejected = await coordinatorDb.rpc("reserve_inventory", { p_inventory_id: stockId, p_quantity: 1, p_order_id: id });
    expect(rejected.error?.message).toMatch(/not listed/);
    expect(await reserved(stockId)).toBe(before);
  });

  it("rejects stock from a different warehouse", async () => {
    const { id } = await create(true);
    expect(await refused(coordinator, "reserve_inventory", { ...input(id, 1), warehouse_id: SEED.warehouses[0] })).toMatch(/source does not match/);
  });

  it("rejects supplier stock for a warehouse order", async () => {
    const { id } = await create(true);
    expect(await refused(coordinator, "reserve_inventory", { supplier_id: SEED.suppliers[2], resource_id: SEED.water, quantity: 1, relief_order_id: id })).toMatch(/source does not match/);
  });

  it("caps an approved order at its listed quantity", async () => {
    const { id } = await create(true);
    expect(await refused(coordinator, "reserve_inventory", input(id, 3))).toMatch(/exceeds ordered quantity/);
    const result = await ok(coordinator, "reserve_inventory", input(id, 2));
    expect(result["reserved_quantity"]).toBe(2);
    expect(await refused(coordinator, "reserve_inventory", input(id, 1))).toMatch(/exceeds ordered quantity/);
  });

  it("counts split reservations across console, agent and connected-tool callers", async () => {
    const { id } = await create(true);
    await ok(coordinator, "reserve_inventory", input(id, 1));
    await ok({ ...coordinator, source: "agent" }, "reserve_inventory", input(id, 1));
    expect(await refused({ ...coordinator, source: "mcp" }, "reserve_inventory", input(id, 1))).toMatch(/exceeds ordered quantity/);
  });

  it("serializes concurrent reservations so only one fits", async () => {
    const { id } = await create(true);
    const stockId = await inventoryId(SEED.warehouses[1], SEED.water);
    const before = await reserved(stockId);
    const reserve = () => coordinatorDb.rpc("reserve_inventory", { p_inventory_id: stockId, p_quantity: 2, p_order_id: id });
    const responses = await Promise.all([reserve(), reserve()]);
    expect(responses.filter((r) => r.error === null)).toHaveLength(1);
    expect(responses.filter((r) => r.error?.message.includes("exceeds ordered quantity"))).toHaveLength(1);
    expect(await reserved(stockId)).toBe(before + 2);
  });

  it("refuses extra reservations after approved execution and keeps execution repeatable", async () => {
    const { id, approvalId } = await create(true);
    const stockId = await inventoryId(SEED.warehouses[1], SEED.water);
    const before = await reserved(stockId);
    await ok(coordinator, "execute_approved_order", { order_id: id, approval_id: approvalId });
    await ok(coordinator, "execute_approved_order", { order_id: id, approval_id: approvalId });
    expect(await reserved(stockId)).toBe(before + 2);
    expect(await refused(coordinator, "reserve_inventory", input(id, 1))).toMatch(/exceeds ordered quantity/);
  });

  it("bounds unapproved reservations without changing the approval threshold", async () => {
    const { id } = await create();
    expect(await refused(coordinator, "reserve_inventory", input(id, 3))).toMatch(/exceeds ordered quantity/);
  });
});