/**
 * session-restore-newest.ts: at the start, before any restored tab spawns,
 * each Claude tab resumes the newest conversation main knows it was on
 * (aicc_planning#466).
 *
 * The saved tab state (session-state.json) is written at a save of the tab
 * list, at the exit flushes, and (since #466) when an exact bind moves a tab
 * to another conversation. The durable conversation record (the transcripts
 * database's session_conversation row, one per tab, written on every exact
 * bind: transcript-binder.ts) can still be newer than that file: a save that
 * failed or was refused, a move whose new transcript had not been written yet
 * when the tab was saved (Claude Code writes it at the first message), or an
 * older version that never saved on a move. So the `session:load` step
 * (session-durability.ts loadNewest) hands the loaded state here, and a
 * Claude tab takes its record instead of its saved target when the record:
 *   - is newer than the file's last write (below), or names the conversation
 *     the tab was saved as bound to with its transcript not written yet
 *     (pendingResumeUuid, on a tab saved with no target: a save of the tab
 *     list after the /clear and before the first message is later than the
 *     record, but says which conversation the tab was on),
 *   - names a different conversation than the tab's saved target (or the tab
 *     has none), and
 *   - names a transcript that is there and whose head gives the folder it ran
 *     in (the same read every save makes, resolveResumeTargetFromTranscript).
 * Anything else keeps the saved target, so a file written by an older version
 * with no newer record restores exactly as before, apart from the one-tab
 * rule below (aicc_planning#235).
 *
 * Which tabs: a tab that runs a provider (never a terminal-only tab) whose
 * conversations the transcript binder records, which the provider registry
 * answers by the tab's own provider id (SessionProvider.recordedByTranscriptBinder,
 * Claude Code's today: the `recordsConversationsOf` the caller hands in). A
 * tab saved with no provider is the default provider's (DEFAULT_PROVIDER_ID),
 * as at its spawn. A record is only ever such a provider's conversation, so
 * every other tab is never read and restores exactly as saved.
 *
 * The file's last write is its resumeTargetsAt: main's time just before it
 * last read the binder for every target in the file, stamped at every write
 * main makes (a save of the tab list, a save on a move, an exit flush), so
 * the file's targets already reflect every record up to it. Not savedAt
 * alone: savedAt moves only at a save of the tab list, and a record from
 * before a later move whose own record was lost (the logging worker not
 * listening, a quit while it was busy, a stop before it committed) would
 * then count as newer and bring back the conversation the tab left. A
 * refused or failed write leaves that time on disk as it was, so a record
 * newer than it still wins. A file an older version wrote has no
 * resumeTargetsAt and is compared with its savedAt; when both are there,
 * the later one counts.
 *
 * Per tab, keyed by the tab's own id: never the newest file in a folder
 * (#480). A record never moves a tab onto a conversation another tab is
 * restored on: that tab keeps its saved target, and that is checked again
 * until nothing clashes (the database keeps one record per conversation, so
 * such a clash only comes from a record that was lost).
 *
 * aicc_planning#235: the saved file itself can name one conversation on two
 * of these tabs (written by 2.1.3-beta.23 or earlier: a tab whose Claude
 * Code had exited, or a restored tab not started yet, whose conversation
 * another tab then opened with /resume). Both would resume it and write one
 * transcript. So after the records are applied, a conversation two or more
 * of these tabs are saved on stays on one: the tab whose record names it
 * (the database keeps that row for the last tab to bind it), else the first
 * in the list. Every other is restored with no conversation (the resume
 * picker, in its own folder), never with another one, and the log names it
 * and the tab that kept it. That is what this step guarantees: no two tabs
 * of a provider whose conversations the binder records leave it on one
 * conversation. Tabs of any other provider are not looked at. While the app
 * runs, the save (session-resume-enrich.ts) and the launch
 * (restart-resume-target.ts resumableTarget) keep the same rule.
 *
 * The records live in the logging worker, which may still be opening the
 * database when the renderer first asks for the saved state: a read it
 * refuses is asked again until `waitMs` has passed, then every tab not yet
 * read keeps its saved target. Every Claude tab's outcome is logged: the
 * conversation it resumes and which record gave it.
 *
 * Pure and dependency-injected (no Electron, no database import, no registry
 * import), so it is unit-testable; app-session-durability.ts wires it to the
 * logging worker and the provider registry.
 * Never rejects: any failure leaves the state as loaded.
 */
