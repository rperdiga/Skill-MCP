import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { searchMemory } from '../../storage/memory-store.js';

export function registerSearchMemory(server: McpServer): void {
  server.tool(
    'search_memory',
    'Search across all memories for a project using ranked text matching with snippets.',
    {
      project: z.string().describe('Project identifier'),
      query: z.string().describe('Search text (matched against name, description, and content)'),
    },
    async ({ project, query }) => {
      const results = await searchMemory(project, query);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ matches: results.length, results }) }],
      };
    }
  );
}
