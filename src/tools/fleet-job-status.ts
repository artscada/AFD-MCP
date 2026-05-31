import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { refreshJobState } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetJobStatusTool(server: McpServer, context: AppContext): void {
  server.tool(
    "fleet.job_status",
    "Refresh and return the current state of a job.",
    { job_id: z.string().min(1) },
    async ({ job_id }) => {
      const summary = await refreshJobState(context.db, context.operitClient, context.permissionGuard, context.logger, job_id, true);
      return textResult(summary);
    },
  );
}
