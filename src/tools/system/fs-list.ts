import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Dirent, Stats } from 'node:fs';

type EntryType = 'file' | 'dir' | 'symlink' | 'other';

function entryTypeFromDirent(entry: Dirent): EntryType {
  if (entry.isSymbolicLink()) return 'symlink';
  if (entry.isDirectory()) return 'dir';
  if (entry.isFile()) return 'file';
  return 'other';
}

export function registerFsList(server: McpServer): void {
  server.tool(
    'fs_list',
    'List directory entries. Supports recursive traversal.',
    {
      path: z.string().describe('Absolute or relative path to the directory'),
      recursive: z.boolean().optional().describe('Recurse into subdirectories (default: false)'),
      includeHidden: z.boolean().optional().describe('Include entries whose name starts with "." (default: true)'),
      maxEntries: z.number().int().min(1).optional().describe('Cap on returned entries (default: 10000)'),
    },
    async ({ path, recursive, includeHidden, maxEntries }) => {
      if (!path) {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path required', code: 'EINVAL' }) }] };
      }
      const doRecurse = recursive ?? false;
      const showHidden = includeHidden ?? true;
      const cap = maxEntries ?? 10_000;
      const entries: Array<{
        name: string;
        relPath: string;
        type: EntryType;
        size: number;
        mtime: string;
      }> = [];
      let truncated = false;

      async function walk(dir: string): Promise<void> {
        if (truncated) return;
        let dirents: Dirent[];
        try {
          dirents = await readdir(dir, { withFileTypes: true });
        } catch (error: any) {
          if (dir === path) throw error;
          return;
        }
        for (const dirent of dirents) {
          if (!showHidden && dirent.name.startsWith('.')) continue;
          if (entries.length >= cap) {
            truncated = true;
            return;
          }
          const full = join(dir, dirent.name);
          const type = entryTypeFromDirent(dirent);
          let st: Stats | null = null;
          try {
            st = await stat(full);
          } catch {
            st = null;
          }
          entries.push({
            name: dirent.name,
            relPath: relative(path, full).split(/[\\/]/).join('/') || dirent.name,
            type,
            size: st?.size ?? 0,
            mtime: st?.mtime.toISOString() ?? '',
          });
          if (doRecurse && type === 'dir') {
            await walk(full);
          }
        }
      }

      try {
        const rootStat = await stat(path);
        if (!rootStat.isDirectory()) {
          return { content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Path is not a directory', code: 'ENOTDIR', path }) }] };
        }
        await walk(path);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ path, count: entries.length, entries, truncated }) }],
        };
      } catch (error: any) {
        const code = error?.code ?? 'EUNKNOWN';
        return { content: [{ type: 'text' as const, text: JSON.stringify({ error: error?.message ?? 'Unknown error', code, path }) }] };
      }
    }
  );
}