import type { SavedSession, SessionState } from './session-state'
import { DEFAULT_PROVIDER_ID, isProviderId, type ProviderId } from '../shared/providers/ids'

/** A tab's durable conversation record, as the session_conversation row holds it. */
export interface ConversationRecord {
  uuid: string
  /** The canonical transcript path the exact bind named. */
  path: string
  /** When main committed that bind (main's clock, epoch ms). */
  updatedAt: number
}

export interface PreferNewerDeps {
  /** Whether the transcript binder records the conversations of this
   *  provider's sessions: the provider registry's answer for the tab's own
   *  provider id (SessionProvider.recordedByTranscriptBinder). Only a tab of
   *  such a provider is read; a throw reads as no. */
  recordsConversationsOf: (provider: ProviderId) => boolean
  /** The tab's record, or null when it has none. Rejects while the store
   *  cannot answer (the logging worker not ready yet). */
  readRecord: (sessionId: string) => Promise<ConversationRecord | null>
  /** {uuid, cwd} from the transcript's head, or null when it is missing or
   *  cannot be read. */
  resolveResumeTargetFromTranscript: (transcriptPath: string) => { uuid: string; cwd: string } | null
  /** How long to keep asking a store that refuses, in ms. Default 5000. */
  waitMs?: number
  /** The pause between two asks, in ms. Default 100. */
  retryMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  log?: (msg: string) => void
}

const DEFAULT_WAIT_MS = 5_000
const DEFAULT_RETRY_MS = 100

/** A conversation id, as every resume target must carry (the spawn schema's form). */
const CONVERSATION_ID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

type Target = { uuid: string; cwd: string }

/** What reading one tab's record gave. */
type Read = { record: ConversationRecord | null } | { unavailable: true }

/** A tab whose conversation a record can be (the rules above): one with an
 *  id, not terminal-only, of a provider whose conversations the transcript
 *  binder records. A tab saved with no provider is the default provider's. */
function takesRecords(s: SavedSession | null | undefined, recordsConversationsOf: (provider: ProviderId) => boolean): s is SavedSession {
  if (!s || typeof s.id !== 'string' || s.shellOnly) return false
  const provider: unknown = s.provider ?? DEFAULT_PROVIDER_ID
  if (!isProviderId(provider)) return false
  try {
    return recordsConversationsOf(provider) === true
  } catch {
    return false
  }
}

function sameConversation(a: string | undefined, b: string | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
}

function isRecord(r: unknown): r is ConversationRecord {
  const x = r as ConversationRecord | null
  return !!x && typeof x.uuid === 'string' && CONVERSATION_ID_RE.test(x.uuid)
    && typeof x.path === 'string' && x.path !== ''
    && typeof x.updatedAt === 'number' && Number.isFinite(x.updatedAt)
}

function describeTime(ms: number): string {
  try { return new Date(ms).toISOString() } catch { return String(ms) }
}

/**
 * aicc_planning#235: a conversation two or more of `tabs` are saved on (not
 * counting `moved` tabs, already unique) stays on one tab: the first whose
 * record names it (`recordNames`), else the first in the list. Every other
 * loses its target and any bound mark beside it, and is returned with why.
 * Never throws: on a failure, whatever it has not changed is left as it is.
 */
