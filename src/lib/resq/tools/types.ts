import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export type Db = SupabaseClient<Database>;

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/** A failure the caller should see, such as a refused operation or a missing record. */
export class ToolFailure extends Error {}

export interface ToolCtx {
  db: Db;
  userId: string;
  source: "agent" | "mcp" | "console";
  agentKey?: string;
  runId?: string;
}

export type ToolCategory =
  | "Disaster intelligence"
  | "Weather monitoring"
  | "Demand forecasting"
  | "Supplier discovery"
  | "Inventory"
  | "Resource optimization"
  | "Route planning"
  | "Fleet tracking"
  | "Order management"
  | "Delivery monitoring"
  | "Resources and prompts";

export interface ResqTool {
  name: string;
  title: string;
  category: ToolCategory;
  description: string;
  shape: z.ZodRawShape;
  readOnly: boolean;
  /** Changes money, stock or dispatch state. */
  sensitive: boolean;
  run: (ctx: ToolCtx, rawInput: unknown) => Promise<JsonObject>;
}

export function tool<S extends z.ZodRawShape>(def: {
  name: string;
  title: string;
  category: ToolCategory;
  description: string;
  input: S;
  readOnly: boolean;
  sensitive?: boolean;
  handler: (ctx: ToolCtx, input: z.infer<z.ZodObject<S>>) => Promise<unknown>;
}): ResqTool {
  const schema = z.strictObject(def.input);
  return {
    name: def.name,
    title: def.title,
    category: def.category,
    description: def.description,
    shape: def.input,
    readOnly: def.readOnly,
    sensitive: def.sensitive ?? false,
    run: async (ctx, rawInput) => {
      const parsed = schema.safeParse(rawInput ?? {});
      if (!parsed.success) {
        throw new ToolFailure(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`);
      }
      return toJsonObject(await def.handler(ctx, parsed.data));
    },
  };
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Converts any value into plain JSON: dates become ISO strings, undefined and functions are dropped. */
export function toJson(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") {
    const out: JsonObject = {};
    for (const [key, v] of Object.entries(value)) {
      // Caller-supplied keys must never reach an object's prototype chain.
      if (UNSAFE_KEYS.has(key)) continue;
      if (v !== undefined && typeof v !== "function") out[key] = toJson(v);
    }
    return out;
  }
  return null;
}

export function toJsonObject(value: unknown): JsonObject {
  const json = toJson(value);
  if (json !== null && typeof json === "object" && !Array.isArray(json)) return json;
  return { result: json };
}

/** Unwraps a database response, turning a database refusal into a visible tool failure. */
export function unwrap<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new ToolFailure(res.error.message);
  if (res.data === null || res.data === undefined) throw new ToolFailure("No data returned");
  return res.data;
}

// Any 8-4-4-4-12 hex id: the seeded scenario ids are not RFC-versioned UUIDs.
export const zId = z.guid();
export const zPoint = z.object({
  lat: z.number().min(-90).max(90).describe("Latitude in degrees."),
  lng: z.number().min(-180).max(180).describe("Longitude in degrees."),
});

export const SIMULATION_NOTICE = "Scenario data in this platform is simulated for demonstration unless a record says otherwise. Do not treat simulated suppliers, roads, GPS positions or emergencies as verified.";

/** Unwraps a single-row lookup and names the missing record when there is none. */
export function found<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error) throw new ToolFailure(res.error.message);
  if (res.data === null || res.data === undefined) throw new ToolFailure(`${what} not found`);
  return res.data;
}
