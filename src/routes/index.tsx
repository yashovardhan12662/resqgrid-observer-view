import { createFileRoute, Link } from "@tanstack/react-router";
import { AGENTS } from "@/lib/resq/agents/definitions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "RESQGRID AI — Emergency response and relief supply coordination" },
      { name: "description", content: "Monitor emergencies, estimate demand, find suppliers, allocate stock, plan routes and track deliveries with seven AI agents and human approval." },
      { property: "og:title", content: "RESQGRID AI — Emergency response and relief supply coordination" },
      { property: "og:description", content: "Seven AI agents coordinate relief supplies through a shared tool server, with a human approving every order." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const CAPABILITIES = [
  ["Detect", "Weather and disaster monitoring with a transparent risk score."],
  ["Estimate", "Camp-by-camp demand from head counts and planning rations."],
  ["Source", "Supplier matching on recorded stock, price and reliability."],
  ["Allocate", "Fair distribution with a guaranteed minimum share per camp."],
  ["Route", "Road routes planned around reported closures, never labelled safe."],
  ["Approve", "Nothing is bought, reserved or dispatched without a manager."],
] as const;

function Index() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="font-mono text-sm font-semibold tracking-[0.2em]">RESQGRID AI</span>
        </div>
        <Link to="/dashboard" className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-accent">
          Sign in
        </Link>
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-24">
        <section className="grid gap-10 border-y border-border py-16 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:py-24">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-primary">Emergency response · Supply chain coordination</p>
            <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              Get the right supplies to the right camp, while the roads are still open.
            </h1>
            <p className="mt-5 max-w-xl text-base text-muted-foreground">
              RESQGRID AI watches an emergency, works out what each relief camp needs, finds stock, plans routes around reported closures and tracks every delivery. Seven specialised agents do the groundwork. A person approves every order.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/dashboard" className="rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                Open the command centre
              </Link>
              <Link to="/map" className="rounded-md border border-border px-5 py-2.5 text-sm font-medium hover:bg-accent">
                View the live map
              </Link>
            </div>
            <p className="mt-6 text-xs text-muted-foreground">
              Includes a demonstration scenario, a simulated flood in Hyderabad. Simulated data is labelled throughout.
            </p>
          </div>
          <ol className="space-y-px overflow-hidden rounded-md border border-border bg-border">
            {AGENTS.map((agent, i) => (
              <li key={agent.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 bg-card px-4 py-3">
                <span className="font-mono text-xs text-primary">{String(i + 1).padStart(2, "0")}</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{agent.name}</p>
                  <p className="text-xs text-muted-foreground">{agent.role}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section className="grid gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-2 lg:grid-cols-3 mt-12">
          {CAPABILITIES.map(([title, text]) => (
            <div key={title} className="bg-card p-5">
              <h2 className="font-mono text-xs uppercase tracking-[0.2em] text-signal">{title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{text}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