function keepOneTabPerSavedConversation(
  tabs: SavedSession[],
  moved: (s: SavedSession) => boolean,
  recordNames: (s: SavedSession) => string | undefined,
): Map<SavedSession, string> {
  const lost = new Map<SavedSession, string>()
  try {
    const groups = new Map<string, SavedSession[]>()
    for (const s of tabs) {
      if (moved(s) || typeof s.resumeUuid !== 'string' || !s.resumeUuid) continue
      const key = s.resumeUuid.toLowerCase()
      groups.set(key, [...(groups.get(key) ?? []), s])
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const uuid = group[0].resumeUuid as string
      const byRecord = group.find((s) => sameConversation(recordNames(s), uuid))
      const keeper = byRecord ?? group[0]
      const why = byRecord ? 'its conversation record names it' : 'it comes first in the tab list'
      for (const s of group) {
        if (s === keeper) continue
        delete s.resumeUuid
        delete s.resumeCwd
        delete s.pendingResumeUuid
        lost.set(s, `the saved tab state named ${uuid}, which tab ${keeper.id} is also saved on and keeps (${why}); one conversation is never resumed by two tabs, so this tab starts without it`)
      }
    }
  } catch {
    // best-effort: the tabs as the records left them
  }
  return lost
}

/**
 * Each tab of `state` whose conversation a record can be (today each Claude
 * tab) resumes its newer conversation record when there is one (the rules
 * above). Mutates and returns the same state; a null state is returned as it
 * is.
 */
