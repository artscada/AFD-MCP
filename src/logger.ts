import type { LogLevel } from "./types.js";

const severityOrder: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export class Logger {
  constructor(private readonly level: LogLevel) {}

  debug(message: string, meta?: unknown): void {
    this.write("debug", message, meta);
  }

  info(message: string, meta?: unknown): void {
    this.write("info", message, meta);
  }

  warn(message: string, meta?: unknown): void {
    this.write("warn", message, meta);
  }

  error(message: string, meta?: unknown): void {
    this.write("error", message, meta);
  }

  private write(level: LogLevel, message: string, meta?: unknown): void {
    if (severityOrder[level] < severityOrder[this.level]) {
      return;
    }

    const stamp = new Date().toISOString();
    const suffix = meta === undefined ? "" : ` ${safeJson(meta)}`;
    process.stderr.write(`[${stamp}] ${level.toUpperCase()} ${message}${suffix}\n`);
  }
}

function safeJson(meta: unknown): string {
  try {
    return JSON.stringify(meta);
  } catch {
    return '"[unserializable-meta]"';
  }
}
