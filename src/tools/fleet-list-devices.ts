import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listDevices } from "../devices.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetListDevicesTool(server: McpServer, context: AppContext): void {
  server.tool("fleet.list_devices", "List configured fleet devices and groups.", async () => {
    const devices = listDevices(context.db);
    const groups = [...new Set(devices.flatMap((device) => device.groups))].sort();
    return textResult({ devices, groups, total: devices.length });
  });
}
