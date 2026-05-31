import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { collectJobResults, refreshJobState } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetCollectResultsTool(server: McpServer, context: AppContext): void {
  server.tool(
    "fleet.collect_results",
    "Collect aggregated results for a job.",
    { job_id: z.string().min(1), refresh: z.boolean().default(true) },
    async ({ job_id, refresh }) => {
      const summary = refresh
        ? await refreshJobState(context.db, context.operitClient, context.permissionGuard, context.logger, job_id, true)
        : collectJobResults(context.db, job_id);
      return textResult(summary);
    },
  );
}
