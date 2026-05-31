import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { selectDevicesByIds } from "../devices.js";
import { dispatchJob } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { waitForJobOutcome } from "../wait-modes.js";
import { assertValidPrompt, runInputSchema, textResult } from "./helpers.js";

const schema = runInputSchema.extend({
  device_ids: z.array(z.string().min(1)).min(1),
});

export function registerFleetRunOnDevicesTool(server: McpServer, context: AppContext): void {
  server.tool("fleet.run_on_devices", "Dispatch a prompt to an explicit list of devices.", schema.shape, async (input) => {
    assertValidPrompt(input.prompt);
    const devices = selectDevicesByIds(context.db, input.device_ids);
    if (devices.length === 0) {
      throw new Error("No enabled devices matched the requested device_ids.");
    }

    const foundIds = new Set(devices.map((device) => device.id));
    const missing = input.device_ids.filter((deviceId) => !foundIds.has(deviceId));
    if (missing.length > 0) {
      throw new Error(`Unknown or disabled devices: ${missing.join(", ")}`);
    }

    const job = await dispatchJob(context.db, context.operitClient, context.permissionGuard, context.logger, {
      mode: "devices",
      prompt: input.prompt,
      timeoutSec: input.timeout_sec,
      waitMode: input.wait_mode,
      waitForCount: input.wait_for_count,
      waitDeadlineSec: input.wait_deadline_sec,
      target: { mode: "devices", deviceIds: input.device_ids },
      deviceIds: devices.map((device) => device.id),
    });

    const summary = await waitForJobOutcome(context.db, context.operitClient, context.permissionGuard, context.logger, job.id, {
      waitMode: input.wait_mode,
      waitForCount: input.wait_for_count,
      waitDeadlineSec: input.wait_deadline_sec,
      waitLoopIntervalMs: context.config.waitLoopIntervalMs,
    });
    return textResult(summary);
  });
}
