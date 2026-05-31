import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cancelRun } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetCancelRunTool(server: McpServer, context: AppContext): void {
  server.tool(
    "fleet.cancel_run",
    "Cancel an individual run.",
    { run_id: z.string().min(1) },
    async ({ run_id }) => {
      const result = await cancelRun(context.db, context.operitClient, run_id);
      return textResult(result);
    },
  );
}
