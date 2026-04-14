import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { exportProjectMemoryBundle } from '../../services/team-memory-sync.js';

export function registerExportMemoryBundle(server: McpServer): void {
  server.tool(
    'export_memory_bundle',
    'Export a project memory bundle that can be shared or imported elsewhere. Secret-like entries are skipped.',
    {
      project: z.string().describe('Project identifier'),
    },
    async ({ project }) => {
      const result = await exportProjectMemoryBundle(project);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({
          exported: result.exported,
          skipped: result.skipped,
          bundle_json: JSON.stringify(result.bundle),
        }) }],
      };
    },
  );
}
