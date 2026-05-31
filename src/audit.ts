import type { DatabaseSync } from "node:sqlite";
import { mapAuditRow } from "./db.js";
import type { AuditEventRecord } from "./types.js";

function nowIso(): string {
  return new Date().toISOString();
}

export function appendAuditEvent(
  db: DatabaseSync,
  jobId: string | null,
  deviceId: string | null,
  event: string,
  details: Record<string, unknown> | null = null,
): void {
  db.prepare(
    `
      INSERT INTO audit_log (job_id, device_id, event, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `,
  ).run(jobId, deviceId, event, details ? JSON.stringify(details) : null, nowIso());
}

export function listAuditEvents(db: DatabaseSync, jobId?: string, limit = 100): AuditEventRecord[] {
  if (jobId) {
    const rows = db.prepare(
      `
        SELECT id, job_id, device_id, event, details_json, created_at
        FROM audit_log
        WHERE job_id = ?
        ORDER BY id DESC
        LIMIT ?
      `,
    ).all(jobId, limit) as Array<Record<string, unknown>>;

    return rows.map(mapAuditRow);
  }

  const rows = db.prepare(
    `
      SELECT id, job_id, device_id, event, details_json, created_at
      FROM audit_log
      ORDER BY id DESC
      LIMIT ?
    `,
  ).all(limit) as Array<Record<string, unknown>>;

  return rows.map(mapAuditRow);
}
