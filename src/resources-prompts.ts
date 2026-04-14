import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  LISTEN_PORT,
  MCP_API_KEY,
  PROJECTS_DIR,
  SERVER_NAME,
  SERVER_VERSION,
  SKILLS_DIR,
  TASKS_DIR,
  TRANSPORT,
} from './config.js';
import { readMemoryIndex, recallMemory, listMemories } from './storage/memory-store.js';
import { getTask, listTasks } from './storage/task-store.js';
import { getSkill, listSkills } from './storage/skill-registry.js';
import { encodeProjectPath } from './util/path-helpers.js';

function decodeTemplateValue(value: unknown): string {
  return decodeURIComponent(String(value ?? ''));
}

function createTextResource(uri: URL, text: string, mimeType: string) {
  return {
    contents: [
      {
        uri: uri.toString(),
        mimeType,
        text,
      },
    ],
  };
}

function projectMemoryIndexUri(project: string): string {
  return `skill-mcp://memory/${encodeURIComponent(project)}/index`;
}

function projectMemoryEntryUri(project: string, name: string): string {
  return `skill-mcp://memory/${encodeURIComponent(project)}/entry/${encodeURIComponent(name)}`;
}

function projectTaskListUri(project: string): string {
  return `skill-mcp://tasks/${encodeURIComponent(project)}/list`;
}

function projectTaskDetailUri(project: string, id: string): string {
  return `skill-mcp://tasks/${encodeURIComponent(project)}/${encodeURIComponent(id)}`;
}

function skillDetailUri(name: string): string {
  return `skill-mcp://skills/${encodeURIComponent(name)}`;
}

