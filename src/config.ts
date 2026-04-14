import { homedir } from 'node:os';
import { join } from 'node:path';

export type TransportMode = 'sse' | 'stream' | 'both';

function parseArgv(): Record<string, string | undefined> {
  const args = process.argv.slice(2);
  const config: Record<string, string | undefined> = {};
  for (const raw of args) {
    if (!raw.startsWith('--')) continue;
    const trimmed = raw.slice(2);
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    config[trimmed.slice(0, eqIdx)] = trimmed.slice(eqIdx + 1);
  }
  return config;
}

export const argv = parseArgv();

function parseInteger(
  value: string | undefined,
  fallback: number,
  minimum: number = 0,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= minimum ? parsed : fallback;
}

function parseTransportMode(value: string | undefined): TransportMode {
  const normalized = (value || 'stream').toLowerCase();
  if (normalized === 'sse' || normalized === 'stream' || normalized === 'both') {
    return normalized;
  }
  return 'stream';
}

function parseCsv(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  const items = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean = false): boolean {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

export const LISTEN_PORT = parseInteger(argv.port || process.env.PORT, 9000, 0);
export const LISTEN_HOST = argv.host || process.env.HOST || '127.0.0.1';
export const TRANSPORT = parseTransportMode(argv.transport || process.env.SKILL_MCP_TRANSPORT);

// Base paths for Claude Code data
export const CLAUDE_HOME = process.env.SKILL_MCP_CLAUDE_HOME || join(homedir(), '.claude');
export const PROJECTS_DIR = process.env.SKILL_MCP_PROJECTS_DIR || join(CLAUDE_HOME, 'projects');
export const SKILLS_DIR = process.env.SKILL_MCP_SKILLS_DIR || join(CLAUDE_HOME, 'skills');
export const TASKS_DIR = process.env.SKILL_MCP_TASKS_DIR || join(CLAUDE_HOME, 'tasks');

// Security and networking
export const DEFAULT_ALLOWED_ORIGINS = ['localhost', '127.0.0.1', '::1'];
export const ALLOWED_ORIGINS = parseCsv(process.env.ALLOWED_ORIGINS, DEFAULT_ALLOWED_ORIGINS);
export const MCP_API_KEY = process.env.MCP_API_KEY || undefined;
export const BODY_LIMIT = process.env.SKILL_MCP_BODY_LIMIT || '1mb';
export const REQUEST_TIMEOUT_MS = parseInteger(
  process.env.SKILL_MCP_REQUEST_TIMEOUT_MS,
  120_000,
  1_000,
);
export const HEADERS_TIMEOUT_MS = parseInteger(
  process.env.SKILL_MCP_HEADERS_TIMEOUT_MS,
  125_000,
  1_000,
);
export const KEEP_ALIVE_TIMEOUT_MS = parseInteger(
  process.env.SKILL_MCP_KEEP_ALIVE_TIMEOUT_MS,
  5_000,
  1_000,
);
export const SESSION_IDLE_TIMEOUT_MS = parseInteger(
  process.env.SKILL_MCP_SESSION_IDLE_TIMEOUT_MS,
  15 * 60_000,
  10_000,
);
export const SESSION_SWEEP_INTERVAL_MS = parseInteger(
  process.env.SKILL_MCP_SESSION_SWEEP_INTERVAL_MS,
  60_000,
  5_000,
);
export const ENABLE_AUTO_MEMORY_EXTRACTION = parseBoolean(
  process.env.SKILL_MCP_ENABLE_AUTO_MEMORY_EXTRACTION,
  false,
);
export const ENABLE_TEAM_MEMORY_SYNC = parseBoolean(
  process.env.SKILL_MCP_ENABLE_TEAM_MEMORY_SYNC,
  false,
);
export const ENABLE_SYSTEM_TOOLS = parseBoolean(
  process.env.SKILL_MCP_ENABLE_SYSTEM_TOOLS,
  true,
);
export const SHELL_DEFAULT_TIMEOUT_MS = parseInteger(
  process.env.SKILL_MCP_SHELL_TIMEOUT_MS,
  60_000,
  1_000,
);
export const SHELL_MAX_OUTPUT_BYTES = parseInteger(
  process.env.SKILL_MCP_SHELL_MAX_OUTPUT_BYTES,
  10_485_760,
  1_024,
);
export const SHELL_AUDIT_FULL = parseBoolean(
  process.env.SKILL_MCP_SHELL_AUDIT_FULL,
  false,
);
export const FS_MAX_READ_BYTES = parseInteger(
  process.env.SKILL_MCP_FS_MAX_READ_BYTES,
  10_485_760,
  1_024,
);

// Server metadata
export const SERVER_NAME = 'Skill MCP Server';
export const SERVER_VERSION = '1.0.0';
