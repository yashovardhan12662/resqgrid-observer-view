import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, Meter, NativeSelect, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { WorkflowPanel } from "@/components/resq/WorkflowPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt, useNow, useTool } from "@/lib/resq/data";
import { deliveryPhase, deliveryProgress } from "@/lib/resq/delivery";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/deliveries")({
  head: () => pageHead("Delivery Management", "Relief orders and deliveries: progress, delays, incidents, replanning and recipient confirmation."),
  component: DeliveriesPage,
});

function DeliveriesPage() {
  const { snapshot: s, disaster, canOperate, canConfirmFor } = useOps();
  const { call, busy } = useTool();
  const now = useNow(1000);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [received, setReceived] = useState("");
  const [evidence, setEvidence] = useState("");
  const [vehicleFor, setVehicleFor] = useState<Record<string, string>>({});
  const order = (id: string) => s.orders.find((o) => o.id === id);
  // Orders and deliveries created while working on a simulated camp are part of the simulation too.
  const simulatedOrder = (o: { is_simulated: boolean; camp_id: string } | undefined) => Boolean(o && (o.is_simulated || s.camps.find((c) => c.id === o.camp_id)?.is_simulated));
  const camp = (id: string | undefined) => s.camps.find((c) => c.id === id)?.name ?? "–";
  const itemsText = (orderId: string) => (order(orderId)?.order_items ?? []).map((i) => `${fmt(i.quantity)} ${s.products.find((p) => p.id === i.product_id)?.name ?? ""}`).join(" · ");
  const source = (o: { warehouse_id: string | null; supplier_id: string | null }) => s.warehouses.find((w) => w.id === o.warehouse_id)?.name ?? s.suppliers.find((x) => x.id === o.supplier_id)?.name ?? "–";
  const freeVehicles = s.vehicles.filter((v) => v.status === "available");
  const actionable = s.orders.filter((o) => o.status === "approved" || o.status === "reserved");

  async function dispatch(orderId: string) {
    const o = order(orderId);
    if (!o) return;
    if (o.status === "approved") {
      const approval = s.approvals.find((a) => a.order_id === orderId && a.status === "approved");
      if (!approval) return;
      const executed = await call("execute_approved_order", { order_id: orderId, approval_id: approval.id });
      if (!executed) return;
    }
    const vehicleId = vehicleFor[orderId] ?? freeVehicles.find((v) => v.capacity_kg >= o.total_weight_kg)?.id;
    if (!vehicleId) return;
    await call("assign_vehicle", { vehicle_id: vehicleId, delivery_id: orderId }, { success: "Vehicle dispatched." });
  }

  async function confirm(deliveryId: string) {
    const res = await call("confirm_delivery", { delivery_id: deliveryId, received_quantity: Math.max(0, Number(received) || 0), evidence_reference: evidence }, { success: "Delivery confirmed." });
    if (res) {
      setConfirming(null);
      setEvidence("");
    }
  }

  return (
    <div>
      <PageHeader title="Delivery Management" description="A delivery that reaches its camp waits for an authorised recipient to confirm what was received." />
      <Panel title="Deliveries">
        <DataTable
          rows={s.deliveries}
          rowKey={(d) => d.id}
          empty="No deliveries yet."
          columns={[
            { header: "Delivery", cell: (d) => <div><p className="font-medium">{s.vehicles.find((v) => v.id === d.vehicle_id)?.name} → {camp(order(d.order_id)?.camp_id)}</p><p className="max-w-72 text-xs text-muted-foreground">{itemsText(d.order_id)}</p></div> },
            { header: "Status", cell: (d) => { const phase = now > 0 ? deliveryPhase(d, now) : d.status; return <StatusBadge status={phase} label={phase === "arrived" ? "arrived · awaiting confirmation" : phase.replace("_", " ")} />; } },
            { header: "Progress", cell: (d) => { const p = now > 0 ? deliveryProgress(d, now) : d.progress_base; return <div className="w-32"><Meter value={p} label="Delivery progress" tone={d.status === "blocked" ? "critical" : p >= 1 ? "success" : "info"} /><p className="mt-1 font-mono text-[10px] text-muted-foreground">{Math.round(p * 100)}%</p></div>; } },
            { header: "Delay", cell: (d) => (d.delay_minutes > 0 || d.delay_reason ? <div className="max-w-56"><p className="font-mono text-xs text-warning">+{d.delay_minutes} min</p><p className="text-xs text-muted-foreground">{d.delay_reason}</p></div> : <span className="text-xs text-muted-foreground">On time</span>) },
            { header: "", cell: (d) => <SimBadge show={d.is_simulated || simulatedOrder(order(d.order_id))} /> },
            { header: "Actions", cell: (d) => {
              const phase = now > 0 ? deliveryPhase(d, now) : d.status;
              const canConfirm = canConfirmFor(order(d.order_id)?.camp_id);
              return (
                <div className="flex flex-wrap gap-2">
                  {phase === "blocked" && canOperate ? <Button size="sm" disabled={busy !== null} onClick={() => call("recalculate_route", { vehicle_id: d.vehicle_id, reason: "Replanned from the command centre around a reported closure", apply: true }, { success: "Delivery rerouted and resumed." })}>Replan route</Button> : null}
                  {phase === "in_transit" && canOperate ? <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => call("report_delivery_incident", { delivery_id: d.id, incident_type: "road_blocked", description: "Driver reports the road ahead is impassable." }, { success: "Incident recorded; delivery held." })}>Report blockage</Button> : null}
                  {phase === "arrived" && canConfirm ? <Button size="sm" onClick={() => { setConfirming(d.id); setReceived(String((order(d.order_id)?.order_items ?? []).reduce((n, i) => n + i.quantity, 0))); }}>Confirm receipt</Button> : null}
                  {phase === "arrived" && !canConfirm ? <span className="text-xs text-muted-foreground">Needs a recipient assigned to this camp</span> : null}
                  {phase === "delivered" ? <span className="font-mono text-xs text-muted-foreground">{fmt(d.received_quantity)} received · {d.evidence_reference}</span> : null}
                </div>
              );
            } },
          ]}
        />
        {confirming ? (
          <div className="mt-4 grid items-end gap-4 border-t border-border pt-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto_auto]">
            <Field label="Quantity received"><Input inputMode="numeric" value={received} onChange={(e) => setReceived(e.target.value)} /></Field>
            <Field label="Evidence reference" hint="Receipt number, photo reference or signed note id"><Input value={evidence} onChange={(e) => setEvidence(e.target.value)} /></Field>
            <Button disabled={busy !== null || evidence.trim().length < 3} onClick={() => confirm(confirming)}>Record confirmation</Button>
            <Button variant="outline" onClick={() => setConfirming(null)}>Cancel</Button>
          </div>
        ) : null}
      </Panel>

      {canOperate && actionable.length > 0 ? (
        <Panel title="Approved orders ready to dispatch" description="Reserves stock, plans a route around reported closures and dispatches the vehicle." className="mt-6">
          <DataTable
            rows={actionable}
            rowKey={(o) => o.id}
            empty=""
            columns={[
              { header: "Order", cell: (o) => <div><p className="font-medium">{source(o)} → {camp(o.camp_id)}</p><p className="max-w-72 text-xs text-muted-foreground">{itemsText(o.id)}</p></div> },
              { header: "Status", cell: (o) => <div className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} /><SimBadge show={simulatedOrder(o)} /></div> },
              { header: "Weight (kg)", align: "right", cell: (o) => fmt(o.total_weight_kg) },
              { header: "Vehicle", cell: (o) => (
                <NativeSelect ariaLabel="Vehicle" value={vehicleFor[o.id] ?? ""} onChange={(v) => setVehicleFor((m) => ({ ...m, [o.id]: v }))}>
                  <option value="">Smallest that fits</option>
                  {freeVehicles.filter((v) => v.capacity_kg >= o.total_weight_kg).map((v) => <option key={v.id} value={v.id}>{v.name} ({fmt(v.capacity_kg)} kg)</option>)}
                </NativeSelect>
              ) },
              { header: "", cell: (o) => <Button size="sm" disabled={busy !== null} onClick={() => dispatch(o.id)}>Dispatch</Button> },
            ]}
          />
        </Panel>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Relief orders">
          <DataTable
            rows={s.orders.slice(0, 40)}
            rowKey={(o) => o.id}
            empty="No relief orders."
            columns={[
              { header: "Order", cell: (o) => <div><p className="font-medium">{source(o)} → {camp(o.camp_id)}</p><p className="max-w-64 text-xs text-muted-foreground">{itemsText(o.id)}</p></div> },
              { header: "Priority", cell: (o) => <StatusBadge status={o.priority} /> },
              { header: "Status", cell: (o) => <div className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} /><SimBadge show={simulatedOrder(o)} /></div> },
              { header: "Cost (₹)", align: "right", cell: (o) => fmt(o.total_cost) },
              { header: "By", cell: (o) => <span className="text-xs text-muted-foreground">{o.created_by_agent?.replaceAll("_", " ") ?? "person"}</span> },
            ]}
          />
        </Panel>
        <Panel title="Incidents">
          <DataTable
            rows={s.incidents}
            rowKey={(i) => i.id}
            empty="No incidents reported."
            columns={[
              { header: "Type", cell: (i) => <StatusBadge status={i.status === "open" ? "critical" : "resolved"} label={i.incident_type.replace("_", " ")} /> },
              { header: "Report (untrusted field text)", cell: (i) => <div className="max-w-72"><p className="text-xs">{i.description}</p><p className="mt-1 text-xs text-muted-foreground">{i.recommended_action}</p></div> },
              { header: "State", cell: (i) => <StatusBadge status={i.status} /> },
            ]}
          />
        </Panel>
      </div>
      <div className="mt-6"><WorkflowPanel snapshot={s} canOperate={canOperate} disasterId={disaster?.id} compact /></div>
    </div>
  );
}
