import "dotenv/config";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "./mcp-server.js";
import { createAppContext } from "./runtime.js";

interface McpSmokeOptions {
  deviceIds: string[];
  healthOnly: boolean;
  prompt: string;
  timeoutSec: number;
}

interface TextContent {
  type: "text";
  text: string;
}

interface ToolResultWithOptionalContent {
  content?: Array<{ type?: string; text?: string }>;
}

function parseArgs(argv: string[]): McpSmokeOptions {
  const options: McpSmokeOptions = {
    deviceIds: [],
    healthOnly: false,
    prompt: "Reply with exactly: MCP_TOOL_OK",
    timeoutSec: 60,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--device" && next) {
      options.deviceIds.push(next);
      index += 1;
      continue;
    }

    if (arg === "--prompt" && next) {
      options.prompt = next;
      index += 1;
      continue;
    }

    if (arg === "--timeout-sec" && next) {
      const parsed = Number(next);
      if (Number.isFinite(parsed) && parsed > 0) {
        options.timeoutSec = parsed;
      }
      index += 1;
      continue;
    }

    if (arg === "--health-only") {
      options.healthOnly = true;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function printUsage(): void {
  process.stderr.write([
    "Usage: npm run mcp-smoke -- [--device DEVICE_ID] [--health-only]",
    '                         [--prompt "Reply with exactly: MCP_TOOL_OK"] [--timeout-sec 60]',
  ].join("\n") + "\n");
}

function readTextPayload(result: unknown): unknown {
  const content = isToolResultWithOptionalContent(result) ? result.content : undefined;
  const textContent = content?.find((item): item is TextContent => item.type === "text" && typeof item.text === "string");
  if (!textContent) {
    throw new Error("MCP tool result does not contain text content.");
  }

  return JSON.parse(textContent.text) as unknown;
}

function isToolResultWithOptionalContent(value: unknown): value is ToolResultWithOptionalContent {
  return typeof value === "object" && value !== null && ("content" in value || "toolResult" in value);
}

function selectTargetDeviceIds(options: McpSmokeOptions, configuredIds: string[]): string[] {
  if (options.deviceIds.length === 0) {
    return configuredIds;
  }

  const missing = options.deviceIds.filter((deviceId) => !configuredIds.includes(deviceId));
  if (missing.length > 0) {
    throw new Error(`Unknown configured device ids: ${missing.join(", ")}`);
  }

  return options.deviceIds;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const context = createAppContext();
  const server = createMcpServer(context);
  const client = new Client({ name: "android-fleet-broadcast-mcp-smoke", version: "1.0.0" }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  try {
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const configuredIds = context.config.devices.filter((device) => device.enabled).map((device) => device.id);
    const targetDeviceIds = selectTargetDeviceIds(options, configuredIds);
    const healthResult = await client.callTool({ name: "fleet.health_check", arguments: {} });
    const healthPayload = readTextPayload(healthResult) as {
      devices: Array<{ id: string; healthy: boolean; busy: boolean; error?: string | null; version?: string }>;
    };

    const healthMap = new Map(healthPayload.devices.map((device) => [device.id, device]));
    let hasFailure = false;

    for (const deviceId of targetDeviceIds) {
      const device = healthMap.get(deviceId);
      if (!device) {
        hasFailure = true;
        process.stdout.write(`[FAIL] ${deviceId} health missing from MCP result\n`);
        continue;
      }

      const marker = device.healthy ? "OK" : "FAIL";
      if (!device.healthy) {
        hasFailure = true;
      }

      process.stdout.write(`[${marker}] ${device.id} health healthy=${device.healthy} busy=${device.busy} error=${device.error ?? "none"}\n`);
    }

    if (options.healthOnly) {
      process.exit(hasFailure ? 1 : 0);
    }

    const runResult = await client.callTool({
      name: "fleet.run_on_devices",
      arguments: {
        device_ids: targetDeviceIds,
        prompt: options.prompt,
        timeout_sec: options.timeoutSec,
        wait_mode: "all",
      },
    });

    const runPayload = readTextPayload(runResult) as {
      status: string;
      results: Array<{ deviceId: string; status: string; responseText: string | null; errorText: string | null }>;
    };

    process.stdout.write(`[INFO] MCP job status=${runPayload.status}\n`);
    for (const result of runPayload.results) {
      const ok = result.status === "completed";
      if (!ok) {
        hasFailure = true;
      }

      const marker = ok ? "OK" : "FAIL";
      process.stdout.write(`[${marker}] ${result.deviceId} run status=${result.status} response=${JSON.stringify(result.responseText)} error=${result.errorText ?? "none"}\n`);
    }

    process.exit(hasFailure ? 1 : 0);
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
    context.db.close();
  }
}

main().catch((error) => {
  printUsage();
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
