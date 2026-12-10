import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import type { Snapshot } from "@/lib/resq/data";
import type { ExtraRoute } from "./LiveMap";

const LiveMap = lazy(() => import("./LiveMap"));

/** The map uses browser-only code, so it loads after the page is on screen. */
export function MapPanel(props: { snapshot: Snapshot; disasterId?: string; extraRoutes?: ExtraRoute[]; height?: string }) {
  const placeholder = <div className="grid place-items-center rounded-md border border-border bg-card font-mono text-xs uppercase tracking-wider text-muted-foreground" style={{ height: props.height ?? "70vh" }}>Loading map…</div>;
  return (
    <ClientOnly fallback={placeholder}>
      <Suspense fallback={placeholder}>
        <LiveMap {...props} />
      </Suspense>
    </ClientOnly>
  );
}
