import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { saveMemory } from '../../storage/memory-store.js';

export function registerSaveMemory(server: McpServer): void {
  server.tool(
    'save_memory',
    'Create or update a memory entry for a project. Memories persist knowledge across sessions.',
    {
      project: z.string().describe("Project identifier (path like 'C:\\AI\\MyApp' or encoded like 'C--AI-MyApp')"),
      name: z.string().describe("Memory name (used as filename slug, e.g. 'architecture-decisions')"),
      type: z.enum(['user', 'feedback', 'project', 'reference']).describe('Memory type: user=preferences, feedback=corrections, project=knowledge, reference=external docs'),
      description: z.string().describe('One-line description for the memory index'),
      content: z.string().describe('Full memory content in Markdown format'),
      tags: z.array(z.string()).optional().describe('Optional tags for search and memory hygiene'),
      metadata: z.record(z.any()).optional().describe('Optional structured metadata stored with the memory'),
    },
    async ({ project, name, type, description, content, tags, metadata }) => {
      const result = await saveMemory(project, name, type, description, content, tags || [], metadata || {});
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      };
    }
  );
}
