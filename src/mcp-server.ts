import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AppContext } from "./runtime.js";
import { registerFleetAuditTool } from "./tools/fleet-audit.js";
import { registerFleetCancelJobTool } from "./tools/fleet-cancel-job.js";
import { registerFleetCancelRunTool } from "./tools/fleet-cancel-run.js";
import { registerFleetCollectResultsTool } from "./tools/fleet-collect-results.js";
import { registerFleetHealthCheckTool } from "./tools/fleet-health-check.js";
import { registerFleetJobStatusTool } from "./tools/fleet-job-status.js";
import { registerFleetListDevicesTool } from "./tools/fleet-list-devices.js";
import { registerFleetRetryFailedTool } from "./tools/fleet-retry-failed.js";
import { registerFleetRetryTimeoutTool } from "./tools/fleet-retry-timeout.js";
import { registerFleetRunOnAllTool } from "./tools/fleet-run-on-all.js";
import { registerFleetRunOnDevicesTool } from "./tools/fleet-run-on-devices.js";
import { registerFleetRunOnGroupTool } from "./tools/fleet-run-on-group.js";
import { registerFleetRunOnRandomTool } from "./tools/fleet-run-on-random.js";

export function createMcpServer(context: AppContext): McpServer {
  const server = new McpServer({
    name: "android-fleet-broadcast-mcp",
    version: "0.1.0",
  });

  registerFleetListDevicesTool(server, context);
  registerFleetHealthCheckTool(server, context);
  registerFleetRunOnAllTool(server, context);
  registerFleetRunOnGroupTool(server, context);
  registerFleetRunOnRandomTool(server, context);
  registerFleetRunOnDevicesTool(server, context);
  registerFleetJobStatusTool(server, context);
  registerFleetCollectResultsTool(server, context);
  registerFleetCancelJobTool(server, context);
  registerFleetCancelRunTool(server, context);
  registerFleetRetryFailedTool(server, context);
  registerFleetRetryTimeoutTool(server, context);
  registerFleetAuditTool(server, context);
  return server;
}
