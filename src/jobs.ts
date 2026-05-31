import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { mapJobRow } from "./db.js";
import type { DispatchJobOptions, JobRecord, JobStatus, RunStatus } from "./types.js";

function nowIso(): string {
  return new Date().toISOString();
}

export function createJob(db: DatabaseSync, options: DispatchJobOptions): JobRecord {
  const timestamp = nowIso();
  const job: JobRecord = {
    id: `job-${randomUUID()}`,
    mode: options.mode,
    prompt: options.prompt,
    target: {
      ...options.target,
      deviceIds: options.deviceIds,
      waitForCount: options.waitForCount ?? null,
      waitDeadlineSec: options.waitDeadlineSec ?? null,
    },
    timeoutSec: options.timeoutSec,
    waitMode: options.waitMode,
    status: "created",
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  db.prepare(
    `
      INSERT INTO jobs (id, mode, prompt, target_json, timeout_sec, wait_mode, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(job.id, job.mode, job.prompt, JSON.stringify(job.target), job.timeoutSec, job.waitMode, job.status, job.createdAt, job.updatedAt);

  return job;
}

export function getJob(db: DatabaseSync, jobId: string): JobRecord | null {
  const row = db.prepare(
    `
      SELECT id, mode, prompt, target_json, timeout_sec, wait_mode, status, created_at, updated_at
      FROM jobs
      WHERE id = ?
    `,
  ).get(jobId) as Record<string, unknown> | undefined;

  return row ? mapJobRow(row) : null;
}

export function updateJobStatus(db: DatabaseSync, jobId: string, status: JobStatus): void {
  db.prepare(
    `
      UPDATE jobs
      SET status = ?, updated_at = ?
      WHERE id = ?
    `,
  ).run(status, nowIso(), jobId);
}

export function deriveJobStatus(runStatuses: RunStatus[]): JobStatus {
  if (runStatuses.length === 0) {
    return "failed";
  }

  if (runStatuses.every((status) => status === "cancelled")) {
    return "cancelled";
  }

  if (runStatuses.some((status) => status === "pending" || status === "running")) {
    return "running";
  }

  const completedCount = runStatuses.filter((status) => status === "completed").length;
  if (completedCount === runStatuses.length) {
    return "completed";
  }

  if (completedCount > 0) {
    return "partial";
  }

  return "failed";
}
