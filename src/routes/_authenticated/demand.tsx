import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, JsonBlock, NativeSelect, PageHeader, Panel, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt, useTool, type ToolResult } from "@/lib/resq/data";
import { calculateDemand } from "@/lib/resq/demand";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/demand")({
  head: () => pageHead("Demand Forecasting", "Camp demand against warehouse stock, shortages and multi-day forecasts with stated assumptions."),
  component: DemandPage,
});

function DemandPage() {
  const { snapshot: s } = useOps();
  const { call, busy } = useTool();
  const [days, setDays] = useState(String(s.settings?.planning_horizon_days ?? 1));
  const [areaId, setAreaId] = useState(s.areas[0]?.id ?? "");
  const [forecastDays, setForecastDays] = useState("3");
  const [forecast, setForecast] = useState<ToolResult | null>(null);
  const horizon = Math.max(1, Math.min(30, Number(days) || 1));
  const camps = s.camps.filter((c) => c.status !== "closed");
  const rows = s.products.map((p) => {
    const need = camps.reduce((n, c) => n + (calculateDemand([p], c.population, horizon)[0]?.required_quantity ?? 0), 0);
    const stock = s.inventory.filter((i) => i.warehouse_id && i.product_id === p.id).reduce((n, i) => n + Math.max(0, i.quantity - i.reserved_quantity), 0);
    return { id: p.id, name: p.name, unit: p.unit, category: p.category, need, stock, shortfall: Math.max(0, need - stock), coverage: need > 0 ? Math.min(100, Math.round((stock / need) * 100)) : 100 };
  });

  return (
    <div>
      <PageHeader title="Demand Forecasting" description="Demand = people × planning ration × days, plus one-off items. Figures are planning estimates, not measured consumption." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Demand against warehouse stock" actions={<div className="flex items-center gap-2 text-xs text-muted-foreground">Days <Input aria-label="Planning days" className="h-8 w-16" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></div>}>
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            empty="No resources configured."
            columns={[
              { header: "Resource", cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.category}</p></div> },
              { header: "Demand", align: "right", cell: (r) => `${fmt(r.need)} ${r.unit}` },
              { header: "In warehouses", align: "right", cell: (r) => fmt(r.stock) },
              { header: "Shortfall", align: "right", cell: (r) => (r.shortfall > 0 ? <span className="text-destructive">{fmt(r.shortfall)}</span> : "0") },
              { header: "Coverage", cell: (r) => <StatusBadge status={r.coverage >= 100 ? "success" : r.coverage >= 50 ? "high" : "critical"} label={`${r.coverage}%`} /> },
            ]}
          />
        </Panel>
        <Panel title="Coverage by resource" description="Percent of demand held in warehouses.">
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ left: 24, right: 12 }}>
                <CartesianGrid stroke="var(--color-border)" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} stroke="var(--color-muted-foreground)" fontSize={11} />
                <YAxis type="category" dataKey="name" width={130} stroke="var(--color-muted-foreground)" fontSize={11} />
                <Tooltip cursor={{ fill: "var(--color-muted)" }} contentStyle={{ background: "var(--color-popover)", border: "1px solid var(--color-border)", fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="coverage" name="Coverage %" fill="var(--color-chart-2)" radius={2} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
      <Panel title="Forecast future demand" description="Runs forecast_future_demand. Results always state their assumptions and data limitations." className="mt-6">
        <div className="grid items-end gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
          <Field label="Affected area">
            <NativeSelect value={areaId} onChange={setAreaId}>{s.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</NativeSelect>
          </Field>
          <Field label="Days ahead"><Input inputMode="numeric" value={forecastDays} onChange={(e) => setForecastDays(e.target.value)} /></Field>
          <Button disabled={busy !== null || !areaId} onClick={async () => setForecast(await call("forecast_future_demand", { area_id: areaId, forecast_days: Math.max(1, Math.min(30, Number(forecastDays) || 3)) }))}>Run forecast</Button>
        </div>
        {forecast ? <div className="mt-4"><JsonBlock value={forecast} /></div> : null}
      </Panel>
    </div>
  );
}
