import { readFileSync, statSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import type { AccountIdentity } from '../shared/types'

/** The largest ~/.claude.json read through readHomeClaudeJson, the one reader
 *  of that file here and in the Claude CLI readiness check (isCliReady,
 *  ipc/setup-handlers.ts). A larger file reads as not there. */
export const CLAUDE_JSON_MAX_BYTES = 5 * 1024 * 1024  // 5MB defensive cap

/**
 * Claude Code's own state file in the home folder (~/.claude.json), parsed:
 * where Claude Code keeps it while CLAUDE_CONFIG_DIR is not set (this read
 * does not follow that variable). null when the file is not there, is not a
 * plain file, is larger than CLAUDE_JSON_MAX_BYTES, or does not read as a
 * JSON object. Never throws.
 */
export function readHomeClaudeJson(): Record<string, unknown> | null {
  try {
    const path = join(homedir(), '.claude.json')
    const stat = statSync(path)
    if (!stat.isFile() || stat.size > CLAUDE_JSON_MAX_BYTES) return null
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch {
    return null
  }
}

/**
 * Read the active Claude account identity from ~/.claude.json's
 * oauthAccount block. Returns null on any failure -- missing file,
 * malformed JSON, missing oauthAccount, file size > 5MB cap.
 * Never throws.
 */
export function readClaudeAccountEmail(): AccountIdentity | null {
  const oa = readHomeClaudeJson()?.oauthAccount as Record<string, unknown> | null | undefined
  if (!oa || typeof oa !== 'object' || typeof oa.emailAddress !== 'string') return null
  return {
    email: oa.emailAddress,
    name: typeof oa.displayName === 'string' ? oa.displayName : undefined,
    accountUuid: typeof oa.accountUuid === 'string' ? oa.accountUuid : undefined,
    provider: 'claude',
  }
}
