import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./mcp-server.js";
import { createAppContext } from "./runtime.js";

async function main(): Promise<void> {
  const context = createAppContext();
  const server = createMcpServer(context);
  const transport = new StdioServerTransport();

  context.logger.info("Starting android-fleet-broadcast-mcp", {
    databasePath: context.config.databasePath,
    devicesPath: context.config.devicesPath,
    deviceCount: context.config.devices.length,
  });

  await server.connect(transport);
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
