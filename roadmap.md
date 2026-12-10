# RESQGRID AI roadmap

Built on TanStack Start + Lovable Cloud (the brief's Python/FastAPI/LangGraph/OR-Tools/Redis/Docker stack cannot run here).

## Done
- [x] Database schema, guarded operations (approval, stock, dispatch, confirmation), simulated Hyderabad scenario, scenario reset
- [x] Google + Lovable sign-in; first account becomes emergency manager, others wait for a manager to grant a role
- [x] 30 shared tools (the 28 from the brief + read_resource + get_prompt), each call logged
- [x] MCP server at /mcp with OAuth and a consent page (manifest extracted; needs publish to be reachable)
- [x] Seven-agent checkpointed workflow with approval pause, Gemini-written summaries, rule-based fallback
- [x] 17 signed-in screens + sign-in + landing, live map, live updates
- [x] Unit tests (`bun run test`): allocation, demand, risk, routes, delivery progress, weather/routing outage fallbacks, choice of current emergency
- [x] Integration tests (`bun run test:integration`, see src/test/integration/README.md): all 30 tools, roles, approval, stock, dispatch, confirmation, audit trail, live updates, seven-agent run
- [x] Browser walkthrough of the nine demo steps as manager, and read-only check as observer

## Open
- [ ] Browser-local WebMCP tools (use-webmcp-tool) alongside the MCP server
- [ ] Agents follow a fixed tool plan per step; a model-driven tool-choosing loop is not built
- [ ] Allocation is a priority heuristic, not an LP/VRP solver; no time windows
- [ ] MCP resources and prompts are served as tools (the SDK exposes tools only)
- [ ] No PostGIS: coordinates are lat/lng columns with distance maths in code
- [ ] MCP endpoint and OAuth consent flow not exercised end to end (needs the published app); field recipient not exercised in the browser, only in the integration tests
- [ ] A manager can change a person's role but cannot remove their access again
- [ ] Deliveries and orders created during the simulated scenario carry no "Simulated" badge (seeded ones do)
- [ ] No independent code review was run
- [ ] API rate limiting, notification provider adapter, Docker/README/docs deliverables
