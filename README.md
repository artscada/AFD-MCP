# Android Fleet Broadcast MCP

Standalone MCP server for dispatching prompt-like tasks to an Android phone fleet through Operit-style HTTP endpoints.

## What is included now

- TypeScript MCP server over stdio
- SQLite-backed job, run, device, and audit persistence
- Device registry loaded from `config/devices.json`
- Core `fleet.*` tools for listing devices, health checks, job dispatching, result collection, cancellation, and retries
- Operit external HTTP chat adapter with bearer-token authentication and SSE message streaming
- Optional permission post-check bridge to `C:\phonefarm\permission_allow.cmd` for automatic Android and Operit dialog cleanup

## Current assumptions

- Node.js 24+ is required.
- SQLite uses the built-in `node:sqlite` module from Node 24. It still emits an experimental warning in current Node releases.
- The current adapter is wired to the documented Operit external HTTP API from `C:\phonefarm_shards\codex1\Operit\docs\external_http_chat.md`: `GET /api/health` and `POST /api/external-chat`.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy `.env.example` to `.env` and set your real Operit bearer tokens there.

3. Edit `config/devices.json` with your real devices. Keep secrets in `.env` by referencing them with `token_env`.

4. Initialize the database:

```bash
npm run init-db
```

5. Start the MCP server:

```bash
npm run dev
```

## Mission Control integration

Mission Control can use this project as the runtime fleet layer instead of calling Operit directly.

Recommended Windows path layout:

```text
C:\AFD-MCP
C:\phonefarm_shards\codex1\mission-control
C:\phonefarm_shards\codex1\Operit
```

Mission Control bridge env example:

```bash
AFD_MCP_COMMAND=C:\AFD-MCP\start-mcp-server.cmd
AFD_MCP_ARGS_JSON=[]
AFD_MCP_CWD=C:\AFD-MCP
```

With that setup the live chain becomes:

```text
Mission Control -> android-fleet-broadcast-mcp -> Operit HTTP API -> phone UI
```

Mission Control can keep its own dashboard records for Operit devices and run history, while this project becomes the single execution and health-check dispatcher.

## Smoke check

Use the built-in live validator to confirm that the configured Operit devices answer on `GET /api/health` and that one device can complete a real `POST /api/external-chat` run.

```bash
npm run smoke
```

Useful variants:

```bash
npm run smoke -- --health-only
npm run smoke -- --device operit-204
npm run smoke -- --chat-device operit-205 --prompt "Reply with exactly: MCP_OK"
```

## MCP smoke check

Use the MCP-level validator to exercise the registered tools end-to-end through an in-memory MCP client/server pair.

```bash
npm run mcp-smoke
```

Useful variants:

```bash
npm run mcp-smoke -- --health-only
npm run mcp-smoke -- --device operit-204
```

## Tools

- `fleet.list_devices`
- `fleet.health_check`
- `fleet.run_on_all`
- `fleet.run_on_group`
- `fleet.run_on_random`
- `fleet.run_on_devices`
- `fleet.job_status`
- `fleet.collect_results`
- `fleet.cancel_job`
- `fleet.cancel_run`
- `fleet.retry_failed`
- `fleet.retry_timeout`
- `fleet.audit`

## Device config example

```json
[
  {
    "id": "operit-204",
    "name": "operit-204",
    "baseUrl": "http://192.168.28.204:8094",
    "token_env": "AFB_MCP_OPERIT_204_TOKEN",
    "enabled": true,
    "groups": ["all", "root", "telegram"]
  }
]
```

Example `.env` entries:

```bash
AFB_MCP_OPERIT_204_TOKEN=REPLACE_ME_204
AFB_MCP_OPERIT_205_TOKEN=REPLACE_ME_205
AFB_MCP_OPERIT_217_TOKEN=REPLACE_ME_217
```

## Notes

- Operit requests are dispatched through the external chat API and tracked locally by `request_id`.
- `.env` is the intended place for real bearer tokens; `config/devices.json` should only reference them through `token_env`.
- Live Operit `GET /api/health` is considered healthy when the response reports `enabled=true` and `service_running=true`.
- `wait_mode=none` returns immediately after the batch is dispatched.
- Wait modes `all`, `first`, `count`, and `deadline` keep polling until their condition is satisfied.
- Retry tools create a new job and preserve the original audit trail instead of mutating the old job.
- Permission auto-allow is designed for real phonefarm operation and has been validated on live devices rather than a mock harness.
