import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parseFrontmatter, SkillFrontmatter } from './frontmatter.js';
import { isWithinBase } from '../util/path-helpers.js';
import { SKILLS_DIR } from '../config.js';

export interface SkillArgument {
  name: string;
  description: string;
  required: boolean;
  defaultValue?: unknown;
}

export interface SkillPathFilters {
  include: string[];
  exclude: string[];
}

export interface SkillListItem {
  name: string;
  description: string;
  version: string | null;
  whenToUse: string[];
  allowedTools: string[];
  arguments: SkillArgument[];
  tags: string[];
  hasReferences: boolean;
  sourcePath: string;
  pathFilters: SkillPathFilters;
  matchesContext?: boolean;
  matchScore?: number;
  matchReasons?: string[];
}

export interface SkillDetail extends SkillListItem {
  metadata: Record<string, unknown>;
  content: string;
  references: string[];
}

interface SkillRecord extends SkillDetail {
  directoryPath: string;
  lookupKeys: string[];
}

interface SkillCacheSnapshot {
  expiresAt: number;
  skills: SkillRecord[];
  lookup: Map<string, SkillRecord>;
}

interface SkillQueryOptions {
  contextPaths?: string[];
}

const SKILL_CACHE_TTL_MS = 2_000;
let skillCache: SkillCacheSnapshot | null = null;

function validateSkillPath(path: string): void {
  if (!isWithinBase(path, SKILLS_DIR)) {
    throw new Error('Path traversal detected');
  }
}

function normalizeLookupKey(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim().toLowerCase();
}

function normalizeStringArray(value: unknown): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }

  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function normalizeArguments(value: unknown): SkillArgument[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const args: SkillArgument[] = [];

  for (const entry of value) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (trimmed) {
        args.push({
          name: trimmed,
          description: '',
          required: false,
        });
      }
      continue;
    }

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }

    const candidate = entry as {
      name?: unknown;
      description?: unknown;
      required?: unknown;
      default?: unknown;
    };

    if (typeof candidate.name !== 'string' || candidate.name.trim().length === 0) {
      continue;
    }

    const argument: SkillArgument = {
      name: candidate.name.trim(),
      description: typeof candidate.description === 'string' ? candidate.description.trim() : '',
      required: candidate.required === true,
    };

    if (candidate.default !== undefined) {
      argument.defaultValue = candidate.default;
    }

    args.push(argument);
  }

  return args;
}

function normalizePathFilters(frontmatter: SkillFrontmatter): SkillPathFilters {
  const activation = frontmatter.activate_when;
  if (!activation || typeof activation !== 'object' || Array.isArray(activation)) {
    return { include: [], exclude: [] };
  }

  return {
    include: normalizeStringArray(activation.paths),
    exclude: normalizeStringArray(activation.not_paths),
  };
}

function normalizeMetadata(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/');
  let regex = '';

  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i];
    const next = normalized[i + 1];

    if (char === '*' && next === '*') {
      regex += '.*';
      i += 1;
      continue;
    }

    if (char === '*') {
      regex += '[^/]*';
      continue;
    }

    if (char === '?') {
      regex += '[^/]';
      continue;
    }

    regex += escapeRegExp(char);
  }

  return new RegExp(`^${regex}$`, 'i');
}

function matchesPattern(path: string, pattern: string): boolean {
  return globToRegExp(pattern).test(path);
}

function applyContext<T extends SkillListItem | SkillDetail>(skill: T, contextPaths?: string[]): T {
  if (!contextPaths || contextPaths.length === 0) {
    return { ...skill };
  }

  const normalizedPaths = contextPaths
    .map((path) => normalizeLookupKey(path))
    .filter(Boolean);

  if (normalizedPaths.length === 0) {
    return { ...skill };
  }

  const normalizedIncludes = skill.pathFilters.include.map(normalizeLookupKey);
  const normalizedExcludes = skill.pathFilters.exclude.map(normalizeLookupKey);
  const excludedPaths = normalizedPaths.filter((path) =>
    normalizedExcludes.some((pattern) => matchesPattern(path, pattern)),
  );
  const remainingPaths = normalizedPaths.filter((path) => !excludedPaths.includes(path));

  if (normalizedIncludes.length === 0 && normalizedExcludes.length === 0) {
    return {
      ...skill,
      matchesContext: true,
      matchScore: 1,
      matchReasons: ['No path filters defined; skill is globally available.'],
    };
  }

  const includedPaths = normalizedIncludes.length === 0
    ? remainingPaths
    : remainingPaths.filter((path) =>
        normalizedIncludes.some((pattern) => matchesPattern(path, pattern)),
      );

  if (includedPaths.length > 0) {
    return {
      ...skill,
      matchesContext: true,
      matchScore: normalizedIncludes.length > 0 ? 3 : 2,
      matchReasons: [`Matched context paths: ${includedPaths.join(', ')}`],
    };
  }

  if (excludedPaths.length === normalizedPaths.length) {
    return {
      ...skill,
      matchesContext: false,
      matchScore: 0,
      matchReasons: ['All provided paths were excluded by this skill.'],
    };
  }

  return {
    ...skill,
    matchesContext: false,
    matchScore: 0,
    matchReasons: ['None of the provided paths matched this skill.'],
  };
}

