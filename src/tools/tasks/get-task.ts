import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getTask, InvalidTaskFileError } from '../../storage/task-store.js';

export function registerGetTask(server: McpServer): void {
  server.tool(
    'get_task',
    'Read full details of a specific task.',
    {
      project: z.string().describe('Project identifier'),
      id: z.string().describe('Task ID'),
    },
    async ({ project, id }) => {
      try {
        const task = await getTask(project, id);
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
