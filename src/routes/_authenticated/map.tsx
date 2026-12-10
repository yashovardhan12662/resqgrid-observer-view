import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MapPanel } from "@/components/resq/MapPanel";
import { useOps } from "@/components/resq/me";
import { NativeSelect, PageHeader } from "@/components/resq/ui";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/map")({
  head: () => pageHead("Live Emergency Map", "Disasters, affected areas, camps, hospitals, warehouses, suppliers, vehicles, blocked roads and delivery routes."),
  component: MapPage,
});

function MapPage() {
  const { snapshot, disaster } = useOps();
  const [selected, setSelected] = useState(disaster?.id ?? "");
  return (
    <div>
      <PageHeader
        title="Live Emergency Map"
        description="Click any marker for details. Roads are OpenStreetMap; scenario locations, closures and vehicle positions are simulated and labelled."
        actions={
          <div className="w-64">
            <NativeSelect ariaLabel="Disaster" value={selected} onChange={setSelected}>
              <option value="">All active disasters</option>
              {snapshot.disasters.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </NativeSelect>
          </div>
        }
      />
      <MapPanel snapshot={snapshot} height="calc(100vh - 15rem)" {...(selected ? { disasterId: selected } : {})} />
    </div>
  );
}
