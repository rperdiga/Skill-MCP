import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { browseMarketplace } from '../../storage/marketplace-store.js';

export function registerBrowseMarketplace(server: McpServer): void {
  server.tool(
    'browse_marketplace',
    'Browse all available skills from known registries (Anthropic official, community, superpowers). Shows which are already installed.',
    {},
    async () => {
      try {
        const { registries, skills } = await browseMarketplace();
        const installed = skills.filter(s => s.installed).length;
        const available = skills.filter(s => !s.installed).length;
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              summary: { total: skills.length, installed, available, registries: registries.length },
              registries: registries.map(r => ({ name: `${r.owner}/${r.repo}`, description: r.description })),
              skills,
            }, null, 2),
          }],
        };
      } catch (error: any) {
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({ error: error?.message || String(error) }),
          }],
        };
      }
    }
  );
}
