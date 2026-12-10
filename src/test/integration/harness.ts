import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { invokeTool } from "@/lib/resq/tools/registry";
import type { Db, JsonObject, ToolCtx } from "@/lib/resq/tools/types";

const env = (name: string) => process.env[name]?.trim() ?? "";

export const config = {
  url: env("SUPABASE_URL") || env("VITE_SUPABASE_URL"),
  key: env("SUPABASE_PUBLISHABLE_KEY") || env("VITE_SUPABASE_PUBLISHABLE_KEY"),
  managerToken: env("RESQ_MANAGER_TOKEN"),
  memberToken: env("RESQ_MEMBER_TOKEN"),
  memberId: env("RESQ_MEMBER_ID"),
};

export const ready = Boolean(config.url && config.key && config.managerToken && config.memberToken && config.memberId);

/** A database client that acts as the account behind the access token, so row-level rules apply. */
export function clientFor(token: string): Db {
  const db = createClient<Database>(config.url, config.key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  void db.realtime.setAuth(token);
  return db;
}

/** A client with no signed-in account. */
export function signedOutClient(): Db {
  return createClient<Database>(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function userIdOf(db: Db, token: string): Promise<string> {
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error(`Test account token is not valid: ${error?.message ?? "no user"}`);
  return data.user.id;
}

export function ctxFor(db: Db, userId: string): ToolCtx {
  return { db, userId, source: "console" };
}

/** Runs a tool and returns its result; fails the test when the tool refuses. */
export async function ok(ctx: ToolCtx, name: string, input: unknown): Promise<JsonObject> {
  const outcome = await invokeTool(ctx, name, input);
  if (!outcome.ok) throw new Error(`${name} was expected to succeed but failed: ${outcome.error}`);
  return outcome.result;
}

/** Runs a tool that must be refused and returns the refusal message. */
export async function refused(ctx: ToolCtx, name: string, input: unknown): Promise<string> {
  const outcome = await invokeTool(ctx, name, input);
  if (outcome.ok) throw new Error(`${name} was expected to be refused but succeeded: ${JSON.stringify(outcome.result).slice(0, 300)}`);
  return outcome.error;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Reads one field of a nested result object. */
export function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" && !Array.isArray(value) && key in value ? Object.entries(value).find(([k]) => k === key)?.[1] : undefined;
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs: number, everyMs = 3000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, everyMs));
    value = await read();
  }
  return value;
}

export const SEED = {
  disaster: "d0000000-0000-0000-0000-000000000001",
  camps: ["c0000000-0000-0000-0000-000000000001", "c0000000-0000-0000-0000-000000000002", "c0000000-0000-0000-0000-000000000003"],
  area: "a0000000-0000-0000-0000-000000000001",
  suppliers: ["50000000-0000-0000-0000-000000000001", "50000000-0000-0000-0000-000000000002", "50000000-0000-0000-0000-000000000003", "50000000-0000-0000-0000-000000000004", "50000000-0000-0000-0000-000000000005"],
  warehouses: ["e0000000-0000-0000-0000-000000000001", "e0000000-0000-0000-0000-000000000002", "e0000000-0000-0000-0000-000000000003"],
  water: "f0000000-0000-0000-0000-000000000001",
  food: "f0000000-0000-0000-0000-000000000002",
  vanA: "70000000-0000-0000-0000-000000000009",
  vanB: "70000000-0000-0000-0000-000000000007",
  blockedVehicle: "70000000-0000-0000-0000-000000000002",
  maintenanceVehicle: "70000000-0000-0000-0000-000000000010",
  pendingOrder: "90000000-0000-0000-0000-000000000004",
  pendingApproval: "91000000-0000-0000-0000-000000000004",
  movingDelivery: "93000000-0000-0000-0000-000000000001",
  blockedDelivery: "93000000-0000-0000-0000-000000000002",
  hyderabad: { lat: 17.385, lng: 78.4867 },
} as const;
