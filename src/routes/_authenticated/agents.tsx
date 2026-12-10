import { createFileRoute } from "@tanstack/react-router";
import { useOps } from "@/components/resq/me";
import { PageHeader, Panel, StatusBadge } from "@/components/resq/ui";
import { WorkflowPanel } from "@/components/resq/WorkflowPanel";
import { AGENTS, agentName } from "@/lib/resq/agents/definitions";
import { timeAgo, useNow } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";

export const Route = createFileRoute("/_authenticated/agents")({
  head: () => pageHead("AI Agent Monitoring", "The seven specialised agents, their tools, recent runs and hand-off messages."),
  component: AgentsPage,
});

function AgentsPage() {
  const { snapshot: s, disaster, canOperate } = useOps();
  const now = useNow(30000);
  return (
    <div>
      <PageHeader title="AI Agent Monitoring" description="Agents call the same tools the MCP server exposes. Tools produce every number and decision; the model only writes the explanation, and a rule-based summary is used when the model is unavailable." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {AGENTS.map((a, i) => {
          const last = s.executions.find((e) => e.agent_key === a.key);
          return (
            <article key={a.key} className="rounded-md border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-xs text-primary">{String(i + 1).padStart(2, "0")}</span>
                <StatusBadge status={last?.status ?? "low"} label={last?.status ?? "idle"} />
              </div>
              <h2 className="mt-2 text-sm font-semibold">{a.name}</h2>
              <p className="text-xs text-muted-foreground">{a.role}</p>
              <ul className="mt-3 flex flex-wrap gap-1">
                {a.tools.map((t) => <li key={t} className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{t}</li>)}
              </ul>
              {last ? <p className="mt-3 font-mono text-[10px] text-muted-foreground">Last ran {timeAgo(last.started_at, now)} · attempt {last.attempts}</p> : null}
            </article>
          );
        })}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <WorkflowPanel snapshot={s} canOperate={canOperate} disasterId={disaster?.id} />
        <Panel title="Agent hand-offs" description="Messages passed between agents, newest first.">
          {s.messages.length === 0 ? <p className="text-sm text-muted-foreground">No messages yet.</p> : (
            <ul className="space-y-3">
              {s.messages.slice(0, 25).map((m) => (
                <li key={m.id} className="border-l-2 border-border pl-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-signal">{agentName(m.from_agent)} → {m.to_agent === "emergency_manager" ? "Emergency manager" : agentName(m.to_agent)}</p>
                  <p className="mt-1 text-sm">{m.content}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{timeAgo(m.created_at, now)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
