import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { installSkill } from '../../storage/marketplace-store.js';

export function registerInstallSkill(server: McpServer): void {
  server.tool(
    'install_skill',
    'Install a skill from GitHub. Use "owner/repo" for standalone skills or "owner/repo/skill-name" for skills inside a collection.',
    {
      source: z.string().describe("GitHub source: 'anthropics/skills/pdf', 'daymade/claude-code-skills/mermaid-tools', or 'obra/superpowers' for full repo"),
    },
    async ({ source }) => {
      try {
        const result = await installSkill(source);
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              message: result.alreadyInstalled
                ? `Skill "${result.name}" is already installed.`
                : `Skill "${result.name}" installed successfully.`,
              name: result.name,
              path: result.path,
              alreadyInstalled: result.alreadyInstalled,
              hint: 'Use list_skills to see it, or get_skill to read its instructions.',
            }),
          }],
        };
      } catch (e: any) {
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({ success: false, error: e?.message || String(e) }),
          }],
        };
      }
    }
  );
}
