import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import type { ExtraRoute } from "@/components/resq/LiveMap";
import { MapPanel } from "@/components/resq/MapPanel";
import { useOps } from "@/components/resq/me";
import { DataTable, Field, NativeSelect, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { fmt, friendlyError, useTool, type ToolResult } from "@/lib/resq/data";
import { parseGeometry } from "@/lib/resq/geo";
import { pageHead } from "@/lib/resq/head";
import { asList, asNum, asStr } from "@/lib/resq/read";

export const Route = createFileRoute("/_authenticated/routes")({
  head: () => pageHead("Route Optimization", "Route candidates around reported road closures, with known hazards and confidence."),
  component: RoutesPage,
});

const TONES = ["signal", "warning", "muted", "muted"] as const;

function RoutesPage() {
  const { snapshot: s, disaster, canOperate, user } = useOps();
  const { call, busy } = useTool();
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(s.warehouses[0]?.id ?? "");
  const [to, setTo] = useState(s.camps[0]?.id ?? "");
  const [result, setResult] = useState<ToolResult | null>(null);
  const [closure, setClosure] = useState({ name: "", reason: "", lat: "17.3890", lng: "78.5050", radius: "0.5" });
  const candidates = asList(result?.["routes"]);
  const extra: ExtraRoute[] = candidates.map((r, i) => ({ id: `candidate-${i}`, label: `Candidate ${i + 1}: ${fmt(asNum(r["distance_km"]), 1)} km, ${fmt(asNum(r["estimated_duration_min"]))} min`, geometry: parseGeometry(r["route_geometry"]), tone: asList(r["known_hazards"]).length > 0 ? "danger" : (TONES[i] ?? "muted") }));

  async function plan() {
    const wh = s.warehouses.find((w) => w.id === from);
    const camp = s.camps.find((c) => c.id === to);
    if (!wh || !camp) return;
    setResult(await call("find_safe_routes", { origin: { lat: wh.lat, lng: wh.lng }, destination: { lat: camp.lat, lng: camp.lng }, vehicle_type: "truck" }));
  }

  async function reportClosure() {
    const { error } = await supabase.from("road_closures").insert({ name: closure.name, reason: closure.reason, lat: Number(closure.lat), lng: Number(closure.lng), radius_km: Math.min(5, Math.max(0.1, Number(closure.radius) || 0.5)), disaster_id: disaster?.id ?? null, source: "command centre report", is_simulated: disaster?.is_simulated ?? false });
    if (error) return void toast.error(friendlyError(error.message));
    await supabase.from("audit_logs").insert({ actor_id: user.id, action: "road_closure.reported", entity_type: "road_closure", details: { name: closure.name } });
    toast.success("Closure reported. Run a monitoring check to replan affected deliveries.");
    setClosure((c) => ({ ...c, name: "", reason: "" }));
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
  }

  async function setActive(id: string, active: boolean) {
    const { error } = await supabase.from("road_closures").update({ active }).eq("id", id);
    if (error) toast.error(friendlyError(error.message));
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
  }

  return (
    <div>
      <PageHeader title="Route Optimization" description="Routes follow OpenStreetMap roads and are checked against reported closures. No route is certified safe: verify conditions on the ground before dispatch." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-6">
          <Panel title="Plan route candidates" description="Runs find_safe_routes.">
            <div className="grid gap-4">
              <Field label="From warehouse"><NativeSelect value={from} onChange={setFrom}>{s.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</NativeSelect></Field>
              <Field label="To camp"><NativeSelect value={to} onChange={setTo}>{s.camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></Field>
              <Button disabled={busy !== null} onClick={plan}>{busy === "find_safe_routes" ? "Planning…" : "Find route candidates"}</Button>
            </div>
            {result ? (
              <ul className="mt-4 space-y-3">
                {candidates.map((r, i) => (
                  <li key={`${asStr(r["provider"])}-${i}`} className="rounded-md border border-border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">Candidate {i + 1}</span>
                      <span className="font-mono text-xs">{fmt(asNum(r["distance_km"]), 1)} km · {fmt(asNum(r["estimated_duration_min"]))} min</span>
                      <StatusBadge status={asList(r["known_hazards"]).length > 0 ? "critical" : "info"} label={`Confidence ${Math.round(asNum(r["route_confidence"]) * 100)}%`} />
                    </div>
                    {asList(r["known_hazards"]).length > 0 ? <p className="mt-1 text-xs text-destructive">Crosses: {asList(r["known_hazards"]).map((h) => asStr(h["name"])).join(", ")}</p> : null}
                    <p className="mt-1 text-xs text-muted-foreground">{asStr(r["verification_note"])}</p>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">{asStr(r["provider"])}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
          <Panel title="Reported road closures">
            <DataTable
              rows={s.closures}
              rowKey={(c) => c.id}
              empty="No closures reported."
              columns={[
                { header: "Closure", cell: (c) => <div><p className="font-medium">{c.name}</p><p className="max-w-56 text-xs text-muted-foreground">{c.reason}</p></div> },
                { header: "State", cell: (c) => <StatusBadge status={c.active ? "blocked" : "resolved"} label={c.active ? "active" : "cleared"} /> },
                { header: "", cell: (c) => <SimBadge show={c.is_simulated} /> },
                { header: "", cell: (c) => (canOperate ? <Button size="sm" variant="outline" onClick={() => setActive(c.id, !c.active)}>{c.active ? "Mark cleared" : "Reactivate"}</Button> : null) },
              ]}
            />
            {canOperate ? (
              <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                <Field label="Closure name"><Input value={closure.name} onChange={(e) => setClosure({ ...closure, name: e.target.value })} /></Field>
                <Field label="Reason"><Input value={closure.reason} onChange={(e) => setClosure({ ...closure, reason: e.target.value })} /></Field>
                <Field label="Latitude"><Input inputMode="decimal" value={closure.lat} onChange={(e) => setClosure({ ...closure, lat: e.target.value })} /></Field>
                <Field label="Longitude"><Input inputMode="decimal" value={closure.lng} onChange={(e) => setClosure({ ...closure, lng: e.target.value })} /></Field>
                <Field label="Radius (km)"><Input inputMode="decimal" value={closure.radius} onChange={(e) => setClosure({ ...closure, radius: e.target.value })} /></Field>
                <div className="flex items-end"><Button variant="outline" disabled={closure.name.length < 3} onClick={reportClosure}>Report closure</Button></div>
              </div>
            ) : null}
          </Panel>
        </div>
        <Panel title="Route map" description="Teal: best candidate. Amber and grey: alternatives. Red: crosses a reported closure.">
          <MapPanel snapshot={s} extraRoutes={extra} height="640px" {...(disaster ? { disasterId: disaster.id } : {})} />
        </Panel>
      </div>
    </div>
  );
}
