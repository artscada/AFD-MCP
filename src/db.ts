import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AuditEventRecord, DeviceRecord, JobRecord, RunRecord } from "./types.js";

export function openDatabase(databasePath: string): DatabaseSync {
  mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
}

export function asBoolean(value: unknown): boolean {
  return value === 1 || value === true;
}

export function parseJson<T>(value: string | null): T | null {
  if (!value) {
    return null;
  }

  return JSON.parse(value) as T;
}

export function mapDeviceRow(row: Record<string, unknown>): DeviceRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    baseUrl: String(row.base_url),
    token: String(row.token),
    groups: parseJson<string[]>(String(row.groups_json)) ?? [],
    enabled: asBoolean(row.enabled),
    healthy: asBoolean(row.healthy),
    busy: asBoolean(row.busy),
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    updatedAt: String(row.updated_at),
  };
}

export function mapJobRow(row: Record<string, unknown>): JobRecord {
  return {
    id: String(row.id),
    mode: String(row.mode) as JobRecord["mode"],
    prompt: String(row.prompt),
    target: parseJson<Record<string, unknown>>(String(row.target_json)) ?? {},
    timeoutSec: Number(row.timeout_sec),
    waitMode: String(row.wait_mode) as JobRecord["waitMode"],
    status: String(row.status) as JobRecord["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapRunRow(row: Record<string, unknown>): RunRecord {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    deviceId: String(row.device_id),
    remoteRunId: row.remote_run_id ? String(row.remote_run_id) : null,
    status: String(row.status) as RunRecord["status"],
    responseText: row.response_text ? String(row.response_text) : null,
    errorText: row.error_text ? String(row.error_text) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    updatedAt: String(row.updated_at),
  };
}

export function mapAuditRow(row: Record<string, unknown>): AuditEventRecord {
  return {
    id: Number(row.id),
    jobId: row.job_id ? String(row.job_id) : null,
    deviceId: row.device_id ? String(row.device_id) : null,
    event: String(row.event),
    details: parseJson<Record<string, unknown>>(row.details_json ? String(row.details_json) : null),
    createdAt: String(row.created_at),
  };
}
