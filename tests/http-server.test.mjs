import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const AUTH_TOKEN = 'skill-mcp-test-token';
const PROJECT_ID = 'C:\\Mendix\\DemoApp';
const ENCODED_PROJECT_ID = 'C--Mendix-DemoApp';

let tempRoot;
let serverInstance;

function parseToolJson(result) {
  assert.ok(result.content?.[0]?.text, 'Expected a text tool result');
  return JSON.parse(result.content[0].text);
}

async function withClient(run) {
  const transport = new StreamableHTTPClientTransport(
    new URL(serverInstance.endpoints.mcp),
    {
      requestInit: {
        headers: {
          Authorization: `Bearer ${AUTH_TOKEN}`,
        },
      },
    },
  );
  const client = new Client({
    name: 'skill-mcp-test-client',
    version: '1.0.0',
  });

  await client.connect(transport);

  try {
    return await run(client, transport);
  } finally {
    await transport.terminateSession().catch(() => {});
    await transport.close().catch(() => {});
    if (typeof client.close === 'function') {
      await client.close().catch(() => {});
    }
  }
}

before(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'skill-mcp-test-'));
  const claudeHome = join(tempRoot, '.claude');
  const skillDir = join(claudeHome, 'skills', 'mendix-widget');
  const widgetReferencesDir = join(skillDir, 'references', 'docs');
  const javaSkillDir = join(claudeHome, 'skills', 'mendix-suite', 'java-helper');

  process.env.SKILL_MCP_CLAUDE_HOME = claudeHome;
  process.env.MCP_API_KEY = AUTH_TOKEN;
  process.env.ALLOWED_ORIGINS = 'localhost,127.0.0.1';
  process.env.SKILL_MCP_ENABLE_AUTO_MEMORY_EXTRACTION = 'true';
  process.env.SKILL_MCP_ENABLE_TEAM_MEMORY_SYNC = 'true';

  await mkdir(widgetReferencesDir, { recursive: true });
  await mkdir(javaSkillDir, { recursive: true });
  await writeFile(
    join(skillDir, 'SKILL.md'),
    [
      '---',
      'name: mendix-widget',
      'description: Build or refine Mendix widget implementations.',
      'version: 2.1.0',
      'when_to_use:',
      '  - When editing widget client code or packaging assets.',
      'allowed_tools:',
      '  - save_memory',
      '  - create_task',
      'arguments:',
      '  - name: widget_name',
      '    description: The widget being changed.',
      '    required: true',
      'activate_when:',
      '  paths:',
      '    - widgets/**',
      '    - themesource/**',
      'tags:',
      '  - mendix',
      '  - widget',
      'metadata:',
      '  category: ui',
      '---',
      '',
      'Use this skill when working on Mendix widget behavior.',
      '',
    ].join('\n'),
    'utf-8',
  );
  await writeFile(
    join(widgetReferencesDir, 'widget-checklist.md'),
    'Check props, preview, XML, and package metadata before shipping.',
    'utf-8',
  );
  await writeFile(
    join(javaSkillDir, 'SKILL.md'),
    [
      '---',
      'name: mendix-java-helper',
      'description: Support Mendix Java actions and runtime extensions.',
      'when_to_use:',
      '  - When updating Java actions or custom runtime code.',
      'allowed_tools:',
      '  - create_task',
      'activate_when:',
      '  paths:',
      '    - javasource/**',
      'tags:',
      '  - mendix',
      '  - java',
      '---',
      '',
      'Use this skill when touching Java actions or runtime support code.',
      '',
    ].join('\n'),
    'utf-8',
  );

  const { startSkillMcpHttpServer } = await import('../build/http-server.js');
  serverInstance = await startSkillMcpHttpServer({
    apiKey: AUTH_TOKEN,
    host: '127.0.0.1',
    port: 0,
    transportMode: 'both',
  });
});

