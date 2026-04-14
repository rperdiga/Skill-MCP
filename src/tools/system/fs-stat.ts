import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { lstat } from 'node:fs/promises';

export function registerFsStat(server: McpServer): void {
  server.tool(
    'fs_stat',
    'Return metadata about a path (type, size, mtime). Returns { exists: false } for missing paths rather than erroring.',
    {
      path: z.string().describe('Absolute or relative path'),
    },
    async ({ path }) => {
      if (!path) {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path required', code: 'EINVAL' }) }] };
      }
      try {
        const st = await lstat(path);
        let type: 'file' | 'dir' | 'symlink' | 'other' = 'other';
        if (st.isSymbolicLink()) type = 'symlink';
        else if (st.isDirectory()) type = 'dir';
        else if (st.isFile()) type = 'file';
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              path,
              exists: true,
              type,
              size: st.size,
              mtime: st.mtime.toISOString(),
              ctime: st.ctime.toISOString(),
              atime: st.atime.toISOString(),
              mode: st.mode,
            }),
          }],
        };
      } catch (error: any) {
        if (error?.code === 'ENOENT') {
          return { content: [{ type: 'text' as const, text: JSON.stringify({ path, exists: false }) }] };
        }
        const code = error?.code ?? 'EUNKNOWN';
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: error?.message ?? 'Unknown error', code, path }) }] };
      }
    }
  );
}
