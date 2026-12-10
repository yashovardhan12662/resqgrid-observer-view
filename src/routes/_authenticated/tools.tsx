import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useOps } from "@/components/resq/me";
import { DataTable, JsonBlock, PageHeader, Panel, StatusBadge } from "@/components/resq/ui";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { timeAgo, toolLogsQuery, useNow, useTool, type ToolResult } from "@/lib/resq/data";
import { pageHead } from "@/lib/resq/head";
import { asObj } from "@/lib/resq/read";
import { listToolsFn } from "@/lib/resq/resq.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/tools")({
  head: () => pageHead("MCP Tool Explorer", "Every tool the MCP server exposes, with its input schema, a test console and the execution history."),
  component: ToolsPage,
});

function example(schema: unknown, disasterId: string | undefined): string {
  const props = asObj(asObj(schema)["properties"]);
  const required = asObj(schema)["required"];
  const out: Record<string, unknown> = {};
  for (const key of Array.isArray(required) ? required : []) {
    if (typeof key !== "string") continue;
    const p = asObj(props[key]);
    const options = p["enum"];
    if (key === "disaster_id" && disasterId) out[key] = disasterId;
    else if (key === "latitude") out[key] = 17.385;
    else if (key === "longitude") out[key] = 78.4867;
    else if (Array.isArray(options)) out[key] = options[0];
    else if (p["type"] === "number" || p["type"] === "integer") out[key] = 1;
    else if (p["type"] === "array") out[key] = [];
    else if (p["type"] === "object") out[key] = {};
    else if (p["type"] === "boolean") out[key] = false;
    else out[key] = "";
  }
  return JSON.stringify(out, null, 2);
}

function ToolsPage() {
  const { disaster } = useOps();
  const listTools = useServerFn(listToolsFn);
  const tools = useSuspenseQuery({ queryKey: ["tools"], queryFn: () => listTools(), staleTime: Infinity }).data;
  const logs = useSuspenseQuery(toolLogsQuery).data;
  const { call, busy } = useTool();
  const now = useNow(15000);
  const [selected, setSelected] = useState(tools[0]?.name ?? "");
  const [input, setInput] = useState(() => example(tools[0]?.inputSchema, disaster?.id));
  const [result, setResult] = useState<ToolResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const tool = tools.find((t) => t.name === selected);
  const categories = [...new Set(tools.map((t) => t.category))];

  function pick(name: string) {
    setSelected(name);
    setResult(null);
    setParseError(null);
    setInput(example(tools.find((t) => t.name === name)?.inputSchema, disaster?.id));
  }

  async function run() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      setParseError("The input is not valid JSON.");
      return;
    }
    setParseError(null);
    setResult(await call(selected, asObj(parsed)));
  }

  return (
    <div>
      <PageHeader title="MCP Tool Explorer" description={`${tools.length} tools. Agents, connected assistants and this console all call the same tools; every call is logged below. Tools run as you, so your role limits what they can change.`} />
      <div className="grid gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <nav aria-label="Tools" className="max-h-[70vh] overflow-y-auto rounded-md border border-border bg-card p-2">
          {categories.map((category) => (
            <div key={category} className="mb-2">
              <p className="px-2 py-1 font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{category}</p>
              {tools.filter((t) => t.category === category).map((t) => (
                <button key={t.name} type="button" onClick={() => pick(t.name)} className={cn("flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left font-mono text-xs hover:bg-muted", t.name === selected && "bg-accent text-accent-foreground")}>
                  <span className="truncate">{t.name}</span>
                  {t.sensitive ? <span className="shrink-0 text-[9px] uppercase text-warning">guarded</span> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {tool ? (
          <Panel title={tool.title} description={tool.description} actions={<><StatusBadge status={tool.readOnly ? "info" : "warning"} label={tool.readOnly ? "read only" : "changes data"} /></>}>
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">Input schema</p>
                <JsonBlock value={tool.inputSchema} />
              </div>
              <div>
                <p className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">Input (JSON)</p>
                <Textarea aria-label="Tool input" rows={10} className="font-mono text-xs" value={input} onChange={(e) => setInput(e.target.value)} />
                {parseError ? <p role="alert" className="mt-1 text-xs text-destructive">{parseError}</p> : null}
                <Button className="mt-3" disabled={busy !== null} onClick={run}>{busy ? "Running…" : `Run ${tool.name}`}</Button>
              </div>
            </div>
            {result ? <div className="mt-4"><p className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">Result</p><JsonBlock value={result} /></div> : null}
          </Panel>
        ) : null}
      </div>
      <Panel title="Tool execution history" description="Last 150 calls from agents, connected assistants (MCP) and this console." className="mt-6">
        <DataTable
          rows={logs}
          rowKey={(l) => l.id}
          empty="No tool calls yet."
          columns={[
            { header: "When", cell: (l) => <span className="font-mono text-xs text-muted-foreground">{timeAgo(l.created_at, now)}</span> },
            { header: "Tool", cell: (l) => <span className="font-mono text-xs">{l.tool_name}</span> },
            { header: "Caller", cell: (l) => <StatusBadge status={l.source === "agent" ? "info" : l.source === "mcp" ? "warning" : "low"} label={l.source === "agent" ? (l.agent_key ?? "agent").replaceAll("_", " ") : l.source} /> },
            { header: "Result", cell: (l) => <StatusBadge status={l.status} /> },
            { header: "ms", align: "right", cell: (l) => l.duration_ms },
            { header: "Input / error", cell: (l) => <span className="block max-w-md truncate font-mono text-[11px] text-muted-foreground">{l.error ?? JSON.stringify(l.input)}</span> },
          ]}
        />
      </Panel>
    </div>
  );
}
