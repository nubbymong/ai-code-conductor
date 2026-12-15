// The Library MODEL: what the project Library shows, derived in one place.
//
// One pure function, `deriveLibraryModel`, turns the canvas records, the rounds
// and notes, the asking session and the liveness oracle into the structure the
// front page draws: In progress (the row that needs you, then Paused with Resume
// and Close), the newest approved plan on one line, Signed off folded behind its
// count (kinds, This session, date groups, repeated subjects joined as one row)
// and a No project fold. It reads no file and no clock: records and reviews come
// in, `now` comes in. MAIN runs it, because the privacy rule needs main (a filter
// the renderer applies is a filter that shipped the data first); the renderer
// only draws what it returns.
//
// ONE STATE PER ROW. `deriveRowState` is the one place a canvas's state is
// derived; every word a new screen shows comes from `rowWordOf` over it. Both
// switch exhaustively (`assertNever`), so a state added upstream or here without
// a decision fails `npm run typecheck`. `artifactPhaseOf`, `isSettled`,
// `isResumeCandidate` and `sameWorkspace` are its inputs, imported, never
// re-derived: the queue's needs-you and the row's cannot disagree.
//
// THE RULES (R1..R20 of the CANV39 plan) are written where they are applied,
// each citing the stored field and the fact of the owner's own store it rests on.
// The facts are counts of the install the model was proved on (a read-only copy
// of the installed store, locally; an anonymised fixture made from it, in CI):
// numbers only, and none of the owner's words.

import {
  artifactPhaseOf,
  artifactRuns,
  libraryRowKindOf,
  openVersionIdsOf,
  rejectedRunAnchorsOf,
  type Annotation,
  type CanvasLibraryModel,
  type CanvasModelPart,
  type CanvasModelRecord,
  type CanvasModelGroup,
  type CanvasModelRow,
  type CanvasPartOutcome,
  type CanvasRowState,
  type CanvasRowWord,
  type CanvasVersion,
  type LibraryRowKind,
  type Review,
} from '../../shared/canvas'
import {
  FORMAT_CONTROLS_RE,
  isLiveOrUnknown,
  isResumeCandidate,
  reviewDebtOfSnapshot,
  sameProjectDir,
  sameWorkspace,
  type CanvasReviewDebt,
} from './canvas-rules'

// ── Inputs ──────────────────────────────────────────────────────────────────

/** One canvas's rounds and notes. */
export interface ModelReviewSnapshot {
  reviews: readonly Review[]
  annotations: readonly Annotation[]
}

/** What reading one canvas's review store gave: its rounds and notes; 'unreadable'
 *  for a store that exists but cannot be read (debt: refusing to call settled
 *  what cannot be checked); undefined for a canvas that never had one. */
export type ModelReviews = ModelReviewSnapshot | 'unreadable' | undefined

/** The session asking, as main's own spawn record knows it: never the renderer's
 *  word for its project or config. */
export interface ModelAsking {
  sessionId: string
  /** The project the asking session runs in. Absent: no project scope. */
  cwd?: string
  /** The config the asking session runs. */
  configId?: string
}

export interface DeriveLibraryModelArgs {
  records: readonly CanvasModelRecord[]
  /** Read one canvas's rounds and notes. Called for an unfinished canvas the
   *  asking session may see (its state and its debt) and, for a query, within
   *  the review budget; never for a finished canvas otherwise (R20). */
  reviewOf: (canvasId: string) => ModelReviews
  asking: ModelAsking
  /** THE PRIVACY RULE'S ORACLE: main's PTY registry in the app, the check's named
   *  session in a test. An oracle that throws counts as live. */
  isSessionLive: (sessionId: string) => boolean
  /** The clock, as a number: the model reads none. */
  now: number
  /** The asking time zone (an IANA name): month groups and dates are calendar
   *  months in it. */
  timeZone: string
  /** configId to the config's CURRENT display name, resolved at read. */
  configNameOf?: (configId: string) => string | undefined
  /** Review ids whose decision the app has not delivered to the agent: a round
   *  with the agent whose review is one of these reads `delivered: false`. */
  undeliveredReviewsOf?: (canvasId: string) => ReadonlySet<string> | undefined
  /** Free text; matched against titles, the config name and note text. */
  query?: string
}

/** Rows kept in Signed off after the sort; the rest are counted, not sent. */
export const MAX_SIGNED_OFF_ROWS = 200
/** Review reads one query may spend on canvases that are not the asking
 *  session's (R20). The asking session's own are always read. */
export const MAX_REVIEW_READS = 60
/** Longest query honoured. */
export const MAX_QUERY_CHARS = 200

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

