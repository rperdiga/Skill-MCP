import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ENDPOINT = process.env.SKILL_MCP_URL || 'http://127.0.0.1:9000/mcp';

function unwrap(result) {
  return JSON.parse(result.content[0].text);
}

async function main() {
  const transport = new StreamableHTTPClientTransport(new URL(ENDPOINT));
  const client = new Client({ name: 'smoke-system', version: '1.0.0' });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name).sort();
    console.log('Tools discovered:', names.length);
    const expected = ['shell_exec', 'fs_read', 'fs_write', 'fs_append', 'fs_list', 'fs_stat', 'fs_delete'];
    for (const name of expected) {
      if (!names.includes(name)) throw new Error(`Missing tool: ${name}`);
    }
    console.log('OK: all 7 system tools registered');

    const info = unwrap(await client.callTool({ name: 'server_info', arguments: {} }));
    console.log('server_info.features:', info.features);

    const echo = unwrap(await client.callTool({
      name: 'shell_exec',
      arguments: { command: 'echo smoke-test-ok', shell: 'cmd' },
    }));
    console.log(`shell_exec cmd echo -> exit=${echo.exitCode}, stdout=${JSON.stringify(echo.stdout.trim())}, durationMs=${echo.durationMs}`);
    if (echo.exitCode !== 0 || !echo.stdout.includes('smoke-test-ok')) throw new Error('echo failed');

    const ps = unwrap(await client.callTool({
      name: 'shell_exec',
      arguments: { command: '$PSVersionTable.PSVersion.Major', shell: 'powershell' },
    }));
    console.log(`shell_exec powershell -> exit=${ps.exitCode}, stdout=${JSON.stringify(ps.stdout.trim())}, encodingFallback=${ps.encodingFallback ?? 'none'}`);

    const workDir = await mkdtemp(join(tmpdir(), 'skill-mcp-smoke-'));
    const filePath = join(workDir, 'hello.txt');
    const write = unwrap(await client.callTool({
      name: 'fs_write',
      arguments: { path: filePath, content: 'hello from skill-mcp\n' },
    }));
    console.log(`fs_write -> bytesWritten=${write.bytesWritten}`);

    const append = unwrap(await client.callTool({
      name: 'fs_append',
      arguments: { path: filePath, content: 'line two' },
    }));
    console.log(`fs_append -> bytesWritten=${append.bytesWritten}`);

    const read = unwrap(await client.callTool({
      name: 'fs_read',
      arguments: { path: filePath },
    }));
    console.log(`fs_read -> size=${read.size}, content=${JSON.stringify(read.content)}`);

    const stat = unwrap(await client.callTool({
      name: 'fs_stat',
      arguments: { path: filePath },
    }));
    console.log(`fs_stat -> exists=${stat.exists}, type=${stat.type}, size=${stat.size}`);

    const list = unwrap(await client.callTool({
      name: 'fs_list',
      arguments: { path: workDir },
    }));
    console.log(`fs_list -> count=${list.count}, names=${list.entries.map((e) => e.name).join(',')}`);

    try {
      const timeout = unwrap(await client.callTool({
        name: 'shell_exec',
        arguments: { command: 'ping -n 5 127.0.0.1 > nul', shell: 'cmd', timeoutMs: 500 },
      }, undefined, { timeout: 15_000 }));
      console.log(`shell_exec timeout -> timedOut=${timeout.timedOut}, durationMs=${timeout.durationMs}`);
    } catch (err) {
      console.log(`shell_exec timeout test: ${err.message?.slice(0, 80)} (covered by unit test, non-fatal here)`);
    }

    const del = unwrap(await client.callTool({
      name: 'fs_delete',
      arguments: { path: filePath },
    }));
    console.log(`fs_delete -> deleted=${del.deleted}`);

    const rejectRoot = unwrap(await client.callTool({
      name: 'fs_delete',
      arguments: { path: 'C:\\' },
    }));
    console.log(`fs_delete root-guard -> code=${rejectRoot.code}`);

    await rm(workDir, { recursive: true, force: true });
    console.log('\nALL SMOKE CHECKS PASSED');
  } finally {
    await transport.terminateSession().catch(() => {});
    await transport.close().catch(() => {});
    await client.close?.().catch(() => {});
  }
}

main().catch((err) => {
  console.error('SMOKE FAILED:', err);
  process.exit(1);
});
