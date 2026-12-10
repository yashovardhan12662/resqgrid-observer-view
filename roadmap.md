# RESQGRID AI roadmap

Built on TanStack Start + Lovable Cloud (the brief's Python/FastAPI/LangGraph/OR-Tools/Redis/Docker stack cannot run here).

## Done
- [x] Database schema, guarded operations (approval, stock, dispatch, confirmation), simulated Hyderabad scenario, scenario reset
- [x] Google + Lovable sign-in; sign-up grants no role; only an email the owner named becomes emergency manager, others wait for a manager to grant a role
- [x] 30 shared tools (the 28 from the brief + read_resource + get_prompt), each call logged
- [x] MCP server at /mcp with OAuth and a consent page (manifest extracted; needs publish to be reachable)
- [x] Seven-agent checkpointed workflow with approval pause, Gemini-written summaries, rule-based fallback
- [x] 17 signed-in screens + sign-in + landing, live map, live updates
- [x] Unit tests (`bun run test`): allocation, demand, risk, routes, delivery progress, weather/routing outage fallbacks, choice of current emergency
- [x] Integration tests (`bun run test:integration`, see src/test/integration/README.md): all 30 tools, roles, approval, stock, dispatch, confirmation, audit trail, live updates, seven-agent run
- [x] Browser walkthrough of the nine demo steps as manager, and read-only check as observer

- [x] Review against six parameters (code quality, security, efficiency, testing, accessibility, brief alignment): reference tables need a granted role; managers can remove access; field recipients confirm only for their assigned camp; role checks limited to the caller; tool-log input sanitised; accessibility scan clean except sideways-scrolling tables; README written
- [x] Offline tests widened to 135 (edge cases for allocation, order packing, vehicles, what-if scenarios, weather alerts, road routes, roles, tool recording, workflow retries); coverage floors enforced and run in CI

## Open
- [ ] Browser-local WebMCP tools (use-webmcp-tool) alongside the MCP server
- [ ] Agents follow a fixed tool plan per step; a model-driven tool-choosing loop is not built
- [ ] Allocation is a priority heuristic, not an LP/VRP solver; no time windows
- [ ] MCP resources and prompts are served as tools (the SDK exposes tools only)
- [ ] No PostGIS: coordinates are lat/lng columns with distance maths in code
- [ ] MCP endpoint and OAuth consent flow not exercised end to end (needs the published app); field recipient not exercised in the browser, only in the integration tests
- [ ] Wide tables and result boxes that scroll sideways cannot be scrolled by keyboard in Safari (the lint rules forbid making a plain container focusable)
- [ ] Notification provider adapter and Docker deliverables (Docker cannot run here); API rate limiting is not built
