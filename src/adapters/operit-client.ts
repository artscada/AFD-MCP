import { randomUUID } from "node:crypto";
import type { AppConfig, CancelRunResult, DeviceRecord, HealthCheckResult, RunStatus, RunStatusResult, StartRunResult } from "../types.js";
import type { Logger } from "../logger.js";

interface ActiveOperitRun {
  deviceId: string;
  requestId: string;
  chatId: string | null;
  state: RunStatus;
  responseText: string;
  errorText: string | null;
  controller: AbortController | null;
  updatedAt: string;
}

interface ExternalChatStreamEvent {
  event?: string;
  request_id?: string;
  chat_id?: string;
  delta?: string;
  ai_response?: string;
  success?: boolean;
  error?: string;
}

class OperitApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "OperitApiError";
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function authHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...(extra ?? {}),
  };
}

function parseSseBlock(block: string): ExternalChatStreamEvent | null {
  const lines = block.split(/\r?\n/);
  let eventName = "";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (!eventName || dataLines.length === 0) {
    return null;
  }

  const payload = JSON.parse(dataLines.join("\n")) as ExternalChatStreamEvent;
  return {
    ...payload,
    event: eventName,
  };
}

function extractBodyText(body: unknown): string {
  if (typeof body === "string") {
    return body;
  }

  if (typeof body === "object" && body !== null && "rawText" in body && typeof (body as { rawText?: unknown }).rawText === "string") {
    return (body as { rawText: string }).rawText;
  }

  try {
    return JSON.stringify(body);
  } catch {
    return "";
  }
}

export class OperitClient {
  private readonly activeRuns = new Map<string, ActiveOperitRun>();

  constructor(
    private readonly config: AppConfig,
    private readonly logger: Logger,
  ) {}

  async checkHealth(device: DeviceRecord): Promise<HealthCheckResult> {
    const response = await this.request(device, this.config.operit.healthPath, { method: "GET" });
    const body = isRecord(response.body) ? response.body : {};
    return {
      healthy: isHealthyHealthResponse(response.ok, body),
      busy: typeof body.busy === "boolean" ? body.busy : false,
      version: readHealthVersion(body),
      error: response.ok ? undefined : this.readErrorMessage(response.body, response.status),
      raw: response.body,
    };
  }

