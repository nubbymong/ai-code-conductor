/**
 * Claude Code's setup token (2.1.3-beta.44): `claude setup-token` signs in once in the browser and prints a token that lasts
 * a year, which Claude Code reads from CLAUDE_CODE_OAUTH_TOKEN. Only the program's own words and how its output reads are here;
 * core keeps the token (setup-token.ts). No default export.
 */
import type { ProviderSetupToken } from '../types'
import { claudeAuthorityVariables, type AuthorityKind } from './managed-launch'

const ENV_VAR = 'CLAUDE_CODE_OAUTH_TOKEN'
const START = 'sk-ant-oat01-'

/** The kinds of variable that say which sign-in Claude Code takes, or where it sends it. */
const OUTRANKING: readonly AuthorityKind[] = ['claude-credential', 'provider-switch', 'claude-endpoint', 'account-pin', 'claude-realm-root']

/** Set by the start itself, so never cleared: the account's folder, and the token. */
const SET_BY_THE_START: readonly string[] = ['CLAUDE_CONFIG_DIR', ENV_VAR]

/** A token between spaces or a line's ends. */
const TOKEN_RE = /(?<![A-Za-z0-9_-])sk-ant-oat\d\d-[A-Za-z0-9_-]{60,}(?![A-Za-z0-9_-])/g
const BEGINS_RE = /sk-ant-oat/
/** A line that could be the rest of one: nothing but the characters a token is made of. */
const REST_RE = /^[A-Za-z0-9_-]+$/
const ACCOUNT_RE = /\b(?:logged in|signed in) as:?\s+([^\s<>]+@[^\s<>]+?)[.,;:!)]*(?=\s|$)/i

function read(screen: readonly string[]): { token: string } | 'broken' | null {
  const found = new Set<string>()
  for (let i = 0; i < screen.length; i++) {
    const tokens = screen[i].match(TOKEN_RE)
    if (!tokens) {
      // The part every token begins with and no whole one after it: it was cut.
      if (BEGINS_RE.test(screen[i])) return 'broken'
      continue
    }
    const next = (screen[i + 1] ?? '').trim()
    if (REST_RE.test(next) && screen[i].trimEnd().endsWith(tokens[tokens.length - 1])) return 'broken'
    for (const t of tokens) found.add(t)
  }
  if (found.size === 0) return null
  return found.size === 1 ? { token: [...found][0] } : 'broken'
}

function account(screen: readonly string[]): string | null {
  for (const line of screen) {
    const said = ACCOUNT_RE.exec(line)
    if (said) return said[1]
  }
  return null
}

export const CLAUDE_SETUP_TOKEN: ProviderSetupToken = {
  args: ['setup-token'],
  // Loaded when a token is made: what it starts from reaches into the app, which this module's readers do not.
  prepare: async (profileId) => (await import('./setup-token-run')).prepareSetupToken(profileId, CLAUDE_SETUP_TOKEN.args),
  envVar: ENV_VAR,
  // Asked at a start, never while this module loads (managed-launch.ts: the manifest is read inside the startup boundary).
  clears: () => claudeAuthorityVariables()
    .filter((e) => e.ambient === 'strip' && OUTRANKING.includes(e.kind) && !SET_BY_THE_START.includes(e.name))
    .map((e) => e.name),
  days: 365,
  start: START,
  read,
  account,
}
