import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

/** Shown to a signed-in person who has not been granted a role yet. */
export function AwaitingAccess({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);

  async function checkAgain() {
    setChecking(true);
    await queryClient.invalidateQueries({ queryKey: ["snapshot"] });
    setChecking(false);
  }

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="w-full max-w-md rounded-md border border-border bg-card p-8">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Access pending</p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight">Waiting for an emergency manager</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You are signed in as {email}, but this account has no role yet. An emergency manager needs to grant you one in System Settings before you can see operational data.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={checkAgain} disabled={checking}>{checking ? "Checking…" : "Check again"}</Button>
          <Button variant="outline" onClick={signOut}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}
