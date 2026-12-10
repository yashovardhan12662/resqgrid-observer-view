import { createClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { oauthReturnPath } from "@/lib/oauth-return-path";
import { accessOf, formatNumber, friendlyError, timeAgo } from "@/lib/resq/access";
import { AGENTS, FULL_WORKFLOW, agentName, workflowSteps } from "@/lib/resq/agents/definitions";
import { TOOLS, describeTools, getTool, invokeTool } from "@/lib/resq/tools/registry";
import { ToolFailure, toJson, toJsonObject, unwrap } from "@/lib/resq/tools/types";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("what each role may do", () => {
  const rows = [
    { user_id: "manager", role: "emergency_manager", camp_id: null },
    { user_id: "coordinator", role: "logistics_coordinator", camp_id: null },
    { user_id: "recipient", role: "field_recipient", camp_id: "camp-1" },
    { user_id: "unassigned", role: "field_recipient", camp_id: null },
    { user_id: "observer", role: "observer", camp_id: null },
  ];

  it("lets an emergency manager operate and confirm deliveries for any camp", () => {
    const a = accessOf(rows, "manager");
    expect(a).toMatchObject({ isManager: true, canOperate: true });
    expect(a.canConfirmFor("camp-2")).toBe(true);
  });

  it("lets a logistics coordinator operate but not confirm deliveries", () => {
    const a = accessOf(rows, "coordinator");
    expect(a).toMatchObject({ isManager: false, canOperate: true });
    expect(a.canConfirmFor("camp-1")).toBe(false);
  });

  it("lets a field recipient confirm only for their assigned camp", () => {
    const a = accessOf(rows, "recipient");
    expect(a.canOperate).toBe(false);
    expect(a.canConfirmFor("camp-1")).toBe(true);
    expect(a.canConfirmFor("camp-2")).toBe(false);
    expect(a.canConfirmFor(undefined)).toBe(false);
  });

  it("lets a field recipient with no camp confirm nothing", () => {
    expect(accessOf(rows, "unassigned").canConfirmFor(undefined)).toBe(false);
    expect(accessOf(rows, "unassigned").canConfirmFor("camp-1")).toBe(false);
  });

  it("gives an observer and an account with no role nothing beyond reading", () => {
    for (const id of ["observer", "stranger"]) {
      const a = accessOf(rows, id);
      expect(a).toMatchObject({ isManager: false, canOperate: false, recipientCampId: null });
      expect(a.canConfirmFor("camp-1")).toBe(false);
    }
    expect(accessOf(rows, "stranger").roles).toEqual([]);
  });
});

describe("messages and formatting", () => {
  it("explains a database refusal in plain words and passes other errors through", () => {
    expect(friendlyError('new row violates row-level security policy for table "orders"')).toBe("Your role does not allow this action.");
    expect(friendlyError("permission denied for table settings")).toBe("Your role does not allow this action.");
    expect(friendlyError("Not enough stock")).toBe("Not enough stock");
  });

  it("shows a dash for a missing number and Indian digit grouping otherwise", () => {
    expect(formatNumber(null)).toBe("–");
    expect(formatNumber(undefined)).toBe("–");
    expect(formatNumber(1234567)).toBe("12,34,567");
    expect(formatNumber(1.256, 1)).toBe("1.3");
  });

  it("describes elapsed time in the largest sensible unit", () => {
    const now = new Date("2026-01-02T00:00:00Z").getTime();
    const ago = (seconds: number) => timeAgo(new Date(now - seconds * 1000).toISOString(), now);
    expect([ago(30), ago(90), ago(7200), ago(3 * 86400)]).toEqual(["30s ago", "2m ago", "2h ago", "3d ago"]);
    expect(ago(-600)).toBe("0s ago");
    expect(timeAgo(null, now)).toBe("");
    expect(timeAgo(new Date(now).toISOString(), 0)).toBe("");
  });
});

describe("sign-in return path", () => {
  it("keeps a path inside the app, with its query and fragment", () => {
    expect(oauthReturnPath("/orders?status=pending#top")).toBe("/orders?status=pending#top");
  });

  it.each(["//evil.example", "https://evil.example", "/\\evil.example", "/a\nb", "orders", "", 5, null])("sends %j to the home page", (value) => {
    expect(oauthReturnPath(value)).toBe("/");
  });
});

describe("tool results as plain data", () => {
  it("converts dates, drops functions and undefined, and blanks non-finite numbers", () => {
    expect(toJson({ at: new Date("2026-01-01T00:00:00Z"), n: Number.NaN, big: 5n, skip: undefined, fn: () => 1, list: [1, undefined] }))
      .toEqual({ at: "2026-01-01T00:00:00.000Z", n: null, big: 5, list: [1, null] });
  });

  it("wraps a result that is not an object", () => {
    expect(toJsonObject([1, 2])).toEqual({ result: [1, 2] });
    expect(toJsonObject("done")).toEqual({ result: "done" });
    expect(toJsonObject({ ok: true })).toEqual({ ok: true });
  });

  it("turns a database refusal or an empty answer into a visible failure", () => {
    expect(() => unwrap({ data: null, error: { message: "Not authorised" } })).toThrow(new ToolFailure("Not authorised"));
    expect(() => unwrap({ data: null, error: null })).toThrow("No data returned");
    expect(unwrap({ data: [], error: null })).toEqual([]);
  });
});

describe("tool registry", () => {
  it("offers 30 uniquely named, described tools", () => {
    const described = describeTools();
    expect(described).toHaveLength(30);
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(30);
    for (const t of described) {
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.inputSchema).toMatchObject({ type: "object" });
    }
  });

  it("never offers approval decisions as a tool", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names.filter((n) => /decide|approve_|reject/.test(n))).toEqual([]);
    expect(getTool("decide_approval")).toBeUndefined();
  });

  it("never marks a tool that changes money, stock or dispatch as read-only", () => {
    expect(TOOLS.filter((t) => t.sensitive && t.readOnly).map((t) => t.name)).toEqual([]);
    expect(TOOLS.filter((t) => t.sensitive).map((t) => t.name)).toEqual(expect.arrayContaining(["reserve_inventory", "execute_approved_order", "assign_vehicle", "confirm_delivery"]));
  });
});