function assertNever(value: never): never {
  throw new Error(`library-model: unhandled case ${JSON.stringify(value)}`)
}

// ── Small readers, one per stored field ─────────────────────────────────────

const EMPTY_SNAPSHOT: ModelReviewSnapshot = { reviews: [], annotations: [] }

/** A version the user has been shown: not a draft (R1). Show-and-tell versions
 *  are shown; they simply owe no review. */
function shownOf(record: CanvasModelRecord): CanvasVersion[] {
  return record.versions.filter((v) => !v.draft)
}

/** R11, R18: the version a canvas is read by. The aggregate's `last`. */
function newestShownOf(record: CanvasModelRecord): CanvasVersion | undefined {
  const shown = shownOf(record)
  return shown[shown.length - 1]
}

/** The version whose verdict says how the canvas stands: the newest shown
 *  version that is not show-and-tell and not withdrawn (the rule `openVersionOf`
 *  and `rejectedRunAnchorsOf` use). */
function anchorOf(record: CanvasModelRecord): CanvasVersion | undefined {
  const shown = shownOf(record)
  for (let i = shown.length - 1; i >= 0; i--) {
    const v = shown[i]
    if (!v.show && v.verdict?.state !== 'withdrawn') return v
  }
  return undefined
}

/** A stamp's time, or undefined when it does not parse: an unparseable stamp
 *  loses rather than winning by how it sorts (R7). */
function stampMs(iso: unknown): number | undefined {
  if (typeof iso !== 'string') return undefined
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : undefined
}

/**
 * R7 LAST ACTIVITY: the newest parseable stamp among each version's createdAt,
 * verdict.at and renderedBy.at, completed.at, and (when the rounds were read)
 * each round's submittedAt and settled.at. It drives the age, the head of a
 * subject and the date group.
 *
 * Rests on: `versions[].createdAt`, `versions[].verdict.at`,
 * `versions[].renderedBy.at`, `completed.at`, `reviews[].submittedAt`,
 * `reviews[].settled.at`. The data story's groups (Today 2, Last 7 days 23,
 * months 17, 18, 14, 27, 9) are computed this way.
 */
function lastActivityOf(
  record: CanvasModelRecord,
  snapshot: ModelReviewSnapshot | undefined,
): { ms: number; iso: string } {
  const stamps: unknown[] = []
  for (const v of record.versions) stamps.push(v.createdAt, v.verdict?.at, v.renderedBy?.at)
  stamps.push(record.completed?.at)
  if (snapshot) {
    for (const r of snapshot.reviews) stamps.push(r.submittedAt, r.settled?.at)
  }
  let best: { ms: number; iso: string } | undefined
  for (const iso of stamps) {
    const ms = stampMs(iso)
    if (ms !== undefined && (!best || ms > best.ms)) best = { ms, iso: iso as string }
  }
  if (best) return best
  return { ms: stampMs(record.createdAt) ?? 0, iso: record.createdAt }
}

/**
 * R17 TITLE: the stored title with format controls out, the five basic HTML
 * entities decoded ONCE (a stored `&amp;lt;` shows `&lt;`, never `<`), and a
 * spaced em dash shown as a colon. The full title is what the row carries; the
 * screen shows it whole on hover.
 *
 * Rests on: `title`. Half of the stored titles are 24 characters or shorter, 90%
 * 39 or shorter, one is at the 80 cap; 2 carry a literal `&amp;`, 7 an em dash.
 */
export function cleanTitle(raw: string): string {
  const stripped = raw.replace(FORMAT_CONTROLS_RE, '')
  const decoded = stripped.replace(/&(amp|lt|gt|quot|#39);/g, (_m, name: string) => {
    switch (name) {
      case 'amp':
        return '&'
      case 'lt':
        return '<'
      case 'gt':
        return '>'
      case 'quot':
        return '"'
      default:
        return "'"
    }
  })
  return decoded.replace(/\s+—\s+/g, ': ').replace(/\s+/g, ' ').trim()
}

/**
 * R8 SUBJECT KEY: the comparison key of a title. Lowercase, version tokens (v2,
 * v1.5) and round tokens (round 3, r3) dropped, every other run of characters
 * that are not letters or digits a space, spaces collapsed. This is the
 * aggregate counter's `norm()`, written down; letters and digits are of any
 * script, so a title in another script is its own subject rather than the empty
 * string every non-Latin title would reduce to.
 *
 * Rests on: `title`. A returning subject starts a NEW canvas and its versions
 * restart: 10 titles repeat exactly (21 canvases) across the store. A title that
 * reduces to nothing is not a comparable subject: the caller keys it by canvas.
 */
