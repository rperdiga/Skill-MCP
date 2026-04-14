import { readFile, writeFile, readdir, unlink, mkdir, stat, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseFrontmatter, serializeFrontmatter, MemoryFrontmatter } from './frontmatter.js';
import { regenerateIndex } from './index-manager.js';
import { resolveProjectMemoryDir, isWithinBase } from '../util/path-helpers.js';
import { PROJECTS_DIR } from '../config.js';
import { normalizeSearchText, rankDocumentMatch } from '../util/search.js';

export interface MemoryEntry {
  name: string;
  description: string;
  type: string;
  tags: string[];
  metadata: Record<string, unknown>;
  content: string;
  lastModified: string;
  sizeBytes: number;
}

export interface MemoryListItem {
  name: string;
  description: string;
  type: string;
  tags: string[];
  metadata: Record<string, unknown>;
  preview: string;
  lastModified: string;
  sizeBytes: number;
}

export interface MemorySearchResult extends MemoryEntry {
  score: number;
  matchedFields: string[];
  snippet: string;
}

export interface SaveMemoryResult {
  success: true;
  path: string;
  created: boolean;
  updated: boolean;
  unchanged: boolean;
  duplicateOf?: string;
  indexUpdated: boolean;
}

// Per-project mutex to prevent concurrent MEMORY.md corruption
const projectLocks = new Map<string, Promise<any>>();

async function withLock<T>(project: string, fn: () => Promise<T>): Promise<T> {
  const existing = projectLocks.get(project) || Promise.resolve();
  const next = existing.then(fn, fn);
  projectLocks.set(project, next);
  try {
    return await next;
  } finally {
    if (projectLocks.get(project) === next) {
      projectLocks.delete(project);
    }
  }
}

function validatePath(dir: string): void {
  if (!isWithinBase(dir, PROJECTS_DIR)) {
    throw new Error('Path traversal detected');
  }
}

function normalizeTags(tags: string[] = []): string[] {
  return Array.from(new Set(
    tags
      .filter((tag) => typeof tag === 'string')
      .map((tag) => tag.trim())
      .filter(Boolean),
  ));
}

function normalizeMetadata(metadata?: Record<string, unknown>): Record<string, unknown> {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }

  return metadata;
}

