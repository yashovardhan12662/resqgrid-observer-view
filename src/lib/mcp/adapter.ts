import { defineTool } from "@lovable.dev/mcp-js";
import { invokeTool } from "../resq/tools/registry";
import type { ResqTool } from "../resq/tools/types";
import { supabaseForUser } from "./supabase";

/**
 * Exposes a platform tool over MCP. The handler stays thin: it authenticates the caller,
 * builds a database client that acts as that caller, and hands over to the shared tool,
 * which validates input, enforces rules in the database and records the call.
 */
export function mcpTool(tool: ResqTool) {
  return defineTool({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.shape,
    annotations: {
      readOnlyHint: tool.readOnly,
      destructiveHint: !tool.readOnly && tool.sensitive,
      idempotentHint: tool.readOnly,
      openWorldHint: false,
    },
    handler: async (args, ctx) => {
      const userId = ctx.getUserId();
      if (!ctx.isAuthenticated() || !userId) {
        return { content: [{ type: "text", text: "Not authenticated" }], isError: true };
      }
      const outcome = await invokeTool({ db: supabaseForUser(ctx), userId, source: "mcp" }, tool.name, args);
      if (!outcome.ok) return { content: [{ type: "text", text: outcome.error }], isError: true };
      return { content: [{ type: "text", text: JSON.stringify(outcome.result) }], structuredContent: outcome.result };
    },
  });
}
