import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { saveMemoryCandidates } from '../../services/memory-extraction.js';

const memoryCandidateSchema = z.object({
  name: z.string().describe('Memory name'),
  type: z.enum(['user', 'feedback', 'project', 'reference']).describe('Memory type'),
  description: z.string().describe('Short memory summary'),
  content: z.string().describe('Full memory content'),
  tags: z.array(z.string()).optional().describe('Optional memory tags'),
  metadata: z.record(z.any()).optional().describe('Optional memory metadata'),
  confidence: z.number().optional().describe('Optional extraction confidence value'),
});

export function registerSaveMemoryBatch(server: McpServer): void {
  server.tool(
    'save_memory_batch',
    'Persist a batch of memory candidates to a project.',
    {
      project: z.string().describe('Project identifier'),
      memories: z.array(memoryCandidateSchema).min(1).describe('Memory candidates to save'),
    },
    async ({ project, memories }) => {
      const results = await saveMemoryCandidates(project, memories.map((memory) => ({
        name: memory.name,
        type: memory.type,
        description: memory.description,
        content: memory.content,
        tags: memory.tags || [],
        metadata: {
          ...(memory.metadata || {}),
          confidence: memory.confidence ?? null,
        },
        confidence: memory.confidence ?? 0,
      })));

      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ saved: results.length, results }) }],
      };
    },
  );
}
