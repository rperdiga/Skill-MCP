import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { deleteMemory } from '../../storage/memory-store.js';

export function registerDeleteMemory(server: McpServer): void {
  server.tool(
    'delete_memory',
    'Delete a memory entry and update the index.',
    {
      project: z.string().describe('Project identifier'),
      name: z.string().describe('Memory name to delete'),
    },
    async ({ project, name }) => {
      const deleted = await deleteMemory(project, name);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ deleted, name }) }],
      };
    }
  );
}
