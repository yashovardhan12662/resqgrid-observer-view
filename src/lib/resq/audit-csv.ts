/** Turns audit records into a CSV file a spreadsheet can open safely. */

export interface AuditRow {
  id: string;
  created_at: string;
  action: string;
  actor_id: string | null;
  actor_label: string | null;
  entity_type: string | null;
  entity_id: string | null;
  details: unknown;
}

export interface AuditPerson {
  id: string;
  display_name: string | null;
  email: string | null;
}

export const AUDIT_CSV_HEADER = ["Time (UTC)", "Action", "By", "Email", "Account id", "Record type", "Record id", "Details", "Entry id"] as const;

/**
 * Quotes a value for CSV. Text a person typed (names, notes) can start with = + - @,
 * which a spreadsheet would run as a formula, so those cells get a leading apostrophe.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) || safe !== value ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function auditCsv(rows: readonly AuditRow[], people: readonly AuditPerson[]): string {
  const byId = new Map(people.map((p) => [p.id, p]));
  const lines = [AUDIT_CSV_HEADER.join(",")];
  for (const r of rows) {
    const person = r.actor_id ? byId.get(r.actor_id) : undefined;
    const cells = [
      new Date(r.created_at).toISOString(),
      r.action,
      person?.display_name ?? r.actor_label ?? "",
      person?.email ?? "",
      r.actor_id ?? "",
      r.entity_type ?? "",
      r.entity_id ?? "",
      r.details === null || r.details === undefined ? "" : JSON.stringify(r.details),
      r.id,
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  // The leading mark makes Excel read the file as UTF-8, so names in any script stay readable.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function auditCsvFilename(now: Date): string {
  return `resqgrid-audit-trail-${now.toISOString().slice(0, 19).replaceAll(":", "")}Z.csv`;
}
