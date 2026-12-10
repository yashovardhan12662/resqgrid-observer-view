<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Linting

The `lint` script runs Oxlint with the rules in `oxlint.config.ts`.
Run it after changing code and fix each finding in the code: do not disable a
rule, add an ignore or add a cast. Fix type errors first.

Common findings:

- Unhandled promise: `await` it, return it or give it a `.catch()`. Use `void`
  only when a failure needs no handling.
- `as` cast: check the value instead.
- `sort()` or `reverse()`: use `toSorted()` or `toReversed()`.
- Impure render: read the clock, random values and refs in an effect or a
  handler.
- Component defined inside a component: move it to module level.
- File over 600 lines: move a component, hook or helper into its own file.

## RESQGRID architecture rules

- All platform capabilities are tools in `src/lib/resq/tools/` (registered in `registry.ts`). Agents, the MCP server and UI actions call them through `invokeTool`, which logs every call. Why: one audited path for every operation.
- Money, stock, dispatch, approval and delivery-confirmation rules live in Postgres SECURITY DEFINER functions, not in TypeScript. Tables behind them have no direct write policies. Why: no caller, agent or MCP client can bypass them.
- Approval decisions (`decide_approval`) are never exposed as a tool. Why: only a person in the app may approve.
- Numbers come from pure modules (`optimizer.ts`, `demand.ts`, `risk.ts`, `geo.ts`, `delivery.ts`); the LLM (`agents/llm.server.ts`) only explains results and has a deterministic fallback.
- Agent workflows advance one checkpointed step per server call (`agents/workflow.server.ts`). Why: server requests are short-lived; steps must be retryable.
- Vehicle positions are derived from delivery start time and route geometry (`delivery.ts`, mirrored by `public.delivery_progress`); nothing ticks in the background.
- MCP tool files in `src/lib/mcp/tools/` are thin wrappers generated from the registry; use relative imports there. Ids use `z.guid()`, not `z.string().uuid()`, because seeded ids are not RFC UUIDs.
- External services (Open-Meteo in `weather.ts`, OSRM in `routing.ts`) sit behind single adapter functions with a labelled fallback.
- Chat model for agent summaries is Gemini (user's choice in the brief), via `@lovable.dev/ai-gateway`.
- Read policies use `current_has_access()` (any granted role); logs, profiles and role rows use `current_can_operate()` or the caller's own row. Sign-up grants no role; `handle_new_user` grants emergency manager only to a verified email listed in `manager_invites` (no policies, no grants, single use). Why: signing up alone must not expose operational data.
- The emergency every screen works on comes from `pickCurrentDisaster` (`src/lib/resq/current.ts`). Why: registering another emergency must not pull the command centre away from the one with camps.
- Tests that need the live backend are `*.itest.ts` under `src/test/integration/`, run by `bun run test:integration` with its own config; `bun run test` stays offline. Why: they need signed-in accounts and change scenario data.
- `has_role` answers only for the caller (`_user_id = auth.uid()`); never use it to look up another account. Why: role rows are private to their owner and operators.
- Delivery confirmation by a field recipient is bound to `user_roles.camp_id`; the UI mirrors it with `canConfirmFor` from `rolesOf`. Why: a recipient must not close deliveries for other camps.
- `is_simulated` on orders, routes, closures and incidents marks seeded rows that `reset_simulation` keeps; screens derive the "Simulated" label for new orders and deliveries from the camp. Why: flagging new rows would stop the reset from removing them.
- CI (`.github/workflows/checks.yml`) runs `bun run lint`, `bun run typecheck` and `bun run test:coverage` on every push; keep all three passing with a frozen lockfile and no secrets. Why: CI has no access to the backend.
- Coverage (`vitest.config.ts`) is measured on the offline rule modules with threshold floors; raise a floor when coverage grows, never lower one to pass. New rule logic goes in a pure module with a test, not in a screen or `data.ts` (see `access.ts`). Why: rules must be testable without the backend.
- Settings change only through `public.update_settings` (manager-only, range-checked, audited); the table has no update grant. The auto-reserve limit has a database ceiling and `reserve_inventory` sums an unapproved order's reservations against it. Why: no one may raise or split their way past approval.
- Reading your own `audit_logs` / `mcp_tool_logs` rows also requires `current_has_access()`. Why: removing access must cut off history at once.
- Supplier-detail tool history stores only supplier identifiers and a redaction marker, enforced in the registry and a database trigger. Why: shared diagnostics must not retain supplier contact details, including legacy previews.
- Stock reservations must match the order source and listed product, remain within its cumulative ordered quantity, and stop after dispatch; enforce this under the order row lock in `reserve_inventory`. Why: approval must never allow excess stock to be withheld from other camps.
