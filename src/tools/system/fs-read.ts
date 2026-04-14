import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { open, stat } from 'node:fs/promises';
import { FS_MAX_READ_BYTES } from '../../config.js';

export function registerFsRead(server: McpServer): void {
  server.tool(
    'fs_read',
    'Read a file from the local filesystem. Returns content as UTF-8 text or base64 for binary files.',
    {
      path: z.string().describe('Absolute or relative path to the file'),
      encoding: z.enum(['utf8', 'base64']).optional().describe('Output encoding (default: utf8)'),
      maxBytes: z.number().int().min(1).optional().describe('Maximum bytes to read (default from SKILL_MCP_FS_MAX_READ_BYTES)'),
    },
    async ({ path, encoding, maxBytes }) => {
      if (!path) {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path required', code: 'EINVAL' }) }] };
      }
      const enc = encoding ?? 'utf8';
      const limit = maxBytes ?? FS_MAX_READ_BYTES;
      try {
        const info = await stat(path);
        if (info.isDirectory()) {
          return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path is a directory', code: 'EISDIR', path }) }] };
        }
        const size = info.size;
        const readBytes = Math.min(size, limit);
        const truncated = size > limit;
        const buf = Buffer.alloc(readBytes);
        const handle = await open(path, 'r');
        try {
          if (readBytes > 0) {
            await handle.read(buf, 0, readBytes, 0);
          }
        } finally {
          await handle.close();
        }
        const content = enc === 'base64' ? buf.toString('base64') : buf.toString('utf8');
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ path, encoding: enc, size, content, truncated }) }],
        };
      } catch (error: any) {
        const code = error?.code ?? 'EUNKNOWN';
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: error?.message ?? 'Unknown error', code, path }) }] };
      }
    }
  );
}
