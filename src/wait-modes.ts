import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "./logger.js";
import type { PermissionGuard } from "./permission-guard.js";
import { collectJobResults, refreshJobState } from "./runs.js";
import { isSuccessfulRunStatus, isTerminalRunStatus, type JobResultSummary, type WaitOptions } from "./types.js";
import type { OperitClient } from "./adapters/operit-client.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForJobOutcome(
  db: DatabaseSync,
  client: OperitClient,
  permissionGuard: PermissionGuard,
  logger: Logger,
  jobId: string,
  options: WaitOptions,
): Promise<JobResultSummary> {
  if (options.waitMode === "none") {
    return collectJobResults(db, jobId);
  }

  const deadlineAt = options.waitDeadlineSec ? Date.now() + options.waitDeadlineSec * 1000 : null;

  for (;;) {
    const summary = await refreshJobState(db, client, permissionGuard, logger, jobId, true);
    if (hasSatisfiedWaitMode(summary, options, deadlineAt)) {
      return summary;
    }

    await sleep(options.waitLoopIntervalMs);
  }
}

function hasSatisfiedWaitMode(summary: JobResultSummary, options: WaitOptions, deadlineAt: number | null): boolean {
  switch (options.waitMode) {
    case "all":
      return summary.results.every((run) => isTerminalRunStatus(run.status));
    case "first":
      return summary.results.some((run) => isSuccessfulRunStatus(run.status)) || summary.results.every((run) => isTerminalRunStatus(run.status));
    case "count": {
      const requiredCount = Math.max(1, options.waitForCount ?? 1);
      const successCount = summary.results.filter((run) => isSuccessfulRunStatus(run.status)).length;
      return successCount >= requiredCount || summary.results.every((run) => isTerminalRunStatus(run.status));
    }
    case "deadline":
      return deadlineAt !== null && Date.now() >= deadlineAt;
    case "none":
      return true;
  }
}
