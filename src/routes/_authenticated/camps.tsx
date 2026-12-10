import { createFileRoute } from "@tanstack/react-router";
import { useOps } from "@/components/resq/me";
import { DataTable, Meter, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { fmt } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/camps")({
  head: () => pageHead("Relief Camps", "Relief camp occupancy, priority and open resource requests."),
  component: CampsPage,
});

function CampsPage() {
  const { snapshot } = useOps();
  const product = (id: string) => snapshot.products.find((p) => p.id === id);
  return (
    <div>
      <PageHeader title="Relief Camps" description="Occupancy, priority and what each camp has asked for." />
      <div className="grid gap-4 lg:grid-cols-3">
        {snapshot.camps.map((c) => {
          const occupancy = c.capacity > 0 ? c.population / c.capacity : 0;
          return (
            <div key={c.id} className="rounded-md border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{c.name}</h2>
                <SimBadge show={c.is_simulated} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{snapshot.areas.find((a) => a.id === c.area_id)?.name ?? "No area linked"}</p>
              <p className="mt-4 font-mono text-2xl">{fmt(c.population)} <span className="text-sm text-muted-foreground">/ {fmt(c.capacity)} people</span></p>
              <div className="mt-2"><Meter value={occupancy} label={`Occupancy of ${c.name}`} tone={occupancy > 0.9 ? "critical" : occupancy > 0.75 ? "warning" : "success"} /></div>
              <div className="mt-4 flex flex-wrap gap-2">
                <StatusBadge status={c.priority >= 5 ? "critical" : c.priority >= 4 ? "high" : "medium"} label={`Priority ${c.priority}/5`} />
                <StatusBadge status={c.status} />
              </div>
            </div>
          );
        })}
      </div>
      <Panel title="Resource requests" description="Requests raised by camps." className="mt-6">
        <DataTable
          rows={snapshot.requests}
          rowKey={(r) => r.id}
          empty="No resource requests."
          columns={[
            { header: "Camp", cell: (r) => snapshot.camps.find((c) => c.id === r.camp_id)?.name ?? "–" },
            { header: "Resource", cell: (r) => product(r.product_id)?.name ?? "–" },
            { header: "Quantity", align: "right", cell: (r) => `${fmt(r.quantity)} ${product(r.product_id)?.unit ?? ""}` },
            { header: "Priority", cell: (r) => <StatusBadge status={r.priority} /> },
            { header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
            { header: "", cell: (r) => <SimBadge show={r.is_simulated} /> },
          ]}
        />
      </Panel>
    </div>
  );
}
