import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, JsonBlock, PageHeader, Panel, StatCard, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt, useTool, type ToolResult } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";
import { asList, asNum, asObj, asStr } from "@/lib/resq/read";

export const Route = createFileRoute("/_authenticated/allocation")({
  head: () => pageHead("Resource Allocation", "Fair distribution of warehouse stock across camps, and what-if scenarios."),
  component: AllocationPage,
});

function AllocationPage() {
  const { snapshot: s, disaster } = useOps();
  const { call, busy } = useTool();
  const [plan, setPlan] = useState<ToolResult | null>(null);
  const [sim, setSim] = useState<ToolResult | null>(null);
  const [pop, setPop] = useState("1.5");
  const [supply, setSupply] = useState("1");
  const name = (kind: "camps" | "warehouses" | "products", id: unknown) => asStr(asObj(asObj(plan?.["names"])[kind])[asStr(id)]) || asStr(id).slice(0, 8);
  const product = (id: unknown) => s.products.find((p) => p.id === id)?.name ?? asStr(id).slice(0, 8);

  return (
    <div>
      <PageHeader
        title="Resource Allocation"
        description="The optimiser calculates the plan from recorded stock and head counts. Every camp gets a minimum essential share first; the rest goes to the most severe camps. It is a heuristic, not a proven optimum."
        actions={<Button disabled={busy !== null || !disaster} onClick={async () => disaster && setPlan(await call("optimize_resource_allocation", { disaster_id: disaster.id }))}>Run optimiser</Button>}
      />
      {!plan ? <p className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Run the optimiser to calculate a distribution plan. Nothing is reserved or dispatched by this step.</p> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Status" value={<span className="text-xl">{asStr(plan["optimization_status"]).replaceAll("_", " ")}</span>} tone={plan["optimization_status"] === "all_demand_met" ? "success" : "warning"} />
            <StatCard label="Fill rate" value={`${Math.round(asNum(plan["fill_rate"]) * 100)}%`} tone="info" />
            <StatCard label="People fully served" value={fmt(asNum(plan["people_fully_served"]))} />
            <StatCard label="Delivery waves needed" value={fmt(asNum(asObj(plan["vehicle_capacity"])["delivery_waves_needed"]))} hint={`${fmt(asNum(asObj(plan["vehicle_capacity"])["load_kg"]))} kg load`} />
          </div>
          <p className="text-xs text-muted-foreground">{asStr(plan["method"])}</p>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Allocation plan">
              <DataTable
                rows={asList(plan["allocation_plan"])}
                rowKey={(r) => `${asStr(r["camp_id"])}${asStr(r["product_id"])}${asStr(r["warehouse_id"])}`}
                empty="Nothing could be allocated."
                columns={[
                  { header: "Camp", cell: (r) => name("camps", r["camp_id"]) },
                  { header: "Resource", cell: (r) => product(r["product_id"]) },
                  { header: "From", cell: (r) => name("warehouses", r["warehouse_id"]) },
                  { header: "Quantity", align: "right", cell: (r) => fmt(asNum(r["quantity"])) },
                  { header: "km", align: "right", cell: (r) => fmt(asNum(r["distance_km"]), 1) },
                ]}
              />
            </Panel>
            <Panel title="Unmet demand" description="What recorded warehouse stock cannot cover.">
              <DataTable
                rows={asList(plan["unmet_demand"])}
                rowKey={(r) => `${asStr(r["camp_id"])}${asStr(r["product_id"])}`}
                empty="All demand is met from warehouse stock."
                columns={[
                  { header: "Camp", cell: (r) => name("camps", r["camp_id"]) },
                  { header: "Resource", cell: (r) => product(r["product_id"]) },
                  { header: "Short by", align: "right", cell: (r) => <span className="text-destructive">{fmt(asNum(r["quantity"]))}</span> },
                ]}
              />
            </Panel>
          </div>
          <Panel title="Suggested vehicle-sized orders" description="Start a response run from the Command Centre to turn these into orders for approval.">
            <DataTable
              rows={asList(plan["suggested_orders"]).map((o, i) => ({ o, i }))}
              rowKey={(r) => String(r.i)}
              empty="No orders suggested."
              columns={[
                { header: "From", cell: (r) => name("warehouses", r.o["warehouse_id"]) },
                { header: "To", cell: (r) => name("camps", r.o["camp_id"]) },
                { header: "Items", cell: (r) => <span className="text-xs">{asList(r.o["items"]).map((i) => `${fmt(asNum(i["quantity"]))} ${product(i["product_id"])}`).join(" · ")}</span> },
                { header: "Weight (kg)", align: "right", cell: (r) => fmt(asNum(r.o["weight_kg"])) },
              ]}
            />
          </Panel>
        </div>
      )}
      <Panel title="What-if scenario" description="Runs simulate_relief_scenario against the current baseline. Changes nothing." className="mt-6">
        <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Field label="Population multiplier" hint="1.5 = 50% more people in camps"><Input inputMode="decimal" value={pop} onChange={(e) => setPop(e.target.value)} /></Field>
          <Field label="Supply multiplier" hint="0.5 = half the warehouse stock"><Input inputMode="decimal" value={supply} onChange={(e) => setSupply(e.target.value)} /></Field>
          <Button variant="outline" disabled={busy !== null || !disaster} onClick={async () => disaster && setSim(await call("simulate_relief_scenario", { disaster_id: disaster.id, scenario_parameters: { population_multiplier: Math.min(10, Math.max(0.1, Number(pop) || 1)), supply_multiplier: Math.min(10, Math.max(0, Number(supply) || 0)) } }))}>Simulate</Button>
        </div>
        {sim ? (
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <div><p className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">Baseline</p><JsonBlock value={{ ...asObj(sim["baseline"]), shortages: undefined }} /></div>
            <div><p className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">Scenario</p><JsonBlock value={{ ...asObj(sim["scenario_results"]), shortages: undefined }} /></div>
            <div><p className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">Change</p><JsonBlock value={sim["comparison_metrics"]} /><div className="mt-2"><StatusBadge status="low" label="Simulation only" /></div></div>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
