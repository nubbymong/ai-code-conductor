import { TOKEN_REDACTION_PATTERNS } from '../../../shared/github-constants'

/**
 * Redacts GitHub-token-shaped strings from a line of text.
 * Does NOT redact the public OAuth Client ID (`Ov23li...`) — that's a public
 * identifier and redacting it harms debuggability.
 */
export function redactTokens(line: string): string {
  let out = line
  for (const pattern of TOKEN_REDACTION_PATTERNS) {
    out = out.replace(pattern, '[REDACTED]')
  }
  return out
}
