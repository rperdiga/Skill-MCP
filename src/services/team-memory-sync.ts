import { createHash } from 'node:crypto';
import { listMemories, recallMemory, saveMemory } from '../storage/memory-store.js';
import { scanMemoryPayloadForSecrets, type SecretFinding } from './secret-scan.js';

export interface TeamMemoryBundleEntry {
  name: string;
  type: 'user' | 'feedback' | 'project' | 'reference';
  description: string;
  content: string;
  tags: string[];
  metadata: Record<string, unknown>;
  lastModified: string;
  contentHash: string;
}

export interface TeamMemoryBundle {
  schemaVersion: 1;
  exportedAt: string;
  project: string;
  entries: TeamMemoryBundleEntry[];
  skipped: Array<{ name: string; findings: SecretFinding[] }>;
}

function hashMemoryContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export async function exportProjectMemoryBundle(project: string): Promise<{
  bundle: TeamMemoryBundle;
  exported: number;
  skipped: number;
}> {
  const memories = await listMemories(project);
  const entries: TeamMemoryBundleEntry[] = [];
  const skipped: Array<{ name: string; findings: SecretFinding[] }> = [];

  for (const memory of memories) {
    const fullMemory = await recallMemory(project, memory.name);
    if (!fullMemory) continue;

    const findings = scanMemoryPayloadForSecrets(fullMemory.content, fullMemory.metadata);
    if (findings.length > 0) {
      skipped.push({ name: fullMemory.name, findings });
      continue;
    }

    entries.push({
      name: fullMemory.name,
      type: fullMemory.type as TeamMemoryBundleEntry['type'],
      description: fullMemory.description,
      content: fullMemory.content,
      tags: fullMemory.tags,
      metadata: fullMemory.metadata,
      lastModified: fullMemory.lastModified,
      contentHash: hashMemoryContent(fullMemory.content),
    });
  }

  return {
    bundle: {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      project,
      entries,
      skipped,
    },
    exported: entries.length,
    skipped: skipped.length,
  };
}

export async function importProjectMemoryBundle(
  project: string,
  bundleJson: string,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{
  imported: number;
  updated: number;
  skipped: number;
  conflicts: Array<{ name: string; reason: string }>;
  findings: Array<{ name: string; findings: SecretFinding[] }>;
}> {
  const parsed = JSON.parse(bundleJson) as TeamMemoryBundle;
  if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries)) {
    throw new Error('Unsupported or invalid memory bundle.');
  }

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const conflicts: Array<{ name: string; reason: string }> = [];
  const findings: Array<{ name: string; findings: SecretFinding[] }> = [];

  for (const entry of parsed.entries) {
    const secretFindings = scanMemoryPayloadForSecrets(entry.content, entry.metadata);
    if (secretFindings.length > 0) {
      findings.push({ name: entry.name, findings: secretFindings });
      skipped += 1;
      continue;
    }

    const local = await recallMemory(project, entry.name);
    if (local) {
      const localHash = hashMemoryContent(local.content);
      if (localHash === entry.contentHash) {
        skipped += 1;
        continue;
      }

      if (mode === 'merge' && local.lastModified > entry.lastModified) {
        conflicts.push({
          name: entry.name,
          reason: 'Local memory is newer than the imported bundle entry.',
        });
        skipped += 1;
        continue;
      }
    }

    await saveMemory(
      project,
      entry.name,
      entry.type,
      entry.description,
      entry.content,
      entry.tags,
      {
        ...entry.metadata,
        sync: {
          importedAt: new Date().toISOString(),
          sourceProject: parsed.project,
          sourceHash: entry.contentHash,
        },
      },
    );

    if (local) {
      updated += 1;
    } else {
      imported += 1;
    }
  }

  return { imported, updated, skipped, conflicts, findings };
}
