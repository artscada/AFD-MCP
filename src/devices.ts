import type { DatabaseSync } from "node:sqlite";
import { mapDeviceRow } from "./db.js";
import type { DeviceConfig, DeviceRecord } from "./types.js";

function nowIso(): string {
  return new Date().toISOString();
}

export function syncDevices(db: DatabaseSync, devices: DeviceConfig[]): void {
  const statement = db.prepare(
    `
      INSERT INTO devices (
        id, name, base_url, token, groups_json, enabled, healthy, busy, last_seen_at, last_error, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, COALESCE((SELECT healthy FROM devices WHERE id = ?), 0), COALESCE((SELECT busy FROM devices WHERE id = ?), 0), COALESCE((SELECT last_seen_at FROM devices WHERE id = ?), NULL), COALESCE((SELECT last_error FROM devices WHERE id = ?), NULL), ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        base_url = excluded.base_url,
        token = excluded.token,
        groups_json = excluded.groups_json,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at
    `,
  );

  const timestamp = nowIso();
  for (const device of devices) {
    statement.run(
      device.id,
      device.name,
      device.baseUrl,
      device.token,
      JSON.stringify(device.groups),
      device.enabled ? 1 : 0,
      device.id,
      device.id,
      device.id,
      device.id,
      timestamp,
    );
  }
}

export function listDevices(db: DatabaseSync): DeviceRecord[] {
  const rows = db.prepare(
    `
      SELECT id, name, base_url, token, groups_json, enabled, healthy, busy, last_seen_at, last_error, updated_at
      FROM devices
      ORDER BY id ASC
    `,
  ).all() as Array<Record<string, unknown>>;

  return rows.map(mapDeviceRow);
}

export function getDeviceById(db: DatabaseSync, deviceId: string): DeviceRecord | null {
  const row = db.prepare(
    `
      SELECT id, name, base_url, token, groups_json, enabled, healthy, busy, last_seen_at, last_error, updated_at
      FROM devices
      WHERE id = ?
    `,
  ).get(deviceId) as Record<string, unknown> | undefined;

  return row ? mapDeviceRow(row) : null;
}

export function selectEnabledDevices(db: DatabaseSync): DeviceRecord[] {
  return listDevices(db).filter((device) => device.enabled);
}

export function selectDevicesByGroup(db: DatabaseSync, group: string): DeviceRecord[] {
  return selectEnabledDevices(db).filter((device) => device.groups.includes(group));
}

export function selectDevicesByIds(db: DatabaseSync, deviceIds: string[]): DeviceRecord[] {
  const wanted = new Set(deviceIds);
  return selectEnabledDevices(db).filter((device) => wanted.has(device.id));
}

export function selectRandomDevices(db: DatabaseSync, count: number, group?: string): DeviceRecord[] {
  const pool = group ? selectDevicesByGroup(db, group) : selectEnabledDevices(db);
  const copy = [...pool];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[randomIndex]] = [copy[randomIndex]!, copy[index]!];
  }

  return copy.slice(0, Math.min(count, copy.length));
}

export function updateDeviceHealth(
  db: DatabaseSync,
  deviceId: string,
  input: { healthy: boolean; busy: boolean; error?: string | undefined },
): void {
  db.prepare(
    `
      UPDATE devices
      SET healthy = ?, busy = ?, last_seen_at = ?, last_error = ?, updated_at = ?
      WHERE id = ?
    `,
  ).run(
    input.healthy ? 1 : 0,
    input.busy ? 1 : 0,
    input.healthy ? nowIso() : null,
    input.error ?? null,
    nowIso(),
    deviceId,
  );
}
