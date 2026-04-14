import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getSkillReference } from '../../storage/skill-registry.js';

export function registerGetSkillReference(server: McpServer): void {
  server.tool(
    'get_skill_reference',
    "Read a reference file from a skill's references directory.",
    {
      skill_name: z.string().describe('Skill directory name'),
      reference_file: z.string().describe("Reference file path under references/ (e.g. 'docs/color-palette.md')"),
    },
    async ({ skill_name, reference_file }) => {
      const content = await getSkillReference(skill_name, reference_file);
      if (content === null) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Reference file not found', skill_name, reference_file }) }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: content }],
      };
    }
  );
}
