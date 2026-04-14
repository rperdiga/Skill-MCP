import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { searchSkillsOnline } from '../../storage/marketplace-store.js';

export function registerSearchSkillsOnline(server: McpServer): void {
  server.tool(
    'search_skills_online',
    'Search GitHub for Claude Code skills matching a keyword. Returns repos with SKILL.md files.',
    {
      query: z.string().describe("Search keyword (e.g. 'diagram', 'testing', 'mendix')"),
    },
    async ({ query }) => {
      try {
        const results = await searchSkillsOnline(query);
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({ query, count: results.length, results }, null, 2),
          }],
        };
      } catch (error: any) {
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({ query, error: error?.message || String(error) }),
          }],
        };
      }
    }
  );
}
