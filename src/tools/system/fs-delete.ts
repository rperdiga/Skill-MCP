import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { lstat, rm, unlink } from 'node:fs/promises';
import { parse, resolve } from 'node:path';

function isFilesystemRoot(absPath: string): boolean {
  const parsed = parse(absPath);
  return absPath === parsed.root;
}

export function registerFsDelete(server: McpServer): void {
  server.tool(
    'fs_delete',
    'Delete a file or directory. For non-empty directories set recursive: true.',
    {
      path: z.string().describe('Absolute or relative path to delete'),
      recursive: z.boolean().optional().describe('Recursively delete directories (default: false)'),
    },
    async ({ path, recursive }) => {
      if (!path || !path.trim()) {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path required', code: 'EINVAL' }) }] };
      }
      const absolute = resolve(path);
      if (isFilesystemRoot(absolute)) {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Refusing to delete filesystem root', code: 'EINVAL', path: absolute }) }] };
      }
      try {
        const st = await lstat(path);
        if (st.isDirectory() && !st.isSymbolicLink()) {
          if (recursive) {
            await rm(path, { recursive: true, force: true });
          } else {
            await rm(path, { recursive: false });
          }
        } else {
          await unlink(path);
        }
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ path, deleted: true }) }],
        };
      } catch (error: any) {
        const code = error?.code ?? 'EUNKNOWN';
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: error?.message ?? 'Unknown error', code, path }) }] };
      }
    }
  );
}
