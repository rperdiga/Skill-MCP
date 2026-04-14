import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { importProjectMemoryBundle } from '../../services/team-memory-sync.js';

export function registerImportMemoryBundle(server: McpServer): void {
  server.tool(
    'import_memory_bundle',
    'Import a project memory bundle using merge or replace semantics. Secret-like entries are skipped.',
    {
      project: z.string().describe('Target project identifier'),
      bundle_json: z.string().describe('Bundle JSON previously returned by export_memory_bundle'),
      mode: z.enum(['merge', 'replace']).optional().describe('How to handle conflicts with existing local memories'),
    },
    async ({ project, bundle_json, mode }) => {
      const result = await importProjectMemoryBundle(project, bundle_json, mode || 'merge');
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      };
    },
  );
}
