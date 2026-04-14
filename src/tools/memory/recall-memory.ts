import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { recallMemory } from '../../storage/memory-store.js';

export function registerRecallMemory(server: McpServer): void {
  server.tool(
    'recall_memory',
    'Read a specific memory entry by name.',
    {
      project: z.string().describe('Project identifier'),
      name: z.string().describe('Memory name (filename without .md extension)'),
    },
    async ({ project, name }) => {
      const entry = await recallMemory(project, name);
      if (!entry) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Memory not found', name }) }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(entry) }],
      };
    }
  );
}
