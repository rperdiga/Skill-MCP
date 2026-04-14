# Skill-MCP

An MCP (Model Context Protocol) server that exposes Claude Code's memory, skills, and task management to any MCP-compatible client — plus a native shell + filesystem toolset so a single endpoint covers the common Windows automation surface.

Built for the Mendix Studio Pro **Maia** agent, but usable by any MCP client.

## Features

- **Memory tools** — save / recall / search / list / delete memories per project, auto-extract candidates from text, batch save, secret scan, import/export bundles.
- **Skill tools** — list / get / read skill references, with path-context matching.
- **Task tools** — create / list / update / get / delete tasks with dependencies.
- **Marketplace tools** — browse / search / install / uninstall skills from remote repos.
- **System tools** — `shell_exec`, `fs_read`, `fs_write`, `fs_append`, `fs_list`, `fs_stat`, `fs_delete` (feature-flagged; enabled by default).
- **Resources + prompts** — Maia-oriented resource URIs (`skill-mcp://memory/{project}/index`, etc.) and prompt templates.
- **Diagnostics** — `server_info`, `diagnostics`, health endpoint.

## Transport

Streamable HTTP (default) and SSE on `127.0.0.1:9000`. Bearer-token auth via `MCP_API_KEY`. Origin allow-list enforced.

## Quick start

```bash
npm install
npm run build
npm start
```

Or use `StartSkillMCP.bat` on Windows.

Inspect:

```bash
npm run inspect
```

Smoke-test the live server:

```bash
npm run smoke
```

## Configuration

All configurable via environment variables or `--key=value` CLI args:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `9000` | Listen port |
| `HOST` | `127.0.0.1` | Bind address |
| `SKILL_MCP_TRANSPORT` | `stream` | `stream` \| `sse` \| `both` |
| `MCP_API_KEY` | unset | Bearer token required on `/mcp` if set |
| `ALLOWED_ORIGINS` | `localhost,127.0.0.1,::1` | CORS origin allow-list |
| `SKILL_MCP_CLAUDE_HOME` | `~/.claude` | Base directory for project data |
| `SKILL_MCP_ENABLE_AUTO_MEMORY_EXTRACTION` | `false` | Enable auto-extract tool |
| `SKILL_MCP_ENABLE_TEAM_MEMORY_SYNC` | `false` | Enable import/export bundle tools |
| `SKILL_MCP_ENABLE_SYSTEM_TOOLS` | `true` | Enable `shell_exec` + `fs_*` tools |
| `SKILL_MCP_SHELL_TIMEOUT_MS` | `60000` | Default shell command timeout |
| `SKILL_MCP_SHELL_MAX_OUTPUT_BYTES` | `10485760` | Cap per stdout / stderr stream |
| `SKILL_MCP_SHELL_AUDIT_FULL` | `false` | Log full command text (off by default — PowerShell commands often contain secrets) |
| `SKILL_MCP_FS_MAX_READ_BYTES` | `10485760` | Cap for `fs_read` |

## System tools

Seven tools, localhost-scoped, no path sandboxing by design — parity with the previous external Windows shell MCP that this project replaces.

| Tool | Purpose |
|---|---|
| `shell_exec` | Run a command under `powershell` / `pwsh` / `cmd` / `bash` / `sh`. Default: PowerShell on Windows, `sh` elsewhere. Returns `{ stdout, stderr, exitCode, signal, durationMs, timedOut, truncated, encodingFallback? }`. |
| `fs_read` | Read file as utf8 or base64. |
| `fs_write` | Write (overwrite) file. Creates parent dirs by default. |
| `fs_append` | Append to file. |
| `fs_list` | List directory, optional recursive. |
| `fs_stat` | Stat path (`{ exists: false }` for missing paths, not an error). |
| `fs_delete` | Delete file or (recursive) directory. Refuses filesystem root. |

## Tests

```bash
npm test
```

Covers all tool families including shell + fs round-trip.

## Repository layout

- `src/tools/memory/` — memory tools
- `src/tools/skills/` — skill tools
- `src/tools/tasks/` — task tools
- `src/tools/marketplace/` — marketplace tools
- `src/tools/system/` — shell + filesystem tools
- `src/tools/diagnostics/` — diagnostics tool
- `src/storage/` — on-disk persistence layer
- `src/services/` — cross-cutting services (extraction, secret scan, sync)
- `src/util/` — helpers (logger, paths, search, shell)
- `tests/` — node:test suites
- `scripts/` — smoke scripts

## License

MIT
