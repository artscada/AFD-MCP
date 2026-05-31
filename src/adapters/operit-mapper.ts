import type { CancelRunResult, HealthCheckResult, RunStatus, RunStatusResult, StartRunResult } from "../types.js";

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function mapHealthResponse(raw: unknown, ok: boolean): HealthCheckResult {
  const body = asObject(raw);
  const healthy = asBoolean(body.healthy) ?? asBoolean(body.ok) ?? ok;
  const busy = asBoolean(body.busy) ?? (asString(body.state) === "running");

  return {
    healthy,
    busy,
    version: asString(body.version),
    error: healthy ? undefined : asString(body.error) ?? asString(body.message),
    raw,
  };
}

export function mapStartRunResponse(raw: unknown, ok: boolean): StartRunResult {
  const body = asObject(raw);
  const remoteRunId = asString(body.remoteRunId) ?? asString(body.runId) ?? asString(body.id) ?? null;
  const state = mapRemoteState(asString(body.state) ?? asString(body.status), ok ? "running" : "failed");

  return {
    accepted: asBoolean(body.accepted) ?? ok,
    remoteRunId,
    state,
    responseText: asString(body.responseText) ?? asString(body.response),
    errorText: asString(body.errorText) ?? asString(body.error) ?? asString(body.message),
    raw,
  };
}

export function mapRunStatusResponse(raw: unknown, ok: boolean): RunStatusResult {
  const body = asObject(raw);
  const state = mapRemoteState(asString(body.state) ?? asString(body.status), ok ? "running" : "failed");

  return {
    state,
    responseText: asString(body.responseText) ?? asString(body.response),
    errorText: asString(body.errorText) ?? asString(body.error) ?? asString(body.message),
    raw,
  };
}

export function mapCancelRunResponse(raw: unknown, ok: boolean): CancelRunResult {
  const body = asObject(raw);
  return {
    cancelled: asBoolean(body.cancelled) ?? ok,
    supported: asBoolean(body.supported) ?? true,
    raw,
  };
}

export function mapRemoteState(rawState: string | undefined, fallback: RunStatus): RunStatus {
  switch ((rawState ?? "").toLowerCase()) {
    case "completed":
    case "complete":
    case "done":
    case "success":
      return "completed";
    case "failed":
    case "error":
      return "failed";
    case "timeout":
    case "timed_out":
      return "timed_out";
    case "cancelled":
    case "canceled":
      return "cancelled";
    case "pending":
    case "queued":
      return "pending";
    case "running":
    case "processing":
      return "running";
    default:
      return fallback;
  }
}
