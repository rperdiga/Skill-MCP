import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listTasks } from '../../storage/task-store.js';

export function registerListTasks(server: McpServer): void {
  server.tool(
    'list_tasks',
    'List tasks for a project, optionally filtered by status.',
    {
      project: z.string().describe('Project identifier'),
      status: z.enum(['pending', 'in_progress', 'completed']).optional().describe('Filter by status'),
    },
    async ({ project, status }) => {
      const tasks = await listTasks(project, status);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ count: tasks.length, tasks }) }],
      };
    }
  );
}
