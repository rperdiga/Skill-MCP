export interface SecretFinding {
  type: string;
  match: string;
  location: 'content' | 'metadata';
}

const SECRET_PATTERNS: Array<{ type: string; pattern: RegExp }> = [
  { type: 'openai_api_key', pattern: /\bsk-[A-Za-z0-9]{20,}\b/g },
  { type: 'github_token', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { type: 'github_pat', pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { type: 'aws_access_key', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { type: 'private_key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

export function scanTextForSecrets(text: string, location: SecretFinding['location']): SecretFinding[] {
  const findings: SecretFinding[] = [];

  for (const { type, pattern } of SECRET_PATTERNS) {
    const matches = text.match(pattern) || [];
    for (const match of matches) {
      findings.push({
        type,
        match,
        location,
      });
    }
  }

  return findings;
}

export function scanMemoryPayloadForSecrets(content: string, metadata: Record<string, unknown> = {}): SecretFinding[] {
  return [
    ...scanTextForSecrets(content, 'content'),
    ...scanTextForSecrets(JSON.stringify(metadata), 'metadata'),
  ];
}
