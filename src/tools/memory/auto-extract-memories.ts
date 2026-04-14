import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { autoExtractMemories } from '../../services/memory-extraction.js';

export function registerAutoExtractMemories(server: McpServer): void {
  server.tool(
    'auto_extract_memories',
    'Extract and immediately save likely memory candidates for a project. Intended for guarded, feature-flagged workflows.',
    {
      project: z.string().describe('Project identifier'),
      source: z.string().describe('Raw notes, transcript text, or project summary to analyze'),
      source_label: z.string().optional().describe('Optional label describing the source text'),
      max_candidates: z.number().int().min(1).max(20).optional().describe('Maximum number of candidates to extract and save'),
    },
    async ({ project, source, source_label, max_candidates }) => {
      const result = await autoExtractMemories(project, source, {
        sourceLabel: source_label,
        maxCandidates: max_candidates,
      });

      return {
        content: [{ type: 'text' as const, text: JSON.stringify({
          extracted: result.candidates.length,
          saved: result.saved.length,
          candidates: result.candidates,
          results: result.saved,
        }) }],
      };
    },
  );
}
