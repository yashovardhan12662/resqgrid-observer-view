import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useOps } from "@/components/resq/me";
import { DataTable, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { fmt, friendlyError, timeAgo, useNow } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/approvals")({
  head: () => pageHead("Approval Centre", "Relief orders waiting for an emergency manager's decision, and the decision history."),
  component: ApprovalsPage,
});

function ApprovalsPage() {
  const { snapshot: s, isManager } = useOps();
  const queryClient = useQueryClient();
  const now = useNow(30000);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const pending = s.approvals.filter((a) => a.status === "pending");
  const order = (id: string) => s.orders.find((o) => o.id === id);
  const source = (id: string) => { const o = order(id); return s.warehouses.find((w) => w.id === o?.warehouse_id)?.name ?? s.suppliers.find((x) => x.id === o?.supplier_id)?.name ?? "–"; };
  const who = (id: string | null) => s.profiles.find((p) => p.id === id)?.display_name ?? null;

  async function decide(approvalId: string, approve: boolean) {
    setBusy(approvalId);
    const note = notes[approvalId]?.trim();
    // A human decision made directly in the app; agents and connected assistants have no tool for this.
    const { error } = await supabase.rpc("decide_approval", { p_approval_id: approvalId, p_approve: approve, ...(note ? { p_note: note } : {}) });
    setBusy(null);
    if (error) return void toast.error(friendlyError(error.message));
    toast.success(approve ? "Order approved." : "Order rejected.");
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
  }

  return (
    <div>
      <PageHeader title="Approval Centre" description="Nothing is reserved, bought or dispatched until an emergency manager approves the order here. Agents and connected assistants cannot approve." />
      {!isManager ? <p className="mb-4 rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">You can view requests. Only an emergency manager can approve or reject them.</p> : null}
      <div className="space-y-4">
        {pending.length === 0 ? <p className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No orders are waiting for approval.</p> : null}
        {pending.map((a) => {
          const o = order(a.order_id);
          return (
            <article key={a.id} className="rounded-md border border-warning/40 bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{source(a.order_id)} → {s.camps.find((c) => c.id === o?.camp_id)?.name ?? "–"}</h2>
                {o ? <StatusBadge status={o.priority} label={`${o.priority} priority`} /> : null}
                <StatusBadge status={o?.source_type === "supplier" ? "warning" : "info"} label={o?.source_type === "supplier" ? "Procurement · spends funds" : "Warehouse stock"} />
                <SimBadge show={Boolean(o && (o.is_simulated || s.camps.find((c) => c.id === o.camp_id)?.is_simulated))} />
                <span className="ml-auto font-mono text-xs text-muted-foreground">{timeAgo(a.requested_at, now)}</span>
              </div>
              <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Items</p>
                  <ul className="mt-1 space-y-0.5 text-sm">
                    {(o?.order_items ?? []).map((i) => { const p = s.products.find((x) => x.id === i.product_id); return <li key={i.id} className="font-mono">{fmt(i.quantity)} {p?.unit} · <span className="font-sans">{p?.name}</span>{i.unit_price > 0 ? ` @ ₹${fmt(i.unit_price, 2)}` : ""}</li>; })}
                  </ul>
                  <p className="mt-2 font-mono text-sm">Total ₹{fmt(o?.total_cost)} · {fmt(o?.total_weight_kg)} kg</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Justification</p>
                  <p className="mt-1 text-sm">{a.justification}</p>
                  <p className="mt-2 text-xs text-muted-foreground">Requested by {a.requested_by_agent ? `${a.requested_by_agent.replaceAll("_", " ")} agent` : "a coordinator"}{who(a.requested_by) ? `, run by ${who(a.requested_by)}` : ""}</p>
                </div>
              </div>
              {isManager ? (
                <div className="mt-4 grid items-end gap-3 border-t border-border pt-4 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <Textarea aria-label="Decision note" rows={1} placeholder="Decision note (optional)" value={notes[a.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [a.id]: e.target.value }))} />
                  <Button variant="outline" disabled={busy !== null} onClick={() => decide(a.id, false)}>Reject</Button>
                  <Button disabled={busy !== null} onClick={() => decide(a.id, true)}>Approve order</Button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
      <Panel title="Decision history" className="mt-6">
        <DataTable
          rows={s.approvals.filter((a) => a.status !== "pending")}
          rowKey={(a) => a.id}
          empty="No decisions yet."
          columns={[
            { header: "Order", cell: (a) => `${source(a.order_id)} → ${s.camps.find((c) => c.id === order(a.order_id)?.camp_id)?.name ?? "–"}` },
            { header: "Decision", cell: (a) => <StatusBadge status={a.status} /> },
            { header: "Decided by", cell: (a) => who(a.decided_by) ?? <span className="text-xs text-muted-foreground">Simulated scenario</span> },
            { header: "Note", cell: (a) => <span className="text-xs text-muted-foreground">{a.decision_note ?? "–"}</span> },
            { header: "Order status", cell: (a) => <StatusBadge status={order(a.order_id)?.status ?? "low"} /> },
          ]}
        />
      </Panel>
    </div>
  );
}
