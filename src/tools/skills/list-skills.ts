import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listSkills } from '../../storage/skill-registry.js';

export function registerListSkills(server: McpServer): void {
  server.tool(
    'list_skills',
    'List available skills with metadata, and optionally score them against project-relative context paths.',
    {
      context_paths: z.array(z.string()).optional().describe('Optional project-relative paths to score skills against'),
    },
    async ({ context_paths }) => {
      const skills = await listSkills({ contextPaths: context_paths });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ count: skills.length, skills }) }],
      };
    }
  );
}
