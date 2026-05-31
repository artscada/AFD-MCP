import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { detectOperitPermissionPrompt } from "./operit-permission-prompt.js";
import { detectOperitPermissionOverlay } from "./operit-permission-overlay.js";

const execFileAsync = promisify(execFile);

interface PermissionCheckOptions {
  deviceId: string;
  expectedOperation?: string;
  captureScreenshot: boolean;
}

function parseArgs(argv: string[]): PermissionCheckOptions {
  const options: PermissionCheckOptions = {
    deviceId: "",
    captureScreenshot: true,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--device" && next) {
      options.deviceId = next;
      index += 1;
      continue;
    }

    if (arg === "--expect-op" && next) {
      options.expectedOperation = next;
      index += 1;
      continue;
    }

    if (arg === "--no-screenshot") {
      options.captureScreenshot = false;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!options.deviceId) {
    throw new Error("Missing required --device argument.");
  }

  return options;
}

function printUsage(): void {
  process.stderr.write([
    "Usage: npm run permission-check -- --device operit-204 [--expect-op system_tools:start_app] [--no-screenshot]",
  ].join("\n") + "\n");
}

function toPhonefarmDeviceId(value: string): string {
  if (/^\d+$/.test(value)) {
    return value;
  }

  const match = value.match(/(\d{3})$/);
  if (!match) {
    throw new Error(`Cannot extract phonefarm device id from: ${value}`);
  }

  const phonefarmDeviceId = match[1];
  if (!phonefarmDeviceId) {
    throw new Error(`Cannot extract phonefarm device id from: ${value}`);
  }

  return phonefarmDeviceId;
}

async function runPf(args: string[]): Promise<string> {
  const result = await execFileAsync("cmd.exe", ["/c", "pf.cmd", ...args], {
    cwd: "C:/phonefarm",
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });

  return [result.stdout, result.stderr].filter(Boolean).join("");
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const phonefarmDeviceId = toPhonefarmDeviceId(options.deviceId);
  const artifactsDir = resolve("C:/AFD-MCP/artifacts/permission-check");
  mkdirSync(artifactsDir, { recursive: true });
  const xmlPath = resolve(artifactsDir, `window_${phonefarmDeviceId}.xml`);
  const windowDumpPath = resolve(artifactsDir, `window_dump_${phonefarmDeviceId}.txt`);

  await runPf([phonefarmDeviceId, "dump", xmlPath]);
  const xmlText = readFileSync(xmlPath, "utf8");
  const detection = detectOperitPermissionPrompt(xmlText, options.expectedOperation);
  const windowDumpOutput = await runPf([phonefarmDeviceId, "shell", "dumpsys window windows"]);
  const overlayDetection = detectOperitPermissionOverlay(windowDumpOutput);
  const blocked = detection.blocked || overlayDetection.blocked;

  if (windowDumpOutput.length > 0) {
    writeFileSync(windowDumpPath, windowDumpOutput, "utf8");
  }

  if (blocked) {
    const allMarkers = [
      ...detection.matchedMarkers,
      ...overlayDetection.matchedMarkers,
    ];

    process.stdout.write(`[BLOCKED] device=${options.deviceId} reason=manual_permission matched_markers=${allMarkers.join(" | ")} matched_expected_operation=${detection.matchedExpectedOperation} xml_prompt=${detection.blocked} overlay_prompt=${overlayDetection.blocked}\n`);

    if (options.captureScreenshot) {
      const screenshotOutput = await runPf([phonefarmDeviceId, "screenshot"]);
      const savedMatch = screenshotOutput.match(/saved:\s*(.+)$/im);
      if (savedMatch?.[1]) {
        process.stdout.write(`[BLOCKED] screenshot=${savedMatch[1].trim()}\n`);
      }
    }

    process.exit(10);
  }

  process.stdout.write(`[CLEAR] device=${options.deviceId} manual_permission_prompt_not_detected matched_markers=${detection.matchedMarkers.length} overlay_markers=${overlayDetection.matchedMarkers.length}\n`);
}

main().catch((error) => {
  printUsage();
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
