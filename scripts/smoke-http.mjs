import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const tempRoot = await mkdtemp(join(tmpdir(), 'skill-mcp-smoke-'));
const claudeHome = join(tempRoot, '.claude');
const authToken = 'skill-mcp-smoke-token';

process.env.SKILL_MCP_CLAUDE_HOME = claudeHome;
process.env.MCP_API_KEY = authToken;
process.env.ALLOWED_ORIGINS = 'localhost,127.0.0.1';

await mkdir(join(claudeHome, 'skills', 'smoke-skill'), { recursive: true });
await writeFile(
  join(claudeHome, 'skills', 'smoke-skill', 'SKILL.md'),
  [
    '---',
    'name: smoke-skill',
    'description: Smoke test skill for Skill MCP.',
    '---',
    '',
    'This skill exists only for smoke validation.',
    '',
  ].join('\n'),
  'utf-8',
);

const { startSkillMcpHttpServer } = await import('../build/http-server.js');
const server = await startSkillMcpHttpServer({
  apiKey: authToken,
  host: '127.0.0.1',
  port: 0,
  transportMode: 'both',
});

const transport = new StreamableHTTPClientTransport(new URL(server.endpoints.mcp), {
  requestInit: {
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
  },
});
const client = new Client({
  name: 'skill-mcp-smoke-client',
  version: '1.0.0',
});

try {
  const health = await fetch(server.endpoints.health);
  assert.equal(health.status, 200);

  await client.connect(transport);

  const result = await client.callTool({
    name: 'server_info',
    arguments: {},
  });
  assert.ok(result.content?.[0]?.text, 'Expected text from server_info');

  console.log('Smoke test passed.');
  console.log(`Health: ${server.endpoints.health}`);
  console.log(`MCP: ${server.endpoints.mcp}`);
} finally {
  await transport.terminateSession().catch(() => {});
  await transport.close().catch(() => {});
  if (typeof client.close === 'function') {
    await client.close().catch(() => {});
  }
  await server.close().catch(() => {});
  await rm(tempRoot, { recursive: true, force: true }).catch(() => {});

  delete process.env.ALLOWED_ORIGINS;
  delete process.env.MCP_API_KEY;
  delete process.env.SKILL_MCP_CLAUDE_HOME;
}
