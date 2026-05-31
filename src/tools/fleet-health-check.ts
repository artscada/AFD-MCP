import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { runFleetHealthCheck } from "../health.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetHealthCheckTool(server: McpServer, context: AppContext): void {
  server.tool("fleet.health_check", "Check health for all configured devices.", async () => {
    const result = await runFleetHealthCheck(context.db, context.operitClient, context.logger);
    return textResult(result);
  });
}
