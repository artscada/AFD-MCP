import { afterEach, describe, expect, it, vi } from "vitest";
import { OperitClient } from "../src/adapters/operit-client.js";
import { Logger } from "../src/logger.js";
import type { AppConfig, DeviceRecord } from "../src/types.js";

const baseConfig: AppConfig = {
  rootDir: "C:/AFD-MCP",
  databasePath: "C:/AFD-MCP/data/test.db",
  devicesPath: "C:/AFD-MCP/config/devices.json",
  logLevel: "error",
  requestTimeoutMs: 5_000,
  pollIntervalMs: 250,
  waitLoopIntervalMs: 250,
  permissionGuard: {
    enabled: false,
    phonefarmRoot: "C:/phonefarm",
    command: "permission_allow.cmd",
    timeoutMs: 5_000,
  },
  operit: {
    healthPath: "/api/health",
    externalChatPath: "/api/external-chat",
  },
  devices: [],
};

const device: DeviceRecord = {
  id: "operit-204",
  name: "operit-204",
  baseUrl: "http://192.168.28.204:8094",
  token: "token-204",
  groups: ["all"],
  enabled: true,
  healthy: false,
  busy: false,
  lastSeenAt: null,
  lastError: null,
  updatedAt: "2026-05-31T00:00:00.000Z",
};

function createClient(): OperitClient {
  return new OperitClient(baseConfig, new Logger("error"));
}

function createSseResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OperitClient.checkHealth", () => {
  it("treats enabled + service_running as healthy for live Operit health payloads", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        enabled: true,
        service_running: true,
        port: 8094,
        version_name: "1.11.0+2",
      }), {
        status: 200,
        headers: {
          "content-type": "application/json",
        },
      }),
    );

    const result = await createClient().checkHealth(device);

    expect(result.healthy).toBe(true);
    expect(result.busy).toBe(false);
    expect(result.version).toBe("1.11.0+2");
  });
});

describe("OperitClient.startRun", () => {
  it("collects SSE delta and done events into completed status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(createSseResponse([
      "event: start",
      'data: {"event":"start","request_id":"req-test","chat_id":"chat-1"}',
      "",
      "event: delta",
      'data: {"event":"delta","request_id":"req-test","chat_id":"chat-1","delta":"MCP_"}',
      "",
      "event: done",
      'data: {"event":"done","request_id":"req-test","chat_id":"chat-1","ai_response":"MCP_OK","success":true}',
      "",
    ].join("\n")));

    const client = createClient();
    const start = await client.startRun(device, {
      prompt: "Reply with exactly: MCP_OK",
      timeoutSec: 10,
    });

    expect(start.accepted).toBe(true);
    expect(start.remoteRunId).toMatch(/^req-/);

    const status = await waitForCompletion(client, String(start.remoteRunId));
    expect(status.state).toBe("completed");
    expect(status.responseText).toBe("MCP_OK");
    expect(status.raw).toMatchObject({
      chat_id: "chat-1",
    });
  });
});

async function waitForCompletion(client: OperitClient, remoteRunId: string) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const status = await client.getRunStatus(device, remoteRunId);
    if (status.state !== "running") {
      return status;
    }

    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  throw new Error(`Run ${remoteRunId} did not complete during test window`);
}
