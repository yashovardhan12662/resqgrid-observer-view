import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, NativeSelect, PageHeader, Panel } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError, ROLE_LABEL } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => pageHead("System Settings", "Planning rules, people and roles, and connecting an assistant to the MCP server."),
  component: SettingsPage,
});

const ROLES = ["emergency_manager", "logistics_coordinator", "field_recipient", "observer"] as const;
type Role = (typeof ROLES)[number];
const isRole = (v: string): v is Role => ROLES.some((r) => r === v);
const REMOVE = "remove_access";

function SettingsPage() {
  const { snapshot: s, isManager, user } = useOps();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    limit: String(s.settings?.auto_reserve_cost_limit ?? 5000),
    speed: String(s.settings?.sim_speed_factor ?? 30),
    share: String(Math.round((s.settings?.min_essential_share ?? 0.5) * 100)),
    days: String(s.settings?.planning_horizon_days ?? 1),
  });
  const [endpoint, setEndpoint] = useState("/mcp");
  useEffect(() => setEndpoint(`${window.location.origin}/mcp`), []);

  async function save() {
    const { error } = await supabase.from("settings").update({
      auto_reserve_cost_limit: Math.max(0, Number(form.limit) || 0),
      sim_speed_factor: Math.min(600, Math.max(1, Math.round(Number(form.speed) || 30))),
      min_essential_share: Math.min(1, Math.max(0, (Number(form.share) || 0) / 100)),
      planning_horizon_days: Math.min(30, Math.max(1, Math.round(Number(form.days) || 1))),
      updated_at: new Date().toISOString(),
    }).eq("id", true);
    if (error) return void toast.error(friendlyError(error.message));
    await supabase.from("audit_logs").insert({ actor_id: user.id, action: "settings.updated", entity_type: "settings", details: form });
    toast.success("Settings saved.");
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
  }

  async function resetScenario() {
    const { error } = await supabase.rpc("reset_simulation");
    if (error) return void toast.error(friendlyError(error.message));
    toast.success("Simulated scenario reset.");
    await queryClient.invalidateQueries();
  }

  async function setRole(userId: string, role: string) {
    if (role !== REMOVE && !isRole(role)) return;
    const { error } = role === REMOVE
      ? await supabase.rpc("revoke_user_access", { p_user_id: userId })
      : await supabase.rpc("set_user_role", { p_user_id: userId, p_role: role });
    if (error) return void toast.error(friendlyError(error.message));
    toast.success(role === REMOVE ? "Access removed." : "Role updated.");
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
  }

  async function setCamp(userId: string, campId: string) {
    if (!campId) return;
    const { error } = await supabase.rpc("set_recipient_camp", { p_user_id: userId, p_camp_id: campId });
    if (error) return void toast.error(friendlyError(error.message));
    toast.success("Camp assigned.");
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
  }

  return (
    <div>
      <PageHeader title="System Settings" description="Planning rules, who can do what, and how assistants connect." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Planning and approval rules" description={isManager ? "Changes apply to the next agent run." : "Only an emergency manager can change these."}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Auto-reserve limit (₹)" hint="Stock reservations above this value need an approved order."><Input disabled={!isManager} inputMode="numeric" value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value })} /></Field>
            <Field label="Minimum essential share (%)" hint="Each camp's guaranteed share of a scarce resource."><Input disabled={!isManager} inputMode="numeric" value={form.share} onChange={(e) => setForm({ ...form, share: e.target.value })} /></Field>
            <Field label="Planning horizon (days)" hint="Days of supply each agent run plans for."><Input disabled={!isManager} inputMode="numeric" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></Field>
            <Field label="Simulation speed (×)" hint="How much faster than real time simulated vehicles move."><Input disabled={!isManager} inputMode="numeric" value={form.speed} onChange={(e) => setForm({ ...form, speed: e.target.value })} /></Field>
          </div>
          {isManager ? (
            <div className="mt-4 flex flex-wrap gap-3">
              <Button onClick={save}>Save settings</Button>
              <Button variant="outline" onClick={resetScenario}>Reset simulated scenario</Button>
            </div>
          ) : null}
          {isManager ? <p className="mt-2 text-xs text-muted-foreground">Resetting removes orders, deliveries, agent runs and closures created while trying the app, and restores stock and vehicles. The audit trail is kept.</p> : null}
        </Panel>
        <Panel title="Connect an assistant (MCP)" description="External assistants connect to the MCP server and sign in through this app. They act as the signed-in person, with that person's role.">
          <Field label="Server address"><Input readOnly value={endpoint} className="font-mono text-xs" /></Field>
          <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
            <li>• Transport: Streamable HTTP, protected with OAuth sign-in.</li>
            <li>• The address works for outside assistants once this app is published.</li>
            <li>• Approvals cannot be granted through the server; they are decided here by an emergency manager.</li>
          </ul>
        </Panel>
      </div>
      <Panel title="People and roles" description="New accounts have no access until an emergency manager grants a role here. A manager can also remove a person's access again." className="mt-6">
        <DataTable
          rows={s.profiles}
          rowKey={(p) => p.id}
          empty="No accounts yet."
          columns={[
            { header: "Person", cell: (p) => <div><p className="font-medium">{p.display_name ?? "–"}{p.id === user.id ? " (you)" : ""}</p><p className="text-xs text-muted-foreground">{p.email}</p></div> },
            { header: "Role", cell: (p) => {
              const role = s.roles.find((r) => r.user_id === p.id)?.role ?? "";
              return isManager ? (
                <div className="w-56"><NativeSelect ariaLabel={`Role for ${p.display_name ?? p.email ?? "user"}`} value={role} onChange={(v) => setRole(p.id, v)}>{role === "" ? <option value="" disabled>No access yet</option> : null}{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}{role === "" ? null : <option value={REMOVE}>Remove access</option>}</NativeSelect></div>
              ) : role === "" ? "No access yet" : (ROLE_LABEL[role] ?? role);
            } },
            { header: "Confirms deliveries for", cell: (p) => {
              const row = s.roles.find((r) => r.user_id === p.id);
              if (row?.role === "emergency_manager") return <span className="text-xs text-muted-foreground">Any camp</span>;
              if (row?.role !== "field_recipient") return <span className="text-xs text-muted-foreground">–</span>;
              const campName = s.camps.find((c) => c.id === row.camp_id)?.name ?? "No camp assigned";
              return isManager ? (
                <div className="w-56"><NativeSelect ariaLabel={`Camp for ${p.display_name ?? p.email ?? "user"}`} value={row.camp_id ?? ""} onChange={(v) => setCamp(p.id, v)}><option value="" disabled>No camp assigned</option>{s.camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></div>
              ) : campName;
            } },
          ]}
        />
      </Panel>
    </div>
  );
}
