import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "./logger.js";
import { appendAuditEvent } from "./audit.js";
import { mapRunRow } from "./db.js";
import { getDeviceById } from "./devices.js";
import { createJob, deriveJobStatus, getJob, updateJobStatus } from "./jobs.js";
import type { PermissionGuard } from "./permission-guard.js";
import type { DispatchJobOptions, JobRecord, JobResultSummary, RunRecord, RunStatus } from "./types.js";
import { isTerminalRunStatus } from "./types.js";
import type { OperitClient } from "./adapters/operit-client.js";

function nowIso(): string {
  return new Date().toISOString();
}

const permissionGuardedRuns = new Set<string>();

function createPendingRuns(db: DatabaseSync, job: JobRecord, deviceIds: string[]): RunRecord[] {
  const timestamp = nowIso();
  const statement = db.prepare(
    `
      INSERT INTO job_runs (id, job_id, device_id, remote_run_id, status, response_text, error_text, started_at, finished_at, updated_at)
      VALUES (?, ?, ?, NULL, 'pending', NULL, NULL, NULL, NULL, ?)
    `,
  );

  const runs: RunRecord[] = [];
  for (const deviceId of deviceIds) {
    const run: RunRecord = {
      id: `run-${randomUUID()}`,
      jobId: job.id,
      deviceId,
      remoteRunId: null,
      status: "pending",
      responseText: null,
      errorText: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: timestamp,
    };

    statement.run(run.id, run.jobId, run.deviceId, run.updatedAt);
    appendAuditEvent(db, job.id, deviceId, "run.created", { runId: run.id });
    runs.push(run);
  }

  return runs;
}

export function listRunsForJob(db: DatabaseSync, jobId: string): RunRecord[] {
  const rows = db.prepare(
    `
      SELECT id, job_id, device_id, remote_run_id, status, response_text, error_text, started_at, finished_at, updated_at
      FROM job_runs
      WHERE job_id = ?
      ORDER BY device_id ASC
    `,
  ).all(jobId) as Array<Record<string, unknown>>;

  return rows.map(mapRunRow);
}

export function getRunById(db: DatabaseSync, runId: string): RunRecord | null {
  const row = db.prepare(
    `
      SELECT id, job_id, device_id, remote_run_id, status, response_text, error_text, started_at, finished_at, updated_at
      FROM job_runs
      WHERE id = ?
    `,
  ).get(runId) as Record<string, unknown> | undefined;

  return row ? mapRunRow(row) : null;
}

function updateRunRecord(db: DatabaseSync, run: RunRecord): void {
  db.prepare(
    `
      UPDATE job_runs
      SET remote_run_id = ?, status = ?, response_text = ?, error_text = ?, started_at = ?, finished_at = ?, updated_at = ?
      WHERE id = ?
    `,
  ).run(run.remoteRunId, run.status, run.responseText, run.errorText, run.startedAt, run.finishedAt, run.updatedAt, run.id);
}

function markRunStatus(
  db: DatabaseSync,
  run: RunRecord,
  status: RunStatus,
  input: { remoteRunId?: string | null; responseText?: string | null; errorText?: string | null; startedAt?: string | null; finishedAt?: string | null },
): RunRecord {
  const nextRun: RunRecord = {
    ...run,
    remoteRunId: input.remoteRunId === undefined ? run.remoteRunId : input.remoteRunId,
    status,
    responseText: input.responseText === undefined ? run.responseText : input.responseText,
    errorText: input.errorText === undefined ? run.errorText : input.errorText,
    startedAt: input.startedAt === undefined ? run.startedAt : input.startedAt,
    finishedAt: input.finishedAt === undefined ? run.finishedAt : input.finishedAt,
    updatedAt: nowIso(),
  };

  updateRunRecord(db, nextRun);
  return nextRun;
}