export function subjectKeyOf(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\bv\d+(\.\d+)?\b/g, '')
    .replace(/\b(round|r)\s*\d+\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// ── Time, in the asking time zone ───────────────────────────────────────────

interface ZoneParts {
  year: number
  month: number
  day: number
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>()

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = zoneFormatters.get(timeZone)
  if (f) return f
  try {
    f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' })
  } catch {
    f = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' })
  }
  zoneFormatters.set(timeZone, f)
  return f
}

function partsInZone(ms: number, timeZone: string): ZoneParts {
  const out: ZoneParts = { year: 1970, month: 1, day: 1 }
  for (const p of zoneFormatter(timeZone).formatToParts(new Date(ms))) {
    if (p.type === 'year') out.year = Number(p.value)
    else if (p.type === 'month') out.month = Number(p.value)
    else if (p.type === 'day') out.day = Number(p.value)
  }
  return out
}

/** R19 AGE: under 1 hour "now", under 24 hours "Nh", under 7 days "Nd",
 *  otherwise "D Mon" (a calendar date in the asking time zone). */
export function ageLabelOf(ms: number, now: number, timeZone: string): string {
  const diff = now - ms
  if (diff < HOUR_MS) return 'now'
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}h`
  if (diff < 7 * DAY_MS) return `${Math.floor(diff / DAY_MS)}d`
  return dateLabelOf(ms, timeZone)
}

/** "8 Dec": the calendar date in the asking time zone. */
export function dateLabelOf(ms: number, timeZone: string): string {
  const p = partsInZone(ms, timeZone)
  return `${p.day} ${MONTHS[p.month - 1]}`
}

interface DateGroup {
  /** Sort key: Today first, then Last 7 days, then months newest first. */
  rank: number
  label: string
  open: boolean
}

/**
 * R12 DATE GROUPS, from the head's last activity against `now`: under 24 hours
 * is Today; under 7 days Last 7 days; otherwise its calendar month in the given
 * time zone (the current month reads "Earlier in <Month>", a month of an earlier
 * year carries its year). Only Today and Last 7 days are open.
 *
 * A calendar day would be wrong: a canvas finished at 23:50 would leave Today at
 * 00:10. A stamp from the future counts as Today rather than inventing a group.
 *
 * Rests on: the head's last activity. The data story's groups: Today 2, Last 7
 * days 23, Earlier in December 17, November 18, October 14, September 27,
 * August 9 canvases.
 */
function dateGroupOf(ms: number, now: number, timeZone: string): DateGroup {
  const diff = now - ms
  if (diff < DAY_MS) return { rank: Number.MAX_SAFE_INTEGER, label: 'Today', open: true }
  if (diff < 7 * DAY_MS) return { rank: Number.MAX_SAFE_INTEGER - 1, label: 'Last 7 days', open: true }
  const p = partsInZone(ms, timeZone)
  const nowP = partsInZone(now, timeZone)
  const name = MONTH_NAMES[p.month - 1]
  const label =
    p.year === nowP.year && p.month === nowP.month ? `Earlier in ${name}` : p.year === nowP.year ? name : `${name} ${p.year}`
  return { rank: p.year * 12 + (p.month - 1), label, open: false }
}

// ── Version labels ──────────────────────────────────────────────────────────

/**
 * R18 VERSION: 'v3', or 'build 5' for a test pack (the build label the agent
 * gave when it gave one). `up` is true above v1 and above build 1: the screen
 * draws the label quiet at 1 and brighter above.
 *
 * Rests on: `versions[].id`, `versions[].mode`, `versions[].source.buildLabel`.
 * 83 canvases of 135 have one version.
 */
function versionLabelOf(version: CanvasVersion): { label: string; up: boolean } {
  const idNumber = Number.parseInt(version.id.slice(1), 10)
  if (version.mode !== 'uat') return { label: version.id, up: idNumber > 1 }
  const build = version.source.mode === 'uat' ? version.source.buildLabel?.trim() : undefined
  const text = build || version.id.slice(1)
  const n = /^\d+$/.test(text) ? Number(text) : idNumber
  return { label: `build ${text}`, up: n > 1 }
}

// ── The state model ─────────────────────────────────────────────────────────

/**
 * WHY A CANVAS IS NOT LISTED, or null when it is. The first three rules of the
 * model, in this order, and the order matters:
 *
 *   R1 VISIBLE: at least one version whose `draft` is not true. A canvas of
 *      drafts alone has never shown the user anything. Rests on `versions[].draft`:
 *      5 of 135 canvases are draft only; they stay invisible.
 *   R2 PRIVATE: an unfinished canvas (no `completed`) whose owner (`sessionId`)
 *      is live and is not the asking session is withheld: in-flight work is
 *      private to the live session that holds it. The store cannot tell whether a
 *      session is open; liveness is the PTY registry's answer in the app and the
 *      check's named session in a test. An oracle that throws counts as live.
 *   R3 PROJECT: `cwd`, stamped at first render and never rewritten, compared with
 *      `sameProjectDir`. Another project's canvas is left out; the asking
 *      session's own canvas is never left out. Rests on `cwd`: 133 of 135 carry
 *      it; 4 projects (120, 10, 2 and 1 canvases) and 2 with none; 13 records
 *      are another project's.
 */
function notListedWhy(
  record: CanvasModelRecord,
  asking: ModelAsking,
  isSessionLive: (sessionId: string) => boolean,
): 'draft-only' | 'held-by-a-live-session' | 'other-project' | null {
  if (shownOf(record).length === 0) return 'draft-only'
  const mine = record.sessionId === asking.sessionId
  if (!mine && !record.completed && isLiveOrUnknown(record.sessionId, isSessionLive)) return 'held-by-a-live-session'
  if (!mine && asking.cwd && record.cwd && !sameProjectDir(record.cwd, asking.cwd)) return 'other-project'
  return null
}

/** The open question count a plan version carries (plan mode only; the count the
 *  render stored). */
function openQuestionsOf(version: CanvasVersion | undefined): number {
  return version?.mode === 'plan' ? version.openQuestions ?? 0 : 0
}

/** The canvas's ball, from its live runs: the user's (an open version), the
 *  agent's (a live round, or a rejection nothing has reworked), or nobody's. */
function ballOf(
  record: CanvasModelRecord,
  snapshot: ModelReviewSnapshot,
  undelivered: ReadonlySet<string> | undefined,
):
  | { kind: 'needs-you'; versionId: string; openQuestions: number }
  | { kind: 'with-agent'; versionId: string; openNotes: number; answeredNotes: number; delivered: boolean }
  | { kind: 'nothing-owed'; versionId: string; anchor: 'approved' | 'shown' | 'archived' } {
  const versions = record.versions
  const liveRuns = artifactRuns(versions).filter((run) => !run[0]?.archived)

  // The user's move: an open version in any live run (`openVersionIdsOf`, the
  // same definition the completion guard and the resume gate read). The newest
  // one names the row.
  const openIds = openVersionIdsOf(versions)
  if (openIds.length > 0) {
    const versionId = openIds[openIds.length - 1]
    const open = versions.find((v) => v.id === versionId)
    return { kind: 'needs-you', versionId, openQuestions: openQuestionsOf(open) }
  }

  // The agent's move, by ONE path: a live round (`artifactPhaseOf`), or a
  // rejection that nothing has reworked (`rejectedRunAnchorsOf`). Today the code
  // reaches it by two, and a canvas read as "settled" on a rejected verdict
  // owed the agent a next version all the same.
  let openNotes = 0
  let answeredNotes = 0
  let delivered = true
  let liveVersionId: string | undefined
  let sawLiveRound = false
  for (const run of liveRuns) {
    const phase = artifactPhaseOf(run, snapshot.reviews, snapshot.annotations)
    if (phase.kind !== 'with-agent') continue
    sawLiveRound = true
    openNotes += phase.openNotes
    answeredNotes += phase.addressedNotes
    if (undelivered?.has(phase.reviewId)) delivered = false
    const review = snapshot.reviews.find((r) => r.id === phase.reviewId)
    liveVersionId = review?.versionId ?? liveVersionId
  }
  const rejected = rejectedRunAnchorsOf(versions)
  if (sawLiveRound || rejected.length > 0) {
    const versionId = liveVersionId ?? rejected[rejected.length - 1] ?? newestShownOf(record)?.id ?? 'v1'
    return { kind: 'with-agent', versionId, openNotes, answeredNotes, delivered }
  }

  // Nobody owes anything. An archived run is the user's own tucking-away and is
  // never owed; a canvas with only archived runs reads Archived.
  const lastLive = liveRuns[liveRuns.length - 1]
  if (!lastLive) {
    return { kind: 'nothing-owed', versionId: newestShownOf(record)?.id ?? 'v1', anchor: 'archived' }
  }
  const anchor = [...lastLive].reverse().find((v) => !v.draft && !v.show && v.verdict?.state !== 'withdrawn')
  if (!anchor) {
    // A live run that is only show-and-tell so far: seen, and owing no review.
    return { kind: 'nothing-owed', versionId: lastLive[lastLive.length - 1].id, anchor: 'shown' }
  }
  return { kind: 'nothing-owed', versionId: anchor.id, anchor: 'approved' }
}

/**
 * THE ONE PLACE A ROW'S STATE IS DERIVED. 45 state values (the canvas, version,
 * round, note, phase, owed, decision and resume-answer states the stores hold)
 * fold into the six of `CanvasRowState`; see the plan's inventory. Nothing is
 * stored, so there is no migration.
 *
 *  - R9: unfinished and the asking session's: needs-you, with-agent or
 *    nothing-owed. Unfinished and held by a session that has ended: paused (not
 *    stored: an unfinished canvas whose session has ended), carrying what it was
 *    and whether this session may Resume it (R14, the store's own rules,
 *    imported: `isResumeCandidate` and `sameWorkspace`).
 *  - R6: finished (`completed` present): signed-off, on a rejection when its last
 *    verdict was one (8 of 121 completed canvases were).
 *  - R15: view only is "completed and not the asking session's".
 *
 * `undelivered` names the rounds whose decision has not reached the agent
 * (decision-notices); those read `delivered: false`.
 */
export function deriveRowState(
  record: CanvasModelRecord,
  reviews: ModelReviews,
  asking: ModelAsking,
  isSessionLive: (sessionId: string) => boolean,
  undelivered?: ReadonlySet<string>,
): CanvasRowState {
  const why = notListedWhy(record, asking, isSessionLive)
  if (why) return { kind: 'not-listed', why }
  const mine = record.sessionId === asking.sessionId

  if (record.completed) {
    const verdict = anchorOf(record)?.verdict?.state
    return {
      kind: 'signed-off',
      by: record.completed.by,
      ...(record.completed.closedFrom === 'paused' ? { closedFrom: 'paused' as const } : {}),
      onRejection: verdict === 'rejected',
      viewOnly: !mine,
    }
  }

  const snapshot = reviews && reviews !== 'unreadable' ? reviews : EMPTY_SNAPSHOT
  const ball = ballOf(record, snapshot, undelivered)
  if (mine) {
    switch (ball.kind) {
      case 'needs-you':
        return { kind: 'needs-you', versionId: ball.versionId, openQuestions: ball.openQuestions }
      case 'with-agent':
        return {
          kind: 'with-agent',
          versionId: ball.versionId,
          openNotes: ball.openNotes,
          answeredNotes: ball.answeredNotes,
          delivered: ball.delivered,
        }
      case 'nothing-owed':
        return { kind: 'nothing-owed', versionId: ball.versionId, anchor: ball.anchor }
      default:
        return assertNever(ball)
    }
  }

  // Held by a session that has ended (a live one was not listed above).
  const debt = (): CanvasReviewDebt =>
    reviews === 'unreadable' ? 'unreadable' : reviews ? reviewDebtOfSnapshot(reviews) : 'none'
  const resumable =
    isResumeCandidate(record, asking.sessionId, { isSessionLive, reviewDebt: debt }) &&
    sameWorkspace(
      { ...(asking.cwd ? { cwd: asking.cwd } : {}), ...(asking.configId ? { configId: asking.configId } : {}) },
      { ...(record.cwd ? { cwd: record.cwd } : {}), ...(record.configId ? { configId: record.configId } : {}) },
    )
  return {
    kind: 'paused',
    was: ball.kind,
    openQuestions: openQuestionsOf(newestShownOf(record)),
    canResume: resumable,
  }
}

/**
 * R16 STATE WORDS, quiet by default: the one place a state becomes a word.
 *
 *  - needs-you: "Needs you" (amber; its Open is the primary button).
 *  - with-agent: "With agent".
 *  - nothing-owed: what it is, quietly: Approved, Shown or Archived.
 *  - paused: nothing (the fold says Paused), unless the head's newest shown
 *    version is a plan with open questions: "N open".
 *  - signed-off: nothing, unless it was closed on a rejection: Rejected
 *    (Failed for a test pack).
 *  - not-listed: nothing; it is never drawn.
 *
 * Rests on: 5 Signed off rows say Rejected in the owner's project (7 canvases
 * were completed on a rejection, 2 inside joined rows); the paused plan carries
 * 6 open questions.
 */
export function rowWordOf(state: CanvasRowState, kind: LibraryRowKind = 'mockup'): CanvasRowWord | null {
  switch (state.kind) {
    case 'needs-you':
      return { word: 'Needs you', tone: 'attention' }
    case 'with-agent':
      return { word: 'With agent', tone: 'agent' }
    case 'nothing-owed':
      switch (state.anchor) {
        case 'approved':
          return { word: 'Approved', tone: 'quiet' }
        case 'shown':
          return { word: 'Shown', tone: 'quiet' }
        case 'archived':
          return { word: 'Archived', tone: 'quiet' }
        default:
          return assertNever(state.anchor)
      }
    case 'paused':
      return state.openQuestions > 0 ? { word: `${state.openQuestions} open`, tone: 'attention' } : null
    case 'signed-off':
      return state.onRejection ? { word: kind === 'pack' ? 'Failed' : 'Rejected', tone: 'bad' } : null
    case 'not-listed':
      return null
    default:
      return assertNever(state)
  }
}

/** The three words a part of a joined row wears, from what the canvas came to. */
export function partWordOf(outcome: CanvasPartOutcome): string {
  switch (outcome) {
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    case 'open':
      return 'Open'
    default:
      return assertNever(outcome)
  }
}

function outcomeOf(record: CanvasModelRecord): CanvasPartOutcome {
  const state = anchorOf(record)?.verdict?.state
  if (state === 'approved') return 'approved'
  if (state === 'rejected') return 'rejected'
  return 'open'
}

// ── The model ───────────────────────────────────────────────────────────────

interface Entry {
  record: CanvasModelRecord
  state: CanvasRowState
  /** The rounds and notes, when they were read. */
  snapshot: ModelReviewSnapshot | undefined
  lastMs: number
  lastIso: string
  kind: LibraryRowKind
  versionLabel: string
  versionUp: boolean
  title: string | undefined
  rawTitle: string | undefined
  subjectKey: string
  owned: boolean
  canResume: boolean
  /** Opens read-only: completed and not ours, or unfinished, not ours and
   *  resumable by this session (it could take it over, so reading grants less). */
  viewOnly: boolean
}

function newestEntryFirst(a: Entry, b: Entry): number {
  if (a.lastMs !== b.lastMs) return b.lastMs - a.lastMs
  return a.record.canvasId < b.record.canvasId ? -1 : a.record.canvasId > b.record.canvasId ? 1 : 0
}

/** The last path segment of a project directory: the name the page shows. */
function projectNameOf(cwd: string): string {
  const segments = cwd.replace(FORMAT_CONTROLS_RE, '').split(/[\\/]+/).filter((s) => s.length > 0)
  return segments[segments.length - 1] ?? cwd
}

export function deriveLibraryModel(args: DeriveLibraryModelArgs): CanvasLibraryModel {
  const { asking, isSessionLive, now, timeZone } = args
  const needle = (args.query ?? '').slice(0, MAX_QUERY_CHARS).trim().toLowerCase()

  // Reads are cached per canvas and counted: a Library open is not a hundred
  // file reads (R20).
  const reads = new Map<string, ModelReviews>()
  const readReviews = (canvasId: string): ModelReviews => {
    if (reads.has(canvasId)) return reads.get(canvasId)
    let got: ModelReviews
    try {
      got = args.reviewOf(canvasId)
    } catch {
      got = 'unreadable'
    }
    reads.set(canvasId, got)
    return got
  }
  const snapshotOf = (reviews: ModelReviews): ModelReviewSnapshot | undefined =>
    reviews && reviews !== 'unreadable' ? reviews : undefined

  const facts = {
    records: args.records.length,
    visible: 0,
    draftOnly: 0,
    excludedOtherProject: 0,
    heldByLiveSession: 0,
    canResume: 0,
    viewOnly: 0,
    joinedSubjects: 0,
    joinedCanvases: 0,
  }

  const project: Entry[] = []
  const noProject: Entry[] = []

  for (const record of args.records) {
    const why = notListedWhy(record, asking, isSessionLive)
    if (why) {
      if (why === 'draft-only') facts.draftOnly++
      else if (why === 'other-project') facts.excludedOtherProject++
      else facts.heldByLiveSession++
      continue
    }
    // Reviews are read for an unfinished canvas (its debt and its state), and
    // for nothing else unless a query asks (R20).
    const reviews = record.completed ? undefined : readReviews(record.canvasId)
    const undelivered = args.undeliveredReviewsOf?.(record.canvasId)
    const state = deriveRowState(record, reviews, asking, isSessionLive, undelivered)
    const snapshot = snapshotOf(reviews)
    const last = lastActivityOf(record, snapshot)
    const newest = newestShownOf(record)
    const kind = libraryRowKindOf(newest?.mode ?? 'design')
    const label = newest ? versionLabelOf(newest) : { label: 'v1', up: false }
    const rawTitle = record.title
    const cleaned = rawTitle ? cleanTitle(rawTitle) : ''
    const packName = newest?.mode === 'uat' ? newest.packName : undefined
    const title = cleaned || (packName ? cleanTitle(packName) : '') || undefined
    const key = rawTitle ? subjectKeyOf(rawTitle.replace(FORMAT_CONTROLS_RE, '')) : ''
    const owned = record.sessionId === asking.sessionId
    const canResume = state.kind === 'paused' && state.canResume
    const viewOnly = state.kind === 'signed-off' ? state.viewOnly : canResume
    const entry: Entry = {
      record,
      state,
      snapshot,
      lastMs: last.ms,
      lastIso: last.iso,
      kind,
      versionLabel: label.label,
      versionUp: label.up,
      title,
      rawTitle,
      // A title that reduces to nothing is not a comparable subject: it is its
      // own, never joined to another untitled canvas.
      subjectKey: key || `untitled:${record.canvasId}`,
      owned,
      canResume,
      viewOnly,
    }
    // R3: a canvas with no project is listed in every project's Library and
    // counted in none. The asking session's own canvas belongs to its project.
    if (!record.cwd && !owned) noProject.push(entry)
    else project.push(entry)
  }

  // ── R4 config names ──────────────────────────────────────────────────────
  const configNameFor = (record: CanvasModelRecord): string | undefined => {
    if (!record.configId) return undefined
    return args.configNameOf?.(record.configId) ?? record.createdBy?.sessionLabel
  }
  const askingConfigName = (() => {
    if (!asking.configId) return undefined
    const named = args.configNameOf?.(asking.configId)
    if (named) return named
    const mineOrSame = project
      .filter((e) => e.record.configId === asking.configId)
      .sort(newestEntryFirst)
      .map((e) => e.record.createdBy?.sessionLabel)
      .find((l): l is string => !!l)
    return mineOrSame
  })()

  // ── Search (R20): a canvas matches by title, config name or note text ─────
  const reviewBudget = { left: MAX_REVIEW_READS }
  const matches = (e: Entry): boolean => {
    if (!needle) return true
    if (e.title?.toLowerCase().includes(needle)) return true
    if (e.rawTitle?.toLowerCase().includes(needle)) return true
    if (configNameFor(e.record)?.toLowerCase().includes(needle)) return true
    // An unfinished canvas's notes were read for its state. A finished canvas's
    // are read for a search only: the asking session's own always, the rest
    // within the shared budget.
    if (!reads.has(e.record.canvasId) && !e.owned) {
      if (reviewBudget.left <= 0) return false
      reviewBudget.left--
    }
    const snapshot = snapshotOf(readReviews(e.record.canvasId))
    return !!snapshot && snapshot.annotations.some((a) => a.note.toLowerCase().includes(needle))
  }

  // ── R8 subjects: canvases of one project that share a subject key ─────────
  const subjectsOf = (entries: Entry[]): Entry[][] => {
    const bySubject = new Map<string, Entry[]>()
    for (const e of entries) {
      const list = bySubject.get(e.subjectKey)
      if (list) list.push(e)
      else bySubject.set(e.subjectKey, [e])
    }
    // The head is the canvas with the newest last activity, ties by canvas id.
    return [...bySubject.values()].map((members) => members.sort(newestEntryFirst))
  }

  const partOf = (e: Entry): CanvasModelPart => {
    const outcome = outcomeOf(e.record)
    return {
      canvasId: e.record.canvasId,
      state: e.state,
      outcome,
      word: partWordOf(outcome),
      kind: e.kind,
      versionLabel: e.versionLabel,
      versionUp: e.versionUp,
      lastActivity: e.lastIso,
      date: dateLabelOf(e.lastMs, timeZone),
      canResume: e.canResume,
      viewOnly: e.viewOnly,
      owned: e.owned,
      expectedOwnerSessionId: e.record.sessionId,
    }
  }

  const rowOf = (members: Entry[], group: string | null): CanvasModelRow => {
    const head = members[0]
    // R4: a row names its config only when it differs from the asking session's.
    const differs = !!head.record.configId && head.record.configId !== asking.configId
    const configName = differs ? configNameFor(head.record) : undefined
    return {
      subjectKey: head.subjectKey,
      canvasId: head.record.canvasId,
      title: head.title ?? 'Untitled',
      kind: head.kind,
      versionLabel: head.versionLabel,
      versionUp: head.versionUp,
      state: head.state,
      word: rowWordOf(head.state, head.kind),
      age: ageLabelOf(head.lastMs, now, timeZone),
      lastActivity: head.lastIso,
      group,
      owned: head.owned,
      canResume: head.canResume,
      viewOnly: head.viewOnly,
      expectedOwnerSessionId: head.record.sessionId,
      ...(configName ? { configName } : {}),
      threadCount: members.length,
      parts: members.length > 1 ? members.map(partOf) : [],
    }
  }

  // Everything below is over the canvases that match the query (all of them when
  // there is none).
  const projectSubjects = subjectsOf(project).filter((members) => members.some(matches))
  const noProjectSubjects = subjectsOf(noProject).filter((members) => members.some(matches))

  // ── R9 In progress, R11 Signed off ───────────────────────────────────────
  const inProgressSubjects: Entry[][] = []
  const signedOffSubjects: Entry[][] = []
  for (const members of projectSubjects) {
    if (members[0].state.kind === 'signed-off') signedOffSubjects.push(members)
    else inProgressSubjects.push(members)
  }

  // The row that needs you first, then the other rows the session holds, then
  // the Paused rows; newest first inside each.
  const rankOf = (e: Entry): number => (e.state.kind === 'paused' ? 2 : e.state.kind === 'needs-you' ? 0 : 1)
  inProgressSubjects.sort((a, b) => rankOf(a[0]) - rankOf(b[0]) || newestEntryFirst(a[0], b[0]))
  const inProgressItems = inProgressSubjects.map((members) => rowOf(members, null))

  // R13: the newest approved plan keeps one quiet line of its own, taken out of
  // its date group and still counted in Signed off.
  let planSubject: Entry[] | undefined
  for (const members of signedOffSubjects) {
    const head = members[0]
    if (head.kind !== 'plan') continue
    if (head.state.kind !== 'signed-off' || head.state.onRejection) continue
    if (anchorOf(head.record)?.verdict?.state !== 'approved') continue
    if (!planSubject || newestEntryFirst(head, planSubject[0]) < 0) planSubject = members
  }

  const groupMap = new Map<number, { group: DateGroup; subjects: Entry[][] }>()
  for (const members of signedOffSubjects) {
    if (members === planSubject) continue
    const group = dateGroupOf(members[0].lastMs, now, timeZone)
    const slot = groupMap.get(group.rank)
    if (slot) slot.subjects.push(members)
    else groupMap.set(group.rank, { group, subjects: [members] })
  }
  let budget = MAX_SIGNED_OFF_ROWS
  let notShown = 0
  const groups: CanvasModelGroup[] = [...groupMap.values()]
    .sort((a, b) => b.group.rank - a.group.rank)
    .map(({ group, subjects }) => {
      subjects.sort((a, b) => newestEntryFirst(a[0], b[0]))
      const kept = subjects.slice(0, Math.max(0, budget))
      budget -= kept.length
      notShown += subjects.length - kept.length
      return {
        label: group.label,
        open: group.open,
        canvases: subjects.reduce((n, m) => n + m.length, 0),
        rows: subjects.length,
        items: kept.map((members) => rowOf(members, group.label)),
      }
    })

  const kinds = { mockups: 0, plans: 0, packs: 0 }
  const thisSession = { canvases: 0, rows: 0 }
  let signedOffCanvases = 0
  for (const members of signedOffSubjects) {
    signedOffCanvases += members.length
    let ownedHere = 0
    for (const m of members) {
      if (m.kind === 'plan') kinds.plans++
      else if (m.kind === 'pack') kinds.packs++
      else kinds.mockups++
      if (m.owned) ownedHere++
    }
    thisSession.canvases += ownedHere
    if (ownedHere > 0) thisSession.rows++
    if (members.length > 1) {
      facts.joinedSubjects++
      facts.joinedCanvases += members.length
    }
  }

  // Facts over the project's listed canvases (not the query's).
  facts.visible = project.length
  for (const e of project) {
    if (e.canResume) facts.canResume++
    if (e.state.kind === 'signed-off' && e.state.viewOnly) facts.viewOnly++
  }

  const configIds = new Set<string>()
  for (const e of project) if (e.record.configId) configIds.add(e.record.configId)

  const approvedPlan = planSubject ? rowOf(planSubject, null) : null
  const noProjectItems = noProjectSubjects
    .sort((a, b) => newestEntryFirst(a[0], b[0]))
    .map((members) => rowOf(members, null))

  return {
    scope: {
      ...(asking.cwd ? { projectName: projectNameOf(asking.cwd), projectPath: asking.cwd.replace(FORMAT_CONTROLS_RE, '') } : {}),
      ...(askingConfigName ? { configName: askingConfigName } : {}),
    },
    inProgress: {
      items: inProgressItems,
      owned: inProgressItems.filter((r) => r.owned).length,
      paused: inProgressItems.filter((r) => r.state.kind === 'paused').length,
    },
    approvedPlan,
    signedOff: {
      canvases: signedOffCanvases,
      rows: signedOffSubjects.length,
      kinds,
      thisSession,
      groups,
      notShown,
    },
    noProject: {
      canvases: noProjectSubjects.reduce((n, m) => n + m.length, 0),
      rows: noProjectSubjects.length,
      items: noProjectItems,
    },
    configsInProject: configIds.size,
    facts,
  }
}
