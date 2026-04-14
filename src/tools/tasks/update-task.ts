import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { InvalidTaskFileError, updateTask } from '../../storage/task-store.js';

export function registerUpdateTask(server: McpServer): void {
  server.tool(
    'update_task',
    'Update a task\'s status, description, dependencies, or metadata.',
    {
      project: z.string().describe('Project identifier'),
      id: z.string().describe('Task ID'),
      status: z.enum(['pending', 'in_progress', 'completed', 'deleted']).optional().describe('New status'),
      description: z.string().optional().describe('New description'),
      blockedBy: z.array(z.string()).optional().describe('Task IDs that must complete before this one'),
      metadata: z.record(z.any()).optional().describe('Metadata key-value pairs to merge'),
    },
    async ({ project, id, status, description, blockedBy, metadata }) => {
      try {
        const task = await updateTask(project, id, { status, description, blockedBy, metadata });
        if (!task) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify({ error: 'Task not found', id }) }],
          };
        }

        return {
          content: [{ type: 'text' as const, text: JSON.stringify(task) }],
        };
      } catch (error) {
        if (error instanceof InvalidTaskFileError) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify({ error: error.message, id, path: error.taskPath }) }],
          };
        }

        throw error;
      }
    }
  );
}
