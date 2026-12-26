// sentinel-changelog.ts — Fetch and slice the Claude Code CHANGELOG.md, read
// through the one reader for the pages of Anthropic that Sentinel reads
// (public-text-read.ts).
import { logInfo } from '../debug-logger'
import { readPublicText, type PublicTextFetch } from '../public-text-read'
import { compareSemver } from './sentinel-version'
import { cutNotes } from './sentinel-quote'
import { REQUEST_NAME } from '../../shared/app-name'

/** PR 4 (owner answers, the Sentinel chase): the longest the changelog read
 *  takes in all, so unread notes are said promptly. */
export const CHANGELOG_DEADLINE_MS = 20_000
/** The most bytes read of it (about 1.7 MB on 23 December 2026). */
export const CHANGELOG_MAX_BYTES = 8 * 1024 * 1024

/** The changelog's text, or null when it could not be read (offline, or any
 *  answer but the file), which the caller says. Never throws. */
export async function fetchChangelog(
  timeoutMs = CHANGELOG_DEADLINE_MS,
  fetchImpl: PublicTextFetch = (url, init) => fetch(url, init),
): Promise<string | null> {
  const got = await readPublicText(fetchImpl, 'https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md', {
    withinPath: '/anthropics/claude-code/',
    outsideReason: 'redirected out of its repository',
    maxBytes: CHANGELOG_MAX_BYTES,
    timeoutMs,
    headers: { accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1', 'user-agent': `${REQUEST_NAME}-sentinel` },
  })
  if (got.ok) return got.text
  logInfo(`[sentinel] the Claude Code changelog could not be read: ${got.reason}`)
  return null
}

const MAX_SLICE = 20000                          // prompt-size cap

/** Entries (lastSeen, current]. Heading format: `## <semver>` or `## v<semver>`. Unknown bounds -> head of file, capped.
 *  Entries too long together keep their start and, of the rest, the lines that say a deprecation (cutNotes). The head of
 *  the file is cut as it was: a newer release's deprecation would be told as this one's. */
export function sliceChangelog(md: string, lastSeen: string, current: string): string {
  const sections = md.split(/^## /m).slice(1).map((s) => '## ' + s)
  const inRange = sections.filter((s) => {
    const v = /^## v?(\d+\.\d+\.\d+\S*)/.exec(s)?.[1]
    if (!v) return false
    return compareSemver(v, lastSeen) > 0 && compareSemver(v, current) <= 0
  })
  if (!inRange.length) return sections.slice(0, 5).join('\n').slice(0, MAX_SLICE)
  const { head, kept } = cutNotes(inRange.join('\n'), MAX_SLICE)
  return [head, ...kept].join('\n')
}
