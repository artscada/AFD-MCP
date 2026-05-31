import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cancelJob } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetCancelJobTool(server: McpServer, context: AppContext): void {
  server.tool(
    "fleet.cancel_job",
    "Cancel all running runs in a job.",
    { job_id: z.string().min(1) },
    async ({ job_id }) => {
      const result = await cancelJob(context.db, context.operitClient, job_id);
      return textResult(result);
    },
  );
}
