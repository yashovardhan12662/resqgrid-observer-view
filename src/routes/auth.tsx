import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";
import { oauthReturnPath } from "@/lib/oauth-return-path";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { next?: string } => {
    const next = s["next"];
    return typeof next === "string" && next.length > 0 ? { next } : {};
  },
  head: () => ({
    meta: [
      { title: "Sign in — RESQGRID AI" },
      { name: "description", content: "Sign in to the RESQGRID AI emergency command centre." },
      { property: "og:title", content: "Sign in — RESQGRID AI" },
      { property: "og:description", content: "Sign in to the RESQGRID AI emergency command centre." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const target = next ? oauthReturnPath(next) : "/dashboard";

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) window.location.replace(target);
    });
    return () => {
      cancelled = true;
    };
  }, [target]);

  async function signIn(provider: "google" | "lovable") {
    setBusy(provider);
    setError(null);
    // Return to this public page (keeping the destination), which then forwards a signed-in user.
    const returnTo = next ? `/auth?next=${encodeURIComponent(target)}` : "/auth";
    const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: new URL(returnTo, window.location.origin).href });
    if (result.redirected) return;
    if (result.error) {
      setBusy(null);
      setError("Sign-in did not complete. Please try again.");
      return;
    }
    if (target.startsWith("/.lovable/")) window.location.replace(target);
    else await navigate({ to: "/dashboard", replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-md border border-border bg-card p-8">
        <Link to="/" className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="font-mono text-sm font-semibold tracking-[0.2em]">RESQGRID AI</span>
        </Link>
        <h1 className="mt-8 text-xl font-semibold tracking-tight">Sign in to the command centre</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          New accounts start as read-only observers. An emergency manager grants operational roles.
        </p>
        <div className="mt-6 grid gap-3">
          <Button
            type="button"
            disabled={busy !== null}
            onClick={() => signIn("google")}
            className="h-10 justify-center gap-2.5 border border-[#8E918F] bg-[#131314] px-3 text-sm font-medium text-[#E3E3E3] hover:bg-[#1f1f20]"
          >
            <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="size-[18px]">
              <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
            </svg>
            Continue with Google
          </Button>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => signIn("lovable")} className="h-10 justify-center gap-2.5 px-3 text-sm font-medium">
            <LovableMark className="size-[18px]" />
            Continue with Lovable
          </Button>
        </div>
        {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
      </div>
    </div>
  );
}
