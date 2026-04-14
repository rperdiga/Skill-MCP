import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { runShell } from '../../util/shell.js';

export function registerShellExec(server: McpServer): void {
  server.tool(
    'shell_exec',
    'Execute a shell command and return stdout, stderr, and exit code. Default shell is PowerShell on Windows, sh elsewhere.',
    {
      command: z.string().describe('Command string to execute, passed verbatim to the chosen shell'),
      shell: z.enum(['powershell', 'pwsh', 'cmd', 'bash', 'sh']).optional().describe('Shell to run under (default: powershell on Windows, sh elsewhere)'),
      cwd: z.string().optional().describe('Working directory (default: server process cwd)'),
      env: z.record(z.string()).optional().describe('Environment variables merged onto the server env'),
      timeoutMs: z.number().int().min(1_000).optional().describe('Timeout in milliseconds (default from SKILL_MCP_SHELL_TIMEOUT_MS)'),
      input: z.string().optional().describe('String written to stdin as UTF-8'),
    },
    async ({ command, shell, cwd, env, timeoutMs, input }) => {
      try {
        const result = await runShell(command, { shell, cwd, env, timeoutMs, input });
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
        };
      } catch (error: any) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ error: error?.message ?? 'Unknown error', code: 'EUNKNOWN' }) }],
        };
      }
    }
  );
}
