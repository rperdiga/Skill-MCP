import { exec } from 'node:child_process';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SKILLS_DIR } from '../config.js';
import { invalidateSkillCache } from './skill-registry.js';
import { log } from '../util/logger.js';

/**
 * Known skill registries with their GitHub structure.
 * - "collection" repos have skills in subdirectories
 * - "single" repos are one skill per repo
 */
export interface Registry {
  owner: string;
  repo: string;
  description: string;
  type: 'collection';
  skillsPath: string; // subdirectory containing skill folders
}

export const REGISTRIES: Registry[] = [
  {
    owner: 'anthropics',
    repo: 'skills',
    description: 'Official Anthropic skills (pdf, docx, pptx, mcp-builder, etc.)',
    type: 'collection',
    skillsPath: 'skills',
  },
  {
    owner: 'daymade',
    repo: 'claude-code-skills',
    description: 'Community skills collection (43+ skills)',
    type: 'collection',
    skillsPath: '', // skills are at root level
  },
  {
    owner: 'obra',
    repo: 'superpowers',
    description: 'Superpowers framework (TDD, debugging, code review, planning)',
    type: 'collection',
    skillsPath: 'skills',
  },
];

export interface MarketplaceSkill {
  name: string;
  registry: string; // owner/repo
  description: string;
  url: string;
  installed: boolean;
}

export interface InstalledSkillResult {
  name: string;
  path: string;
  alreadyInstalled: boolean;
}

interface GitHubContent {
  name: string;
  type: string;
  path: string;
  download_url: string | null;
  html_url: string;
}

const GITHUB_API_TIMEOUT_MS = 15_000;

function buildGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Accept': 'application/vnd.github.v3+json',
    'User-Agent': 'skill-mcp/1.0',
  };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  return headers;
}

async function githubGet(url: string): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GITHUB_API_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: buildGitHubHeaders(),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error('GitHub authentication failed. Check the configured GITHUB_TOKEN.');
      }
      if (response.status === 403) {
        const remaining = response.headers.get('x-ratelimit-remaining');
        const resetAt = response.headers.get('x-ratelimit-reset');
        throw new Error(`GitHub API rate limit exceeded. Remaining=${remaining ?? 'unknown'}, reset=${resetAt ?? 'unknown'}.`);
      }
      if (response.status === 404) {
        throw new Error(`GitHub resource not found for ${url}`);
      }
      throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
    }

    return response.json();
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error('GitHub API request timed out.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Get the list of installed skill names.
 */
async function getInstalledSkills(): Promise<Set<string>> {
  try {
    const dirs = await readdir(SKILLS_DIR);
    return new Set(dirs);
  } catch {
    return new Set();
  }
}

/**
 * Fetch the SKILL.md frontmatter description from GitHub.
 */
async function fetchSkillDescription(owner: string, repo: string, path: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GITHUB_API_TIMEOUT_MS);
  try {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/main/${path}/SKILL.md`;
    const response = await fetch(rawUrl, {
      headers: buildGitHubHeaders(),
      signal: controller.signal,
    });
    if (!response.ok) return '';

    const text = await response.text();
    // Extract description from frontmatter
    const match = text.match(/^---\s*\n[\s\S]*?description:\s*(.+)\n[\s\S]*?---/);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Browse all skills from known registries.
 */
export async function browseMarketplace(): Promise<{ registries: typeof REGISTRIES; skills: MarketplaceSkill[] }> {
  const installed = await getInstalledSkills();
  const allSkills: MarketplaceSkill[] = [];

  for (const reg of REGISTRIES) {
    try {
      const contentsPath = reg.skillsPath
        ? `https://api.github.com/repos/${reg.owner}/${reg.repo}/contents/${reg.skillsPath}`
        : `https://api.github.com/repos/${reg.owner}/${reg.repo}/contents`;

      const contents: GitHubContent[] = await githubGet(contentsPath);

      // Filter to directories only (each dir is a skill), skip hidden dirs and files
      const skillDirs = contents.filter(
        (c) => c.type === 'dir' && !c.name.startsWith('.') && !c.name.startsWith('_')
      );

      // Fetch descriptions in parallel (batched to avoid rate limits)
      const skills = await Promise.all(
        skillDirs.map(async (dir) => {
          const skillPath = reg.skillsPath ? `${reg.skillsPath}/${dir.name}` : dir.name;
          const description = await fetchSkillDescription(reg.owner, reg.repo, skillPath);
          return {
            name: dir.name,
            registry: `${reg.owner}/${reg.repo}`,
            description,
            url: dir.html_url,
            installed: installed.has(dir.name),
          };
        })
      );

      allSkills.push(...skills);
    } catch (e: any) {
      log('warn', `Failed to fetch registry ${reg.owner}/${reg.repo}`, { error: e?.message });
    }
  }

  return { registries: REGISTRIES, skills: allSkills };
}

/**
 * Search GitHub for skills matching a query.
 */
export async function searchSkillsOnline(query: string): Promise<MarketplaceSkill[]> {
  const installed = await getInstalledSkills();
  const searchQuery = encodeURIComponent(`SKILL.md in:path ${query} in:name,description`);
  const url = `https://api.github.com/search/repositories?q=${searchQuery}&per_page=20&sort=stars&order=desc`;

  const data = await githubGet(url);
  const results: MarketplaceSkill[] = [];

  for (const repo of data.items || []) {
    results.push({
      name: repo.name,
      registry: repo.full_name,
      description: repo.description || '',
      url: repo.html_url,
      installed: installed.has(repo.name),
    });
  }

  return results;
}

