import { createFileRoute } from "@tanstack/react-router";
import { useOps } from "@/components/resq/me";
import { DataTable, PageHeader, Panel, SimBadge, StatusBadge } from "@/components/resq/ui";
import { fmt } from "@/lib/resq/data";
import { haversineKm } from "@/lib/resq/geo";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/areas")({
  head: () => pageHead("Affected Areas", "Areas affected by each emergency with population, risk level and nearby shelters."),
  component: AreasPage,
});

function AreasPage() {
  const { snapshot } = useOps();
  return (
    <div>
      <PageHeader title="Affected Areas" description="Population figures are estimates. Nearby shelters are within 6 km in a straight line, which does not confirm road access." />
      <Panel title="Areas">
        <DataTable
          rows={snapshot.areas}
          rowKey={(a) => a.id}
          empty="No affected areas recorded."
          columns={[
            { header: "Area", cell: (a) => <div><p className="font-medium">{a.name}</p><p className="text-xs text-muted-foreground">{snapshot.disasters.find((d) => d.id === a.disaster_id)?.name}</p></div> },
            { header: "Risk", cell: (a) => <StatusBadge status={a.risk_level} /> },
            { header: "Residents", align: "right", cell: (a) => fmt(a.population) },
            { header: "Radius (km)", align: "right", cell: (a) => fmt(a.radius_km, 1) },
            { header: "Coordinates", cell: (a) => <span className="font-mono text-xs">{a.lat.toFixed(4)}, {a.lng.toFixed(4)}</span> },
            { header: "Nearby shelters", cell: (a) => {
              const near = snapshot.camps.filter((c) => c.disaster_id === a.disaster_id && c.status !== "closed" && haversineKm([a.lat, a.lng], [c.lat, c.lng]) <= 6);
              return near.length > 0 ? <span className="text-xs">{near.map((c) => c.name).join(", ")}</span> : <span className="text-xs text-destructive">None within 6 km</span>;
            } },
            { header: "", cell: (a) => <SimBadge show={a.is_simulated} /> },
          ]}
        />
      </Panel>
    </div>
  );
}
