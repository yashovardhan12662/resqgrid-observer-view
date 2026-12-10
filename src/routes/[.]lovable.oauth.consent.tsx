import { createFileRoute, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/.lovable/oauth/consent")({
  // SSR has no localStorage session and would redirect signed-in users.
  ssr: false,
  validateSearch: (s: Record<string, unknown>) => ({
    authorization_id: typeof s["authorization_id"] === "string" ? s["authorization_id"] : "",
  }),
  head: () => ({ meta: [{ title: "Connect an assistant — RESQGRID AI" }, { name: "robots", content: "noindex" }] }),
  beforeLoad: async ({ search, location }) => {
    if (!search.authorization_id) throw new Error("This authorization link is missing its request id.");
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: "/auth", search: { next: location.pathname + location.searchStr } });
    return { email: data.session.user.email ?? "your account" };
  },
  loader: async ({ location, context }) => {
    const authorizationId = new URLSearchParams(location.searchStr).get("authorization_id") ?? "";
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error) throw error;
    const immediate = "redirect_url" in data ? data.redirect_url : undefined;
    if (immediate && !("client" in data)) throw redirect({ href: immediate });
    return { details: data, email: context.email };
  },
  component: Consent,
  errorComponent: ConsentError,
});

function scopeLabel(scope: string): string {
  if (scope === "email") return "Share your email address";
  if (scope === "profile" || scope === "openid") return "Share your basic profile";
  return `Additional permission requested: ${scope}`;
}

function ConsentError({ error }: ErrorComponentProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-md border border-border bg-card p-8">
        <h1 className="text-lg font-semibold">This connection request could not be loaded</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error instanceof Error ? error.message : "The request may have expired."} Start the connection again from your assistant.</p>
      </div>
    </main>
  );
}

function Consent() {
  const { details, email } = Route.useLoaderData();
  const { authorization_id } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const client = "client" in details ? details.client : undefined;
  const clientName = client?.name ?? "An assistant";
  const scopes = "scope" in details && typeof details.scope === "string" ? details.scope.split(" ").filter(Boolean) : [];
  const redirectUri = "redirect_uri" in details && typeof details.redirect_uri === "string" ? details.redirect_uri : null;

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const { data, error: failure } = approve
      ? await supabase.auth.oauth.approveAuthorization(authorization_id)
      : await supabase.auth.oauth.denyAuthorization(authorization_id);
    if (failure) {
      setBusy(false);
      setError(failure.message);
      return;
    }
    const target = data?.redirect_url;
    if (!target) {
      setBusy(false);
      setError("The authorization server did not return a redirect.");
      return;
    }
    window.location.href = target;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-md border border-border bg-card p-8">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">RESQGRID AI</p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight">Connect {clientName} to RESQGRID AI</h1>
        <p className="mt-2 text-sm text-muted-foreground">Signed in as {email}.</p>
        <p className="mt-4 text-sm">{clientName} will be able to call this app's tools as you: read operational data, and take the actions your role allows.</p>
        <ul className="mt-4 space-y-1.5 text-sm text-muted-foreground">
          {[...new Set(scopes.map(scopeLabel))].map((label) => (
            <li key={label}>• {label}</li>
          ))}
          <li>• Relief orders still need approval from an emergency manager inside the app.</li>
          <li>• This does not bypass this app's permissions or backend policies.</li>
        </ul>
        {redirectUri ? <p className="mt-4 break-all font-mono text-[11px] text-muted-foreground">Returns to: {redirectUri}</p> : null}
        {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Button variant="outline" disabled={busy} onClick={() => decide(false)}>Cancel connection</Button>
          <Button disabled={busy} onClick={() => decide(true)}>Approve</Button>
        </div>
      </div>
    </main>
  );
}