async function listProjectDirectories(): Promise<Dirent[]> {
  try {
    return await readdir(PROJECTS_DIR, { withFileTypes: true, encoding: 'utf8' });
  } catch (error: any) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function registerResourceTemplates(server: McpServer): Promise<void> {
  server.registerResource(
    'server-capabilities',
    'skill-mcp://server/capabilities',
    {
      title: 'Server Capabilities',
      description: 'Server metadata plus the high-level Skill MCP read surface.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const skills = await listSkills();
      const projects = await listProjectDirectories();

      return createTextResource(
        uri,
        JSON.stringify({
          name: SERVER_NAME,
          version: SERVER_VERSION,
          transport: TRANSPORT,
          port: LISTEN_PORT,
          authRequired: Boolean(MCP_API_KEY),
          paths: {
            projects: PROJECTS_DIR,
            skills: SKILLS_DIR,
            tasks: TASKS_DIR,
          },
          templates: {
            memoryIndex: 'skill-mcp://memory/{project}/index',
            memoryEntry: 'skill-mcp://memory/{project}/entry/{name}',
            taskList: 'skill-mcp://tasks/{project}/list',
            taskDetail: 'skill-mcp://tasks/{project}/{id}',
            skillDetail: 'skill-mcp://skills/{name}',
          },
          prompts: [
            'project_onboarding',
            'choose_skill',
            'summarize_project_context',
          ],
          counts: {
            projects: projects.filter((entry) => entry.isDirectory()).length,
            skills: skills.length,
          },
        }, null, 2),
        'application/json',
      );
    },
  );

  server.registerResource(
    'project-memory-index',
    new ResourceTemplate('skill-mcp://memory/{project}/index', {
      list: async () => {
        const projects = await listProjectDirectories();
        return {
          resources: projects
            .filter((entry) => entry.isDirectory())
            .map((entry) => ({
              uri: projectMemoryIndexUri(entry.name),
              name: `memory-index:${entry.name}`,
              description: `Memory index for ${entry.name}`,
              mimeType: 'text/markdown',
            })),
        };
      },
    }),
    {
      title: 'Project Memory Index',
      description: 'Read the generated MEMORY.md index for a project.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const project = decodeTemplateValue(variables.project);
      const index = await readMemoryIndex(project);
      return createTextResource(uri, index ?? '# No project memory index yet.\n', 'text/markdown');
    },
  );

  server.registerResource(
    'project-memory-entry',
    new ResourceTemplate('skill-mcp://memory/{project}/entry/{name}', {
      list: async () => {
        const projects = await listProjectDirectories();
        const resources = [];

        for (const project of projects) {
          if (!project.isDirectory()) continue;
          const memories = await listMemories(project.name);
          for (const memory of memories) {
            resources.push({
              uri: projectMemoryEntryUri(project.name, memory.name),
              name: `memory:${project.name}/${memory.name}`,
              description: memory.description || `Memory entry ${memory.name}`,
              mimeType: 'text/markdown',
            });
          }
        }

        return { resources };
      },
    }),
    {
      title: 'Project Memory Entry',
      description: 'Read one saved project memory entry.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const project = decodeTemplateValue(variables.project);
      const name = decodeTemplateValue(variables.name);
      const memory = await recallMemory(project, name);
      if (!memory) {
        throw new Error(`Memory entry "${name}" was not found for project "${project}"`);
      }

      return createTextResource(uri, memory.content, 'text/markdown');
    },
  );

  server.registerResource(
    'project-task-list',
    new ResourceTemplate('skill-mcp://tasks/{project}/list', {
      list: async () => {
        const projects = await listProjectDirectories();
        return {
          resources: projects
            .filter((entry) => entry.isDirectory())
            .map((entry) => ({
              uri: projectTaskListUri(entry.name),
              name: `tasks:${entry.name}`,
              description: `Visible tasks for ${entry.name}`,
              mimeType: 'application/json',
            })),
        };
      },
    }),
    {
      title: 'Project Task List',
      description: 'Read all visible tasks for a project.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const project = decodeTemplateValue(variables.project);
      const tasks = await listTasks(project);
      return createTextResource(uri, JSON.stringify({ count: tasks.length, tasks }, null, 2), 'application/json');
    },
  );

  server.registerResource(
    'project-task-detail',
    new ResourceTemplate('skill-mcp://tasks/{project}/{id}', {
      list: async () => {
        const projects = await listProjectDirectories();
        const resources = [];

        for (const project of projects) {
          if (!project.isDirectory()) continue;
          const tasks = await listTasks(project.name);
          for (const task of tasks) {
            resources.push({
              uri: projectTaskDetailUri(project.name, task.id),
              name: `task:${project.name}/${task.id}`,
              description: task.subject,
              mimeType: 'application/json',
            });
          }
        }

        return { resources };
      },
    }),
    {
      title: 'Project Task Detail',
      description: 'Read one task in full.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const project = decodeTemplateValue(variables.project);
      const id = decodeTemplateValue(variables.id);
      const task = await getTask(project, id);
      if (!task) {
        throw new Error(`Task "${id}" was not found for project "${project}"`);
      }

      return createTextResource(uri, JSON.stringify(task, null, 2), 'application/json');
    },
  );

  server.registerResource(
    'skill-detail',
    new ResourceTemplate('skill-mcp://skills/{name}', {
      list: async () => {
        const skills = await listSkills();
        return {
          resources: skills.map((skill) => ({
            uri: skillDetailUri(skill.sourcePath),
            name: `skill:${skill.name}`,
            description: skill.description,
            mimeType: 'application/json',
          })),
        };
      },
    }),
    {
      title: 'Skill Detail',
      description: 'Read a skill with all normalized metadata and content.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const name = decodeTemplateValue(variables.name);
      const skill = await getSkill(name);
      if (!skill) {
        throw new Error(`Skill "${name}" was not found`);
      }

      return createTextResource(uri, JSON.stringify(skill, null, 2), 'application/json');
    },
  );
}

export function registerResourcesAndPrompts(server: McpServer): void {
  void registerResourceTemplates(server);

  server.registerPrompt(
    'project_onboarding',
    {
      title: 'Project Onboarding',
      description: 'Guide Maia through onboarding to a project using Skill MCP resources.',
      argsSchema: {
        project: z.string().describe('Project path or encoded project identifier'),
        goal: z.string().optional().describe('Optional focus area for the onboarding pass'),
      },
    },
    async ({ project, goal }) => {
      const encodedProject = encodeProjectPath(project);
      const focus = goal ? `Focus on ${goal}.` : 'Focus on architecture, active work, and applicable skills.';

      return {
        description: `Onboard to ${project}`,
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: `Use the linked resources to onboard to project "${project}". ${focus}`,
            },
          },
          {
            role: 'user' as const,
            content: {
              type: 'resource_link' as const,
              uri: projectMemoryIndexUri(encodedProject),
              name: 'Project Memory Index',
              description: 'Start here for summarized project knowledge.',
              mimeType: 'text/markdown',
            },
          },
          {
            role: 'user' as const,
            content: {
              type: 'resource_link' as const,
              uri: projectTaskListUri(encodedProject),
              name: 'Project Task List',
              description: 'Review active work items and blockers.',
              mimeType: 'application/json',
            },
          },
          {
            role: 'user' as const,
            content: {
              type: 'resource_link' as const,
              uri: 'skill-mcp://server/capabilities',
              name: 'Server Capabilities',
              description: 'Review available read surfaces and prompts.',
              mimeType: 'application/json',
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'choose_skill',
    {
      title: 'Choose Skill',
      description: 'Help Maia choose the most relevant installed skill for a task.',
      argsSchema: {
        task: z.string().describe('Short description of the work Maia needs to perform'),
        context_paths: z.string().optional().describe('Optional comma-separated project-relative paths related to the task'),
      },
    },
    async ({ task, context_paths }) => {
      const contextPaths = typeof context_paths === 'string'
        ? context_paths.split(',').map((entry) => entry.trim()).filter(Boolean)
        : undefined;
      const matchedSkills = await listSkills({ contextPaths });
      const topSkills = matchedSkills.slice(0, 3);
      const messages: Array<{ role: 'user'; content: any }> = [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Choose the best installed skill for this task: ${task}. Prefer strong context matches when they exist.`,
          },
        },
      ];

      for (const skill of topSkills) {
        messages.push({
          role: 'user' as const,
          content: {
            type: 'resource_link' as const,
            uri: skillDetailUri(skill.sourcePath),
            name: skill.name,
            description: skill.description || 'Installed skill',
            mimeType: 'application/json',
          },
        });
      }

      return {
        description: `Choose a skill for ${task}`,
        messages,
      };
    },
  );

  server.registerPrompt(
    'summarize_project_context',
    {
      title: 'Summarize Project Context',
      description: 'Produce a quick project summary from Skill MCP resources.',
      argsSchema: {
        project: z.string().describe('Project path or encoded project identifier'),
      },
    },
    async ({ project }) => {
      const encodedProject = encodeProjectPath(project);
      return {
        description: `Summarize ${project}`,
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: `Summarize the current project state for "${project}" using the linked memory and task resources.`,
            },
          },
          {
            role: 'user' as const,
            content: {
              type: 'resource_link' as const,
              uri: projectMemoryIndexUri(encodedProject),
              name: 'Project Memory Index',
              description: 'Captured long-term knowledge for this project.',
              mimeType: 'text/markdown',
            },
          },
          {
            role: 'user' as const,
            content: {
              type: 'resource_link' as const,
              uri: projectTaskListUri(encodedProject),
              name: 'Project Task List',
              description: 'Visible current tasks for this project.',
              mimeType: 'application/json',
            },
          },
        ],
      };
    },
  );
}
