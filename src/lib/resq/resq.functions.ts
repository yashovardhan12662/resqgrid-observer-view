import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { advanceRun, startRun } from "./agents/workflow.server";
import { describeTools, invokeTool } from "./tools/registry";
import { ToolFailure } from "./tools/types";

export const listToolsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => describeTools());

/** Runs one platform tool as the signed-in user. The database decides what that user may do. */
export const runToolFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ name: z.string().min(1).max(80), input: z.record(z.string(), z.unknown()) }).parse(d))
  .handler(async ({ data, context }) => invokeTool({ db: context.supabase, userId: context.userId, source: "console" }, data.name, data.input));

export const startWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ disasterId: z.string().uuid(), mode: z.enum(["full", "monitor"]) }).parse(d))
  .handler(async ({ data, context }) => {
    try {
      return { ok: true as const, runId: await startRun(context.supabase, context.userId, data.disasterId, data.mode) };
    } catch (error) {
      return { ok: false as const, error: friendly(error) };
    }
  });

export const advanceWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ runId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    try {
      return { ok: true as const, ...(await advanceRun(context.supabase, context.userId, data.runId)) };
    } catch (error) {
      return { ok: false as const, error: friendly(error) };
    }
  });

function friendly(error: unknown): string {
  if (error instanceof ToolFailure) {
    return /row-level security/i.test(error.message) ? "Your role does not allow this. A coordinator or emergency manager is required." : error.message;
  }
  console.error("[workflow]", error);
  return "The workflow step failed unexpectedly.";
}
