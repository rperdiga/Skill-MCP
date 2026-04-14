import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  ENABLE_AUTO_MEMORY_EXTRACTION,
  ENABLE_SYSTEM_TOOLS,
  ENABLE_TEAM_MEMORY_SYNC,
  LISTEN_PORT,
  PROJECTS_DIR,
  SERVER_NAME,
  SERVER_VERSION,
  SKILLS_DIR,
  TASKS_DIR,
  TRANSPORT,
} from './config.js';

// Memory tools
import { registerSaveMemory } from './tools/memory/save-memory.js';
import { registerRecallMemory } from './tools/memory/recall-memory.js';
import { registerSearchMemory } from './tools/memory/search-memory.js';
import { registerListMemories } from './tools/memory/list-memories.js';
import { registerDeleteMemory } from './tools/memory/delete-memory.js';
import { registerReadMemoryIndex } from './tools/memory/read-memory-index.js';
import { registerExtractMemoryCandidates } from './tools/memory/extract-memory-candidates.js';
import { registerSaveMemoryBatch } from './tools/memory/save-memory-batch.js';
import { registerSummarizeProjectMemory } from './tools/memory/summarize-project-memory.js';
import { registerAutoExtractMemories } from './tools/memory/auto-extract-memories.js';
import { registerScanMemorySecrets } from './tools/memory/scan-memory-secrets.js';
import { registerExportMemoryBundle } from './tools/memory/export-memory-bundle.js';
import { registerImportMemoryBundle } from './tools/memory/import-memory-bundle.js';

// Skill tools
import { registerListSkills } from './tools/skills/list-skills.js';
import { registerGetSkill } from './tools/skills/get-skill.js';
import { registerGetSkillReference } from './tools/skills/get-skill-reference.js';

// Task tools
import { registerCreateTask } from './tools/tasks/create-task.js';
import { registerListTasks } from './tools/tasks/list-tasks.js';
import { registerUpdateTask } from './tools/tasks/update-task.js';
import { registerGetTask } from './tools/tasks/get-task.js';
import { registerDeleteTask } from './tools/tasks/delete-task.js';

// Marketplace tools
import { registerBrowseMarketplace } from './tools/marketplace/browse-marketplace.js';
import { registerSearchSkillsOnline } from './tools/marketplace/search-skills-online.js';
import { registerInstallSkill } from './tools/marketplace/install-skill.js';
import { registerUninstallSkill } from './tools/marketplace/uninstall-skill.js';
import { registerResourcesAndPrompts } from './resources-prompts.js';
import { registerDiagnostics } from './tools/diagnostics/diagnostics.js';

// System tools (shell + filesystem)
import { registerShellExec } from './tools/system/shell-exec.js';
import { registerFsRead } from './tools/system/fs-read.js';
import { registerFsWrite } from './tools/system/fs-write.js';
import { registerFsAppend } from './tools/system/fs-append.js';
import { registerFsList } from './tools/system/fs-list.js';
import { registerFsStat } from './tools/system/fs-stat.js';
import { registerFsDelete } from './tools/system/fs-delete.js';

// Storage for counts
import { readdir } from 'node:fs/promises';

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  // Register all memory tools
  registerSaveMemory(server);
  registerRecallMemory(server);
  registerSearchMemory(server);
  registerListMemories(server);
  registerDeleteMemory(server);
  registerReadMemoryIndex(server);
  registerExtractMemoryCandidates(server);
  registerSaveMemoryBatch(server);
  registerSummarizeProjectMemory(server);
  registerScanMemorySecrets(server);
  if (ENABLE_AUTO_MEMORY_EXTRACTION) {
    registerAutoExtractMemories(server);
  }
  if (ENABLE_TEAM_MEMORY_SYNC) {
    registerExportMemoryBundle(server);
    registerImportMemoryBundle(server);
  }

  // Register all skill tools
  registerListSkills(server);
  registerGetSkill(server);
  registerGetSkillReference(server);

  // Register all task tools
  registerCreateTask(server);
  registerListTasks(server);
  registerUpdateTask(server);
  registerGetTask(server);
  registerDeleteTask(server);

  // Register all marketplace tools
  registerBrowseMarketplace(server);
  registerSearchSkillsOnline(server);
  registerInstallSkill(server);
  registerUninstallSkill(server);

  // Register system tools (shell + filesystem) — gated by feature flag
  if (ENABLE_SYSTEM_TOOLS) {
    registerShellExec(server);
    registerFsRead(server);
    registerFsWrite(server);
    registerFsAppend(server);
    registerFsList(server);
    registerFsStat(server);
    registerFsDelete(server);
  }

  // Diagnostics
  registerDiagnostics(server);

  // Register read-heavy resources and prompts for Maia
  registerResourcesAndPrompts(server);

  // Diagnostic tool
  server.tool(
    'server_info',
    'Return diagnostic information about the skill-mcp server.',
    {},
    async () => {
      let projectCount = 0;
      let skillCount = 0;

      try {
        const projects = await readdir(PROJECTS_DIR);
        projectCount = projects.length;
      } catch {}

      try {
        const skills = await readdir(SKILLS_DIR);
        skillCount = skills.length;
      } catch {}

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            name: SERVER_NAME,
            version: SERVER_VERSION,
            transport: TRANSPORT,
            port: LISTEN_PORT,
            paths: {
              projects: PROJECTS_DIR,
              skills: SKILLS_DIR,
              tasks: TASKS_DIR,
            },
            counts: {
              projects: projectCount,
              skills: skillCount,
            },
            features: {
              systemTools: ENABLE_SYSTEM_TOOLS,
            },
            uptimeSec: Math.round(process.uptime()),
            now: new Date().toISOString(),
          }, null, 2),
        }],
      };
    }
  );

  return server;
}
