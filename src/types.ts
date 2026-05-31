export type JobMode = "all" | "group" | "random" | "devices";
export type WaitMode = "none" | "all" | "first" | "count" | "deadline";
export type JobStatus = "created" | "running" | "completed" | "partial" | "failed" | "cancelled";
export type RunStatus = "pending" | "running" | "completed" | "failed" | "timed_out" | "cancelled";
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface DeviceConfig {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  enabled: boolean;
  groups: string[];
}

export interface AppConfig {
  rootDir: string;
  databasePath: string;
  devicesPath: string;
  logLevel: LogLevel;
  requestTimeoutMs: number;
  pollIntervalMs: number;
  waitLoopIntervalMs: number;
  permissionGuard: {
    enabled: boolean;
    phonefarmRoot: string;
    command: string;
    timeoutMs: number;
  };
  operit: {
    healthPath: string;
    externalChatPath: string;
  };
  devices: DeviceConfig[];
}

export interface DeviceRecord {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  groups: string[];
  enabled: boolean;
  healthy: boolean;
  busy: boolean;
  lastSeenAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface JobRecord {
  id: string;
  mode: JobMode;
  prompt: string;
  target: Record<string, unknown>;
  timeoutSec: number;
  waitMode: WaitMode;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RunRecord {
  id: string;
  jobId: string;
  deviceId: string;
  remoteRunId: string | null;
  status: RunStatus;
  responseText: string | null;
  errorText: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface AuditEventRecord {
  id: number;
  jobId: string | null;
  deviceId: string | null;
  event: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface HealthCheckResult {
  healthy: boolean;
  busy: boolean;
  version?: string | undefined;
  error?: string | undefined;
  raw?: unknown;
}

export interface StartRunResult {
  accepted: boolean;
  remoteRunId: string | null;
  state: RunStatus;
  responseText?: string | undefined;
  errorText?: string | undefined;
  raw?: unknown;
}

export interface RunStatusResult {
  state: RunStatus;
  responseText?: string | undefined;
  errorText?: string | undefined;
  raw?: unknown;
}

export interface CancelRunResult {
  cancelled: boolean;
  supported: boolean;
  raw?: unknown;
}

export interface DispatchInput {
  prompt: string;
  timeoutSec: number;
  waitMode: WaitMode;
  waitForCount?: number | undefined;
  waitDeadlineSec?: number | undefined;
}

export interface DispatchJobOptions extends DispatchInput {
  mode: JobMode;
  target: Record<string, unknown>;
  deviceIds: string[];
}

export interface JobResultSummary {
  jobId: string;
  status: JobStatus;
  mode: JobMode;
  waitMode: WaitMode;
  total: number;
  pending: number;
  running: number;
  completed: number;
  failed: number;
  timedOut: number;
  cancelled: number;
  selectedDevices: string[];
  results: Array<{
    runId: string;
    deviceId: string;
    remoteRunId: string | null;
    status: RunStatus;
    responseText: string | null;
    errorText: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    updatedAt: string;
  }>;
}

export interface WaitOptions {
  waitMode: WaitMode;
  waitForCount?: number | undefined;
  waitDeadlineSec?: number | undefined;
  waitLoopIntervalMs: number;
}

export function isTerminalRunStatus(status: RunStatus): boolean {
  return status === "completed" || status === "failed" || status === "timed_out" || status === "cancelled";
}

export function isSuccessfulRunStatus(status: RunStatus): boolean {
  return status === "completed";
}