export async function preferNewerConversationRecords(
  state: SessionState | null,
  deps: PreferNewerDeps,
): Promise<SessionState | null> {
  if (!state || !Array.isArray(state.sessions)) return state
  const log = deps.log ?? (() => {})
  const tabs = state.sessions.filter((s): s is SavedSession => takesRecords(s, deps.recordsConversationsOf))
  if (tabs.length === 0) return state
  const timeOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const savedAt = timeOf(state.savedAt)
  const saved = (s: SavedSession) => (typeof s.resumeUuid === 'string' && s.resumeUuid ? s.resumeUuid : 'no conversation')
  if (savedAt === null) {
    // Nothing to compare a record with: every tab as saved, one tab per
    // conversation (aicc_planning#235; no record read, so the first keeps it).
    const lost = keepOneTabPerSavedConversation(tabs, () => false, () => undefined)
    for (const s of tabs) log(`[session-state] restore: tab ${s.id} resumes ${saved(s)} (${lost.get(s) ?? 'the saved tab state; it has no save time to compare its conversation record with'})`)
    return state
  }
  // The file's last write (the rules above): the later of its resumeTargetsAt
  // and its savedAt; savedAt alone for a file an older version wrote.
  const targetsAt = timeOf(state.resumeTargetsAt)
  const writtenAt = targetsAt === null ? savedAt : Math.max(savedAt, targetsAt)

  const now = deps.now ?? (() => Date.now())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); (t as { unref?: () => void }).unref?.() }))
  const deadline = now() + (deps.waitMs ?? DEFAULT_WAIT_MS)
  const retryMs = deps.retryMs ?? DEFAULT_RETRY_MS

  /** One tab's record, asked again while the store refuses, until the deadline. */
  async function read(id: string): Promise<Read> {
    for (;;) {
      const left = deadline - now()
      if (left <= 0) return { unavailable: true }
      try {
        const got = await withDeadline(deps.readRecord(id), left)
        if (got === TIMED_OUT) return { unavailable: true }
        return { record: isRecord(got) ? got : null }
      } catch {
        if (deadline - now() <= 0) return { unavailable: true }
        await sleep(retryMs)
      }
    }
  }

  /** The conversation a tab saved with no target was bound to, its transcript not written yet. */
  const boundUnwritten = (s: SavedSession): string | undefined => {
    if (typeof s.resumeUuid === 'string' && s.resumeUuid) return undefined
    return typeof s.pendingResumeUuid === 'string' ? s.pendingResumeUuid : undefined
  }

  // Pass 1: which tabs a newer record moves, and why each other tab stays.
  const moves = new Map<SavedSession, { target: Target; record: ConversationRecord; newer: boolean }>()
  const reasons = new Map<SavedSession, string>()
  /** aicc_planning#235: the conversation each tab's record names, whatever pass 1 made of it. */
  const recordNames = new Map<SavedSession, string>()
  for (const s of tabs) {
    let got: Read
    try {
      got = await read(s.id)
    } catch {
      got = { unavailable: true }
    }
    if ('unavailable' in got) { reasons.set(s, 'the saved tab state; its conversation record could not be read in time'); continue }
    const r = got.record
    if (!r) { reasons.set(s, 'the saved tab state; it has no conversation record'); continue }
    recordNames.set(s, r.uuid)
    const newer = r.updatedAt > writtenAt
    if (!newer && !sameConversation(r.uuid, boundUnwritten(s))) { reasons.set(s, 'the saved tab state; its conversation record is not newer'); continue }
    if (sameConversation(r.uuid, s.resumeUuid)) { reasons.set(s, 'the saved tab state, which its newer conversation record confirms'); continue }
    let target: Target | null = null
    try {
      target = deps.resolveResumeTargetFromTranscript(r.path)
    } catch {
      target = null
    }
    if (!target || !sameConversation(target.uuid, r.uuid) || typeof target.cwd !== 'string' || !target.cwd) {
      reasons.set(s, `the saved tab state; its ${newer ? 'newer ' : ''}conversation record names ${r.uuid}, whose transcript is not there or cannot be read`)
      continue
    }
    moves.set(s, { target: { uuid: target.uuid, cwd: target.cwd }, record: r, newer })
  }

  // Pass 2: never two tabs on one conversation. A move onto a conversation
  // another tab ends up on is dropped (that tab keeps its saved target), and
  // the check runs again until nothing clashes; each round only drops moves.
  const finalUuid = (s: SavedSession): string | undefined => moves.get(s)?.target.uuid ?? (typeof s.resumeUuid === 'string' ? s.resumeUuid : undefined)
  for (let changed = true; changed;) {
    changed = false
    for (const [s, m] of [...moves]) {
      const clash = state.sessions.find((o) => o && o !== s && sameConversation(finalUuid(o), m.target.uuid))
      if (clash) {
        moves.delete(s)
        reasons.set(s, `the saved tab state; its ${m.newer ? 'newer ' : ''}conversation record names ${m.target.uuid}, which tab ${clash.id} is restored on`)
        changed = true
      }
    }
  }

  // Pass 3 (aicc_planning#235): never two tabs on one saved conversation
  // either. Moves are unique by now, and this only takes targets away.
  for (const [s, why] of keepOneTabPerSavedConversation(tabs, (t) => moves.has(t), (t) => recordNames.get(t))) reasons.set(s, why)

  for (const s of tabs) {
    const m = moves.get(s)
    if (m) {
      const was = saved(s)
      s.resumeUuid = m.target.uuid
      s.resumeCwd = m.target.cwd
      delete s.pendingResumeUuid
      log(m.newer
        ? `[session-state] restore: tab ${s.id} resumes ${m.target.uuid} (its conversation record of ${describeTime(m.record.updatedAt)}, newer than the saved tab state, last written at ${describeTime(writtenAt)}, which had ${was})`
        : `[session-state] restore: tab ${s.id} resumes ${m.target.uuid} (its conversation record of ${describeTime(m.record.updatedAt)}, the conversation the saved tab state, last written at ${describeTime(writtenAt)}, names as bound before its transcript was written)`)
    } else {
      log(`[session-state] restore: tab ${s.id} resumes ${saved(s)} (${reasons.get(s) ?? 'the saved tab state'})`)
    }
  }
  return state
}

const TIMED_OUT = Symbol('timed out')

/** The promise's value, or TIMED_OUT once `ms` has passed. A rejection rejects. */
function withDeadline<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(TIMED_OUT), ms)
    ;(t as { unref?: () => void }).unref?.()
    p.then(
      (v) => { clearTimeout(t); resolve(v) },
      (e) => { clearTimeout(t); reject(e) },
    )
  })
}
