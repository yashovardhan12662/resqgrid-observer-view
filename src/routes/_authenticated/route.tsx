import { createFileRoute, Outlet, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import { AppShell } from "@/components/resq/AppShell";
import { AwaitingAccess } from "@/components/resq/AwaitingAccess";
import { RouteError } from "@/components/resq/ui";
import { supabase } from "@/integrations/supabase/client";
import { rolesOf, snapshotQuery, useSnapshot } from "@/lib/resq/data";

export const Route = createFileRoute("/_authenticated")({
  // The session lives in the browser, so the gate runs there.
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    return { user: { id: data.user.id, email: data.user.email ?? "Signed in" } };
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(snapshotQuery),
  component: AuthenticatedLayout,
  errorComponent: LayoutError,
  notFoundComponent: LayoutNotFound,
  pendingComponent: LayoutPending,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  const snapshot = useSnapshot();
  // Reading is enforced by the database; this only replaces empty pages with an explanation.
  if (rolesOf(snapshot, user.id).roles.length === 0) return <AwaitingAccess email={user.email} />;
  return (
    <AppShell user={user}>
      <Outlet />
    </AppShell>
  );
}

function LayoutError({ error }: ErrorComponentProps) {
  return <RouteError message={error instanceof Error ? error.message : "Something went wrong."} />;
}

function LayoutNotFound() {
  return <RouteError message="That page does not exist." />;
}

function LayoutPending() {
  return <div className="flex min-h-screen items-center justify-center bg-background font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">Loading operations…</div>;
}
