import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { retryJobByStatuses } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { waitForJobOutcome } from "../wait-modes.js";
import { textResult } from "./helpers.js";

export function registerFleetRetryFailedTool(server: McpServer, context: AppContext): void {
  server.tool(
    "fleet.retry_failed",
    "Retry failed runs from a previous job.",
    { job_id: z.string().min(1) },
    async ({ job_id }) => {
      const job = await retryJobByStatuses(context.db, context.operitClient, context.permissionGuard, context.logger, job_id, ["failed"]);
      const summary = await waitForJobOutcome(context.db, context.operitClient, context.permissionGuard, context.logger, job.id, {
        waitMode: job.waitMode,
        waitForCount: typeof job.target.waitForCount === "number" ? job.target.waitForCount : undefined,
        waitDeadlineSec: typeof job.target.waitDeadlineSec === "number" ? job.target.waitDeadlineSec : undefined,
        waitLoopIntervalMs: context.config.waitLoopIntervalMs,
      });
      return textResult(summary);
    },
  );
}
