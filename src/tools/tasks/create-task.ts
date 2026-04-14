import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createTask } from '../../storage/task-store.js';

export function registerCreateTask(server: McpServer): void {
  server.tool(
    'create_task',
    'Create a task with optional dependencies for tracking project work.',
    {
      project: z.string().describe('Project identifier'),
      subject: z.string().describe('Brief task title in imperative form'),
      description: z.string().describe('What needs to be done'),
      status: z.enum(['pending', 'in_progress', 'completed']).optional().describe('Initial status (default: pending)'),
      blockedBy: z.array(z.string()).optional().describe('Task IDs that must complete before this one'),
    },
    async ({ project, subject, description, status, blockedBy }) => {
      const task = await createTask(project, subject, description, status || 'pending', blockedBy || []);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(task) }],
      };
    }
  );
}
