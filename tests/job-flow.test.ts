import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { listAuditEvents } from "../src/audit.js";
import { syncDevices } from "../src/devices.js";
import { Logger } from "../src/logger.js";
import type { PermissionGuard } from "../src/permission-guard.js";
import { cancelJob, cancelRun, collectJobResults, dispatchJob, listRunsForJob, refreshJobState, retryJobByStatuses } from "../src/runs.js";
import { initializeSchema } from "../src/schema.js";
import type { CancelRunResult, DeviceConfig, DeviceRecord, HealthCheckResult, RunStatusResult, StartRunResult } from "../src/types.js";
import { waitForJobOutcome } from "../src/wait-modes.js";

const logger = new Logger("error");
const disabledPermissionGuard = createDisabledPermissionGuard();

const seededDevices: DeviceConfig[] = [
  {
    id: "operit-204",
    name: "operit-204",
    baseUrl: "http://192.168.28.204:8094",
    token: "token-204",
    enabled: true,
    groups: ["all"],
  },
  {
    id: "operit-205",
    name: "operit-205",
    baseUrl: "http://192.168.28.205:8094",
    token: "token-205",
    enabled: true,
    groups: ["all"],
  },
];

const openDatabases = new Set<DatabaseSync>();

afterEach(() => {
  for (const db of openDatabases) {
    db.close();
  }

  openDatabases.clear();
});

