import type { MemoryFrontmatter } from '../storage/frontmatter.js';
import { listMemories, saveMemory, type SaveMemoryResult } from '../storage/memory-store.js';

export interface ExtractedMemoryCandidate {
  name: string;
  type: MemoryFrontmatter['type'];
  description: string;
  content: string;
  tags: string[];
  metadata: Record<string, unknown>;
  confidence: number;
}

export interface ProjectMemorySummary {
  total: number;
  byType: Record<string, number>;
  topTags: Array<{ tag: string; count: number }>;
  recentMemories: string[];
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'memory-note';
}

function splitIntoSegments(source: string): string[] {
  const normalized = source.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const segments = normalized
    .split(/\n\s*\n/)
    .flatMap((chunk) => chunk.split(/\n[-*]\s+/))
    .map((segment) => segment.trim())
    .filter((segment) => segment.length >= 30);

  return Array.from(new Set(segments));
}

function inferType(segment: string): MemoryFrontmatter['type'] {
  const normalized = segment.toLowerCase();
  if (/(prefer|always|never|user preference|remember that i)/.test(normalized)) {
    return 'user';
  }
  if (/(feedback|correction|wrong|instead of)/.test(normalized)) {
    return 'feedback';
  }
  if (/(http|https|documentation|reference|spec|guide)/.test(normalized)) {
    return 'reference';
  }
  return 'project';
}

function extractTags(segment: string): string[] {
  const tags = new Set<string>();
  const normalized = segment.toLowerCase();

  const keywordTags = [
    'architecture',
    'widget',
    'widgets',
    'java',
    'javasource',
    'themesource',
    'mendix',
    'runtime',
    'task',
    'binding',
    'packaging',
    'memory',
  ];

  for (const keyword of keywordTags) {
    if (normalized.includes(keyword)) {
      tags.add(keyword);
    }
  }

  const pathMatches = segment.match(/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)+/g) || [];
  for (const match of pathMatches) {
    const firstSegment = match.split('/')[0]?.toLowerCase();
    if (firstSegment) {
      tags.add(firstSegment);
    }
  }

  return Array.from(tags).slice(0, 6);
}

function scoreSegment(segment: string): number {
  const normalized = segment.toLowerCase();
  let score = Math.min(40, Math.floor(segment.length / 12));

  if (/(should|must|always|never|prefer|important|remember|located|stored|under|use)/.test(normalized)) {
    score += 20;
  }

  if (/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+/.test(segment)) {
    score += 15;
  }

  if (/(widget|javasource|themesource|mendix|runtime|binding|package)/.test(normalized)) {
    score += 15;
  }

  return Math.min(100, score);
}

function buildDescription(segment: string): string {
  const sentence = segment.replace(/\s+/g, ' ').trim();
  if (sentence.length <= 90) {
    return sentence;
  }

  return `${sentence.slice(0, 87)}...`;
}

function buildName(segment: string, index: number): string {
  const words = segment
    .replace(/[^A-Za-z0-9\s/_-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2)
    .slice(0, 6)
    .join(' ');

  return `${slugify(words)}-${index + 1}`;
}

export function extractMemoryCandidates(
  source: string,
  options: {
    sourceLabel?: string;
    maxCandidates?: number;
  } = {},
): ExtractedMemoryCandidate[] {
  const segments = splitIntoSegments(source);
  const candidates = segments
    .map((segment, index) => {
      const confidence = scoreSegment(segment);
      return {
        name: buildName(segment, index),
        type: inferType(segment),
        description: buildDescription(segment),
        content: segment,
        tags: extractTags(segment),
        metadata: {
          extracted: true,
          extractedAt: new Date().toISOString(),
          sourceLabel: options.sourceLabel || null,
          sourceLength: source.length,
        },
        confidence,
      } satisfies ExtractedMemoryCandidate;
    })
    .filter((candidate) => candidate.confidence >= 35)
    .sort((left, right) => right.confidence - left.confidence);

  return candidates.slice(0, options.maxCandidates || 5);
}

export async function saveMemoryCandidates(
  project: string,
  candidates: ExtractedMemoryCandidate[],
): Promise<SaveMemoryResult[]> {
  const results: SaveMemoryResult[] = [];
  for (const candidate of candidates) {
    results.push(await saveMemory(
      project,
      candidate.name,
      candidate.type,
      candidate.description,
      candidate.content,
      candidate.tags,
      candidate.metadata,
    ));
  }
  return results;
}

export async function summarizeProjectMemory(project: string): Promise<ProjectMemorySummary> {
  const memories = await listMemories(project);
  const byType: Record<string, number> = {};
  const tagCounts = new Map<string, number>();

  for (const memory of memories) {
    byType[memory.type] = (byType[memory.type] || 0) + 1;
    for (const tag of memory.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }

  return {
    total: memories.length,
    byType,
    topTags: Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 8),
    recentMemories: memories.slice(0, 5).map((memory) => memory.name),
  };
}

export async function autoExtractMemories(
  project: string,
  source: string,
  options: {
    sourceLabel?: string;
    maxCandidates?: number;
  } = {},
): Promise<{ candidates: ExtractedMemoryCandidate[]; saved: SaveMemoryResult[] }> {
  const candidates = extractMemoryCandidates(source, options);
  const saved = await saveMemoryCandidates(project, candidates);
  return { candidates, saved };
}
