const SEVERITY_RANK: Record<string, number> = { critical: 4, high: 3, moderate: 2, low: 1 };

interface DisasterLike {
  id: string;
  status: string;
  severity: string;
  affected_population: number;
  created_at: string;
}

interface CampLike {
  disaster_id: string;
  status: string;
}

/**
 * The emergency the command centre works on: an open one with relief camps first,
 * then the most severe, then the one affecting most people, then the oldest.
 * Registering another emergency must not pull the screens away from the one being served.
 */
export function pickCurrentDisaster<D extends DisasterLike>(disasters: readonly D[], camps: readonly CampLike[]): D | undefined {
  const open = disasters.filter((d) => d.status !== "closed");
  const pool = open.length > 0 ? open : disasters;
  const campCount = (id: string) => camps.filter((c) => c.disaster_id === id && c.status !== "closed").length;
  return pool.toSorted(
    (a, b) =>
      Number(campCount(b.id) > 0) - Number(campCount(a.id) > 0) ||
      (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0) ||
      b.affected_population - a.affected_population ||
      a.created_at.localeCompare(b.created_at),
  )[0];
}
