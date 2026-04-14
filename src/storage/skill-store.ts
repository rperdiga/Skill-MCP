import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseFrontmatter, SkillFrontmatter } from './frontmatter.js';
import { isWithinBase } from '../util/path-helpers.js';
import { SKILLS_DIR } from '../config.js';

export interface SkillListItem {
  name: string;
  description: string;
  hasReferences: boolean;
}

export interface SkillDetail {
  name: string;
  description: string;
  content: string;
  references: string[];
}

function validateSkillPath(dir: string): void {
  if (!isWithinBase(dir, SKILLS_DIR)) {
    throw new Error('Path traversal detected');
  }
}

export async function listSkills(): Promise<SkillListItem[]> {
  const items: SkillListItem[] = [];

  async function scanDir(baseDir: string, prefix: string): Promise<void> {
    let entries: string[];
    try {
      entries = await readdir(baseDir);
    } catch (e: any) {
      if (e.code === 'ENOENT') return;
      throw e;
    }

    for (const entry of entries) {
      const entryPath = join(baseDir, entry);

      try {
        const entryStat = await stat(entryPath);
        if (!entryStat.isDirectory()) continue;

        const skillPath = join(entryPath, 'SKILL.md');
        const skillName = prefix ? `${prefix}/${entry}` : entry;

        try {
          const raw = await readFile(skillPath, 'utf-8');
          const { frontmatter } = parseFrontmatter<SkillFrontmatter>(raw);

          let hasReferences = false;
          try {
            const refStat = await stat(join(entryPath, 'references'));
            hasReferences = refStat.isDirectory();
          } catch {}

          items.push({
            name: frontmatter.name || skillName,
            description: frontmatter.description || '',
            hasReferences,
          });
        } catch {
          // No SKILL.md here — recurse into subdirectories
          await scanDir(entryPath, skillName);
        }
      } catch {
        // Skip entries we can't stat
      }
    }
  }

  await scanDir(SKILLS_DIR, '');
  return items;
}

export async function getSkill(name: string): Promise<SkillDetail | null> {
  // Support nested skill names like "superpowers/skills/brainstorming"
  const skillDir = join(SKILLS_DIR, ...name.split('/'));
  validateSkillPath(skillDir);
  const skillPath = join(skillDir, 'SKILL.md');

  try {
    const raw = await readFile(skillPath, 'utf-8');
    const { frontmatter, content } = parseFrontmatter<SkillFrontmatter>(raw);

    let references: string[] = [];
    try {
      const refsDir = join(skillDir, 'references');
      const refFiles = await readdir(refsDir);
      references = refFiles.filter(f => !f.startsWith('.'));
    } catch {}

    return {
      name: frontmatter.name || name,
      description: frontmatter.description || '',
      content,
      references,
    };
  } catch (e: any) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function getSkillReference(skillName: string, referenceFile: string): Promise<string | null> {
  // Prevent path traversal in reference file name
  if (referenceFile.includes('..') || referenceFile.includes('/') || referenceFile.includes('\\')) {
    throw new Error('Invalid reference file name');
  }

  // Support nested skill names like "superpowers/skills/brainstorming"
  const refPath = join(SKILLS_DIR, ...skillName.split('/'), 'references', referenceFile);
  validateSkillPath(refPath);

  try {
    return await readFile(refPath, 'utf-8');
  } catch (e: any) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
