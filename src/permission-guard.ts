import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AppConfig } from "./types.js";
import type { Logger } from "./logger.js";

const execFileAsync = promisify(execFile);

export type PermissionGuardStatus = "disabled" | "unsupported" | "clear" | "allowed" | "error";

export interface PermissionGuardResult {
  status: PermissionGuardStatus;
  phonefarmDeviceId: string | null;
  mode: "operit_always_allow" | "android_allow" | null;
  toolInUse: string | null;
  duplicateTool: boolean | null;
  output: string;
  exitCode: number | null;
}

type ExecRunner = (file: string, args: string[], options: { cwd: string; windowsHide: boolean; timeout: number; maxBuffer: number }) => Promise<{ stdout: string; stderr: string }>;

export class PermissionGuard {
  constructor(
    private readonly config: AppConfig,
    private readonly logger: Logger,
    private readonly runner: ExecRunner = execFileAsync,
  ) {}

  async checkAndAllow(deviceId: string): Promise<PermissionGuardResult> {
    if (!this.config.permissionGuard.enabled) {
      return {
        status: "disabled",
        phonefarmDeviceId: null,
        mode: null,
        toolInUse: null,
        duplicateTool: null,
        output: "",
        exitCode: null,
      };
    }

    const phonefarmDeviceId = toPhonefarmDeviceId(deviceId);
    if (!phonefarmDeviceId) {
      return {
        status: "unsupported",
        phonefarmDeviceId: null,
        mode: null,
        toolInUse: null,
        duplicateTool: null,
        output: "",
        exitCode: null,
      };
    }

    try {
      const result = await this.runner("cmd.exe", ["/c", this.config.permissionGuard.command, phonefarmDeviceId], {
        cwd: this.config.permissionGuard.phonefarmRoot,
        windowsHide: true,
        timeout: this.config.permissionGuard.timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
      });

      const output = [result.stdout, result.stderr].filter(Boolean).join("");
      return parsePermissionGuardOutput(phonefarmDeviceId, output, 0);
    } catch (error) {
      const maybe = error as { stdout?: string; stderr?: string; code?: number | string; message?: string };
      const output = [maybe.stdout, maybe.stderr, maybe.message].filter(Boolean).join("\n");
      const exitCode = typeof maybe.code === "number" ? maybe.code : null;
      const parsed = parsePermissionGuardOutput(phonefarmDeviceId, output, exitCode);
      if (parsed.status === "error") {
        this.logger.warn("Permission guard command failed", { deviceId, phonefarmDeviceId, exitCode, output });
      }
      return parsed;
    }
  }
}

export function parsePermissionGuardOutput(phonefarmDeviceId: string | null, output: string, exitCode: number | null): PermissionGuardResult {
  const toolMatch = output.match(/tool_in_use=([^\s]+)\s+duplicate_tool=(true|false)/i);
  const toolInUse = toolMatch?.[1] ?? null;
  const duplicateTool = toolMatch?.[2] ? toolMatch[2].toLowerCase() === "true" : null;

  if (/\[ALLOW\]\s+tapped_always_allow=true/i.test(output)) {
    return {
      status: "allowed",
      phonefarmDeviceId,
      mode: "operit_always_allow",
      toolInUse,
      duplicateTool,
      output,
      exitCode,
    };
  }

  if (/\[ALLOW\]\s+tapped_standard_allow=true/i.test(output)) {
    return {
      status: "allowed",
      phonefarmDeviceId,
      mode: "android_allow",
      toolInUse,
      duplicateTool,
      output,
      exitCode,
    };
  }

  if (/\[CLEAR\]/i.test(output)) {
    return {
      status: "clear",
      phonefarmDeviceId,
      mode: null,
      toolInUse,
      duplicateTool,
      output,
      exitCode,
    };
  }

  if (/unknown device id/i.test(output)) {
    return {
      status: "unsupported",
      phonefarmDeviceId,
      mode: null,
      toolInUse,
      duplicateTool,
      output,
      exitCode,
    };
  }

  return {
    status: "error",
    phonefarmDeviceId,
    mode: null,
    toolInUse,
    duplicateTool,
    output,
    exitCode,
  };
}

function toPhonefarmDeviceId(value: string): string | null {
  if (/^\d{3}$/.test(value)) {
    return value;
  }

  const match = value.match(/(\d{3})$/);
  return match?.[1] ?? null;
}
