import { pickCurrentDisaster } from "@/lib/resq/current";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useMemo, useState } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer } from "react-leaflet";
import { deliveryPhase, deliveryPosition } from "@/lib/resq/delivery";
import { parseGeometry, type LatLng } from "@/lib/resq/geo";
import { fmt, useNow, type Snapshot } from "@/lib/resq/data";

export interface ExtraRoute {
  id: string;
  label: string;
  geometry: LatLng[];
  tone: "signal" | "warning" | "danger" | "muted";
}

const LAYERS = [
  ["disasters", "Disasters", "var(--color-destructive)", "D"],
  ["areas", "Affected areas", "var(--color-warning)", ""],
  ["camps", "Relief camps", "var(--color-success)", "C"],
  ["hospitals", "Hospitals", "var(--color-foreground)", "H"],
  ["warehouses", "Warehouses", "var(--color-info)", "W"],
  ["suppliers", "Suppliers", "var(--color-signal)", "S"],
  ["vehicles", "Vehicles", "var(--color-primary)", "V"],
  ["closures", "Blocked roads", "var(--color-destructive)", "✕"],
  ["routes", "Delivery routes", "var(--color-info)", ""],
] as const;
type LayerKey = (typeof LAYERS)[number][0];

function icon(letter: string, color: string, size = 22) {
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div class="resq-marker" style="width:${size}px;height:${size}px;background:${color}">${letter}</div>`,
  });
}

export default function LiveMap({ snapshot, disasterId, extraRoutes = [], height = "70vh" }: { snapshot: Snapshot; disasterId?: string; extraRoutes?: ExtraRoute[]; height?: string }) {
  const now = useNow(1000);
  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({ disasters: true, areas: true, camps: true, hospitals: true, warehouses: true, suppliers: true, vehicles: true, closures: true, routes: true });
  const icons = useMemo(() => Object.fromEntries(LAYERS.map(([key, , color, letter]) => [key, icon(letter, color)])), []);
  const disasters = snapshot.disasters.filter((d) => d.status !== "closed" && (!disasterId || d.id === disasterId));
  const focus = pickCurrentDisaster(disasters, snapshot.camps);
  const center: LatLng = focus ? [focus.lat, focus.lng] : [17.385, 78.4867];
  const inScope = <T extends { disaster_id: string | null }>(rows: T[]) => rows.filter((r) => !disasterId || r.disaster_id === disasterId);
  const active = snapshot.deliveries.filter((d) => d.status === "in_transit" || d.status === "blocked");
  const product = (id: string) => snapshot.products.find((p) => p.id === id);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-2">
        {LAYERS.map(([key, label, color, letter]) => (
          <label key={key} className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" className="accent-primary" checked={visible[key]} onChange={(e) => setVisible((v) => ({ ...v, [key]: e.target.checked }))} />
            <span className="inline-grid size-4 place-items-center rounded-full font-mono text-[9px] font-bold text-background" style={{ background: color }}>{letter}</span>
            {label}
          </label>
        ))}
      </div>
      <div role="region" aria-label="Map of the emergency area. Every item on it is also listed on the Disasters, Relief Camps, Suppliers, Fleet and Routes pages." className="overflow-hidden rounded-md border border-border" style={{ height }}>
        <MapContainer key={focus?.id ?? "none"} center={center} zoom={12} scrollWheelZoom className="size-full">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {visible.areas && inScope(snapshot.areas).map((a) => (
            <Circle key={a.id} center={[a.lat, a.lng]} radius={a.radius_km * 1000} pathOptions={{ className: a.risk_level === "critical" ? "resq-path-danger" : "resq-path-warning", weight: 1, fillOpacity: 0.18 }}>
              <Popup>
                <strong>{a.name}</strong><br />Risk: {a.risk_level}<br />Residents: {fmt(a.population)} (estimate){a.is_simulated ? <><br /><em>Simulated area</em></> : null}
              </Popup>
            </Circle>
          ))}
          {visible.closures && snapshot.closures.filter((c) => c.active).map((c) => (
            <Circle key={c.id} center={[c.lat, c.lng]} radius={c.radius_km * 1000} pathOptions={{ className: "resq-path-danger", weight: 2, dashArray: "4 4", fillOpacity: 0.35 }} />
          ))}
          {visible.routes && active.map((d) => {
            const route = snapshot.routes.find((r) => r.id === d.route_id);
            const geometry = parseGeometry(route?.geometry);
            if (geometry.length < 2) return null;
            return <Polyline key={d.id} positions={geometry} pathOptions={{ className: d.status === "blocked" ? "resq-line-danger" : "resq-line-info", weight: 3, opacity: 0.85, fill: false, ...(d.status === "blocked" ? { dashArray: "6 6" } : {}) }} />;
          })}
          {extraRoutes.map((r) => (
            <Polyline key={r.id} positions={r.geometry} pathOptions={{ className: `resq-line-${r.tone}`, weight: 4, opacity: 0.9, fill: false }}>
              <Popup>{r.label}</Popup>
            </Polyline>
          ))}
          {visible.disasters && disasters.map((d) => (
            <Marker key={d.id} title={`Disaster: ${d.name}`} alt={`Disaster: ${d.name}`} position={[d.lat, d.lng]} icon={icons["disasters"] ?? icon("D", "red")}>
              <Popup>
                <strong>{d.name}</strong><br />{d.disaster_type} · severity {d.severity}<br />Affected: {fmt(d.affected_population)} people<br />{d.is_simulated ? <em>Simulated event</em> : `Source: ${d.source}`}
              </Popup>
            </Marker>
          ))}
          {visible.camps && inScope(snapshot.camps).map((c) => (
            <Marker key={c.id} title={`Relief camp: ${c.name}`} alt={`Relief camp: ${c.name}`} position={[c.lat, c.lng]} icon={icons["camps"] ?? icon("C", "green")}>
              <Popup>
                <strong>{c.name}</strong><br />{fmt(c.population)} of {fmt(c.capacity)} people<br />Priority {c.priority}/5 · {c.status}<br />Open requests: {snapshot.requests.filter((r) => r.camp_id === c.id && r.status === "open").length}
              </Popup>
            </Marker>
          ))}
          {visible.hospitals && snapshot.hospitals.map((h) => (
            <Marker key={h.id} title={`Hospital: ${h.name}`} alt={`Hospital: ${h.name}`} position={[h.lat, h.lng]} icon={icons["hospitals"] ?? icon("H", "white")}>
              <Popup><strong>{h.name}</strong><br />{h.note}</Popup>
            </Marker>
          ))}
          {visible.warehouses && snapshot.warehouses.map((w) => (
            <Marker key={w.id} title={`Warehouse: ${w.name}`} alt={`Warehouse: ${w.name}`} position={[w.lat, w.lng]} icon={icons["warehouses"] ?? icon("W", "blue")}>
              <Popup>
                <strong>{w.name}</strong>{w.is_simulated ? <><br /><em>Simulated warehouse</em></> : null}
                {snapshot.inventory.filter((i) => i.warehouse_id === w.id).map((i) => (
                  <span key={i.id}><br />{product(i.product_id)?.name}: {fmt(i.quantity - i.reserved_quantity)} {product(i.product_id)?.unit}</span>
                ))}
              </Popup>
            </Marker>
          ))}
          {visible.suppliers && snapshot.suppliers.map((s) => (
            <Marker key={s.id} title={`Supplier: ${s.name}`} alt={`Supplier: ${s.name}`} position={[s.lat, s.lng]} icon={icons["suppliers"] ?? icon("S", "teal")}>
              <Popup><strong>{s.name}</strong><br />{s.operating_status} · {s.verification_status}<br />Reliability {s.reliability}</Popup>
            </Marker>
          ))}
          {visible.closures && snapshot.closures.filter((c) => c.active).map((c) => (
            <Marker key={c.id} title={`Blocked road: ${c.name}`} alt={`Blocked road: ${c.name}`} position={[c.lat, c.lng]} icon={icons["closures"] ?? icon("✕", "red")}>
              <Popup><strong>{c.name}</strong><br />{c.reason}<br />Source: {c.source}</Popup>
            </Marker>
          ))}
          {visible.vehicles && snapshot.vehicles.map((v) => {
            const d = active.find((x) => x.vehicle_id === v.id);
            const route = d ? snapshot.routes.find((r) => r.id === d.route_id) : undefined;
            const pos = d && now > 0 ? deliveryPosition(d, route?.geometry, now) : null;
            const phase = d && now > 0 ? deliveryPhase(d, now) : null;
            return (
              <Marker key={v.id} title={`Vehicle: ${v.name}`} alt={`Vehicle: ${v.name}`} position={pos ?? [v.lat, v.lng]} icon={icons["vehicles"] ?? icon("V", "orange")} zIndexOffset={d ? 500 : 0}>
                <Popup>
                  <strong>{v.name}</strong><br />{v.vehicle_type.replace("_", " ")} · {fmt(v.capacity_kg)} kg<br />Status: {phase ? phase.replace("_", " ") : v.status.replace("_", " ")}<br /><em>{d ? "Simulated GPS along the planned route" : "Last recorded position"}</em>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
    </div>
  );
}
