import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listMemories, recallMemory } from '../../storage/memory-store.js';
import { scanMemoryPayloadForSecrets } from '../../services/secret-scan.js';

export function registerScanMemorySecrets(server: McpServer): void {
  server.tool(
    'scan_memory_secrets',
    'Scan project memories for likely secrets before export or sharing.',
    {
      project: z.string().describe('Project identifier'),
    },
    async ({ project }) => {
      const memories = await listMemories(project);
      const flagged = [];

      for (const memory of memories) {
        const fullMemory = await recallMemory(project, memory.name);
        if (!fullMemory) continue;
        const findings = scanMemoryPayloadForSecrets(fullMemory.content, fullMemory.metadata);
        if (findings.length > 0) {
          flagged.push({
            name: fullMemory.name,
            findings,
          });
        }
      }

      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ scanned: memories.length, flagged: flagged.length, memories: flagged }) }],
      };
    },
  );
}
