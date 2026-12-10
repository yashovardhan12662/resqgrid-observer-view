import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { advanceRun } from "@/lib/resq/agents/workflow.server";
import { explainResults } from "@/lib/resq/agents/llm.server";
import { invokeTool } from "@/lib/resq/tools/registry";

vi.mock("@/lib/resq/tools/registry", () => ({ invokeTool: vi.fn() }));
vi.mock("@/lib/resq/agents/llm.server", () => ({ explainResults: vi.fn() }));

interface Recorded {
  table: string;
  method: string;
  body: string;
}

/** A stand-in backend: answers reads from `tables` and records every write. */
function fakeBackend(tables: Record<string, unknown[]>) {
  const requests: Recorded[] = [];
  const db = createClient<Database>("https://example.test", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      const table = url.pathname.split("/").pop() ?? "";
      const method = init?.method ?? "GET";
      requests.push({ table, method, body: typeof init?.body === "string" ? init.body : "" });
      const rows = method === "GET" ? (tables[table] ?? []) : [];
      return new Response(JSON.stringify(rows), { status: 200, headers: { "Content-Type": "application/json" } });
    } },
  });
  const writes = (table: string) => requests.filter((r) => r.table === table && r.method !== "GET");
  return { db, requests, writes };
}

const disaster = { id: "d1", name: "Test flood", lat: 17.4, lng: 78.5, is_simulated: true };
const run = (over: Record<string, unknown> = {}) => ({ id: "run-1", status: "running", current_step: 0, state: { mode: "monitor" }, disasters: disaster, ...over });
const secondsAgo = (s: number) => new Date(Date.now() - s * 1000).toISOString();

beforeEach(() => {
  vi.mocked(invokeTool).mockReset();
  vi.mocked(explainResults).mockReset();
});

describe("workflow step lifecycle", () => {
  it("does nothing more once a run is completed or cancelled", async () => {
    for (const status of ["completed", "cancelled"]) {
      const backend = fakeBackend({ workflow_runs: [run({ status, current_step: 8 })] });
      await expect(advanceRun(backend.db, "manager", "run-1")).resolves.toEqual({ status, step: 8, done: true });
      expect(backend.requests).toHaveLength(1);
      expect(invokeTool).not.toHaveBeenCalled();
    }
  });

  it("reports a run that does not exist", async () => {
    const backend = fakeBackend({});
    await expect(advanceRun(backend.db, "manager", "missing")).rejects.toThrow("Workflow run not found");
  });

  it("stops when the emergency behind the run has been removed", async () => {
    const backend = fakeBackend({ workflow_runs: [run({ disasters: null })] });
    await expect(advanceRun(backend.db, "manager", "run-1")).rejects.toThrow("The disaster for this run no longer exists.");
    expect(backend.writes("agent_executions")).toEqual([]);
  });

  it("marks the run completed when no steps remain", async () => {
    const backend = fakeBackend({ workflow_runs: [run({ current_step: 1 })] });
    await expect(advanceRun(backend.db, "manager", "run-1")).resolves.toEqual({ status: "completed", step: 1, done: true });
    expect(backend.writes("workflow_runs")[0]?.body).toContain('"status":"completed"');
    expect(invokeTool).not.toHaveBeenCalled();
  });

  it("refuses to run a step that started less than two minutes ago", async () => {
    const backend = fakeBackend({ workflow_runs: [run()], agent_executions: [{ status: "running", attempts: 1, started_at: secondsAgo(10) }] });
    await expect(advanceRun(backend.db, "manager", "run-1")).rejects.toThrow("This step is already running. Wait for it to finish.");
    expect(backend.writes("agent_executions")).toEqual([]);
    expect(invokeTool).not.toHaveBeenCalled();
  });

  it("retries a step left running for over two minutes and counts the attempt", async () => {
    vi.mocked(invokeTool).mockResolvedValue({ ok: true, result: {}, durationMs: 1 });
    vi.mocked(explainResults).mockResolvedValue(null);
    const backend = fakeBackend({ workflow_runs: [run()], agent_executions: [{ status: "running", attempts: 2, started_at: secondsAgo(200) }] });
    const result = await advanceRun(backend.db, "manager", "run-1");
    expect(result.status).toBe("completed");
    const started = backend.writes("agent_executions")[0]?.body ?? "";
    expect(started).toContain('"attempts":3');
    expect(started).toContain('"status":"running"');
  });

  it("records a crashed step as failed so it can be retried", async () => {
    vi.mocked(invokeTool).mockRejectedValue(new Error("connection reset"));
    const backend = fakeBackend({ workflow_runs: [run()] });
    await expect(advanceRun(backend.db, "manager", "run-1")).resolves.toEqual({ status: "failed", step: 0, done: false, error: "connection reset" });
    expect(backend.writes("agent_executions").at(-1)?.body).toContain('"status":"failed"');
    expect(backend.writes("workflow_runs").at(-1)?.body).toContain('"error":"connection reset"');
    expect(explainResults).not.toHaveBeenCalled();
  });

  it("keeps going when a tool is refused, notes the problem, and uses the rule-based summary without the model", async () => {
    vi.mocked(invokeTool).mockResolvedValue({ ok: false, error: "vehicles offline", durationMs: 1 });
    vi.mocked(explainResults).mockResolvedValue(null);
    const backend = fakeBackend({ workflow_runs: [run()] });
    const result = await advanceRun(backend.db, "manager", "run-1");
    expect(result.status).toBe("completed");
    expect(vi.mocked(invokeTool).mock.calls[0]?.[0]).toMatchObject({ userId: "manager", source: "agent", agentKey: "monitoring", runId: "run-1" });
    const finished = backend.writes("agent_executions").at(-1)?.body ?? "";
    expect(finished).toContain('"llm_used":false');
    expect(finished).toContain("get_vehicle_locations: vehicles offline");
    expect(backend.writes("agent_messages")[0]?.body).toContain('"to_agent":"emergency_manager"');
  });

  it("uses the model's explanation when one is available", async () => {
    vi.mocked(invokeTool).mockResolvedValue({ ok: true, result: {}, durationMs: 1 });
    vi.mocked(explainResults).mockResolvedValue("All deliveries are on track.");
    const backend = fakeBackend({ workflow_runs: [run()] });
    await advanceRun(backend.db, "manager", "run-1");
    const finished = backend.writes("agent_executions").at(-1)?.body ?? "";
    expect(finished).toContain('"summary":"All deliveries are on track."');
    expect(finished).toContain('"llm_used":true');
  });
});
