import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { selectDevicesByGroup } from "../devices.js";
import { dispatchJob } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { waitForJobOutcome } from "../wait-modes.js";
import { assertValidPrompt, runInputSchema, textResult } from "./helpers.js";

const schema = runInputSchema.extend({
  group: z.string().min(1),
});

export function registerFleetRunOnGroupTool(server: McpServer, context: AppContext): void {
  server.tool("fleet.run_on_group", "Dispatch a prompt to all enabled devices in a group.", schema.shape, async (input) => {
    assertValidPrompt(input.prompt);
    const devices = selectDevicesByGroup(context.db, input.group);
    if (devices.length === 0) {
      throw new Error(`No enabled devices found in group: ${input.group}`);
    }

    const job = await dispatchJob(context.db, context.operitClient, context.permissionGuard, context.logger, {
      mode: "group",
      prompt: input.prompt,
      timeoutSec: input.timeout_sec,
      waitMode: input.wait_mode,
      waitForCount: input.wait_for_count,
      waitDeadlineSec: input.wait_deadline_sec,
      target: { mode: "group", group: input.group },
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
