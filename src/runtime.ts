import "dotenv/config";
import type { DatabaseSync } from "node:sqlite";
import { OperitClient } from "./adapters/operit-client.js";
import { loadAppConfig } from "./config.js";
import { openDatabase } from "./db.js";
import { syncDevices } from "./devices.js";
import { Logger } from "./logger.js";
import { PermissionGuard } from "./permission-guard.js";
import { initializeSchema } from "./schema.js";
import type { AppConfig } from "./types.js";

export interface AppContext {
  config: AppConfig;
  logger: Logger;
  db: DatabaseSync;
  operitClient: OperitClient;
  permissionGuard: PermissionGuard;
}

export function createAppContext(rootDir = process.cwd()): AppContext {
  const config = loadAppConfig(rootDir);
  const logger = new Logger(config.logLevel);
  const db = openDatabase(config.databasePath);
  initializeSchema(db);
  syncDevices(db, config.devices);

  return {
    config,
    logger,
    db,
    operitClient: new OperitClient(config, logger),
    permissionGuard: new PermissionGuard(config, logger),
  };
}