async function listReferenceFiles(rootDir: string, prefix: string = ''): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(rootDir, { withFileTypes: true, encoding: 'utf8' });
  } catch (error: any) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }

  const files: string[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;

    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const entryPath = join(rootDir, entry.name);

    if (entry.isDirectory()) {
      files.push(...await listReferenceFiles(entryPath, relativePath));
      continue;
    }

    if (entry.isFile()) {
      files.push(relativePath.replace(/\\/g, '/'));
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

async function buildSkillRecord(skillDir: string): Promise<SkillRecord> {
  validateSkillPath(skillDir);
  const skillPath = join(skillDir, 'SKILL.md');
  const raw = await readFile(skillPath, 'utf-8');
  const { frontmatter, content } = parseFrontmatter<SkillFrontmatter>(raw);
  const sourcePath = relative(SKILLS_DIR, skillDir).replace(/\\/g, '/');
  const references = await listReferenceFiles(join(skillDir, 'references'));
  const name = frontmatter.name?.trim() || sourcePath;

  return {
    directoryPath: skillDir,
    lookupKeys: Array.from(new Set([
      normalizeLookupKey(name),
      normalizeLookupKey(sourcePath),
    ])),
    name,
    description: frontmatter.description?.trim() || '',
    version: frontmatter.version?.trim() || null,
    whenToUse: normalizeStringArray(frontmatter.when_to_use),
    allowedTools: normalizeStringArray(frontmatter.allowed_tools),
    arguments: normalizeArguments(frontmatter.arguments),
    tags: normalizeStringArray(frontmatter.tags),
    hasReferences: references.length > 0,
    sourcePath,
    pathFilters: normalizePathFilters(frontmatter),
    metadata: normalizeMetadata(frontmatter.metadata),
    content,
    references,
  };
}

async function discoverSkillRecords(baseDir: string = SKILLS_DIR): Promise<SkillRecord[]> {
  validateSkillPath(baseDir);

  let entries: Dirent[];
  try {
    entries = await readdir(baseDir, { withFileTypes: true, encoding: 'utf8' });
  } catch (error: any) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }

  const records: SkillRecord[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'references') {
      continue;
    }

    const entryPath = join(baseDir, entry.name);
    const skillPath = join(entryPath, 'SKILL.md');

    try {
      await readFile(skillPath, 'utf-8');
      records.push(await buildSkillRecord(entryPath));
    } catch (error: any) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    records.push(...await discoverSkillRecords(entryPath));
  }

  records.sort((left, right) => left.sourcePath.localeCompare(right.sourcePath));

  const deduped = new Map<string, SkillRecord>();
  for (const record of records) {
    const key = normalizeLookupKey(record.sourcePath);
    if (!deduped.has(key)) {
      deduped.set(key, record);
    }
  }

  return Array.from(deduped.values());
}

async function getSkillSnapshot(): Promise<SkillCacheSnapshot> {
  if (skillCache && skillCache.expiresAt > Date.now()) {
    return skillCache;
  }

  const skills = await discoverSkillRecords();
  const lookup = new Map<string, SkillRecord>();

  for (const skill of skills) {
    for (const lookupKey of skill.lookupKeys) {
      if (!lookup.has(lookupKey)) {
        lookup.set(lookupKey, skill);
      }
    }
  }

  skillCache = {
    expiresAt: Date.now() + SKILL_CACHE_TTL_MS,
    skills,
    lookup,
  };

  return skillCache;
}

export function invalidateSkillCache(): void {
  skillCache = null;
}

export async function listSkills(options: SkillQueryOptions = {}): Promise<SkillListItem[]> {
  const snapshot = await getSkillSnapshot();

  return snapshot.skills
    .map((skill) => applyContext<SkillListItem>({
      name: skill.name,
      description: skill.description,
      version: skill.version,
      whenToUse: [...skill.whenToUse],
      allowedTools: [...skill.allowedTools],
      arguments: skill.arguments.map((argument) => ({ ...argument })),
      tags: [...skill.tags],
      hasReferences: skill.hasReferences,
      sourcePath: skill.sourcePath,
      pathFilters: {
        include: [...skill.pathFilters.include],
        exclude: [...skill.pathFilters.exclude],
      },
    }, options.contextPaths))
    .sort((left, right) => {
      const scoreDelta = (right.matchScore ?? -1) - (left.matchScore ?? -1);
      if (scoreDelta !== 0) return scoreDelta;
      return left.name.localeCompare(right.name);
    });
}

export async function getSkill(name: string, options: SkillQueryOptions = {}): Promise<SkillDetail | null> {
  const snapshot = await getSkillSnapshot();
  const skill = snapshot.lookup.get(normalizeLookupKey(name));
  if (!skill) {
    return null;
  }

  return applyContext<SkillDetail>({
    name: skill.name,
    description: skill.description,
    version: skill.version,
    whenToUse: [...skill.whenToUse],
    allowedTools: [...skill.allowedTools],
    arguments: skill.arguments.map((argument) => ({ ...argument })),
    tags: [...skill.tags],
    hasReferences: skill.hasReferences,
    sourcePath: skill.sourcePath,
    pathFilters: {
      include: [...skill.pathFilters.include],
      exclude: [...skill.pathFilters.exclude],
    },
    metadata: { ...skill.metadata },
    content: skill.content,
    references: [...skill.references],
  }, options.contextPaths);
}

export async function getSkillReference(skillName: string, referenceFile: string): Promise<string | null> {
  const normalizedReference = referenceFile.replace(/\\/g, '/');
  if (normalizedReference.split('/').some((segment) => segment.length === 0 || segment === '..')) {
    throw new Error('Invalid reference file path');
  }

  const snapshot = await getSkillSnapshot();
  const skill = snapshot.lookup.get(normalizeLookupKey(skillName));
  if (!skill) {
    return null;
  }

  const refPath = join(skill.directoryPath, 'references', ...normalizedReference.split('/'));
  validateSkillPath(refPath);

  try {
    return await readFile(refPath, 'utf-8');
  } catch (error: any) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}
