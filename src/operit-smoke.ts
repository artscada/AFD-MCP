import "dotenv/config";
import { loadAppConfig } from "./config.js";
import { Logger } from "./logger.js";
import { OperitClient } from "./adapters/operit-client.js";
import { isTerminalRunStatus, type DeviceRecord } from "./types.js";

interface SmokeOptions {
  deviceId?: string;
  chatDeviceId?: string;
  healthOnly: boolean;
  prompt: string;
  timeoutSec: number;
}

function parseArgs(argv: string[]): SmokeOptions {
  const options: SmokeOptions = {
    healthOnly: false,
    prompt: "Reply with exactly: MCP_OK",
    timeoutSec: 45,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--device" && next) {
      options.deviceId = next;
      index += 1;
      continue;
    }

    if (arg === "--chat-device" && next) {
      options.chatDeviceId = next;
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

function toDeviceRecord(device: {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  groups: string[];
  enabled: boolean;
}): DeviceRecord {
  const now = new Date().toISOString();
  return {
    ...device,
    healthy: false,
    busy: false,
    lastSeenAt: null,
    lastError: null,
    updatedAt: now,
  };
}

function printUsage(): void {
  process.stderr.write([
    "Usage: npm run smoke -- [--device DEVICE_ID] [--chat-device DEVICE_ID] [--health-only]",
    "                     [--prompt \"Reply with exactly: MCP_OK\"] [--timeout-sec 45]",
  ].join("\n") + "\n");
}

async function verifyChat(client: OperitClient, device: DeviceRecord, prompt: string, timeoutSec: number): Promise<string> {
  const started = await client.startRun(device, { prompt, timeoutSec });
  if (!started.remoteRunId) {
    throw new Error(`Operit did not return a request id for ${device.id}`);
  }

  const deadline = Date.now() + (timeoutSec * 1000);
  for (;;) {
    const status = await client.getRunStatus(device, started.remoteRunId);
    if (isTerminalRunStatus(status.state)) {
      if (status.state !== "completed") {
        throw new Error(status.errorText ?? `Chat verification failed with state=${status.state}`);
      }

      return status.responseText ?? "";
    }

    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for Operit chat completion on ${device.id}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const config = loadAppConfig();
  const logger = new Logger(config.logLevel);
  const client = new OperitClient(config, logger);
  const devices = config.devices
    .filter((device) => device.enabled)
    .filter((device) => !options.deviceId || device.id === options.deviceId)
    .map(toDeviceRecord);

  if (devices.length === 0) {
    throw new Error(options.deviceId ? `Device not found or disabled: ${options.deviceId}` : "No enabled devices configured");
  }

  let hasHealthFailure = false;
  for (const device of devices) {
    try {
      const health = await client.checkHealth(device);
      const marker = health.healthy ? "OK" : "FAIL";
      process.stdout.write(`[${marker}] ${device.id} health healthy=${health.healthy} busy=${health.busy} version=${health.version ?? "n/a"}\n`);
      if (!health.healthy) {
        hasHealthFailure = true;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      hasHealthFailure = true;
      process.stdout.write(`[FAIL] ${device.id} health error=${message}\n`);
    }
  }

  if (options.healthOnly) {
    process.exit(hasHealthFailure ? 1 : 0);
  }

  const chatDevice = devices.find((device) => device.id === (options.chatDeviceId ?? options.deviceId)) ?? devices[0];
  if (!chatDevice) {
    throw new Error("No device available for chat verification");
  }

  process.stdout.write(`[INFO] chat verification device=${chatDevice.id}\n`);
  const reply = await verifyChat(client, chatDevice, options.prompt, options.timeoutSec);
  process.stdout.write(`[OK] ${chatDevice.id} chat reply=${JSON.stringify(reply)}\n`);

  process.exit(hasHealthFailure ? 1 : 0);
}

main().catch((error) => {
  printUsage();
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
