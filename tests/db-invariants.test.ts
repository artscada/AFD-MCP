import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { appendAuditEvent, listAuditEvents } from "../src/audit.js";
import { openDatabase } from "../src/db.js";
import { syncDevices } from "../src/devices.js";
import { createJob } from "../src/jobs.js";
import { initializeSchema } from "../src/schema.js";
import type { DeviceConfig } from "../src/types.js";

const seededDevice: DeviceConfig = {
  id: "operit-205",
  name: "operit-205",
  baseUrl: "http://192.168.28.205:8094",
  token: "token-205",
  enabled: true,
  groups: ["all"],
};

const openDatabases = new Set<DatabaseSync>();
const tempDirs = new Set<string>();

afterEach(() => {
  for (const db of openDatabases) {
    db.close();
  }

  openDatabases.clear();

  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }

  tempDirs.clear();
});

describe("database invariants", () => {
  it("openDatabase enables foreign key enforcement", () => {
    const root = mkdtempSync(join(tmpdir(), "afd-mcp-db-"));
    tempDirs.add(root);

    const db = openDatabase(join(root, "fleet.db"));
    openDatabases.add(db);

    const pragma = db.prepare("PRAGMA foreign_keys;").get() as { foreign_keys: number };
    expect(pragma.foreign_keys).toBe(1);
  });

  it("job_runs reject missing jobs and missing devices", () => {
    const db = createTestDatabase();

    expect(() => {
      db.prepare(
        `
          INSERT INTO job_runs (id, job_id, device_id, remote_run_id, status, response_text, error_text, started_at, finished_at, updated_at)
          VALUES (?, ?, ?, NULL, 'pending', NULL, NULL, NULL, NULL, ?)
        `,
      ).run("run-missing-job", "job-missing", seededDevice.id, "2026-05-31T00:00:00.000Z");
    }).toThrow(/FOREIGN KEY/i);

    const job = createJob(db, {
      mode: "devices",
      prompt: "ping",
      timeoutSec: 30,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: [seededDevice.id],
    });

    expect(() => {
      db.prepare(
        `
          INSERT INTO job_runs (id, job_id, device_id, remote_run_id, status, response_text, error_text, started_at, finished_at, updated_at)
          VALUES (?, ?, ?, NULL, 'pending', NULL, NULL, NULL, NULL, ?)
        `,
      ).run("run-missing-device", job.id, "operit-999", "2026-05-31T00:00:00.000Z");
    }).toThrow(/FOREIGN KEY/i);
  });

  it("createJob persists normalized target metadata for downstream retries", () => {
    const db = createTestDatabase();

    const job = createJob(db, {
      mode: "devices",
      prompt: "ping",
      timeoutSec: 45,
      waitMode: "count",
      waitForCount: 2,
      target: { mode: "devices", note: "keep" },
      deviceIds: [seededDevice.id],
    });

    const row = db.prepare("SELECT target_json FROM jobs WHERE id = ?").get(job.id) as { target_json: string };
    const target = JSON.parse(row.target_json) as Record<string, unknown>;

    expect(target).toMatchObject({
      mode: "devices",
      note: "keep",
      deviceIds: [seededDevice.id],
      waitForCount: 2,
      waitDeadlineSec: null,
    });
  });

  it("audit log is filtered by job, ordered newest-first, and parses details", () => {
    const db = createTestDatabase();

    appendAuditEvent(db, "job-1", seededDevice.id, "run.created", { seq: 1 });
    appendAuditEvent(db, "job-2", seededDevice.id, "run.created", { seq: 2 });
    appendAuditEvent(db, "job-1", seededDevice.id, "run.completed", { seq: 3, ok: true });

    const filtered = listAuditEvents(db, "job-1", 10);
    expect(filtered.map((event) => event.event)).toEqual(["run.completed", "run.created"]);
    expect(filtered[0]?.details).toEqual({ seq: 3, ok: true });

    const limited = listAuditEvents(db, undefined, 2);
    expect(limited).toHaveLength(2);
    expect(limited.map((event) => event.jobId)).toEqual(["job-1", "job-2"]);
  });
});

function createTestDatabase(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  openDatabases.add(db);
  db.exec("PRAGMA foreign_keys = ON;");
  initializeSchema(db);
  syncDevices(db, [seededDevice]);
  return db;
}
