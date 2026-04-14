import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readMemoryIndex } from '../../storage/memory-store.js';

export function registerReadMemoryIndex(server: McpServer): void {
  server.tool(
    'read_memory_index',
    'Read the MEMORY.md index file which summarizes all memories for a project.',
    {
      project: z.string().describe('Project identifier'),
    },
    async ({ project }) => {
      const content = await readMemoryIndex(project);
      if (content === null) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ error: 'No memories found for this project' }) }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: content }],
      };
    }
  );
}