function buildPreview(content: string, maxLength: number = 120): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 3)}...`;
}

function normalizeMemoryContent(content: string): string {
  return normalizeSearchText(content);
}

async function loadMemoryFromFile(filePath: string, nameFallback: string): Promise<MemoryEntry> {
  const raw = await readFile(filePath, 'utf-8');
  const stats = await stat(filePath);
  const { frontmatter, content } = parseFrontmatter<MemoryFrontmatter>(raw);

  return {
    name: frontmatter.name || nameFallback,
    description: frontmatter.description || '',
    type: frontmatter.type || 'project',
    tags: normalizeTags(frontmatter.tags),
    metadata: normalizeMetadata(frontmatter.metadata),
    content,
    lastModified: stats.mtime.toISOString(),
    sizeBytes: stats.size,
  };
}

async function findDuplicateMemory(
  dir: string,
  fileName: string,
  normalizedContent: string,
): Promise<string | undefined> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error: any) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }

  for (const file of files) {
    if (!file.endsWith('.md') || file === 'MEMORY.md' || file === fileName) continue;
    const filePath = join(dir, file);
    try {
      const memory = await loadMemoryFromFile(filePath, file.replace('.md', ''));
      if (normalizeMemoryContent(memory.content) === normalizedContent) {
        return memory.name;
      }
    } catch {
      // Skip invalid memory files during duplicate detection
    }
  }

  return undefined;
}

export async function saveMemory(
  project: string,
  name: string,
  type: MemoryFrontmatter['type'],
  description: string,
  content: string,
  tags: string[] = [],
  metadata: Record<string, unknown> = {},
): Promise<SaveMemoryResult> {
  return withLock(project, async () => {
    const dir = resolveProjectMemoryDir(project);
    validatePath(dir);
    await mkdir(dir, { recursive: true });

    const normalizedTags = normalizeTags(tags);
    const normalizedMetadata = normalizeMetadata(metadata);
    const frontmatter: MemoryFrontmatter = { name, description, type, tags: normalizedTags, metadata: normalizedMetadata };
    const fileContent = serializeFrontmatter(frontmatter, content);
    const fileName = `${name}.md`;
    const filePath = join(dir, fileName);
    const normalizedContent = normalizeMemoryContent(content);
    const duplicateOf = await findDuplicateMemory(dir, fileName, normalizedContent);

    let existingRaw: string | null = null;
    try {
      existingRaw = await readFile(filePath, 'utf-8');
    } catch (error: any) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    if (existingRaw !== null) {
      const { frontmatter: existingFrontmatter, content: existingContent } = parseFrontmatter<MemoryFrontmatter>(existingRaw);
      const unchanged = normalizeMemoryContent(existingContent) === normalizedContent
        && (existingFrontmatter.description || '') === description
        && (existingFrontmatter.type || 'project') === type
        && JSON.stringify(normalizeTags(existingFrontmatter.tags)) === JSON.stringify(normalizedTags)
        && JSON.stringify(normalizeMetadata(existingFrontmatter.metadata)) === JSON.stringify(normalizedMetadata);

      if (unchanged) {
        return {
          success: true,
          path: filePath,
          created: false,
          updated: false,
          unchanged: true,
          duplicateOf,
          indexUpdated: false,
        };
      }
    }

    // Atomic write
    const tmpPath = join(dir, `.${fileName}.tmp.${randomUUID()}`);
    await writeFile(tmpPath, fileContent, 'utf-8');
    await rename(tmpPath, filePath);

    await regenerateIndex(dir);
    return {
      success: true,
      path: filePath,
      created: existingRaw === null,
      updated: existingRaw !== null,
      unchanged: false,
      duplicateOf,
      indexUpdated: true,
    };
  });
}

export async function recallMemory(project: string, name: string): Promise<MemoryEntry | null> {
  const dir = resolveProjectMemoryDir(project);
  validatePath(dir);
  const filePath = join(dir, `${name}.md`);

  try {
    return await loadMemoryFromFile(filePath, name);
  } catch (e: any) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function searchMemory(project: string, query: string): Promise<MemorySearchResult[]> {
  const dir = resolveProjectMemoryDir(project);
  validatePath(dir);
  const results: MemorySearchResult[] = [];

  let files: string[];
  try {
    files = await readdir(dir);
  } catch (e: any) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }

  for (const file of files) {
    if (!file.endsWith('.md') || file === 'MEMORY.md') continue;
    const filePath = join(dir, file);
    try {
      const memory = await loadMemoryFromFile(filePath, file.replace('.md', ''));
      const rankedMatch = rankDocumentMatch(query, {
        name: memory.name,
        description: memory.description,
        content: memory.content,
        tags: memory.tags,
        metadataText: JSON.stringify(memory.metadata),
      });
      if (rankedMatch) {
        results.push({
          ...memory,
          score: rankedMatch.score,
          matchedFields: rankedMatch.matchedFields,
          snippet: rankedMatch.snippet,
        });
      }
    } catch {
      // Skip invalid memory files
    }
  }

  return results.sort((left, right) => {
    const scoreDelta = right.score - left.score;
    if (scoreDelta !== 0) return scoreDelta;
    return right.lastModified.localeCompare(left.lastModified);
  });
}

export async function listMemories(project: string): Promise<MemoryListItem[]> {
  const dir = resolveProjectMemoryDir(project);
  validatePath(dir);
  const items: MemoryListItem[] = [];

  let files: string[];
  try {
    files = await readdir(dir);
  } catch (e: any) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }

  for (const file of files) {
    if (!file.endsWith('.md') || file === 'MEMORY.md') continue;
    const filePath = join(dir, file);
    try {
      const memory = await loadMemoryFromFile(filePath, file.replace('.md', ''));
      items.push({
        ...memory,
        preview: buildPreview(memory.content),
      });
    } catch {
      // Skip invalid memory files
    }
  }

  return items.sort((left, right) => right.lastModified.localeCompare(left.lastModified));
}

export async function deleteMemory(project: string, name: string): Promise<boolean> {
  return withLock(project, async () => {
    const dir = resolveProjectMemoryDir(project);
    validatePath(dir);
    const filePath = join(dir, `${name}.md`);

    try {
      await unlink(filePath);
      await regenerateIndex(dir);
      return true;
    } catch (e: any) {
      if (e.code === 'ENOENT') return false;
      throw e;
    }
  });
}

export async function readMemoryIndex(project: string): Promise<string | null> {
  const dir = resolveProjectMemoryDir(project);
  validatePath(dir);
  const filePath = join(dir, 'MEMORY.md');

  try {
    return await readFile(filePath, 'utf-8');
  } catch (e: any) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