after(async () => {
  if (serverInstance) {
    await serverInstance.close();
  }

  if (tempRoot) {
    await rm(tempRoot, { recursive: true, force: true });
  }

  delete process.env.ALLOWED_ORIGINS;
  delete process.env.MCP_API_KEY;
  delete process.env.SKILL_MCP_CLAUDE_HOME;
  delete process.env.SKILL_MCP_ENABLE_AUTO_MEMORY_EXTRACTION;
  delete process.env.SKILL_MCP_ENABLE_TEAM_MEMORY_SYNC;
});

test('health stays public and reports hardened runtime state', async () => {
  const response = await fetch(serverInstance.endpoints.health);
  assert.equal(response.status, 200);

  const payload = await response.json();
  assert.equal(payload.status, 'ok');
  assert.equal(payload.auth.required, true);
  assert.deepEqual(payload.transports.enabled.sort(), ['sse', 'stream']);
  assert.equal(payload.sessions.stream, 0);
});

test('mcp endpoint rejects unauthorized access when api key is configured', async () => {
  const response = await fetch(serverInstance.endpoints.mcp, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Unauthorized' });
});

test('authenticated client can use server, memory, task, and skill tools', async () => {
  await withClient(async (client) => {
    const tools = await client.listTools();
    const toolNames = new Set(tools.tools.map((tool) => tool.name));

    assert.ok(toolNames.has('server_info'));
    assert.ok(toolNames.has('save_memory'));
    assert.ok(toolNames.has('create_task'));
    assert.ok(toolNames.has('delete_task'));
    assert.ok(toolNames.has('get_skill'));
    assert.ok(toolNames.has('get_skill_reference'));
    assert.ok(toolNames.has('extract_memory_candidates'));
    assert.ok(toolNames.has('save_memory_batch'));
    assert.ok(toolNames.has('summarize_project_memory'));
    assert.ok(toolNames.has('auto_extract_memories'));
    assert.ok(toolNames.has('diagnostics'));
    assert.ok(toolNames.has('scan_memory_secrets'));
    assert.ok(toolNames.has('export_memory_bundle'));
    assert.ok(toolNames.has('import_memory_bundle'));

    const serverInfo = parseToolJson(
      await client.callTool({
        name: 'server_info',
        arguments: {},
      }),
    );
    assert.equal(serverInfo.name, 'Skill MCP Server');

    const diagnostics = parseToolJson(
      await client.callTool({
        name: 'diagnostics',
        arguments: {},
      }),
    );
    assert.equal(diagnostics.features.autoMemoryExtraction, true);
    assert.equal(diagnostics.features.teamMemorySync, true);
    assert.equal(diagnostics.paths.skills.exists, true);
    assert.ok(diagnostics.counts.installedSkills >= 2);

    const saveMemory = parseToolJson(
      await client.callTool({
        name: 'save_memory',
        arguments: {
          project: PROJECT_ID,
          name: 'architecture',
          type: 'project',
          description: 'Core architecture notes',
          content: 'Widgets live under widgets/ and Java support stays isolated.',
          tags: ['architecture', 'widget'],
          metadata: {
            area: 'ui',
            owner: 'maia',
          },
        },
      }),
    );
    assert.equal(saveMemory.success, true);
    assert.equal(saveMemory.created, true);

    const unchangedMemory = parseToolJson(
      await client.callTool({
        name: 'save_memory',
        arguments: {
          project: PROJECT_ID,
          name: 'architecture',
          type: 'project',
          description: 'Core architecture notes',
          content: 'Widgets live under widgets/ and Java support stays isolated.',
          tags: ['architecture', 'widget'],
          metadata: {
            area: 'ui',
            owner: 'maia',
          },
        },
      }),
    );
    assert.equal(unchangedMemory.unchanged, true);

    const recalledMemory = parseToolJson(
      await client.callTool({
        name: 'recall_memory',
        arguments: {
          project: PROJECT_ID,
          name: 'architecture',
        },
      }),
    );
    assert.deepEqual(recalledMemory.tags, ['architecture', 'widget']);
    assert.equal(recalledMemory.metadata.area, 'ui');

    const listedMemories = parseToolJson(
      await client.callTool({
        name: 'list_memories',
        arguments: {
          project: PROJECT_ID,
        },
      }),
    );
    assert.equal(listedMemories.count, 1);
    assert.match(listedMemories.memories[0].preview, /Widgets live under widgets/i);

    const searchedMemories = parseToolJson(
      await client.callTool({
        name: 'search_memory',
        arguments: {
          project: PROJECT_ID,
          query: 'widget architecture',
        },
      }),
    );
    assert.equal(searchedMemories.matches, 1);
    assert.ok(searchedMemories.results[0].score > 0);
    assert.match(searchedMemories.results[0].snippet, /Widgets live under widgets/i);

    const memoryIndex = await client.callTool({
      name: 'read_memory_index',
      arguments: {
        project: PROJECT_ID,
      },
    });
    assert.match(memoryIndex.content[0].text, /architecture/);
    assert.match(memoryIndex.content[0].text, /Tags: architecture, widget/);

    const firstTask = parseToolJson(
      await client.callTool({
        name: 'create_task',
        arguments: {
          project: PROJECT_ID,
          subject: 'Review widget bindings',
          description: 'Check the widget binding flow before export.',
        },
      }),
    );
    assert.equal(firstTask.id, '1');
    assert.equal(firstTask.status, 'pending');

    const updatedTask = parseToolJson(
      await client.callTool({
        name: 'update_task',
        arguments: {
          project: PROJECT_ID,
          id: firstTask.id,
          blockedBy: ['seed'],
          metadata: {
            owner: 'maia',
          },
        },
      }),
    );
    assert.deepEqual(updatedTask.blockedBy, ['seed']);
    assert.equal(updatedTask.metadata.owner, 'maia');

    const deletedTask = parseToolJson(
      await client.callTool({
        name: 'delete_task',
        arguments: {
          project: PROJECT_ID,
          id: firstTask.id,
        },
      }),
    );
    assert.equal(deletedTask.status, 'deleted');

    const secondTask = parseToolJson(
      await client.callTool({
        name: 'create_task',
        arguments: {
          project: PROJECT_ID,
          subject: 'Export final widget package',
          description: 'Prepare the next widget release bundle.',
          blockedBy: [firstTask.id],
        },
      }),
    );
    assert.equal(secondTask.id, '2');
    assert.deepEqual(secondTask.blockedBy, ['1']);

    const taskDir = join(
      process.env.SKILL_MCP_CLAUDE_HOME,
      'projects',
      ENCODED_PROJECT_ID,
      'tasks',
    );
    await writeFile(join(taskDir, 'bad.json'), '{"id":"bad"', 'utf-8');

    const malformedTask = parseToolJson(
      await client.callTool({
        name: 'get_task',
        arguments: {
          project: PROJECT_ID,
          id: 'bad',
        },
      }),
    );
    assert.match(malformedTask.error, /invalid json/i);

    const listedTasks = parseToolJson(
      await client.callTool({
        name: 'list_tasks',
        arguments: {
          project: PROJECT_ID,
        },
      }),
    );
    assert.equal(listedTasks.count, 1);
    assert.equal(listedTasks.tasks[0].subject, 'Export final widget package');

    const skill = parseToolJson(
      await client.callTool({
        name: 'get_skill',
        arguments: {
          name: 'mendix-widget',
          context_paths: ['widgets/MyWidget/src/MyWidget.tsx'],
        },
      }),
    );
    assert.equal(skill.name, 'mendix-widget');
    assert.match(skill.description, /Mendix widget/i);
    assert.equal(skill.version, '2.1.0');
    assert.equal(skill.matchesContext, true);
    assert.ok(skill.allowedTools.includes('create_task'));
    assert.equal(skill.arguments[0].name, 'widget_name');
    assert.ok(skill.references.includes('docs/widget-checklist.md'));
    assert.deepEqual(skill.pathFilters.include, ['widgets/**', 'themesource/**']);

    const contextSkills = parseToolJson(
      await client.callTool({
        name: 'list_skills',
        arguments: {
          context_paths: ['widgets/MyWidget/src/MyWidget.tsx'],
        },
      }),
    );
    assert.ok(contextSkills.count >= 2);
    assert.equal(contextSkills.skills[0].name, 'mendix-widget');
    const javaSkill = contextSkills.skills.find((entry) => entry.name === 'mendix-java-helper');
    assert.equal(javaSkill.matchesContext, false);

    const nestedSkill = parseToolJson(
      await client.callTool({
        name: 'get_skill',
        arguments: {
          name: 'mendix-suite/java-helper',
          context_paths: ['javasource/app/actions/DoThing.java'],
        },
      }),
    );
    assert.equal(nestedSkill.name, 'mendix-java-helper');
    assert.equal(nestedSkill.matchesContext, true);
    assert.ok(nestedSkill.tags.includes('java'));

    const skillReference = await client.callTool({
      name: 'get_skill_reference',
      arguments: {
        skill_name: 'mendix-widget',
        reference_file: 'docs/widget-checklist.md',
      },
    });
    assert.match(skillReference.content[0].text, /package metadata/i);

    const listedResources = await client.listResources();
    const resourceUris = new Set(listedResources.resources.map((resource) => resource.uri));
    assert.ok(resourceUris.has('skill-mcp://server/capabilities'));
    assert.ok(resourceUris.has(`skill-mcp://memory/${ENCODED_PROJECT_ID}/index`));
    assert.ok(resourceUris.has(`skill-mcp://tasks/${ENCODED_PROJECT_ID}/list`));

    const listedTemplates = await client.listResourceTemplates();
    const templateUris = new Set(listedTemplates.resourceTemplates.map((template) => template.uriTemplate));
    assert.ok(templateUris.has('skill-mcp://memory/{project}/index'));
    assert.ok(templateUris.has('skill-mcp://memory/{project}/entry/{name}'));
    assert.ok(templateUris.has('skill-mcp://tasks/{project}/list'));
    assert.ok(templateUris.has('skill-mcp://tasks/{project}/{id}'));
    assert.ok(templateUris.has('skill-mcp://skills/{name}'));

    const capabilitiesResource = await client.readResource({
      uri: 'skill-mcp://server/capabilities',
    });
    assert.match(capabilitiesResource.contents[0].text, /project_onboarding/);

    const taskListResource = await client.readResource({
      uri: `skill-mcp://tasks/${ENCODED_PROJECT_ID}/list`,
    });
    assert.match(taskListResource.contents[0].text, /Export final widget package/);

    const memoryResource = await client.readResource({
      uri: `skill-mcp://memory/${ENCODED_PROJECT_ID}/entry/architecture`,
    });
    assert.match(memoryResource.contents[0].text, /Widgets live under widgets/);

    const skillResource = await client.readResource({
      uri: 'skill-mcp://skills/mendix-suite%2Fjava-helper',
    });
    assert.match(skillResource.contents[0].text, /mendix-java-helper/);

    const listedPrompts = await client.listPrompts();
    const promptNames = new Set(listedPrompts.prompts.map((prompt) => prompt.name));
    assert.ok(promptNames.has('project_onboarding'));
    assert.ok(promptNames.has('choose_skill'));
    assert.ok(promptNames.has('summarize_project_context'));

    const onboardingPrompt = await client.getPrompt({
      name: 'project_onboarding',
      arguments: {
        project: PROJECT_ID,
        goal: 'widget packaging',
      },
    });
    assert.match(onboardingPrompt.messages[0].content.text, /widget packaging/i);
    assert.equal(onboardingPrompt.messages[1].content.type, 'resource_link');

    const chooseSkillPrompt = await client.getPrompt({
      name: 'choose_skill',
      arguments: {
        task: 'Update the widget package output',
        context_paths: 'widgets/MyWidget/src/MyWidget.tsx',
      },
    });
    assert.match(chooseSkillPrompt.messages[0].content.text, /Choose the best installed skill/i);
    assert.equal(chooseSkillPrompt.messages[1].content.type, 'resource_link');

    const extractedCandidates = parseToolJson(
      await client.callTool({
        name: 'extract_memory_candidates',
        arguments: {
          source: 'Widgets should stay under widgets/ and runtime helpers belong in javasource/. Keep package metadata aligned before export.',
          source_label: 'handoff notes',
          max_candidates: 3,
        },
      }),
    );
    assert.ok(extractedCandidates.count >= 1);

    const batchSave = parseToolJson(
      await client.callTool({
        name: 'save_memory_batch',
        arguments: {
          project: 'C:\\Mendix\\ExtractionApp',
          memories: extractedCandidates.candidates.slice(0, 1),
        },
      }),
    );
    assert.equal(batchSave.saved, 1);

    const memorySummary = parseToolJson(
      await client.callTool({
        name: 'summarize_project_memory',
        arguments: {
          project: 'C:\\Mendix\\ExtractionApp',
        },
      }),
    );
    assert.equal(memorySummary.total, 1);

    const autoExtracted = parseToolJson(
      await client.callTool({
        name: 'auto_extract_memories',
        arguments: {
          project: 'C:\\Mendix\\AutoExtractApp',
          source: 'Use javasource/ for runtime hooks. Widgets should stay under widgets/ when packaging client code.',
          source_label: 'auto session',
          max_candidates: 2,
        },
      }),
    );
    assert.ok(autoExtracted.extracted >= 1);
    assert.equal(autoExtracted.saved, autoExtracted.results.length);

    const unsafeSave = parseToolJson(
      await client.callTool({
        name: 'save_memory',
        arguments: {
          project: 'C:\\Mendix\\SecretApp',
          name: 'unsafe-note',
          type: 'reference',
          description: 'Contains a secret for scanning tests',
          content: 'OpenAI key example sk-abcdefghijklmnopqrstuvwxyz123456',
        },
      }),
    );
    assert.equal(unsafeSave.success, true);

    const secretScan = parseToolJson(
      await client.callTool({
        name: 'scan_memory_secrets',
        arguments: {
          project: 'C:\\Mendix\\SecretApp',
        },
      }),
    );
    assert.equal(secretScan.flagged, 1);
    assert.equal(secretScan.memories[0].findings[0].type, 'openai_api_key');

    const exportedBundle = parseToolJson(
      await client.callTool({
        name: 'export_memory_bundle',
        arguments: {
          project: PROJECT_ID,
        },
      }),
    );
    assert.ok(exportedBundle.exported >= 1);
    assert.equal(exportedBundle.skipped, 0);

    const importedBundle = parseToolJson(
      await client.callTool({
        name: 'import_memory_bundle',
        arguments: {
          project: 'C:\\Mendix\\SyncedApp',
          bundle_json: exportedBundle.bundle_json,
          mode: 'merge',
        },
      }),
    );
    assert.ok(importedBundle.imported >= 1);
  });

  const postSessionHealth = await fetch(serverInstance.endpoints.health);
  const payload = await postSessionHealth.json();
  assert.equal(payload.sessions.stream, 0);
});

test('system tools: shell_exec and fs round-trip', async () => {
  const isWindows = process.platform === 'win32';
  const workDir = await mkdtemp(join(tmpdir(), 'skill-mcp-sys-'));

  await withClient(async (client) => {
    const tools = await client.listTools();
    const toolNames = new Set(tools.tools.map((tool) => tool.name));
    assert.ok(toolNames.has('shell_exec'));
    assert.ok(toolNames.has('fs_read'));
    assert.ok(toolNames.has('fs_write'));
    assert.ok(toolNames.has('fs_append'));
    assert.ok(toolNames.has('fs_list'));
    assert.ok(toolNames.has('fs_stat'));
    assert.ok(toolNames.has('fs_delete'));

    const shellResult = parseToolJson(
      await client.callTool({
        name: 'shell_exec',
        arguments: {
          command: 'echo hello-skill-mcp',
          shell: isWindows ? 'cmd' : 'sh',
        },
      }),
    );
    assert.equal(shellResult.exitCode, 0);
    assert.match(shellResult.stdout, /hello-skill-mcp/);
    assert.equal(shellResult.timedOut, false);

    const timeoutResult = parseToolJson(
      await client.callTool({
        name: 'shell_exec',
        arguments: {
          command: isWindows ? 'ping -n 10 127.0.0.1 > nul' : 'sleep 10',
          shell: isWindows ? 'cmd' : 'sh',
          timeoutMs: 1_000,
        },
      }),
    );
    assert.equal(timeoutResult.timedOut, true);

    const filePath = join(workDir, 'note.txt');
    const writeResult = parseToolJson(
      await client.callTool({
        name: 'fs_write',
        arguments: { path: filePath, content: 'first line\n' },
      }),
    );
    assert.ok(writeResult.bytesWritten > 0);

    const appendResult = parseToolJson(
      await client.callTool({
        name: 'fs_append',
        arguments: { path: filePath, content: 'second line' },
      }),
    );
    assert.ok(appendResult.bytesWritten > 0);

    const readResult = parseToolJson(
      await client.callTool({
        name: 'fs_read',
        arguments: { path: filePath },
      }),
    );
    assert.equal(readResult.content, 'first line\nsecond line');
    assert.equal(readResult.truncated, false);

    const statResult = parseToolJson(
      await client.callTool({
        name: 'fs_stat',
        arguments: { path: filePath },
      }),
    );
    assert.equal(statResult.exists, true);
    assert.equal(statResult.type, 'file');

    const missingStat = parseToolJson(
      await client.callTool({
        name: 'fs_stat',
        arguments: { path: join(workDir, 'nope.txt') },
      }),
    );
    assert.equal(missingStat.exists, false);

    const listResult = parseToolJson(
      await client.callTool({
        name: 'fs_list',
        arguments: { path: workDir },
      }),
    );
    assert.ok(listResult.entries.some((entry) => entry.name === 'note.txt'));

    const deleteResult = parseToolJson(
      await client.callTool({
        name: 'fs_delete',
        arguments: { path: filePath },
      }),
    );
    assert.equal(deleteResult.deleted, true);

    const rejectRoot = parseToolJson(
      await client.callTool({
        name: 'fs_delete',
        arguments: { path: isWindows ? 'C:\\' : '/' },
      }),
    );
    assert.equal(rejectRoot.code, 'EINVAL');
  });

  await rm(workDir, { recursive: true, force: true });
});

test('task store allocates monotonic ids for concurrent creates', async () => {
  const { createTask } = await import('../build/storage/task-store.js');
  const project = 'C:\\Mendix\\ConcurrentTasks';

  const createdTasks = await Promise.all([
    createTask(project, 'Task A', 'Concurrent create A'),
    createTask(project, 'Task B', 'Concurrent create B'),
    createTask(project, 'Task C', 'Concurrent create C'),
    createTask(project, 'Task D', 'Concurrent create D'),
  ]);

  const ids = createdTasks
    .map((task) => Number.parseInt(task.id, 10))
    .sort((left, right) => left - right);

  assert.deepEqual(ids, [1, 2, 3, 4]);
});
