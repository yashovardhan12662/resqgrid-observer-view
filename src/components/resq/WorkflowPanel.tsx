import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { agentName, workflowSteps } from "@/lib/resq/agents/definitions";
import type { Snapshot } from "@/lib/resq/data";
import { advanceWorkflowFn, startWorkflowFn } from "@/lib/resq/resq.functions";
import { Panel, StatusBadge } from "./ui";

/** Starts and drives an agent workflow. Each step is a separate, checkpointed server call. */
export function WorkflowPanel({ snapshot, canOperate, disasterId, compact = false }: { snapshot: Snapshot; canOperate: boolean; disasterId: string | undefined; compact?: boolean }) {
  const start = useServerFn(startWorkflowFn);
  const advance = useServerFn(advanceWorkflowFn);
  const queryClient = useQueryClient();
  const [working, setWorking] = useState(false);
  const stop = useRef(false);
  useEffect(() => {
    stop.current = false;
    return () => {
      stop.current = true;
    };
  }, []);

  const run = snapshot.runs.find((r) => !disasterId || r.disaster_id === disasterId);
  const mode = run && typeof run.state === "object" && run.state !== null && !Array.isArray(run.state) && run.state["mode"] === "monitor" ? "monitor" : "full";
  const steps = workflowSteps(mode);
  const executions = run ? snapshot.executions.filter((e) => e.run_id === run.id) : [];
  const pendingForRun = run ? snapshot.orders.filter((o) => o.workflow_run_id === run.id && o.status === "pending_approval").length : 0;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["snapshot"] });

  async function drive(runId: string) {
    setWorking(true);
    try {
      for (let i = 0; i < 12 && !stop.current; i += 1) {
        const res = await advance({ data: { runId } });
        await refresh();
        if (!res.ok) {
          toast.error(res.error);
          break;
        }
        if (res.status !== "running") {
          if (res.status === "failed") toast.error(res.error ?? "A workflow step failed. You can retry it.");
          if (res.status === "awaiting_approval") toast.info("Waiting for the emergency manager's approval.");
          if (res.status === "completed") toast.success("Workflow completed.");
          break;
        }
      }
    } catch (error) {
      console.error(error);
      toast.error("The workflow could not continue. Please retry.");
    } finally {
      setWorking(false);
    }
  }

  async function begin(nextMode: "full" | "monitor") {
    if (!disasterId) return;
    setWorking(true);
    const res = await start({ data: { disasterId, mode: nextMode } }).catch(() => ({ ok: false as const, error: "The workflow could not start." }));
    if (!res.ok) {
      setWorking(false);
      toast.error(res.error);
      return;
    }
    await refresh();
    await drive(res.runId);
  }

  const unfinished = run && run.status !== "completed" && run.status !== "cancelled";
  return (
    <Panel
      title="Agent response workflow"
      description="Seven agents work in sequence through the shared tools. The run pauses for approval before anything is reserved or dispatched."
      actions={
        canOperate ? (
          <>
            {unfinished ? (
              <Button size="sm" disabled={working || (run.status === "awaiting_approval" && pendingForRun > 0)} onClick={() => drive(run.id)}>
                {working ? "Agents working…" : run.status === "failed" ? "Retry step" : run.status === "awaiting_approval" ? (pendingForRun > 0 ? `Waiting for ${pendingForRun} approval(s)` : "Continue after approval") : "Continue"}
              </Button>
            ) : null}
            <Button size="sm" variant={unfinished ? "outline" : "default"} disabled={working || !disasterId} onClick={() => begin("full")}>Start response run</Button>
            <Button size="sm" variant="outline" disabled={working || !disasterId} onClick={() => begin("monitor")}>Run monitoring check</Button>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">Observers can watch runs; a coordinator or manager starts them.</span>
        )
      }
    >
      {!run ? (
        <p className="text-sm text-muted-foreground">No workflow has run yet for this emergency.</p>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <StatusBadge status={run.status} />
            <span className="font-mono">Run {run.id.slice(0, 8)}</span>
            {run.status === "awaiting_approval" && pendingForRun > 0 ? <Link to="/approvals" className="text-primary underline underline-offset-2">Open the Approval Centre</Link> : null}
            {run.error ? <span className="text-destructive">{run.error}</span> : null}
          </div>
          <ol className="space-y-2">
            {steps.map((step, i) => {
              const exec = executions.find((e) => e.step === i);
              const status = exec?.status ?? (i === run.current_step && run.status === "awaiting_approval" ? "awaiting_approval" : "queued");
              return (
                <li key={`${step.agent}-${step.label}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-md border border-border/70 bg-background/40 p-3">
                  <span className="font-mono text-xs text-primary">{String(i + 1).padStart(2, "0")}</span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{step.label}</p>
                      <StatusBadge status={status} />
                      {exec?.status === "completed" ? <span className="font-mono text-[10px] uppercase text-muted-foreground">{exec.llm_used ? "AI-written summary" : "Rule-based summary"}</span> : null}
                    </div>
                    <p className="text-xs text-muted-foreground">{agentName(step.agent)}</p>
                    {exec && !compact && (exec.summary || exec.error) ? <p className="mt-2 text-sm leading-relaxed">{exec.error ?? exec.summary}</p> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Panel>
  );
}
