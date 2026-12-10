import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, BarChart3, Bot, Boxes, Building2, ClipboardCheck, Gauge, LogOut, Map as MapIcon, MapPinned, Navigation, PackageSearch, Settings, Siren, Tent, TrendingUp, Truck, Workflow, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ROLE_LABEL, rolesOf, useLiveSync, useSnapshot } from "@/lib/resq/data";

const NAV = [
  { group: "Overview", items: [
    { to: "/dashboard", label: "Command Centre", icon: Gauge },
    { to: "/map", label: "Live Map", icon: MapIcon },
  ] },
  { group: "Situation", items: [
    { to: "/disasters", label: "Disasters", icon: Siren },
    { to: "/areas", label: "Affected Areas", icon: MapPinned },
    { to: "/camps", label: "Relief Camps", icon: Tent },
    { to: "/demand", label: "Demand", icon: TrendingUp },
  ] },
  { group: "Supply", items: [
    { to: "/suppliers", label: "Suppliers", icon: Building2 },
    { to: "/inventory", label: "Inventory", icon: Boxes },
    { to: "/allocation", label: "Allocation", icon: Workflow },
  ] },
  { group: "Logistics", items: [
    { to: "/routes", label: "Routes", icon: Navigation },
    { to: "/fleet", label: "Fleet", icon: Truck },
    { to: "/deliveries", label: "Deliveries", icon: PackageSearch },
    { to: "/approvals", label: "Approvals", icon: ClipboardCheck },
  ] },
  { group: "System", items: [
    { to: "/agents", label: "AI Agents", icon: Bot },
    { to: "/tools", label: "Tool Explorer", icon: Wrench },
    { to: "/analytics", label: "Analytics", icon: BarChart3 },
    { to: "/settings", label: "Settings", icon: Settings },
  ] },
] as const;

export function AppShell({ user, children }: { user: { id: string; email: string }; children: ReactNode }) {
  useLiveSync();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { roles } = rolesOf(snapshot, user.id);
  const pending = snapshot.approvals.filter((a) => a.status === "pending").length;

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-dvh bg-background text-foreground lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[2000] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground">Skip to main content</a>
      <aside className="border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 py-4">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="size-7" />
            <span className="font-mono text-[13px] font-semibold tracking-[0.2em]">RESQGRID</span>
          </Link>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-success">
            <Activity className="size-3" aria-hidden="true" /> Live
          </span>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-2 pb-3 lg:block lg:space-y-4 lg:overflow-visible">
          {NAV.map((section) => (
            <div key={section.group} className="flex gap-1 lg:block">
              <p className="hidden px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground lg:block">{section.group}</p>
              {section.items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm lg:min-h-0 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium border-l-2 border-primary" }}
                >
                  <item.icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">{item.label}</span>
                  {item.to === "/approvals" && pending > 0 ? (
                    <span className="ml-auto rounded-sm bg-primary px-1.5 font-mono text-[10px] font-semibold text-primary-foreground">{pending}<span className="sr-only"> waiting for approval</span></span>
                  ) : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="flex items-center justify-between gap-3 border-t border-sidebar-border px-4 py-2 lg:block lg:py-3">
          <div className="min-w-0">
          <p className="truncate text-xs">{user.email}</p>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">{roles.map((r) => ROLE_LABEL[r] ?? r).join(", ") || "No role"}</p>
          </div>
          <button type="button" onClick={signOut} className="flex min-h-11 shrink-0 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground lg:mt-2 lg:min-h-0">
            <LogOut className="size-3.5" aria-hidden="true" /> Sign out
          </button>
        </div>
      </aside>
      <main id="main-content" tabIndex={-1} className="min-w-0 px-4 py-6 outline-hidden sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
