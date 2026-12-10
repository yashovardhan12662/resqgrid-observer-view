import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  critical: "border-destructive/50 bg-destructive/15 text-destructive",
  danger: "border-destructive/50 bg-destructive/15 text-destructive",
  warning: "border-warning/50 bg-warning/15 text-warning",
  success: "border-success/50 bg-success/15 text-success",
  info: "border-info/50 bg-info/15 text-info",
  neutral: "border-border bg-muted text-muted-foreground",
};

const STATUS_TONE: Record<string, keyof typeof TONE> = {
  critical: "critical", high: "warning", moderate: "info", medium: "info", low: "neutral",
  active: "critical", monitoring: "info", contained: "success", closed: "neutral",
  open: "warning", allocated: "info", fulfilled: "success", cancelled: "neutral",
  available: "success", in_transit: "info", maintenance: "neutral", incident: "critical",
  blocked: "critical", arrived: "warning", delivered: "success", failed: "critical",
  proposed: "neutral", pending_approval: "warning", pending: "warning", approved: "success", rejected: "critical", reserved: "info", dispatched: "info",
  operational: "success", limited: "warning",
  verified: "success", unverified: "critical",
  running: "info", awaiting_approval: "warning", completed: "success", waiting: "warning",
  success: "success", error: "critical",
  in_stock: "success", out_of_stock: "critical", expiring_soon: "warning", expired: "critical",
  resolved: "success", full: "warning",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = STATUS_TONE[status] ?? "neutral";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wide whitespace-nowrap", TONE[tone])}>
      {label ?? status.replaceAll("_", " ")}
    </span>
  );
}

export function SimBadge({ show = true }: { show?: boolean }) {
  if (!show) return null;
  return <span className="inline-flex rounded-sm border border-dashed border-signal/60 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-signal">Simulated</span>;
}

export function PageHeader({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function StatCard({ label, value, hint, tone = "neutral" }: { label: string; value: ReactNode; hint?: string; tone?: "neutral" | "critical" | "warning" | "success" | "info" }) {
  const bar = { neutral: "bg-border", critical: "bg-destructive", warning: "bg-warning", success: "bg-success", info: "bg-info" }[tone];
  return (
    <div className="relative overflow-hidden rounded-md border border-border bg-card p-4">
      <span className={cn("absolute inset-y-0 left-0 w-1", bar)} />
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-2 font-mono text-3xl font-medium tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Panel({ title, description, actions, children, className }: { title: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-md border border-border bg-card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold uppercase tracking-wider">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  align?: "right";
}

export function DataTable<T>({ rows, columns, rowKey, empty }: { rows: readonly T[]; columns: readonly Column<T>[]; rowKey: (row: T) => string; empty: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider whitespace-nowrap text-muted-foreground">
            {columns.map((c, i) => (
              <th key={`${c.header}-${i}`} scope="col" className={cn("px-4 py-2 font-medium", c.align === "right" && "text-right")}>{c.header === "" ? <span className="sr-only">Details</span> : c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
              {columns.map((c, i) => (
                <td key={`${c.header}-${i}`} className={cn("px-4 py-2 align-middle", c.align === "right" && "text-right font-mono tabular-nums")}>{c.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-xs font-medium text-muted-foreground">
      <span className="mb-1 block uppercase tracking-wider">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] normal-case tracking-normal">{hint}</span> : null}
    </label>
  );
}

export function NativeSelect({ value, onChange, children, ariaLabel }: { value: string; onChange: (value: string) => void; children: ReactNode; ariaLabel?: string }) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
    >
      {children}
    </select>
  );
}

export function Meter({ value, label, tone = "info" }: { value: number; label: string; tone?: "info" | "warning" | "critical" | "success" }) {
  const color = { info: "bg-info", warning: "bg-warning", critical: "bg-destructive", success: "bg-success" }[tone];
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-[width] duration-700", color)} style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  );
}

export function JsonBlock({ value }: { value: unknown }) {
  return <pre className="max-h-96 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">{JSON.stringify(value, null, 2)}</pre>;
}

export function RouteError({ message }: { message: string }) {
  return (
    <div role="alert" className="mx-auto max-w-md py-24 text-center">
      <h1 className="text-lg font-semibold">This page could not load</h1>
      <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      <Link to="/dashboard" className="mt-6 inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Back to the command centre</Link>
    </div>
  );
}
