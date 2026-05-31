import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listAuditEvents } from "../audit.js";
import type { AppContext } from "../runtime.js";
import { textResult } from "./helpers.js";

export function registerFleetAuditTool(server: McpServer, context: AppContext): void {
  server.tool(
    "fleet.audit",
    "Show audit log entries, optionally filtered by job.",
    { job_id: z.string().min(1).optional(), limit: z.number().int().positive().default(100) },
    async ({ job_id, limit }) => {
      const events = listAuditEvents(context.db, job_id, limit);
      return textResult({ events, total: events.length });
    },
  );
}
