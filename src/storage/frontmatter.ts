import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface MemoryFrontmatter {
  name: string;
  description: string;
  type: 'user' | 'feedback' | 'project' | 'reference';
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface SkillFrontmatter {
  name?: string;
  description?: string;
  version?: string;
  when_to_use?: string | string[];
  allowed_tools?: string[];
  arguments?: Array<
    | string
    | {
        name?: string;
        description?: string;
        required?: boolean;
        default?: unknown;
      }
  >;
  activate_when?: {
    paths?: string[];
    not_paths?: string[];
  };
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface ParsedDocument<T> {
  frontmatter: T;
  content: string;
}

/**
 * Parse a Markdown document with YAML frontmatter delimited by ---.
 */
export function parseFrontmatter<T>(raw: string): ParsedDocument<T> {
  const trimmed = raw.trimStart();
  const match = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { frontmatter: {} as T, content: raw };
  }

  const yamlStr = match[1].trim();
  const content = trimmed.slice(match[0].length).trim();
  const frontmatter = parseYaml(yamlStr) as T;

  return { frontmatter, content };
}

/**
 * Serialize a document with YAML frontmatter.
 */
export function serializeFrontmatter<T extends Record<string, any>>(frontmatter: T, content: string): string {
  const yamlStr = stringifyYaml(frontmatter).trim();
  return `---\n${yamlStr}\n---\n\n${content}\n`;
}