  async startRun(device: DeviceRecord, payload: { prompt: string; timeoutSec: number }): Promise<StartRunResult> {
    const requestId = `req-${randomUUID()}`;
    const controller = new AbortController();
    const run: ActiveOperitRun = {
      deviceId: device.id,
      requestId,
      chatId: null,
      state: "running",
      responseText: "",
      errorText: null,
      controller,
      updatedAt: nowIso(),
    };

    this.activeRuns.set(requestId, run);
    void this.streamExternalChat(device, run, payload).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn("Operit external chat stream failed", { deviceId: device.id, requestId, error: message });
      const current = this.activeRuns.get(requestId);
      if (!current) {
        return;
      }

      this.activeRuns.set(requestId, {
        ...current,
        state: current.state === "cancelled" ? "cancelled" : "failed",
        errorText: current.state === "cancelled" ? current.errorText : message,
        controller: null,
        updatedAt: nowIso(),
      });
    });

    return {
      accepted: true,
      remoteRunId: requestId,
      state: "running",
      raw: {
        request_id: requestId,
      },
    };
  }

  async getRunStatus(_device: DeviceRecord, remoteRunId: string): Promise<RunStatusResult> {
    const run = this.activeRuns.get(remoteRunId);
    if (!run) {
      return {
        state: "failed",
        errorText: `Unknown Operit request_id: ${remoteRunId}`,
      };
    }

    return {
      state: run.state,
      responseText: run.responseText || undefined,
      errorText: run.errorText ?? undefined,
      raw: {
        request_id: run.requestId,
        chat_id: run.chatId,
        updated_at: run.updatedAt,
      },
    };
  }

  async cancelRun(_device: DeviceRecord, remoteRunId: string): Promise<CancelRunResult> {
    const run = this.activeRuns.get(remoteRunId);
    if (!run) {
      return {
        cancelled: false,
        supported: true,
      };
    }

    if (run.state === "running" && run.controller) {
      run.controller.abort();
      this.activeRuns.set(remoteRunId, {
        ...run,
        state: "cancelled",
        errorText: run.errorText ?? "Cancelled by operator",
        controller: null,
        updatedAt: nowIso(),
      });
      return {
        cancelled: true,
        supported: true,
      };
    }

    return {
      cancelled: run.state === "cancelled",
      supported: true,
    };
  }

  private async streamExternalChat(
    device: DeviceRecord,
    run: ActiveOperitRun,
    payload: { prompt: string; timeoutSec: number },
  ): Promise<void> {
    const response = await fetch(new URL(this.config.operit.externalChatPath, `${device.baseUrl}/`).toString(), {
      method: "POST",
      headers: authHeaders(device.token, {
        Accept: "text/event-stream",
        "Content-Type": "application/json; charset=utf-8",
      }),
      body: JSON.stringify({
        request_id: run.requestId,
        message: payload.prompt,
        create_new_chat: true,
        create_if_none: true,
        show_floating: false,
        return_tool_status: false,
        stream: true,
        response_mode: "sync",
      }),
      signal: run.controller?.signal ?? AbortSignal.timeout(this.config.requestTimeoutMs),
    });

    if (!response.ok || !response.body) {
      const body = await this.readResponseBody(response);
      throw new OperitApiError(this.readErrorMessage(body, response.status), response.status);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const event = parseSseBlock(block.trim());
        if (event) {
          this.applyStreamEvent(run.requestId, event);
        }
      }
    }

    const tailEvent = parseSseBlock(buffer.trim());
    if (tailEvent) {
      this.applyStreamEvent(run.requestId, tailEvent);
    }

    const current = this.activeRuns.get(run.requestId);
    if (!current) {
      return;
    }

    if (current.state === "running") {
      this.activeRuns.set(run.requestId, {
        ...current,
        state: current.responseText.trim() ? "completed" : "failed",
        errorText: current.responseText.trim() ? null : current.errorText ?? "Operit stream ended without a completion event",
        controller: null,
        updatedAt: nowIso(),
      });
    } else {
      this.activeRuns.set(run.requestId, {
        ...current,
        controller: null,
        updatedAt: nowIso(),
      });
    }
  }

  private applyStreamEvent(requestId: string, event: ExternalChatStreamEvent): void {
    const run = this.activeRuns.get(requestId);
    if (!run) {
      return;
    }

    let next: ActiveOperitRun = {
      ...run,
      requestId: event.request_id || run.requestId,
      chatId: event.chat_id || run.chatId,
      updatedAt: nowIso(),
    };

    switch (event.event) {
      case "start":
        next = {
          ...next,
          state: "running",
        };
        break;
      case "delta":
        next = {
          ...next,
          state: "running",
          responseText: next.responseText + (event.delta ?? ""),
        };
        break;
      case "done":
        next = {
          ...next,
          state: event.success === false ? "failed" : "completed",
          responseText: event.ai_response ?? next.responseText,
          errorText: event.success === false ? event.error ?? "Operit returned success=false" : null,
        };
        break;
      case "error":
        next = {
          ...next,
          state: "failed",
          errorText: event.error ?? "Operit reported an unknown error",
        };
        break;
      default:
        break;
    }

    this.activeRuns.set(requestId, next);
  }

  private async request(
    device: DeviceRecord,
    path: string,
    init: RequestInit,
  ): Promise<{ ok: boolean; status: number; body: unknown }> {
    const url = new URL(path, `${device.baseUrl}/`).toString();
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        ...authHeaders(device.token),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    });

    const body = await this.readResponseBody(response);
    this.logger.debug("Operit request completed", { url, status: response.status, ok: response.ok });
    return { ok: response.ok, status: response.status, body };
  }

  private async readResponseBody(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) {
      return null;
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      return { rawText: text };
    }
  }

  private readErrorMessage(body: unknown, status: number): string {
    if (isRecord(body) && typeof body.error === "string" && body.error.trim()) {
      return body.error;
    }

    const text = extractBodyText(body).trim();
    return text || `HTTP ${status}`;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isHealthyHealthResponse(ok: boolean, body: Record<string, unknown>): boolean {
  if (!ok) {
    return false;
  }

  if (body.status === "ok") {
    return true;
  }

  return body.enabled === true && body.service_running === true;
}

function readHealthVersion(body: Record<string, unknown>): string | undefined {
  if (typeof body.version_name === "string") {
    return body.version_name;
  }

  if (typeof body.version === "string") {
    return body.version;
  }

  return undefined;
}
