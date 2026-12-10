import { createFileRoute, Link } from "@tanstack/react-router";
import { MapPanel } from "@/components/resq/MapPanel";
import { useOps } from "@/components/resq/me";
import { PageHeader, Panel, SimBadge, StatCard, StatusBadge } from "@/components/resq/ui";
import { WorkflowPanel } from "@/components/resq/WorkflowPanel";
import { AGENTS } from "@/lib/resq/agents/definitions";
import { fmt, timeAgo, useNow } from "@/lib/resq/data";
import { calculateDemand } from "@/lib/resq/demand";
import { deliveryPhase } from "@/lib/resq/delivery";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => pageHead("Command Centre", "Live overview of active emergencies, supplies, deliveries, agents and approvals."),
  component: Dashboard,
});

function Dashboard() {
  const { snapshot: s, disaster, canOperate } = useOps();
  const now = useNow(1000);
  const activeDisasters = s.disasters.filter((d) => d.status !== "closed");
  const openCamps = s.camps.filter((c) => c.status !== "closed");
  const days = s.settings?.planning_horizon_days ?? 1;
  const stock = new Map<string, number>();
  for (const i of s.inventory) if (i.warehouse_id) stock.set(i.product_id, (stock.get(i.product_id) ?? 0) + Math.max(0, i.quantity - i.reserved_quantity));
  const demand = new Map<string, number>();
  for (const c of openCamps) for (const l of calculateDemand(s.products, c.population, days)) demand.set(l.product_id, (demand.get(l.product_id) ?? 0) + l.required_quantity);
  const shortages = [...demand.entries()].filter(([id, need]) => need > (stock.get(id) ?? 0));
  const phases = s.deliveries.map((d) => (now > 0 ? deliveryPhase(d, now) : d.status));
  const delayed = s.deliveries.filter((d, i) => phases[i] !== "delivered" && (d.delay_minutes > 0 || d.status === "blocked")).length;
  const pending = s.approvals.filter((a) => a.status === "pending").length;
  const critical = s.notifications.filter((n) => n.severity === "critical").length;
  const latestRun = s.runs[0];

  return (
    <div>
      <PageHeader
        title="Command Centre"
        description={disaster ? `${disaster.name} · ${disaster.region}` : "No active emergency."}
        actions={disaster ? <><StatusBadge status={disaster.severity} label={`Severity ${disaster.severity}`} /><SimBadge show={disaster.is_simulated} /></> : undefined}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Active disasters" value={activeDisasters.length} tone={activeDisasters.length > 0 ? "critical" : "success"} />
        <StatCard label="Critical alerts" value={critical} tone={critical > 0 ? "critical" : "neutral"} hint="In recent notifications" />
        <StatCard label="Affected population" value={fmt(activeDisasters.reduce((n, d) => n + d.affected_population, 0))} hint="Estimate" />
        <StatCard label="Active relief camps" value={openCamps.length} hint={`${fmt(openCamps.reduce((n, c) => n + c.population, 0))} people sheltered`} tone="info" />
        <StatCard label="Stocked resources" value={`${[...stock.values()].filter((v) => v > 0).length}/${s.products.length}`} hint="Resource types in warehouses" />
        <StatCard label="Critical shortages" value={shortages.length} tone={shortages.length > 0 ? "warning" : "success"} hint={`Against ${days}-day camp demand`} />
        <StatCard label="Available suppliers" value={s.suppliers.filter((x) => x.operating_status !== "closed").length} hint={`${s.suppliers.filter((x) => x.verification_status === "verified").length} verified`} />
        <StatCard label="Vehicles on delivery" value={s.vehicles.filter((v) => v.status === "in_transit").length} hint={`${s.vehicles.filter((v) => v.status === "available").length} available`} tone="info" />
        <StatCard label="Completed deliveries" value={phases.filter((p) => p === "delivered").length} tone="success" />
        <StatCard label="Delayed deliveries" value={delayed} tone={delayed > 0 ? "critical" : "success"} />
        <StatCard label="Agent run" value={latestRun ? latestRun.status.replace("_", " ") : "idle"} hint={latestRun ? timeAgo(latestRun.updated_at, now) : "No runs yet"} tone={latestRun?.status === "failed" ? "critical" : "info"} />
        <StatCard label="Pending approvals" value={pending} tone={pending > 0 ? "warning" : "success"} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <Panel title="Operations map" description="Simulated GPS for vehicles on delivery." actions={<Link to="/map" className="text-xs text-primary underline underline-offset-2">Open full map</Link>}>
            <MapPanel snapshot={s} height="420px" {...(disaster ? { disasterId: disaster.id } : {})} />
          </Panel>
          <WorkflowPanel snapshot={s} canOperate={canOperate} disasterId={disaster?.id} compact />
        </div>
        <div className="space-y-6">
          <Panel title="Live events" description="Updates arrive without refreshing.">
            <ul className="space-y-3">
              {s.notifications.slice(0, 10).map((n) => (
                <li key={n.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  <StatusBadge status={n.severity === "critical" ? "critical" : n.severity === "warning" ? "high" : "low"} label={n.event} />
                  <div className="min-w-0">
                    <p className="text-sm">{n.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{n.body}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">{timeAgo(n.created_at, now)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="AI agents" actions={<Link to="/agents" className="text-xs text-primary underline underline-offset-2">Details</Link>}>
            <ul className="space-y-2">
              {AGENTS.map((a) => {
                const last = s.executions.find((e) => e.agent_key === a.key);
                return (
                  <li key={a.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                    <span className="truncate text-sm">{a.name}</span>
                    <StatusBadge status={last?.status ?? "low"} label={last?.status ?? "idle"} />
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
