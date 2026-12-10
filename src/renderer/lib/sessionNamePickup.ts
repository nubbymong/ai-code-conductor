/**
 * A /rename in Claude Code renames the tab (2.1.3-beta.34, lane NS: session
 * name sync).
 *
 * The app hands Claude Code the tab's name at every start (`--name`; main's
 * session-name-launch.ts), and Claude Code reports the session's name to its
 * status line (`session_name`, carried as `sessionName` by the local bridge,
 * by the session helper's status and by the status line shims of the usual
 * SSH path). So within one run of a tab the reported name is the tab's own
 * until the user renames the session there; a change after that is the
 * /rename (or a rename from claude.ai or the conversation list), and the tab
 * takes it through the store's one rename path (sessionStore nameSession), as
 * a rename in the app does. The next start then hands the new name over.
 *
 * What the session reported last, and whether it has carried the tab's
 * name, is kept per run of the tab (ptyTracker's spawn token) and per
 * conversation in it (the update's transcript, where it names one, else the
 * conversation's id, which a tab on another machine (through the session
 * helper, or on the usual SSH path) gives in place of a transcript path: a
 * `/clear` or a `/resume` in the session moves to another, and a background
 * agent's updates name its own):
 *  - a name that is the tab's (sameSessionName) marks the conversation named;
 *  - the first name a conversation reports is where it starts (no rename);
 *  - a reported name that differs from the last one renames the tab, but only
 *    in a named conversation: an unnamed one (a `/clear <name>` leaves the
 *    name behind) reports Claude Code's own generated title, which is not a
 *    name the user gave it;
 *  - a rename in the app while the session runs is not undone: the session
 *    still reports the old name, which is not a change;
 *  - an update with no name (main's own account fields, a terminal's
 *    updates) says nothing about the name.
 * Never an Ask Conductor tab (its own naming is not this lane's).
 */
import { SESSION_NAME_MAX, cleanSessionName, sameSessionName } from '../../shared/session-name'

/** What of a tab the pickup reads. */
export interface NamedTab {
  id: string
  kind?: 'ask'
  label: string
  customName?: string
}

/** What of a status line update the pickup reads. */
export interface NameReport {
  sessionName?: unknown
  transcriptPath?: unknown
  conversationId?: unknown
}

interface Conversation {
  last: string | null
  named: boolean
}

interface RunMemory {
  run: number | undefined
  conversations: Map<string, Conversation>
}

/** The most conversations one run keeps (background agents each name one). */
const CONVERSATIONS_MAX = 32

const memory = new Map<string, RunMemory>()

/**
 * The name `tab` takes from a status line update `report` of run `run`, or
 * null to leave its name alone. Cleaned and cut to the app's own rename
 * limit (SESSION_NAME_MAX), so the next start's `configLabel` stays inside
 * pty:spawn's bound.
 */
export function sessionNamePickup(tab: NamedTab, report: NameReport, run: number | undefined): string | null {
  if (tab.kind === 'ask') return null
  const name = cleanSessionName(report.sessionName, SESSION_NAME_MAX)
  if (name === null) return null
  let r = memory.get(tab.id)
  if (!r || r.run !== run) {
    r = { run, conversations: new Map() }
    memory.set(tab.id, r)
  }
  const key = typeof report.transcriptPath === 'string' ? report.transcriptPath
    : typeof report.conversationId === 'string' ? `conversation:${report.conversationId}` : ''
  let c = r.conversations.get(key)
  if (!c) {
    if (r.conversations.size >= CONVERSATIONS_MAX) {
      const oldest = r.conversations.keys().next().value
      if (oldest !== undefined) r.conversations.delete(oldest)
    }
    c = { last: null, named: false }
    r.conversations.set(key, c)
  }
  const current = tab.customName?.trim() || tab.label
  if (sameSessionName(name, current)) {
    c.named = true
    c.last = name
    return null
  }
  const first = c.last === null
  const changed = c.last !== name
  c.last = name
  if (first || !changed || !c.named) return null
  return name
}

/** Forget a tab's runs (its close). */
export function forgetSessionNamePickup(id: string): void {
  memory.delete(id)
}

/** Tests only: forget every tab. */
export function __resetSessionNamePickupForTests(): void {
  memory.clear()
}
