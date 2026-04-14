import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { extractMemoryCandidates } from '../../services/memory-extraction.js';

export function registerExtractMemoryCandidates(server: McpServer): void {
  server.tool(
    'extract_memory_candidates',
    'Extract likely memory candidates from notes, transcripts, or free-form project text.',
    {
      source: z.string().describe('Raw notes, transcript text, or project summary to analyze'),
      source_label: z.string().optional().describe('Optional label describing the source text'),
      max_candidates: z.number().int().min(1).max(20).optional().describe('Maximum number of candidates to return'),
    },
    async ({ source, source_label, max_candidates }) => {
      const candidates = extractMemoryCandidates(source, {
        sourceLabel: source_label,
        maxCandidates: max_candidates,
      });

      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ count: candidates.length, candidates }) }],
      };
    },
  );
}
