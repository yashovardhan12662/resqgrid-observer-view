import { createFileRoute } from "@tanstack/react-router";
import { useOps } from "@/components/resq/me";
import { DataTable, PageHeader, Panel, SimBadge, StatCard, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { fmt, useNow, useTool } from "@/lib/resq/data";
import { deliveryPhase, deliveryPosition, deliveryProgress } from "@/lib/resq/delivery";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/fleet")({
  head: () => pageHead("Vehicle Fleet Tracking", "Vehicle status, capacity and simulated GPS positions."),
  component: FleetPage,
});

function FleetPage() {
  const { snapshot: s, canOperate } = useOps();
  const { call, busy } = useTool();
  const now = useNow(1000);
  const rows = s.vehicles.map((v) => {
    const d = s.deliveries.find((x) => x.vehicle_id === v.id && (x.status === "in_transit" || x.status === "blocked"));
    const route = d ? s.routes.find((r) => r.id === d.route_id) : undefined;
    const pos = d && now > 0 ? deliveryPosition(d, route?.geometry, now) : null;
    return { v, d, pos, phase: d && now > 0 ? deliveryPhase(d, now) : null, progress: d && now > 0 ? deliveryProgress(d, now) : null };
  });
  return (
    <div>
      <PageHeader title="Vehicle Fleet Tracking" description="Positions of vehicles on a delivery are simulated GPS, interpolated along the planned route." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Available" value={s.vehicles.filter((v) => v.status === "available").length} tone="success" />
        <StatCard label="On delivery" value={s.vehicles.filter((v) => v.status === "in_transit").length} tone="info" />
        <StatCard label="Maintenance / incident" value={s.vehicles.filter((v) => v.status === "maintenance" || v.status === "incident").length} tone="warning" />
        <StatCard label="Available capacity" value={`${fmt(s.vehicles.filter((v) => v.status === "available").reduce((n, v) => n + v.capacity_kg, 0) / 1000, 1)} t`} />
      </div>
      <Panel title="Fleet">
        <DataTable
          rows={rows}
          rowKey={(r) => r.v.id}
          empty="No vehicles recorded."
          columns={[
            { header: "Vehicle", cell: (r) => <div><p className="font-medium">{r.v.name}</p><p className="text-xs text-muted-foreground">{r.v.vehicle_type.replace("_", " ")}</p></div> },
            { header: "Capacity (kg)", align: "right", cell: (r) => fmt(r.v.capacity_kg) },
            { header: "Status", cell: (r) => <StatusBadge status={r.phase ?? r.v.status} label={r.phase === "arrived" ? "arrived · awaiting confirmation" : (r.phase ?? r.v.status).replace("_", " ")} /> },
            { header: "Route progress", align: "right", cell: (r) => (r.progress === null ? "–" : `${Math.round(r.progress * 100)}%`) },
            { header: "Position", cell: (r) => <span className="font-mono text-xs">{(r.pos?.[0] ?? r.v.lat).toFixed(4)}, {(r.pos?.[1] ?? r.v.lng).toFixed(4)}</span> },
            { header: "Home", cell: (r) => <span className="text-xs">{s.warehouses.find((w) => w.id === r.v.home_warehouse_id)?.name ?? "–"}</span> },
            { header: "", cell: (r) => <SimBadge show={r.v.is_simulated} /> },
            { header: "", cell: (r) => (canOperate && !r.d ? (
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => call("update_vehicle_status", { vehicle_id: r.v.id, status: r.v.status === "available" ? "maintenance" : "available" }, { success: "Vehicle status updated." })}>
                {r.v.status === "available" ? "Send to maintenance" : "Mark available"}
              </Button>
            ) : null) },
          ]}
        />
      </Panel>
    </div>
  );
}
