import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { summarizeProjectMemory } from '../../services/memory-extraction.js';

export function registerSummarizeProjectMemory(server: McpServer): void {
  server.tool(
    'summarize_project_memory',
    'Summarize the current saved memory state for a project.',
    {
      project: z.string().describe('Project identifier'),
    },
    async ({ project }) => {
      const summary = await summarizeProjectMemory(project);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(summary) }],
      };
    },
  );
}
