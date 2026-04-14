import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseFrontmatter, MemoryFrontmatter } from './frontmatter.js';

/**
 * Regenerate the MEMORY.md index file from all .md files in the memory directory.
 * Uses atomic write (temp file + rename) to prevent corruption.
 */
export async function regenerateIndex(memoryDir: string): Promise<void> {
  const files = await readdir(memoryDir);
  const mdFiles = files.filter(f => f.endsWith('.md') && f !== 'MEMORY.md').sort();

  const entries: string[] = [
    '# Project Memory Index',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Total memories: ${mdFiles.length}`,
    '',
  ];
  for (const file of mdFiles) {
    const filePath = join(memoryDir, file);
    const raw = await readFile(filePath, 'utf-8');
    const fileStats = await stat(filePath);
    const { frontmatter, content: memoryContent } = parseFrontmatter<MemoryFrontmatter>(raw);
    const memoryName = frontmatter.name || file.replace('.md', '');
    const description = frontmatter.description || memoryName;
    const memoryType = frontmatter.type || 'project';
    const tags = Array.isArray(frontmatter.tags)
      ? frontmatter.tags.filter((tag) => typeof tag === 'string' && tag.trim().length > 0)
      : [];
    const preview = memoryContent.replace(/\s+/g, ' ').trim();
    entries.push(`## ${memoryName}`);
    entries.push(`- File: [${file}](${file})`);
    entries.push(`- Description: ${description}`);
    entries.push(`- Type: ${memoryType}`);
    entries.push(`- Tags: ${tags.length > 0 ? tags.join(', ') : '(none)'}`);
    entries.push(`- Updated: ${fileStats.mtime.toISOString()}`);
    entries.push(`- Preview: ${preview ? `${preview.slice(0, 120)}${preview.length > 120 ? '...' : ''}` : '(empty)'}`);
    entries.push('');
    continue;
    entries.push(`- [${file.replace('.md', '')}](${file}) — ${description}`);
  }

  const content = entries.length > 0
    ? entries.join('\n') + '\n'
    : '# Project Memory Index\n\n(no memories yet)\n';

  // Atomic write
  const tmpPath = join(memoryDir, `.MEMORY.md.tmp.${randomUUID()}`);
  const targetPath = join(memoryDir, 'MEMORY.md');
  await writeFile(tmpPath, content, 'utf-8');
  await rename(tmpPath, targetPath);
}
