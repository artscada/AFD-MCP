import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAppConfig } from "../src/config.js";

const envKeys = [
  "AFB_MCP_DEVICES_PATH",
  "AFB_MCP_OPERIT_204_TOKEN",
] as const;

afterEach(() => {
  for (const key of envKeys) {
    delete process.env[key];
  }
});

describe("loadAppConfig", () => {
  it("resolves device tokens from token_env variables", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "afd-mcp-config-"));

    try {
      const devicesPath = join(tempRoot, "devices.json");
      writeFileSync(devicesPath, JSON.stringify([
        {
          id: "operit-204",
          name: "operit-204",
          baseUrl: "http://192.168.28.204:8094",
          token_env: "AFB_MCP_OPERIT_204_TOKEN",
          enabled: true,
          groups: ["all"],
        },
      ], null, 2));

      process.env.AFB_MCP_DEVICES_PATH = devicesPath;
      process.env.AFB_MCP_OPERIT_204_TOKEN = "token-from-env";

      const config = loadAppConfig(tempRoot);
      expect(config.devices).toHaveLength(1);
      expect(config.devices[0]?.token).toBe("token-from-env");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