/** A stand-in log store that records what would be saved. */
function recordingDb(status = 201) {
  const saved: string[] = [];
  const db = createClient<Database>("https://example.test", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (_url, init) => {
      saved.push(typeof init?.body === "string" ? init.body : "");
      return new Response(status === 201 ? null : JSON.stringify({ message: "log store down" }), { status });
    } },
  });
  return { db, saved };
}

describe("tool calls are always recorded", () => {
  it("refuses an unknown tool and still records the attempt", async () => {
    const { db, saved } = recordingDb();
    const outcome = await invokeTool({ db, userId: "actor", source: "mcp" }, "delete_everything", {});
    expect(outcome).toMatchObject({ ok: false, error: 'Unknown tool "delete_everything"' });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toContain('"status":"error"');
    expect(saved[0]).toContain('"source":"mcp"');
  });

  it("rejects missing and unexpected input before the tool runs", async () => {
    const { db, saved } = recordingDb();
    const missing = await invokeTool({ db, userId: "actor", source: "console" }, "get_supplier_details", {});
    expect(missing.ok).toBe(false);
    expect(!missing.ok && missing.error).toMatch(/^Invalid input: supplier_id/);
    const extra = await invokeTool({ db, userId: "actor", source: "console" }, "get_supplier_details", { supplier_id: "00000000-0000-0000-0000-000000000001", approve: true });
    expect(!extra.ok && extra.error).toMatch(/^Invalid input/);
    expect(saved).toHaveLength(2);
  });

  it("returns the tool's result even when the record cannot be saved", async () => {
    const { db } = recordingDb(500);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = getTool("get_disaster_status");
    if (!target) throw new Error("get_disaster_status is not registered");
    vi.spyOn(target, "run").mockResolvedValue({ disasters: [] });
    const outcome = await invokeTool({ db, userId: "actor", source: "agent" }, "get_disaster_status", {});
    expect(outcome).toMatchObject({ ok: true, result: { disasters: [] } });
    expect(quiet).toHaveBeenCalledWith("[tool log]", "log store down");
  });

  it("reports an unexpected crash as a failure instead of throwing", async () => {
    const { db, saved } = recordingDb();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const target = getTool("get_disaster_status");
    if (!target) throw new Error("get_disaster_status is not registered");
    vi.spyOn(target, "run").mockRejectedValue(new Error("connection reset"));
    const outcome = await invokeTool({ db, userId: "actor", source: "agent", agentKey: "monitoring", runId: "run-1" }, "get_disaster_status", {});
    expect(outcome).toMatchObject({ ok: false, error: "connection reset" });
    expect(saved[0]).toContain('"agent_key":"monitoring"');
    expect(saved[0]).toContain('"output":null');
  });
});

describe("agent workflow definition", () => {
  it("uses only defined agents", () => {
    const keys = new Set(AGENTS.map((a) => a.key));
    expect(AGENTS).toHaveLength(7);
    expect(FULL_WORKFLOW.filter((s) => !keys.has(s.agent))).toEqual([]);
  });

  it("pauses for the emergency manager exactly once, before dispatch and after the approval request", () => {
    const gated = FULL_WORKFLOW.filter((s) => s.needsApproval);
    expect(gated.map((s) => s.label)).toEqual(["Dispatch approved orders"]);
    const dispatchAt = FULL_WORKFLOW.findIndex((s) => s.needsApproval);
    expect(FULL_WORKFLOW[dispatchAt - 1]?.label).toBe("Prepare orders and request approval");
  });

  it("runs only the monitoring step in monitor mode", () => {
    expect(workflowSteps("monitor").map((s) => s.agent)).toEqual(["monitoring"]);
    expect(workflowSteps("full")).toBe(FULL_WORKFLOW);
    expect(workflowSteps("anything else")).toBe(FULL_WORKFLOW);
  });

  it("falls back to the key for an unknown agent", () => {
    expect(agentName("unknown_agent")).toBe("unknown_agent");
    expect(agentName("monitoring")).not.toBe("monitoring");
  });
});
