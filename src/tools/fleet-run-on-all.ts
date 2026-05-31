import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { selectEnabledDevices } from "../devices.js";
import { dispatchJob } from "../runs.js";
import type { AppContext } from "../runtime.js";
import { waitForJobOutcome } from "../wait-modes.js";
import { assertValidPrompt, runInputSchema, textResult } from "./helpers.js";

export function registerFleetRunOnAllTool(server: McpServer, context: AppContext): void {
  server.tool("fleet.run_on_all", "Dispatch a prompt to all enabled devices.", runInputSchema.shape, async (input) => {
    assertValidPrompt(input.prompt);
    const devices = selectEnabledDevices(context.db);
    if (devices.length === 0) {
      throw new Error("No enabled devices available.");
    }

    const job = await dispatchJob(context.db, context.operitClient, context.permissionGuard, context.logger, {
      mode: "all",
      prompt: input.prompt,
      timeoutSec: input.timeout_sec,
      waitMode: input.wait_mode,
      waitForCount: input.wait_for_count,
      waitDeadlineSec: input.wait_deadline_sec,
      target: { mode: "all" },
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
