import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { selectRandomDevices } from "../devices.js";
import { dispatchJob } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { waitForJobOutcome } from "../wait-modes.js";
import { assertValidPrompt, runInputSchema, textResult } from "./helpers.js";

const schema = runInputSchema.extend({
  count: z.number().int().positive(),
  group: z.string().min(1).optional(),
});

export function registerFleetRunOnRandomTool(server: McpServer, context: AppContext): void {
  server.tool("fleet.run_on_random", "Dispatch a prompt to a random subset of enabled devices.", schema.shape, async (input) => {
    assertValidPrompt(input.prompt);
    const devices = selectRandomDevices(context.db, input.count, input.group);
    if (devices.length === 0) {
      throw new Error("No devices matched the random selection.");
    }

    const job = await dispatchJob(context.db, context.operitClient, context.permissionGuard, context.logger, {
      mode: "random",
      prompt: input.prompt,
      timeoutSec: input.timeout_sec,
      waitMode: input.wait_mode,
      waitForCount: input.wait_for_count,
      waitDeadlineSec: input.wait_deadline_sec,
      target: { mode: "random", count: input.count, group: input.group ?? null },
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
