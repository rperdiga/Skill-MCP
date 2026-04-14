import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listMemories } from '../../storage/memory-store.js';

export function registerListMemories(server: McpServer): void {
  server.tool(
    'list_memories',
    'List all memory entries for a project with their metadata.',
    {
      project: z.string().describe('Project identifier'),
    },
    async ({ project }) => {
      const items = await listMemories(project);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ count: items.length, memories: items }) }],
      };
    }
  );
}
