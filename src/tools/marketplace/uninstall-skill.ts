import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { uninstallSkill } from '../../storage/marketplace-store.js';

export function registerUninstallSkill(server: McpServer): void {
  server.tool(
    'uninstall_skill',
    'Remove an installed skill by name.',
    {
      name: z.string().describe("Skill name to uninstall (e.g. 'superpowers', 'pdf')"),
    },
    async ({ name }) => {
      const removed = await uninstallSkill(name);
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            removed,
            name,
            message: removed ? `Skill "${name}" uninstalled.` : `Skill "${name}" not found.`,
          }),
        }],
      };
    }
  );
}
