import { join } from 'node:path';
import { PROJECTS_DIR } from '../config.js';

/**
 * Encode a filesystem path into Claude Code's project directory name convention.
 * e.g. "C:\AI\skill-mcp" -> "C--AI-skill-mcp"
 */
export function encodeProjectPath(rawPath: string): string {
  // If already encoded (no colons or backslashes), return as-is
  if (!rawPath.includes(':') && !rawPath.includes('\\') && !rawPath.includes('/')) {
    return rawPath;
  }
  // Normalize: replace :\ or :/ with --, then remaining \ or / with -
  return rawPath
    .replace(/:\\/g, '--')
    .replace(/:\//g, '--')
    .replace(/[/\\]/g, '-');
}

/**
 * Resolve project parameter to the memory directory path.
 * Accepts either a raw path (C:\AI\MyProject) or an encoded name (C--AI-MyProject).
 */
export function resolveProjectMemoryDir(project: string): string {
  const encoded = encodeProjectPath(project);
  return join(PROJECTS_DIR, encoded, 'memory');
}

/**
 * Resolve project parameter to the task directory path.
 */
export function resolveProjectTaskDir(project: string): string {
  const encoded = encodeProjectPath(project);
  return join(PROJECTS_DIR, encoded, 'tasks');
}

/**
 * Validate that a resolved path stays within a base directory (prevents path traversal).
 */
export function isWithinBase(resolved: string, base: string): boolean {
  const normalizedResolved = resolved.replace(/\\/g, '/').toLowerCase();
  const normalizedBase = base.replace(/\\/g, '/').toLowerCase();
  return normalizedResolved.startsWith(normalizedBase);
}