export async function dispatchJob(
  db: DatabaseSync,
  client: OperitClient,
  permissionGuard: PermissionGuard,
  logger: Logger,
  options: DispatchJobOptions,
): Promise<JobRecord> {
  const job = createJob(db, options);
  createPendingRuns(db, job, options.deviceIds);
  updateJobStatus(db, job.id, "running");
  appendAuditEvent(db, job.id, null, "job.dispatched", { mode: options.mode, deviceIds: options.deviceIds });

  for (const run of listRunsForJob(db, job.id)) {
    const device = getDeviceById(db, run.deviceId);
    if (!device) {
      markRunStatus(db, run, "failed", {
        errorText: `Unknown device: ${run.deviceId}`,
        finishedAt: nowIso(),
      });
      appendAuditEvent(db, job.id, run.deviceId, "run.failed", { reason: "unknown_device" });
      continue;
    }

    try {
      const startedAt = nowIso();
      const result = await client.startRun(device, { prompt: options.prompt, timeoutSec: options.timeoutSec });
      const nextStatus = result.accepted ? result.state : "failed";
      const terminal = isTerminalRunStatus(nextStatus);
      const nextRun = markRunStatus(db, run, nextStatus, {
        remoteRunId: result.remoteRunId,
        responseText: result.responseText ?? null,
        errorText: result.errorText ?? null,
        startedAt,
        finishedAt: terminal ? nowIso() : null,
      });
      appendAuditEvent(db, job.id, run.deviceId, "run.started", {
        runId: run.id,
        remoteRunId: result.remoteRunId,
        status: nextStatus,
      });
      if (terminal) {
        await applyPermissionGuard(db, permissionGuard, logger, job, nextRun);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn("Run dispatch failed", { jobId: job.id, deviceId: run.deviceId, error: message });
      markRunStatus(db, run, "failed", {
        errorText: message,
        startedAt: nowIso(),
        finishedAt: nowIso(),
      });
      appendAuditEvent(db, job.id, run.deviceId, "run.dispatch_failed", { error: message });
    }
  }

  await refreshJobState(db, client, permissionGuard, logger, job.id, false);
  return getJob(db, job.id) ?? job;
}

export async function refreshJobState(
  db: DatabaseSync,
  client: OperitClient,
  permissionGuard: PermissionGuard,
  logger: Logger,
  jobId: string,
  includeRunningPoll = true,
): Promise<JobResultSummary> {
  const job = getJob(db, jobId);
  if (!job) {
    throw new Error(`Unknown job: ${jobId}`);
  }

  if (includeRunningPoll) {
    const runs = listRunsForJob(db, jobId);
    for (const run of runs) {
      if (run.status !== "running" || !run.remoteRunId) {
        continue;
      }

      const device = getDeviceById(db, run.deviceId);
      if (!device) {
        continue;
      }

      if (hasTimedOut(job, run)) {
        const nextRun = markRunStatus(db, run, "timed_out", {
          errorText: `Run exceeded timeout of ${job.timeoutSec} sec`,
          finishedAt: nowIso(),
        });
        appendAuditEvent(db, job.id, run.deviceId, "run.timed_out", { runId: run.id });
        await applyPermissionGuard(db, permissionGuard, logger, job, nextRun);
        continue;
      }

      try {
        const result = await client.getRunStatus(device, run.remoteRunId);
        if (result.state !== run.status || result.responseText || result.errorText) {
          const terminal = isTerminalRunStatus(result.state);
          const nextRun = markRunStatus(db, run, result.state, {
            responseText: result.responseText ?? run.responseText,
            errorText: result.errorText ?? run.errorText,
            finishedAt: terminal ? nowIso() : run.finishedAt,
          });
          appendAuditEvent(db, job.id, run.deviceId, "run.status_polled", {
            runId: run.id,
            status: result.state,
          });
          if (terminal) {
            await applyPermissionGuard(db, permissionGuard, logger, job, nextRun);
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn("Run status poll failed", { jobId: job.id, runId: run.id, error: message });
        appendAuditEvent(db, job.id, run.deviceId, "run.status_poll_failed", { runId: run.id, error: message });
      }
    }
  }

  const finalRuns = listRunsForJob(db, jobId);
  const status = deriveJobStatus(finalRuns.map((run) => run.status));
  updateJobStatus(db, jobId, status);
  return collectJobResults(db, jobId);
}

async function applyPermissionGuard(
  db: DatabaseSync,
  permissionGuard: PermissionGuard,
  logger: Logger,
  job: JobRecord,
  run: RunRecord,
): Promise<void> {
  if (!isTerminalRunStatus(run.status) || permissionGuardedRuns.has(run.id)) {
    return;
  }

  permissionGuardedRuns.add(run.id);
  const result = await permissionGuard.checkAndAllow(run.deviceId);

  if (result.status === "disabled" || result.status === "unsupported" || result.status === "clear") {
    return;
  }

  appendAuditEvent(db, job.id, run.deviceId, `run.permission_guard_${result.status}`, {
    runId: run.id,
    phonefarmDeviceId: result.phonefarmDeviceId,
    mode: result.mode,
    toolInUse: result.toolInUse,
    duplicateTool: result.duplicateTool,
    exitCode: result.exitCode,
  });

  if (result.status === "allowed") {
    const note = buildPermissionGuardNote(result);
    const nextRun = markRunStatus(db, run, run.status, {
      responseText: appendNote(run.responseText, note),
      errorText: appendNote(run.errorText, note),
      finishedAt: run.finishedAt,
    });
    logger.info("Permission guard allowed a dialog after run", { jobId: job.id, runId: run.id, deviceId: run.deviceId, mode: result.mode, toolInUse: result.toolInUse });
    permissionGuardedRuns.add(nextRun.id);
    return;
  }

  const nextRun = markRunStatus(db, run, run.status, {
    errorText: appendNote(run.errorText, `[permission_guard] error exit=${result.exitCode ?? "unknown"}`),
    finishedAt: run.finishedAt,
  });
  logger.warn("Permission guard failed after run", { jobId: job.id, runId: run.id, deviceId: run.deviceId, exitCode: result.exitCode, output: result.output });
  permissionGuardedRuns.add(nextRun.id);
}

function buildPermissionGuardNote(result: { mode: string | null; toolInUse: string | null; duplicateTool: boolean | null }): string {
  const parts = ["[permission_guard]", result.mode ?? "allowed"];
  if (result.toolInUse) {
    parts.push(`tool=${result.toolInUse}`);
  }
  if (result.duplicateTool !== null) {
    parts.push(`duplicate=${result.duplicateTool}`);
  }
  return parts.join(" ");
}

function appendNote(value: string | null, note: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    return note;
  }

  if (trimmed.includes(note)) {
    return trimmed;
  }

  return `${trimmed}\n${note}`;
}

function hasTimedOut(job: JobRecord, run: RunRecord): boolean {
  if (!run.startedAt) {
    return false;
  }

  const startedAtMs = Date.parse(run.startedAt);
  if (!Number.isFinite(startedAtMs)) {
    return false;
  }

  return Date.now() - startedAtMs > job.timeoutSec * 1000;
}

export function collectJobResults(db: DatabaseSync, jobId: string): JobResultSummary {
  const job = getJob(db, jobId);
  if (!job) {
    throw new Error(`Unknown job: ${jobId}`);
  }

  const runs = listRunsForJob(db, jobId);
  return {
    jobId: job.id,
    status: job.status,
    mode: job.mode,
    waitMode: job.waitMode,
    total: runs.length,
    pending: runs.filter((run) => run.status === "pending").length,
    running: runs.filter((run) => run.status === "running").length,
    completed: runs.filter((run) => run.status === "completed").length,
    failed: runs.filter((run) => run.status === "failed").length,
    timedOut: runs.filter((run) => run.status === "timed_out").length,
    cancelled: runs.filter((run) => run.status === "cancelled").length,
    selectedDevices: runs.map((run) => run.deviceId),
    results: runs.map((run) => ({
      runId: run.id,
      deviceId: run.deviceId,
      remoteRunId: run.remoteRunId,
      status: run.status,
      responseText: run.responseText,
      errorText: run.errorText,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      updatedAt: run.updatedAt,
    })),
  };
}

export async function cancelJob(db: DatabaseSync, client: OperitClient, jobId: string): Promise<JobResultSummary> {
  const runs = listRunsForJob(db, jobId);

  for (const run of runs) {
    if (run.status !== "running") {
      continue;
    }

    const device = getDeviceById(db, run.deviceId);
    if (device && run.remoteRunId) {
      try {
        await client.cancelRun(device, run.remoteRunId);
      } catch {
        // Keep local cancellation even if the remote endpoint is unavailable.
      }
    }

    markRunStatus(db, run, "cancelled", {
      finishedAt: nowIso(),
      errorText: run.errorText ?? "Cancelled by operator",
    });
    appendAuditEvent(db, jobId, run.deviceId, "run.cancelled", { runId: run.id });
  }

  updateJobStatus(db, jobId, "cancelled");
  appendAuditEvent(db, jobId, null, "job.cancelled", null);
  return collectJobResults(db, jobId);
}

export async function cancelRun(db: DatabaseSync, client: OperitClient, runId: string): Promise<RunRecord> {
  const run = getRunById(db, runId);
  if (!run) {
    throw new Error(`Unknown run: ${runId}`);
  }

  if (run.status === "cancelled") {
    return run;
  }

  const device = getDeviceById(db, run.deviceId);
  if (device && run.remoteRunId) {
    try {
      await client.cancelRun(device, run.remoteRunId);
    } catch {
      // Keep local state consistent even if the remote endpoint is unavailable.
    }
  }

  const cancelled = markRunStatus(db, run, "cancelled", {
    finishedAt: nowIso(),
    errorText: run.errorText ?? "Cancelled by operator",
  });
  appendAuditEvent(db, run.jobId, run.deviceId, "run.cancelled", { runId: run.id });
  updateJobStatus(db, run.jobId, deriveJobStatus(listRunsForJob(db, run.jobId).map((entry) => entry.status)));
  return cancelled;
}

export async function retryJobByStatuses(
  db: DatabaseSync,
  client: OperitClient,
  permissionGuard: PermissionGuard,
  logger: Logger,
  sourceJobId: string,
  statuses: RunStatus[],
): Promise<JobRecord> {
  const sourceJob = getJob(db, sourceJobId);
  if (!sourceJob) {
    throw new Error(`Unknown job: ${sourceJobId}`);
  }

  const matchingRuns = listRunsForJob(db, sourceJobId).filter((run) => statuses.includes(run.status));
  if (matchingRuns.length === 0) {
    throw new Error(`No runs found for retry in statuses: ${statuses.join(", ")}`);
  }

  appendAuditEvent(db, sourceJobId, null, "job.retry_requested", { statuses, count: matchingRuns.length });

  const retriedJob = await dispatchJob(db, client, permissionGuard, logger, {
    mode: "devices",
    prompt: sourceJob.prompt,
    timeoutSec: sourceJob.timeoutSec,
    waitMode: sourceJob.waitMode,
    waitForCount: typeof sourceJob.target.waitForCount === "number" ? sourceJob.target.waitForCount : undefined,
    waitDeadlineSec: typeof sourceJob.target.waitDeadlineSec === "number" ? sourceJob.target.waitDeadlineSec : undefined,
    target: {
      sourceJobId,
      retryStatuses: statuses,
      retriedDeviceIds: matchingRuns.map((run) => run.deviceId),
    },
    deviceIds: matchingRuns.map((run) => run.deviceId),
  });

  appendAuditEvent(db, retriedJob.id, null, "job.retry_created", { sourceJobId, statuses });
  return retriedJob;
}
