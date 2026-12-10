# RESQGRID AI

A disaster-relief command centre: it tracks an emergency, estimates what each relief camp needs, finds stock and suppliers, plans allocations and routes, dispatches vehicles and records confirmed deliveries. Seven AI agents prepare the work; a person approves every order before anything is reserved, bought or dispatched.

The app ships with a **simulated** Hyderabad flood scenario. Simulated records are labelled as such on every screen.

## Stack

The original brief asked for Python, FastAPI, LangGraph, OR-Tools, Redis and Docker. This project runs on a TypeScript stack instead:

| Brief | This project |
| --- | --- |
| FastAPI services | TanStack Start server functions (`src/lib/resq/resq.functions.ts`) |
| PostgreSQL + PostGIS | Lovable Cloud database; coordinates are lat/lng columns, distance maths in `src/lib/resq/geo.ts` |
| LangGraph agents | Checkpointed workflow, one step per request (`src/lib/resq/agents/`) |
| OR-Tools | Priority-weighted heuristic with a guaranteed minimum share (`src/lib/resq/optimizer.ts`) |
| Redis / queues | Not needed: workflow state lives in the database, live updates use realtime |
| MCP server | `/mcp`, OAuth-protected, 30 tools (`src/lib/mcp/`) |

## How it is organised

- `src/lib/resq/tools/` – every platform capability is a tool, registered in `registry.ts`. Agents, the MCP server and the screens all call tools through `invokeTool`, which logs each call.
- `src/lib/resq/*.ts` – pure calculation modules (demand, risk, allocation, routes, delivery progress). The language model only writes explanations and has a rule-based fallback.
- `drizzle/migrations/` – schema, access rules and the guarded database functions that enforce approval, stock, dispatch and delivery confirmation.
- `src/routes/_authenticated/` – the 17 signed-in screens.

## Safety rules enforced in the database

- Nothing is reserved, bought or dispatched without an approval decided by an emergency manager in the app. There is no tool for approving.
- Stock can never go below zero or be reserved twice; orders are created once per idempotency key.
- A delivery is confirmed only after arrival, with an evidence reference, by an emergency manager or by a field recipient assigned to the destination camp.
- Every sensitive action is written to an audit trail; every tool call is logged.

## Roles

| Role | Can do |
| --- | --- |
| Emergency manager | Everything, including approvals, roles, settings and scenario reset |
| Logistics coordinator | Prepare orders, manage stock, dispatch and replan deliveries |
| Field recipient | Confirm deliveries for their assigned camp |
| Observer | Read only |

Signing up grants no role. An account becomes emergency manager only when its verified email was named by the project owner beforehand (`manager_invites`, not reachable from the app). Every other account has no access until a manager grants a role in Settings, and a manager can remove access again.

## Checks

```sh
bun run lint              # code rules
bun run typecheck         # type check
bun run test              # offline rules: allocation, demand, risk, routes, fallbacks
bun run test:coverage     # the same tests with a coverage report; fails below the floors in vitest.config.ts
bun run test:integration  # live backend: roles, approval, stock, dispatch, confirmation, agents
```

The integration suite needs two signed-in test accounts; see `src/test/integration/README.md`.

## Known limits

- Allocation is a heuristic, not an LP/VRP solver, and has no delivery time windows.
- Agents follow a fixed tool plan per step rather than choosing tools freely.
- Routing uses the public OSRM demo server and weather uses Open-Meteo; both fall back to labelled estimates when unavailable. No route is ever certified safe.
- The MCP server is reachable by outside assistants only after the app is published.
