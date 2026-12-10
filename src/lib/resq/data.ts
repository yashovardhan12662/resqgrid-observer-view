import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { runToolFn } from "./resq.functions";

function rows<T>(res: { data: T[] | null; error: { message: string } | null }): T[] {
  if (res.error) throw new Error(res.error.message);
  return res.data ?? [];
}

async function fetchSnapshot() {
  const [disasters, areas, camps, hospitals, closures, suppliers, warehouses, products, inventory, requests, vehicles, orders, approvals, routes, deliveries, incidents, settings, notifications, runs, executions, messages, roles, profiles] = await Promise.all([
    supabase.from("disasters").select("*").order("created_at", { ascending: false }).then(rows),
    supabase.from("affected_areas").select("*").order("population", { ascending: false }).then(rows),
    supabase.from("relief_camps").select("*").order("priority", { ascending: false }).then(rows),
    supabase.from("hospitals").select("*").then(rows),
    supabase.from("road_closures").select("*").order("reported_at", { ascending: false }).then(rows),
    supabase.from("suppliers").select("*").order("name").then(rows),
    supabase.from("warehouses").select("*").order("name").then(rows),
    supabase.from("products").select("*").order("name").then(rows),
    supabase.from("inventory").select("*").then(rows),
    supabase.from("resource_requests").select("*").order("created_at", { ascending: false }).then(rows),
    supabase.from("vehicles").select("*").order("name").then(rows),
    supabase.from("relief_orders").select("*, order_items(*)").order("created_at", { ascending: false }).limit(200).then(rows),
    supabase.from("approvals").select("*").order("requested_at", { ascending: false }).limit(200).then(rows),
    supabase.from("routes").select("*").in("status", ["active", "planned"]).then(rows),
    supabase.from("deliveries").select("*").order("started_at", { ascending: false }).limit(200).then(rows),
    supabase.from("delivery_incidents").select("*").order("created_at", { ascending: false }).limit(100).then(rows),
    supabase.from("settings").select("*").limit(1).then(rows),
    supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(30).then(rows),
    supabase.from("workflow_runs").select("*").order("created_at", { ascending: false }).limit(12).then(rows),
    supabase.from("agent_executions").select("*").order("started_at", { ascending: false }).limit(120).then(rows),
    supabase.from("agent_messages").select("*").order("created_at", { ascending: false }).limit(120).then(rows),
    supabase.from("user_roles").select("*").then(rows),
    supabase.from("profiles").select("*").order("created_at").then(rows),
  ]);
  return { disasters, areas, camps, hospitals, closures, suppliers, warehouses, products, inventory, requests, vehicles, orders, approvals, routes, deliveries, incidents, settings: settings[0] ?? null, notifications, runs, executions, messages, roles, profiles };
}

export type Snapshot = Awaited<ReturnType<typeof fetchSnapshot>>;

export const snapshotQuery = queryOptions({ queryKey: ["snapshot"], queryFn: fetchSnapshot, staleTime: 5_000 });

export function useSnapshot(): Snapshot {
  return useSuspenseQuery(snapshotQuery).data;
}

export const toolLogsQuery = queryOptions({
  queryKey: ["logs", "tools"],
  queryFn: async () => rows(await supabase.from("mcp_tool_logs").select("*").order("created_at", { ascending: false }).limit(150)),
});

export const auditLogsQuery = queryOptions({
  queryKey: ["logs", "audit"],
  queryFn: async () => rows(await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(150)),
});

const LIVE_TABLES = ["disasters", "road_closures", "inventory", "vehicles", "relief_orders", "approvals", "deliveries", "delivery_incidents", "workflow_runs", "agent_executions", "mcp_tool_logs", "notifications", "resource_requests"];

/** Keeps the dashboard current: any change to a live table refreshes the cached data once. */
export function useLiveSync() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Changes arrive in bursts (one agent step writes many rows), so they are collected and applied once.
    const stale = new Set<"operations" | "tools">();
    const refresh = (kind: "operations" | "tools") => {
      stale.add(kind);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (stale.has("operations")) {
          // Operational changes are audited, so the audit list is refreshed with them.
          void queryClient.invalidateQueries({ queryKey: ["snapshot"] });
          void queryClient.invalidateQueries({ queryKey: ["logs", "audit"] });
        }
        if (stale.has("tools")) void queryClient.invalidateQueries({ queryKey: ["logs", "tools"] });
        stale.clear();
      }, 400);
    };
    let channel = supabase.channel(`resq-live-${Math.random().toString(36).slice(2)}`);
    for (const table of LIVE_TABLES) {
      // Tool-log rows only feed the tool history; reloading every operational table for them would be wasted work.
      const key = table === "mcp_tool_logs" ? "tools" : "operations";
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, () => refresh(key));
    }
    channel.subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);
}

/** Current time, refreshed on an interval, for positions and progress that depend on the clock. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export type ToolResult = Record<string, unknown>;

/** Runs a platform tool as the signed-in user and refreshes the data it may have changed. */
export function useTool() {
  const run = useServerFn(runToolFn);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const call = useCallback(
    async (name: string, input: Record<string, unknown>, options: { success?: string; quiet?: boolean } = {}): Promise<ToolResult | null> => {
      setBusy(name);
      try {
        const outcome = await run({ data: { name, input } });
        if (!outcome.ok) {
          toast.error(friendlyError(outcome.error));
          return null;
        }
        if (options.success) toast.success(options.success);
        return outcome.result;
      } catch (error) {
        console.error(error);
        if (!options.quiet) toast.error("The request failed. Please try again.");
        return null;
      } finally {
        setBusy(null);
        void queryClient.invalidateQueries({ queryKey: ["snapshot"] });
        void queryClient.invalidateQueries({ queryKey: ["logs"] });
      }
    },
    [run, queryClient],
  );
  return { call, busy };
}

export function friendlyError(message: string): string {
  if (/row-level security|permission denied|Not authorised/i.test(message)) return "Your role does not allow this action.";
  return message;
}

export function rolesOf(snapshot: Snapshot, userId: string) {
  const rows = snapshot.roles.filter((r) => r.user_id === userId);
  const mine = rows.map((r) => r.role);
  const isManager = mine.includes("emergency_manager");
  const recipientCampId = rows.find((r) => r.role === "field_recipient")?.camp_id ?? null;
  /** Mirrors the database rule: a manager confirms any delivery, a field recipient only for their assigned camp. */
  const canConfirmFor = (campId: string | undefined) => isManager || (recipientCampId !== null && recipientCampId === campId);
  return { roles: mine, isManager, canOperate: isManager || mine.includes("logistics_coordinator"), recipientCampId, canConfirmFor };
}

export const ROLE_LABEL: Record<string, string> = {
  emergency_manager: "Emergency manager",
  logistics_coordinator: "Logistics coordinator",
  field_recipient: "Field recipient",
  observer: "Observer",
};

export function fmt(n: number | null | undefined, digits = 0): string {
  return n === null || n === undefined ? "–" : n.toLocaleString("en-IN", { maximumFractionDigits: digits });
}

export function timeAgo(iso: string | null | undefined, now: number): string {
  if (!iso || now === 0) return "";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
