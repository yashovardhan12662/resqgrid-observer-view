import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, NativeSelect, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt, useTool } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/inventory")({
  head: () => pageHead("Warehouse Inventory", "Stock on hand, reserved quantities, expiry and stock movements."),
  component: InventoryPage,
});

function stockStatus(available: number, quantity: number, expiry: string | null, now: number) {
  if (expiry && new Date(expiry).getTime() < now) return "expired";
  if (available <= 0) return "out_of_stock";
  if (expiry && new Date(expiry).getTime() - now < 30 * 86400000) return "expiring_soon";
  if (quantity > 0 && available / quantity < 0.2) return "low";
  return "in_stock";
}

function InventoryPage() {
  const { snapshot: s, canOperate } = useOps();
  const { call, busy } = useTool();
  const [loadedAt] = useState(() => Date.now());
  const [warehouseId, setWarehouseId] = useState(s.warehouses[0]?.id ?? "");
  const [productId, setProductId] = useState(s.products[0]?.id ?? "");
  const [type, setType] = useState("receive");
  const [amount, setAmount] = useState("100");
  const rows = s.inventory.filter((i) => i.warehouse_id).map((i) => ({ ...i, product: s.products.find((p) => p.id === i.product_id), place: s.warehouses.find((w) => w.id === i.warehouse_id)?.name ?? "" }))
    .toSorted((a, b) => a.place.localeCompare(b.place) || (a.product?.name ?? "").localeCompare(b.product?.name ?? ""));

  async function record() {
    const n = Math.abs(Number(amount) || 0);
    if (n === 0) return;
    await call("update_inventory", { warehouse_id: warehouseId, resource_id: productId, quantity_change: type === "dispatch" ? -n : n, transaction_type: type }, { success: "Stock movement recorded." });
  }

  return (
    <div>
      <PageHeader title="Warehouse Inventory" description="Available = on hand − reserved. Stock can only be reserved for approved orders and can never be over-reserved." />
      <Panel title="Warehouse stock">
        <DataTable
          rows={rows}
          rowKey={(i) => i.id}
          empty="No warehouse stock recorded."
          columns={[
            { header: "Warehouse", cell: (i) => i.place },
            { header: "Resource", cell: (i) => <span className="font-medium">{i.product?.name}</span> },
            { header: "On hand", align: "right", cell: (i) => `${fmt(i.quantity)} ${i.product?.unit ?? ""}` },
            { header: "Reserved", align: "right", cell: (i) => fmt(i.reserved_quantity) },
            { header: "Available", align: "right", cell: (i) => fmt(i.quantity - i.reserved_quantity) },
            { header: "Expiry", cell: (i) => <span className="font-mono text-xs">{i.expiry_date ?? "–"}</span> },
            { header: "Status", cell: (i) => <StatusBadge status={stockStatus(i.quantity - i.reserved_quantity, i.quantity, i.expiry_date, loadedAt)} /> },
            { header: "", cell: (i) => <SimBadge show={i.is_simulated} /> },
          ]}
        />
      </Panel>
      {canOperate ? (
        <Panel title="Record a stock movement" description="Runs update_inventory. Every movement is logged." className="mt-6">
          <div className="grid items-end gap-4 md:grid-cols-5">
            <Field label="Warehouse"><NativeSelect value={warehouseId} onChange={setWarehouseId}>{s.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</NativeSelect></Field>
            <Field label="Resource"><NativeSelect value={productId} onChange={setProductId}>{s.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></Field>
            <Field label="Movement"><NativeSelect value={type} onChange={setType}><option value="receive">Receive</option><option value="dispatch">Dispatch</option><option value="adjust">Adjust (add)</option></NativeSelect></Field>
            <Field label="Quantity"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Button disabled={busy !== null} onClick={record}>Record</Button>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
