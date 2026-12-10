import { getRouteApi } from "@tanstack/react-router";
import { pickCurrentDisaster } from "@/lib/resq/current";
import { rolesOf, useSnapshot } from "@/lib/resq/data";

const layout = getRouteApi("/_authenticated");

/** The signed-in user, their roles and the current operational data. */
export function useOps() {
  const { user } = layout.useRouteContext();
  const snapshot = useSnapshot();
  const disaster = pickCurrentDisaster(snapshot.disasters, snapshot.camps);
  return { user, snapshot, disaster, ...rolesOf(snapshot, user.id) };
}
