import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "./logger.js";
import { appendAuditEvent } from "./audit.js";
import { listDevices, updateDeviceHealth } from "./devices.js";
import type { DeviceRecord } from "./types.js";
import type { OperitClient } from "./adapters/operit-client.js";

export async function runFleetHealthCheck(
  db: DatabaseSync,
  client: OperitClient,
  logger: Logger,
) : Promise<{ checked: number; healthy: number; unhealthy: number; devices: Array<DeviceRecord & { error?: string | undefined }> }> {
  const devices = listDevices(db);
  const results: Array<DeviceRecord & { error?: string | undefined }> = [];

  for (const device of devices) {
    try {
      const health = await client.checkHealth(device);
      updateDeviceHealth(db, device.id, {
        healthy: health.healthy,
        busy: health.busy,
        error: health.error,
      });
      appendAuditEvent(db, null, device.id, "device.health_check", {
        healthy: health.healthy,
        busy: health.busy,
        version: health.version,
      });
      results.push({ ...device, healthy: health.healthy, busy: health.busy, error: health.error });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn("Health check failed", { deviceId: device.id, error: message });
      updateDeviceHealth(db, device.id, {
        healthy: false,
        busy: false,
        error: message,
      });
      appendAuditEvent(db, null, device.id, "device.health_check_failed", { error: message });
      results.push({ ...device, healthy: false, busy: false, error: message });
    }
  }

  return {
    checked: results.length,
    healthy: results.filter((device) => device.healthy).length,
    unhealthy: results.filter((device) => !device.healthy).length,
    devices: results,
  };
}