describe("dispatchJob + wait modes", () => {
  it("wait_mode=all polls until every run becomes terminal", async () => {
    const db = createTestDatabase();
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [
          { state: "completed", responseText: "A_OK" },
        ],
        "remote-operit-205": [
          { state: "running" },
          { state: "completed", responseText: "B_OK" },
        ],
      },
    });

    const job = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 30,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: ["operit-204", "operit-205"],
    });

    const summary = await waitForJobOutcome(db, client.asOperitClient(), disabledPermissionGuard, logger, job.id, {
      waitMode: "all",
      waitLoopIntervalMs: 0,
    });

    expect(summary.status).toBe("completed");
    expect(summary.completed).toBe(2);
    expect(summary.running).toBe(0);
    expect(summary.results.map((run) => ({ deviceId: run.deviceId, status: run.status, responseText: run.responseText }))).toEqual([
      { deviceId: "operit-204", status: "completed", responseText: "A_OK" },
      { deviceId: "operit-205", status: "completed", responseText: "B_OK" },
    ]);
  });

  it("wait_mode=count returns early after enough successful runs even while job stays running", async () => {
    const db = createTestDatabase();
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [
          { state: "completed", responseText: "FIRST_OK" },
        ],
        "remote-operit-205": [
          { state: "running" },
          { state: "running" },
          { state: "running" },
        ],
      },
    });

    const job = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 30,
      waitMode: "count",
      waitForCount: 1,
      target: { mode: "devices" },
      deviceIds: ["operit-204", "operit-205"],
    });

    const summary = await waitForJobOutcome(db, client.asOperitClient(), disabledPermissionGuard, logger, job.id, {
      waitMode: "count",
      waitForCount: 1,
      waitLoopIntervalMs: 0,
    });

    expect(summary.status).toBe("running");
    expect(summary.completed).toBe(1);
    expect(summary.running).toBe(1);
    expect(summary.results.find((run) => run.deviceId === "operit-204")?.responseText).toBe("FIRST_OK");
    expect(summary.results.find((run) => run.deviceId === "operit-205")?.status).toBe("running");
  });

  it("wait_mode=first returns once all runs are terminal even if none succeeded", async () => {
    const db = createTestDatabase();
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [
          { state: "failed", errorText: "device busy" },
        ],
        "remote-operit-205": [
          { state: "failed", errorText: "permission denied" },
        ],
      },
    });

    const job = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 30,
      waitMode: "first",
      target: { mode: "devices" },
      deviceIds: ["operit-204", "operit-205"],
    });

    const summary = await waitForJobOutcome(db, client.asOperitClient(), disabledPermissionGuard, logger, job.id, {
      waitMode: "first",
      waitLoopIntervalMs: 0,
    });

    expect(summary.status).toBe("failed");
    expect(summary.completed).toBe(0);
    expect(summary.failed).toBe(2);
    expect(summary.results.map((run) => run.errorText)).toEqual(["device busy", "permission denied"]);
  });

  it("refreshJobState marks overdue running runs as timed_out", async () => {
    const db = createTestDatabase([seededDevices[0]!]);
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [
          { state: "running" },
        ],
      },
    });

    const job = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 5,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: ["operit-204"],
    });

    db.prepare("UPDATE job_runs SET started_at = ?, updated_at = ? WHERE job_id = ?").run(
      "2000-01-01T00:00:00.000Z",
      "2000-01-01T00:00:00.000Z",
      job.id,
    );

    const summary = await refreshJobState(db, client.asOperitClient(), disabledPermissionGuard, logger, job.id, true);

    expect(summary.status).toBe("failed");
    expect(summary.timedOut).toBe(1);
    expect(summary.results[0]?.status).toBe("timed_out");
    expect(summary.results[0]?.errorText).toContain("Run exceeded timeout");
  });

  it("cancelJob cancels all running runs and preserves remote cancel attempts", async () => {
    const db = createTestDatabase();
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [{ state: "running" }],
        "remote-operit-205": [{ state: "running" }],
      },
    });

    const job = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 30,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: ["operit-204", "operit-205"],
    });

    const summary = await cancelJob(db, client.asOperitClient(), job.id);

    expect(summary.status).toBe("cancelled");
    expect(summary.cancelled).toBe(2);
    expect(client.cancelCalls).toEqual([
      { deviceId: "operit-204", remoteRunId: "remote-operit-204" },
      { deviceId: "operit-205", remoteRunId: "remote-operit-205" },
    ]);
  });

  it("cancelRun only cancels the targeted run and leaves the job running if others still run", async () => {
    const db = createTestDatabase();
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [{ state: "running" }],
        "remote-operit-205": [{ state: "running" }],
      },
    });

    const job = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 30,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: ["operit-204", "operit-205"],
    });

    const runToCancel = listRunsForJob(db, job.id).find((run) => run.deviceId === "operit-204");
    expect(runToCancel).toBeTruthy();

    const cancelledRun = await cancelRun(db, client.asOperitClient(), runToCancel!.id);
    const summary = collectJobResults(db, job.id);

    expect(cancelledRun.status).toBe("cancelled");
    expect(summary.status).toBe("running");
    expect(summary.cancelled).toBe(1);
    expect(summary.running).toBe(1);
    expect(client.cancelCalls).toEqual([
      { deviceId: "operit-204", remoteRunId: "remote-operit-204" },
    ]);
  });

  it("retryJobByStatuses creates a follow-up job only for failed runs", async () => {
    const db = createTestDatabase();
    const client = new FakeOperitClient({
      statusPlans: {},
      startPlans: {
        "operit-204": [
          { state: "completed", responseText: "FIRST_PASS_OK" },
        ],
        "operit-205": [
          { accepted: false, errorText: "dispatch rejected" },
          { state: "completed", responseText: "RETRY_OK" },
        ],
      },
    });

    const sourceJob = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 30,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: ["operit-204", "operit-205"],
    });

    const retriedJob = await retryJobByStatuses(db, client.asOperitClient(), disabledPermissionGuard, logger, sourceJob.id, ["failed"]);
    const retriedSummary = collectJobResults(db, retriedJob.id);

    expect(sourceJob.id).not.toBe(retriedJob.id);
    expect(retriedSummary.status).toBe("completed");
    expect(retriedSummary.selectedDevices).toEqual(["operit-205"]);
    expect(retriedSummary.results[0]?.responseText).toBe("RETRY_OK");

    const retryAuditEvents = listAuditEvents(db, retriedJob.id, 20).map((event) => event.event);
    expect(retryAuditEvents).toContain("job.retry_created");
  });

  it("retryJobByStatuses can re-dispatch timed_out runs", async () => {
    const db = createTestDatabase([seededDevices[0]!]);
    const client = new FakeOperitClient({
      statusPlans: {
        "remote-operit-204": [{ state: "running" }],
      },
      startPlans: {
        "operit-204": [
          { state: "running" },
          { state: "completed", responseText: "RECOVERED_OK", remoteRunId: "remote-operit-204-retry" },
        ],
      },
    });

    const sourceJob = await dispatchJob(db, client.asOperitClient(), disabledPermissionGuard, logger, {
      mode: "devices",
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 5,
      waitMode: "all",
      target: { mode: "devices" },
      deviceIds: ["operit-204"],
    });

    db.prepare("UPDATE job_runs SET started_at = ?, updated_at = ? WHERE job_id = ?").run(
      "2000-01-01T00:00:00.000Z",
      "2000-01-01T00:00:00.000Z",
      sourceJob.id,
    );

    await refreshJobState(db, client.asOperitClient(), disabledPermissionGuard, logger, sourceJob.id, true);
    const retriedJob = await retryJobByStatuses(db, client.asOperitClient(), disabledPermissionGuard, logger, sourceJob.id, ["timed_out"]);
    const retriedSummary = collectJobResults(db, retriedJob.id);

    expect(retriedSummary.status).toBe("completed");
    expect(retriedSummary.selectedDevices).toEqual(["operit-204"]);
    expect(retriedSummary.results[0]?.responseText).toBe("RECOVERED_OK");
    expect(retriedSummary.results[0]?.remoteRunId).toBe("remote-operit-204-retry");
  });
});