/**
 * Install a skill from GitHub.
 * Supports:
 *   - "owner/repo" for single-skill repos (clones whole repo)
 *   - "owner/repo/skill-name" for collection repos (sparse checkout)
 */
export async function installSkill(source: string): Promise<InstalledSkillResult> {
  const parts = source.split('/');

  if (parts.length === 3) {
    // Collection install: owner/repo/skill-name
    const [owner, repo, skillName] = parts;
    return installFromCollection(owner, repo, skillName);
  } else if (parts.length === 2) {
    // Single repo install: owner/repo
    const [owner, repo] = parts;
    return installSingleRepo(owner, repo);
  } else {
    throw new Error(`Invalid source format. Use "owner/repo" or "owner/repo/skill-name"`);
  }
}

async function installFromCollection(owner: string, repo: string, skillName: string): Promise<InstalledSkillResult> {
  const targetDir = join(SKILLS_DIR, skillName);

  // Check if already installed
  if (await isSkillInstalled(targetDir)) {
    return { name: skillName, path: targetDir, alreadyInstalled: true };
  }

  // Find the skill in the registry to determine the correct path
  const registry = REGISTRIES.find(r => r.owner === owner && r.repo === repo);
  const skillsPath = registry?.skillsPath || '';
  const remotePath = skillsPath ? `${skillsPath}/${skillName}` : skillName;

  // Clone to system temp dir (avoids file locks from Claude Code watching ~/.claude/skills/)
  const tmpDir = join(tmpdir(), `skill-mcp-${skillName}-${Date.now()}`);
  const repoUrl = `https://github.com/${owner}/${repo}.git`;
  const srcDir = join(tmpDir, ...remotePath.split('/'));

  // Step 1: Clone and sparse checkout
  try {
    await execPromise(`git clone --depth 1 --filter=blob:none --sparse "${repoUrl}" "${tmpDir}" && cd /d "${tmpDir}" && git sparse-checkout set "${remotePath}"`);

    // Step 2: Copy skill to target
    await execPromise(`xcopy "${srcDir}" "${targetDir}\\" /E /I /Q`);
  } catch (error: any) {
    await cleanupInstallArtifacts(targetDir, tmpDir);
    throw new Error(`Failed to install "${skillName}" from ${owner}/${repo}: ${error?.message || String(error)}`);
  }

  try {
    await rm(tmpDir, { recursive: true, force: true });
  } catch {
    setTimeout(async () => {
      try { await rm(tmpDir, { recursive: true, force: true }); } catch {}
    }, 5000);
  }

  invalidateSkillCache();
  return { name: skillName, path: targetDir, alreadyInstalled: false };
}

async function installSingleRepo(owner: string, repo: string): Promise<InstalledSkillResult> {
  const skillName = repo;
  const targetDir = join(SKILLS_DIR, skillName);

  // Check if already installed
  if (await isSkillInstalled(targetDir)) {
    return { name: skillName, path: targetDir, alreadyInstalled: true };
  }

  // Clone to system temp dir first, then move to skills dir
  const tmpDir = join(tmpdir(), `skill-mcp-${skillName}-${Date.now()}`);
  const repoUrl = `https://github.com/${owner}/${repo}.git`;
  try {
    await execPromise(`git clone --depth 1 "${repoUrl}" "${tmpDir}"`);
    await execPromise(`xcopy "${tmpDir}" "${targetDir}\\" /E /I /Q`);
  } catch (error: any) {
    await cleanupInstallArtifacts(targetDir, tmpDir);
    throw new Error(`Failed to install "${skillName}" from ${owner}/${repo}: ${error?.message || String(error)}`);
  }

  // Cleanup
  try {
    await rm(tmpDir, { recursive: true, force: true });
  } catch {
    setTimeout(async () => {
      try { await rm(tmpDir, { recursive: true, force: true }); } catch {}
    }, 5000);
  }

  invalidateSkillCache();
  return { name: skillName, path: targetDir, alreadyInstalled: false };
}

/**
 * Uninstall a skill by removing its directory.
 */
export async function uninstallSkill(name: string): Promise<boolean> {
  const targetDir = join(SKILLS_DIR, name);

  try {
    const s = await stat(targetDir);
    if (!s.isDirectory()) return false;
    await rm(targetDir, { recursive: true, force: true });
    invalidateSkillCache();
    return true;
  } catch (e: any) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}

function execPromise(cmd: string, timeoutMs: number = 60000): Promise<string> {
  return new Promise((resolve, reject) => {
    exec(cmd, { timeout: timeoutMs, shell: 'cmd.exe' }, (err, stdout, stderr) => {
      if (err) {
        log('error', 'Exec failed', { cmd: cmd.substring(0, 100), error: err.message, stderr: stderr?.substring(0, 200) });
        reject(new Error(`Command failed: ${stderr || err.message}`));
        return;
      }
      resolve(stdout);
    });
  });
}

async function isSkillInstalled(targetDir: string): Promise<boolean> {
  try {
    const s = await stat(targetDir);
    return s.isDirectory();
  } catch (error: any) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function cleanupInstallArtifacts(targetDir: string, tmpDir: string): Promise<void> {
  await Promise.allSettled([
    rm(targetDir, { recursive: true, force: true }),
    rm(tmpDir, { recursive: true, force: true }),
  ]);
}
