/** One granted role, as stored in `user_roles`. */
export interface RoleRow {
  user_id: string;
  role: string;
  camp_id: string | null;
}

/**
 * What one account may do on screen. Mirrors the database rules, which stay the
 * authority: a manager confirms any delivery, a field recipient only for their assigned camp.
 */
export function accessOf(rows: readonly RoleRow[], userId: string) {
  const own = rows.filter((r) => r.user_id === userId);
  const roles = own.map((r) => r.role);
  const isManager = roles.includes("emergency_manager");
  const recipientCampId = own.find((r) => r.role === "field_recipient")?.camp_id ?? null;
  const canConfirmFor = (campId: string | undefined) => isManager || (recipientCampId !== null && recipientCampId === campId);
  return { roles, isManager, canOperate: isManager || roles.includes("logistics_coordinator"), recipientCampId, canConfirmFor };
}

/** Replaces database refusals with a sentence a person can act on. */
export function friendlyError(message: string): string {
  if (/row-level security|permission denied|Not authorised/i.test(message)) return "Your role does not allow this action.";
  return message;
}

export function formatNumber(n: number | null | undefined, digits = 0): string {
  return n === null || n === undefined ? "–" : n.toLocaleString("en-IN", { maximumFractionDigits: digits });
}

/** Short relative time; empty until the clock is known (`now === 0` before the first tick). */
export function timeAgo(iso: string | null | undefined, now: number): string {
  if (!iso || now === 0) return "";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