function createTestDatabase(devices: DeviceConfig[] = seededDevices): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  openDatabases.add(db);
  initializeSchema(db);
  syncDevices(db, devices);
  return db;
}

function createDisabledPermissionGuard(): PermissionGuard {
  return {
    checkAndAllow: async () => ({
      status: "disabled",
      phonefarmDeviceId: null,
      mode: null,
      toolInUse: null,
      duplicateTool: null,
      output: "",
      exitCode: null,
    }),
  } as PermissionGuard;
}

class FakeOperitClient {
  private readonly statusIndexes = new Map<string, number>();
  private readonly startIndexes = new Map<string, number>();
  readonly cancelCalls: Array<{ deviceId: string; remoteRunId: string }> = [];

  constructor(
    private readonly options: {
      statusPlans: Record<string, RunStatusResult[]>;
      startPlans?: Record<string, Array<Partial<StartRunResult>>>;
    },
  ) {}

  asOperitClient() {
    return this as unknown as {
      checkHealth(device: DeviceRecord): Promise<HealthCheckResult>;
      startRun(device: DeviceRecord, payload: { prompt: string; timeoutSec: number }): Promise<StartRunResult>;
      getRunStatus(device: DeviceRecord, remoteRunId: string): Promise<RunStatusResult>;
      cancelRun(device: DeviceRecord, remoteRunId: string): Promise<CancelRunResult>;
    };
  }

  async checkHealth(_device: DeviceRecord): Promise<HealthCheckResult> {
    return { healthy: true, busy: false };
  }

  async startRun(device: DeviceRecord, _payload: { prompt: string; timeoutSec: number }): Promise<StartRunResult> {
    const startIndex = this.startIndexes.get(device.id) ?? 0;
    this.startIndexes.set(device.id, startIndex + 1);

    const remoteRunId = startIndex === 0 ? `remote-${device.id}` : `remote-${device.id}-${startIndex + 1}`;
    const plan = this.options.startPlans?.[device.id] ?? [];
    const override = plan[Math.min(startIndex, plan.length - 1)];

    return {
      accepted: override?.accepted ?? true,
      remoteRunId: override?.remoteRunId ?? remoteRunId,
      state: override?.state ?? "running",
      responseText: override?.responseText,
      errorText: override?.errorText,
      raw: override?.raw,
    };
  }

  async getRunStatus(_device: DeviceRecord, remoteRunId: string): Promise<RunStatusResult> {
    const plan = this.options.statusPlans[remoteRunId];
    if (!plan || plan.length === 0) {
      return { state: "running" };
    }

    const index = this.statusIndexes.get(remoteRunId) ?? 0;
    const next = plan[Math.min(index, plan.length - 1)]!;
    this.statusIndexes.set(remoteRunId, index + 1);
    return next;
  }

  async cancelRun(device: DeviceRecord, remoteRunId: string): Promise<CancelRunResult> {
    this.cancelCalls.push({ deviceId: device.id, remoteRunId });
    return { cancelled: true, supported: true };
  }
}
