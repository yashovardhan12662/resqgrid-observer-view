/** Safe readers for loosely typed tool results shown in the interface. */
export type Loose = Record<string, unknown>;

export function asObj(v: unknown): Loose {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v));
}
export function asList(v: unknown): Loose[] {
  return Array.isArray(v) ? v.map(asObj) : [];
}
export function asNum(v: unknown): number {
  return typeof v === "number" ? v : 0;
}
export function asStr(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
}
