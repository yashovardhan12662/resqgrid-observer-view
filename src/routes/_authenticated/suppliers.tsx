import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, NativeSelect, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt, useTool, type ToolResult } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";
import { asList, asNum, asObj, asStr } from "@/lib/resq/read";

export const Route = createFileRoute("/_authenticated/suppliers")({
  head: () => pageHead("Supplier Management", "Regional suppliers, their recorded stock, and supplier search and comparison."),
  component: SuppliersPage,
});

function SuppliersPage() {
  const { snapshot: s, disaster } = useOps();
  const { call, busy } = useTool();
  const [productId, setProductId] = useState(s.products[0]?.id ?? "");
  const [quantity, setQuantity] = useState("5000");
  const [found, setFound] = useState<ToolResult | null>(null);
  const [compared, setCompared] = useState<ToolResult | null>(null);
  const location = { lat: disaster?.lat ?? 17.385, lng: disaster?.lng ?? 78.4867 };

  async function search() {
    setCompared(null);
    const res = await call("find_suppliers", { resource_type: productId, required_quantity: Math.max(1, Number(quantity) || 1), location, maximum_distance_km: 80 });
    setFound(res);
    const ids = [...new Set(asList(res?.["suppliers"]).map((x) => asStr(x["supplier_id"])))].slice(0, 20);
    if (ids.length > 0) setCompared(await call("compare_suppliers", { supplier_ids: ids, resource_type: productId, required_quantity: Math.max(1, Number(quantity) || 1), destination: location }));
  }

  return (
    <div>
      <PageHeader title="Supplier Management" description="Suppliers in this scenario are simulated. Confirm stock and price with a supplier before any order is approved." />
      <Panel title="Suppliers">
        <DataTable
          rows={s.suppliers}
          rowKey={(x) => x.id}
          empty="No suppliers recorded."
          columns={[
            { header: "Supplier", cell: (x) => <div><p className="font-medium">{x.name}</p><p className="text-xs text-muted-foreground">{x.address} · {x.contact_phone}</p></div> },
            { header: "Operating", cell: (x) => <StatusBadge status={x.operating_status} /> },
            { header: "Verification", cell: (x) => <StatusBadge status={x.verification_status} /> },
            { header: "Reliability", align: "right", cell: (x) => fmt(x.reliability, 2) },
            { header: "Lead time (h)", align: "right", cell: (x) => fmt(x.lead_time_hours, 1) },
            { header: "Stock lines", cell: (x) => <span className="text-xs">{s.inventory.filter((i) => i.supplier_id === x.id).map((i) => `${s.products.find((p) => p.id === i.product_id)?.name}: ${fmt(i.quantity - i.reserved_quantity)}`).join(" · ")}</span> },
            { header: "", cell: (x) => <SimBadge show={x.is_simulated} /> },
          ]}
        />
      </Panel>
      <Panel title="Find and compare suppliers" description="Runs find_suppliers and compare_suppliers on recorded supplier stock." className="mt-6">
        <div className="grid items-end gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
          <Field label="Resource"><NativeSelect value={productId} onChange={setProductId}>{s.products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</NativeSelect></Field>
          <Field label="Quantity needed"><Input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
          <Button disabled={busy !== null || !productId} onClick={search}>Search</Button>
        </div>
        {found ? (
          <div className="mt-4">
            <DataTable
              rows={asList(compared?.["ranked_suppliers"])}
              rowKey={(r) => asStr(r["supplier_id"])}
              empty={asList(found["suppliers"]).length === 0 ? "No supplier within 80 km holds this resource." : "Comparing suppliers…"}
              columns={[
                { header: "Rank", cell: (r) => <span className="font-mono">{asNum(r["score"]).toFixed(3)}</span> },
                { header: "Supplier", cell: (r) => asStr(r["supplier_name"]) },
                { header: "Available", align: "right", cell: (r) => fmt(asNum(asObj(r["comparison_metrics"])["available_quantity"])) },
                { header: "Covers", align: "right", cell: (r) => `${Math.round(asNum(asObj(r["comparison_metrics"])["coverage_of_requirement"]) * 100)}%` },
                { header: "Est. cost (₹)", align: "right", cell: (r) => fmt(asNum(asObj(r["comparison_metrics"])["estimated_cost"])) },
                { header: "Distance (km)", align: "right", cell: (r) => fmt(asNum(asObj(r["comparison_metrics"])["distance_km"]), 1) },
                { header: "Verification", cell: (r) => <StatusBadge status={asStr(asObj(r["comparison_metrics"])["verification_status"])} /> },
              ]}
            />
            {compared ? <p className="mt-3 text-sm text-muted-foreground">{asStr(compared["recommendation_reason"])}</p> : null}
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
