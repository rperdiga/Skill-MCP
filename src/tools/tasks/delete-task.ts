import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { deleteTask, InvalidTaskFileError } from '../../storage/task-store.js';

export function registerDeleteTask(server: McpServer): void {
  server.tool(
    'delete_task',
    'Mark a task as deleted so it no longer appears in normal task listings.',
    {
      project: z.string().describe('Project identifier'),
      id: z.string().describe('Task ID'),
    },
    async ({ project, id }) => {
      try {
        const task = await deleteTask(project, id);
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
