import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { readdir, stat } from 'node:fs/promises';
import {
  ALLOWED_ORIGINS,
  BODY_LIMIT,
  ENABLE_AUTO_MEMORY_EXTRACTION,
  ENABLE_TEAM_MEMORY_SYNC,
  LISTEN_PORT,
  MCP_API_KEY,
  PROJECTS_DIR,
  SERVER_NAME,
  SERVER_VERSION,
  SKILLS_DIR,
  TASKS_DIR,
  TRANSPORT,
} from '../../config.js';
import { listSkills } from '../../storage/skill-registry.js';
import { REGISTRIES } from '../../storage/marketplace-store.js';

async function describePath(path: string): Promise<{ path: string; exists: boolean; entries: number }> {
  try {
    const pathStats = await stat(path);
    if (!pathStats.isDirectory()) {
      return { path, exists: true, entries: 0 };
    }

    const entries = await readdir(path);
    return { path, exists: true, entries: entries.length };
  } catch (error: any) {
    if (error.code === 'ENOENT') {
      return { path, exists: false, entries: 0 };
    }
    throw error;
  }
}

export function registerDiagnostics(server: McpServer): void {
  server.tool(
    'diagnostics',
    'Report server configuration, feature flags, known paths, and marketplace readiness details.',
    {},
    async () => {
      const [projectsPath, skillsPath, tasksPath, installedSkills] = await Promise.all([
        describePath(PROJECTS_DIR),
        describePath(SKILLS_DIR),
        describePath(TASKS_DIR),
        listSkills(),
      ]);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            server: {
              name: SERVER_NAME,
              version: SERVER_VERSION,
              transport: TRANSPORT,
              port: LISTEN_PORT,
              authRequired: Boolean(MCP_API_KEY),
            },
            features: {
              resources: true,
              prompts: true,
              autoMemoryExtraction: ENABLE_AUTO_MEMORY_EXTRACTION,
              teamMemorySync: ENABLE_TEAM_MEMORY_SYNC,
            },
            runtime: {
              node: process.version,
              cwd: process.cwd(),
              uptimeSec: Math.round(process.uptime()),
              allowedOrigins: ALLOWED_ORIGINS,
              bodyLimit: BODY_LIMIT,
            },
            paths: {
              projects: projectsPath,
              skills: skillsPath,
              tasks: tasksPath,
            },
            counts: {
              installedSkills: installedSkills.length,
            },
            marketplace: {
              registries: REGISTRIES.map((registry) => `${registry.owner}/${registry.repo}`),
              githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN),
            },
          }, null, 2),
        }],
      };
    },
  );
}
