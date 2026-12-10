import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AuditExport } from "@/components/resq/AuditExport";
import { useOps } from "@/components/resq/me";
import { DataTable, PageHeader, Panel, StatCard } from "@/components/resq/ui";
import { auditLogsQuery, fmt, timeAgo, toolLogsQuery, useNow } from "@/lib/resq/data";
import { deliveryPhase } from "@/lib/resq/delivery";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => pageHead("Analytics and Reports", "Delivery performance, order pipeline, tool usage and the full audit trail."),
  component: AnalyticsPage,
});

function count<T>(rows: readonly T[], key: (row: T) => string) {
  const map = new Map<string, number>();
  for (const r of rows) map.set(key(r), (map.get(key(r)) ?? 0) + 1);
  return [...map.entries()].map(([name, value]) => ({ name: name.replaceAll("_", " "), value })).toSorted((a, b) => b.value - a.value);
}

function Chart({ data }: { data: { name: string; value: number }[] }) {
  if (data.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">No data yet.</p>;
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data.slice(0, 10)} layout="vertical" margin={{ left: 16, right: 12 }}>
          <CartesianGrid stroke="var(--color-border)" horizontal={false} />
          <XAxis type="number" allowDecimals={false} stroke="var(--color-muted-foreground)" fontSize={11} />
          <YAxis type="category" dataKey="name" width={150} stroke="var(--color-muted-foreground)" fontSize={11} />
          <Tooltip cursor={{ fill: "var(--color-muted)" }} contentStyle={{ background: "var(--color-popover)", border: "1px solid var(--color-border)", fontSize: 12 }} />
          <Bar dataKey="value" fill="var(--color-chart-1)" radius={2} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function AnalyticsPage() {
  const { snapshot: s, user } = useOps();
  const tools = useSuspenseQuery(toolLogsQuery).data;
  const audit = useSuspenseQuery(auditLogsQuery).data;
  const now = useNow(15000);
  const delivered = s.deliveries.filter((d) => d.status === "delivered");
  const onTime = delivered.filter((d) => d.delay_minutes === 0).length;
  const failures = tools.filter((t) => t.status === "error").length;
  const who = (id: string | null) => s.profiles.find((p) => p.id === id)?.display_name;
  return (
    <div>
      <PageHeader title="Analytics and Reports" description="Operational figures and the audit trail of every guarded operation." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Deliveries completed" value={delivered.length} tone="success" />
        <StatCard label="On-time rate" value={delivered.length > 0 ? `${Math.round((onTime / delivered.length) * 100)}%` : "–"} hint="Of completed deliveries" />
        <StatCard label="Approved spend (₹)" value={fmt(s.orders.filter((o) => ["approved", "reserved", "dispatched", "delivered"].includes(o.status)).reduce((n, o) => n + o.total_cost, 0))} tone="info" />
        <StatCard label="Tool call failures" value={`${failures}/${tools.length}`} hint="Last 150 calls" tone={failures > 0 ? "warning" : "neutral"} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Deliveries by status"><Chart data={count(s.deliveries, (d) => (now > 0 ? deliveryPhase(d, now) : d.status))} /></Panel>
        <Panel title="Orders by status"><Chart data={count(s.orders, (o) => o.status)} /></Panel>
        <Panel title="Tool calls by tool"><Chart data={count(tools, (t) => t.tool_name)} /></Panel>
        <Panel title="Resource requests by status"><Chart data={count(s.requests, (r) => r.status)} /></Panel>
      </div>
      <Panel title="Audit trail" description="Last 150 records shown; the export holds every record you are allowed to see. Entries cannot be edited or deleted from the app." className="mt-6" actions={<AuditExport people={s.profiles} userId={user.id} />}>
        <DataTable
          rows={audit}
          rowKey={(a) => a.id}
          empty="No audit records yet."
          columns={[
            { header: "When", cell: (a) => <span className="font-mono text-xs text-muted-foreground">{timeAgo(a.created_at, now)}</span> },
            { header: "Action", cell: (a) => <span className="font-mono text-xs">{a.action}</span> },
            { header: "By", cell: (a) => who(a.actor_id) ?? a.actor_label ?? "–" },
            { header: "Record", cell: (a) => <span className="font-mono text-xs text-muted-foreground">{a.entity_type ?? ""} {a.entity_id?.slice(0, 8) ?? ""}</span> },
            { header: "Details", cell: (a) => <span className="block max-w-md truncate font-mono text-[11px] text-muted-foreground">{JSON.stringify(a.details)}</span> },
          ]}
        />
      </Panel>
    </div>
  );
}
