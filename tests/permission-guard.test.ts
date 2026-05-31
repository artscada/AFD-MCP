import { describe, expect, it } from "vitest";
import { Logger } from "../src/logger.js";
import { PermissionGuard, parsePermissionGuardOutput } from "../src/permission-guard.js";
import type { AppConfig } from "../src/types.js";

const baseConfig: AppConfig = {
  rootDir: "C:/AFD-MCP",
  databasePath: "C:/AFD-MCP/data/test.db",
  devicesPath: "C:/AFD-MCP/config/devices.json",
  logLevel: "error",
  requestTimeoutMs: 5_000,
  pollIntervalMs: 250,
  waitLoopIntervalMs: 250,
  permissionGuard: {
    enabled: true,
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

describe("parsePermissionGuardOutput", () => {
  it("parses Operit always-allow output with tool metadata", () => {
    const result = parsePermissionGuardOutput("204", "[ALLOW] tapped_always_allow=true x=584 y=1836\ntool_in_use=system_tools:list_installed_apps duplicate_tool=true\n", 0);

    expect(result.status).toBe("allowed");
    expect(result.mode).toBe("operit_always_allow");
    expect(result.toolInUse).toBe("system_tools:list_installed_apps");
    expect(result.duplicateTool).toBe(true);
  });

  it("parses Android allow output", () => {
    const result = parsePermissionGuardOutput("204", "[ALLOW] tapped_standard_allow=true x=480 y=2184\n", 0);

    expect(result.status).toBe("allowed");
    expect(result.mode).toBe("android_allow");
  });

  it("parses clear output", () => {
    const result = parsePermissionGuardOutput("204", "[CLEAR] no permission dialog detected\n", 0);

    expect(result.status).toBe("clear");
  });

  it("parses unsupported device output", () => {
    const result = parsePermissionGuardOutput("999", "unknown device id: 999\n", 1);

    expect(result.status).toBe("unsupported");
  });
});

describe("PermissionGuard.checkAndAllow", () => {
  it("returns disabled when the feature is turned off", async () => {
    const guard = new PermissionGuard({
      ...baseConfig,
      permissionGuard: {
        ...baseConfig.permissionGuard,
        enabled: false,
      },
    }, new Logger("error"));

    const result = await guard.checkAndAllow("operit-204");
    expect(result.status).toBe("disabled");
  });

  it("returns unsupported when device id cannot be mapped to phonefarm", async () => {
    const guard = new PermissionGuard(baseConfig, new Logger("error"));

    const result = await guard.checkAndAllow("alpha");
    expect(result.status).toBe("unsupported");
  });
});
