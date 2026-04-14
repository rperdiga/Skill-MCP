import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export function registerFsWrite(server: McpServer): void {
  server.tool(
    'fs_write',
    'Write content to a file, overwriting any existing file.',
    {
      path: z.string().describe('Absolute or relative path to the file'),
      content: z.string().describe('Content to write'),
      encoding: z.enum(['utf8', 'base64']).optional().describe('Input encoding for content (default: utf8)'),
      createDirs: z.boolean().optional().describe('Create parent directories if missing (default: true)'),
    },
    async ({ path, content, encoding, createDirs }) => {
      if (!path) {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path required', code: 'EINVAL' }) }] };
      }
      const enc = encoding ?? 'utf8';
      const makeDirs = createDirs ?? true;
      try {
        if (makeDirs) {
          await mkdir(dirname(path), { recursive: true });
        }
        const buf = enc === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
        await writeFile(path, buf);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ path, bytesWritten: buf.length }) }],
        };
      } catch (error: any) {
        const code = error?.code ?? 'EUNKNOWN';
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: error?.message ?? 'Unknown error', code, path }) }] };
      }
    }
  );
}
