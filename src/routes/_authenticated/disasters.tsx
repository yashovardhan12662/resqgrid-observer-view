import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, JsonBlock, NativeSelect, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fmt, useTool, type ToolResult } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/disasters")({
  head: () => pageHead("Disaster Monitoring", "Active emergencies, risk assessment, weather alerts and registering a new event."),
  component: DisastersPage,
});

function DisastersPage() {
  const { snapshot, canOperate } = useOps();
  const { call, busy } = useTool();
  const [risk, setRisk] = useState<ToolResult | null>(null);
  const [alerts, setAlerts] = useState<ToolResult | null>(null);
  const [form, setForm] = useState({ name: "", disaster_type: "flood", severity: "moderate", lat: "17.385", lng: "78.4867", region: "", description: "", source: "", simulated: true });

  async function assess(id: string, lat: number, lng: number) {
    const [r, a] = await Promise.all([call("assess_disaster_risk", { disaster_id: id }), call("get_weather_alerts", { latitude: lat, longitude: lng, radius_km: 25 })]);
    setRisk(r);
    setAlerts(a);
  }

  async function register() {
    const res = await call("register_disaster", {
      name: form.name, disaster_type: form.disaster_type, severity: form.severity, description: form.description, source: form.source,
      location: { lat: Number(form.lat), lng: Number(form.lng), ...(form.region ? { region: form.region } : {}) }, is_simulated: form.simulated,
    }, { success: "Emergency registered." });
    if (res) setForm((f) => ({ ...f, name: "", description: "", source: "" }));
  }

  return (
    <div>
      <PageHeader title="Disaster Monitoring" description="Emergencies on record, with a transparent risk score built from weather, exposure and access reports." />
      <Panel title="Emergencies">
        <DataTable
          rows={snapshot.disasters}
          rowKey={(d) => d.id}
          empty="No emergencies registered."
          columns={[
            { header: "Event", cell: (d) => <div><p className="font-medium">{d.name}</p><p className="text-xs text-muted-foreground">{d.region} · source: {d.source}</p></div> },
            { header: "Type", cell: (d) => d.disaster_type.replace("_", " ") },
            { header: "Severity", cell: (d) => <StatusBadge status={d.severity} /> },
            { header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
            { header: "Affected", align: "right", cell: (d) => fmt(d.affected_population) },
            { header: "", cell: (d) => <SimBadge show={d.is_simulated} /> },
            { header: "", cell: (d) => <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => assess(d.id, d.lat, d.lng)}>Assess risk</Button> },
          ]}
        />
      </Panel>
      {risk ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Panel title="Risk assessment" description="Calculated by assess_disaster_risk."><JsonBlock value={risk} /></Panel>
          <Panel title="Weather alerts" description="Derived from forecast thresholds; not official warnings."><JsonBlock value={alerts} /></Panel>
        </div>
      ) : null}
      {canOperate ? (
        <Panel title="Register an emergency" description="Creates a new event and notifies the command centre." className="mt-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Type">
              <NativeSelect value={form.disaster_type} onChange={(v) => setForm({ ...form, disaster_type: v })}>
                {["flood", "earthquake", "cyclone", "wildfire", "supply_disruption", "other"].map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Severity">
              <NativeSelect value={form.severity} onChange={(v) => setForm({ ...form, severity: v })}>
                {["low", "moderate", "high", "critical"].map((t) => <option key={t} value={t}>{t}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Latitude"><Input inputMode="decimal" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} /></Field>
            <Field label="Longitude"><Input inputMode="decimal" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} /></Field>
            <Field label="Region"><Input value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} /></Field>
            <Field label="Source of report"><Input value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></Field>
            <div className="md:col-span-2"><Field label="Description"><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={form.simulated} onChange={(e) => setForm({ ...form, simulated: e.target.checked })} /> This is a drill or simulation</label>
            <Button disabled={busy !== null || form.name.length < 3 || form.source.length < 2} onClick={register}>Register emergency</Button>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
