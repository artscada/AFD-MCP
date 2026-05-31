import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import type { AppConfig, DeviceConfig, LogLevel } from "./types.js";

const deviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  baseUrl: z.url(),
  token: z.string().min(1).optional(),
  token_env: z.string().min(1).optional(),
  enabled: z.boolean().default(true),
  groups: z.array(z.string().min(1)).default([]),
}).superRefine((device, context) => {
  const tokenSources = Number(Boolean(device.token)) + Number(Boolean(device.token_env));
  if (tokenSources !== 1) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Each device must define exactly one of token or token_env.",
      path: ["token"],
    });
  }
});

const devicesSchema = z.array(deviceSchema);

function parseLogLevel(value: string | undefined): LogLevel {
  if (value === "debug" || value === "info" || value === "warn" || value === "error") {
    return value;
  }

  return "info";
}

function parseNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  return fallback;
}

function readDevicesFile(devicesPath: string): DeviceConfig[] {
  const text = readFileSync(devicesPath, "utf8");
  const json = JSON.parse(text) as unknown;
  return devicesSchema.parse(json).map(resolveDeviceConfig);
}

function resolveDeviceConfig(device: z.infer<typeof deviceSchema>): DeviceConfig {
  if (device.token) {
    return {
      id: device.id,
      name: device.name,
      baseUrl: device.baseUrl,
      token: device.token,
      enabled: device.enabled,
      groups: device.groups,
    };
  }

  const envName = device.token_env;
  if (!envName) {
    throw new Error(`Device ${device.id} is missing token configuration.`);
  }

  const token = process.env[envName]?.trim();
  if (!token) {
    throw new Error(`Device ${device.id} expects token in environment variable ${envName}.`);
  }

  return {
    id: device.id,
    name: device.name,
    baseUrl: device.baseUrl,
    token,
    enabled: device.enabled,
    groups: device.groups,
  };
}

export function loadAppConfig(rootDir = process.cwd()): AppConfig {
  const devicesPath = resolve(rootDir, process.env.AFB_MCP_DEVICES_PATH ?? "./config/devices.json");
  const databasePath = resolve(rootDir, process.env.AFB_MCP_DB_PATH ?? "./data/fleet.db");

  return {
    rootDir,
    devicesPath,
    databasePath,
    logLevel: parseLogLevel(process.env.AFB_MCP_LOG_LEVEL),
    requestTimeoutMs: parseNumber(process.env.AFB_MCP_REQUEST_TIMEOUT_MS, 20_000),
    pollIntervalMs: parseNumber(process.env.AFB_MCP_POLL_INTERVAL_MS, 2_500),
    waitLoopIntervalMs: parseNumber(process.env.AFB_MCP_WAIT_LOOP_INTERVAL_MS, 1_500),
    permissionGuard: {
      enabled: parseBoolean(process.env.AFB_MCP_PERMISSION_GUARD_ENABLED, true),
      phonefarmRoot: resolve(rootDir, process.env.AFB_MCP_PERMISSION_GUARD_PHONEFARM_ROOT ?? "C:/phonefarm"),
      command: process.env.AFB_MCP_PERMISSION_GUARD_COMMAND ?? "permission_allow.cmd",
      timeoutMs: parseNumber(process.env.AFB_MCP_PERMISSION_GUARD_TIMEOUT_MS, 20_000),
    },
    operit: {
      healthPath: process.env.AFB_MCP_OPERIT_HEALTH_PATH ?? "/api/health",
      externalChatPath: process.env.AFB_MCP_OPERIT_EXTERNAL_CHAT_PATH ?? "/api/external-chat",
    },
    devices: readDevicesFile(devicesPath),
  };
}
