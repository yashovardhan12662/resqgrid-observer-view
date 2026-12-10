import { getRouteApi } from "@tanstack/react-router";
import { rolesOf, useSnapshot } from "@/lib/resq/data";

const layout = getRouteApi("/_authenticated");

/** The signed-in user, their roles and the current operational data. */
export function useOps() {
  const { user } = layout.useRouteContext();
  const snapshot = useSnapshot();
  const disaster = snapshot.disasters.find((d) => d.status !== "closed") ?? snapshot.disasters[0];
  return { user, snapshot, disaster, ...rolesOf(snapshot, user.id) };
}
