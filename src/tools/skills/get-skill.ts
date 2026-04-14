import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getSkill } from '../../storage/skill-registry.js';

export function registerGetSkill(server: McpServer): void {
  server.tool(
    'get_skill',
    'Read the full content of a skill including its instructions and metadata.',
    {
      name: z.string().describe("Skill directory name (e.g. 'excalidraw-diagram')"),
      context_paths: z.array(z.string()).optional().describe('Optional project-relative paths to evaluate context activation'),
    },
    async ({ name, context_paths }) => {
      const skill = await getSkill(name, { contextPaths: context_paths });
      if (!skill) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Skill not found', name }) }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(skill) }],
      };
    }
  );
}
