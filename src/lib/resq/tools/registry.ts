import { z } from "zod";
import { calculateResourceDemand, forecastFutureDemand } from "./demand-tools";
import { assessDisasterRisk, getAffectedAreas, getDisasterStatus, getWeatherAlerts, getWeatherForecast, registerDisaster } from "./disaster";
import { assignVehicle, confirmDelivery, createReliefOrder, executeApprovedOrder, getVehicleLocations, reportDeliveryIncident, requestOrderApproval, trackDelivery, updateVehicleStatus } from "./logistics";
import { findSafeRoutes, optimizeResourceAllocation, optimizeVehicleAssignment, recalculateRoute, simulateReliefScenario } from "./planning";
import { getPrompt, readResource } from "./reference";
import { checkInventory, compareSuppliers, findSuppliers, getSupplierDetails, reserveInventory, updateInventory } from "./supply";
import { ToolFailure, toJson, toJsonObject, type JsonObject, type ResqTool, type ToolCtx } from "./types";

/** Every capability agents, the MCP server and the tool explorer can call. */
export const TOOLS: readonly ResqTool[] = [
  getDisasterStatus, registerDisaster, getAffectedAreas, assessDisasterRisk,
  getWeatherAlerts, getWeatherForecast,
  calculateResourceDemand, forecastFutureDemand,
  findSuppliers, compareSuppliers, getSupplierDetails,
  checkInventory, reserveInventory, updateInventory,
  optimizeResourceAllocation, optimizeVehicleAssignment, simulateReliefScenario,
  findSafeRoutes, recalculateRoute,
  getVehicleLocations, updateVehicleStatus, assignVehicle,
  createReliefOrder, requestOrderApproval, executeApprovedOrder,
  trackDelivery, reportDeliveryIncident, confirmDelivery,
  readResource, getPrompt,
];

export function getTool(name: string): ResqTool | undefined {
  return TOOLS.find((t) => t.name === name);
}

export function describeTools() {
  return TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    category: t.category,
    description: t.description,
    readOnly: t.readOnly,
    sensitive: t.sensitive,
    inputSchema: toJson(z.toJSONSchema(z.strictObject(t.shape))),
  }));
}

export type ToolOutcome = { ok: true; result: JsonObject; durationMs: number } | { ok: false; error: string; durationMs: number };

function summarise(result: JsonObject): JsonObject {
  const text = JSON.stringify(result);
  return text.length <= 6000 ? result : { truncated: true, preview: text.slice(0, 6000) };
}

/** Runs a tool and records the call, whoever made it. Failures are returned, not thrown. */
export async function invokeTool(ctx: ToolCtx, name: string, input: unknown): Promise<ToolOutcome> {
  const started = Date.now();
  const t = getTool(name);
  let outcome: ToolOutcome;
  try {
    if (!t) throw new ToolFailure(`Unknown tool "${name}"`);
    outcome = { ok: true, result: await t.run(ctx, input), durationMs: Date.now() - started };
  } catch (error) {
    const message = error instanceof ToolFailure ? error.message : error instanceof Error ? error.message : "Tool failed";
    if (!(error instanceof ToolFailure)) console.error(`[tool ${name}]`, error);
    outcome = { ok: false, error: message, durationMs: Date.now() - started };
  }
  const { error: logError } = await ctx.db.from("mcp_tool_logs").insert({
    tool_name: name,
    source: ctx.source,
    agent_key: ctx.agentKey ?? null,
    run_id: ctx.runId ?? null,
    actor_id: ctx.userId,
    input: toJsonObject(input),
    output: outcome.ok ? summarise(outcome.result) : null,
    status: outcome.ok ? "success" : "error",
    error: outcome.ok ? null : outcome.error,
    duration_ms: outcome.durationMs,
  });
  if (logError) console.error("[tool log]", logError.message);
  return outcome;
}
