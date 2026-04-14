export interface RankedTextMatch {
  score: number;
  matchedFields: string[];
  snippet: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function tokenizeQuery(query: string): string[] {
  return Array.from(new Set(
    normalizeSearchText(query)
      .split(' ')
      .map((term) => term.trim())
      .filter((term) => term.length > 1),
  ));
}

export function createSnippet(text: string, query: string, radius: number = 90): string {
  const normalizedQuery = normalizeSearchText(query);
  if (!text.trim()) return '';

  const matcher = new RegExp(escapeRegExp(normalizedQuery), 'i');
  const match = matcher.exec(text);
  const index = match ? match.index : 0;
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + normalizedQuery.length + radius);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

export function rankDocumentMatch(
  query: string,
  doc: {
    name: string;
    description: string;
    content: string;
    tags?: string[];
    metadataText?: string;
  },
): RankedTextMatch | null {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return null;
  }

  const terms = tokenizeQuery(query);
  const tags = doc.tags || [];
  const metadataText = doc.metadataText || '';
  const haystacks = [
    { field: 'name', weight: 60, value: doc.name },
    { field: 'description', weight: 35, value: doc.description },
    { field: 'tags', weight: 25, value: tags.join(' ') },
    { field: 'content', weight: 15, value: doc.content },
    { field: 'metadata', weight: 10, value: metadataText },
  ];

  let score = 0;
  const matchedFields = new Set<string>();

  for (const haystack of haystacks) {
    const normalizedValue = normalizeSearchText(haystack.value);
    if (!normalizedValue) continue;

    if (normalizedValue.includes(normalizedQuery)) {
      score += haystack.weight;
      matchedFields.add(haystack.field);
    }

    for (const term of terms) {
      if (normalizedValue.includes(term)) {
        score += Math.max(3, Math.floor(haystack.weight / 4));
        matchedFields.add(haystack.field);
      }
    }
  }

  if (score === 0) {
    return null;
  }

  const snippetSource = doc.content || doc.description || tags.join(', ') || doc.name;
  return {
    score,
    matchedFields: Array.from(matchedFields),
    snippet: createSnippet(snippetSource, query),
  };
}
