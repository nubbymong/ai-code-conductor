// The canvas RULES that are pure: no fs, no electron, no clock.
//
// Moved out of canvas-store.ts and canvas-session-link.ts, with no change of
// behaviour, so that the Library model (library-model.ts) and the stores read
// ONE definition of each: which project a directory belongs to, which
// workspace may act on a canvas, what "settled" means and what makes a canvas
// resumable. A second copy of any of these is how a list comes to offer what an
// action refuses (the existing suites for the store, the session link, resume
// and the read-only boundary pin every rule here through the stores).
//
// WHAT STAYS WHERE IT WAS: the store keeps the records and every mutation; the
// session link keeps the spawn record and the liveness oracle. Both import
// these back, and the store re-exports the three it always exported
// (isSettled, sameProjectDir, sameProjectDirExactCase) and the two types, so
// no import elsewhere changed.

import * as path from 'path'
import {
  artifactRuns,
  openVersionIdsOf,
  rejectedRunAnchorsOf,
  type Annotation,
  type CanvasVersion,
  type Review,
} from '../../shared/canvas'

/** Same-path test for the anti-link check: the filesystem's own notion of
 *  equality — case-insensitive on Windows and macOS, exact elsewhere. */
export function sameFsPath(a: string, b: string): boolean {
  const norm = (p: string) => {
    const r = p.replace(/[\\/]+$/, '')
    return process.platform === 'win32' || process.platform === 'darwin' ? r.toLowerCase() : r
  }
  return norm(a) === norm(b)
}

/**
 * THE LEASE, as this store sees it (M4).
 *
 * The lease is LIVENESS, not a stored field: a canvas belongs to the session
 * that rendered it for exactly as long as that session is live, and when it is
 * not, the canvas is OWNERLESS IN FLIGHT — resumable, dismissable, but never
 * auto-attached to anybody.
 *
 * This store is deliberately lifecycle-blind (it cannot see PTYs or tiles), so
 * the answer is injected. It fails SAFE in the direction that matters: an
 * oracle that throws counts as LIVE, and live means untouchable.
 *
 * The account is deliberately NOT part of this. A canvas belongs to the PROJECT
 * it was made for, not to whichever Claude account happened to be signed in when
 * it was drawn — switching accounts in a tile is an ordinary thing to do, and
 * making it an adoption key left users unable to open their own mockups. The
 * project is the axis, and it organises rather than forecloses. See ADR-017.
 */
export interface CanvasLivenessQuery {
  /**
   * True when the given session is LIVE right now.
   *
   * THE ANSWER MUST COME FROM AN UNFORGEABLE SIGNAL — main's own PTY registry,
   * never anything a caller supplies. This predicate gates who may resume,
   * dismiss and even SEE another session's canvas, and an earlier cut ORed in
   * the renderer's open-tile hint: a per-call array the CALLING session
   * composes. A same-project peer needed no forgery to defeat that, only to
   * leave the owner out of its own request. See
   * canvas-session-link.isSessionLive for the split that replaced it.
   *
   * A closed app's saved tiles are NOT live either: they cannot review
   * anything, and treating them as owners is what left work stranded with no
   * route back.
   */
  isSessionLive: (sessionId: string) => boolean
  /**
   * rc.15 review R10: the canvas's review debt -- exactly what Mark complete
   * refuses over -- so the resume gate reads the SAME debt (isSettled). Absent
   * (a test affordance) means no review store is consulted.
   */
  reviewDebt?: (canvasId: string) => CanvasReviewDebt
}

/** What the review store owes on a canvas, for `isSettled`: the four counts the
 *  completion guard reads, 'unreadable' for a store that exists but cannot be
 *  read (debt: refusing to call settled what cannot be checked), 'none' for a
 *  canvas that never had a review store. */
export type CanvasReviewDebt =
  | { draftNotes: number; openNotes: number; addressedNotes: number; liveRounds: number }
  | 'unreadable'
  | 'none'

/** "Is this session live, and is an oracle that throws allowed to say no?" —
 *  no. Every privacy and ownership decision in this store fails CLOSED: an
 *  oracle that cannot answer is treated as "live", which withholds a row and
 *  refuses a transfer rather than leaking or taking. */
export function isLiveOrUnknown(sessionId: string, isSessionLive: (sid: string) => boolean): boolean {
  try {
    return isSessionLive(sessionId)
  } catch {
    return true
  }
}

/**
 * SETTLED is DONE, not resumable (owner, 2026-09-06: "if something was signed
 * off then it should be done") -- rc.15 review R10:
 * ONE predicate for the resume list, the resume action and the completion
 * guard's version/debt terms, so the three can never disagree over a record.
 * A canvas is settled when:
 *   1. Nothing is still owed on its versions: no live run has an open version
 *      (`openVersionIdsOf`) and no live run's latest decision is a rejection
 *      with no later version (`rejectedRunAnchorsOf`). A plan the user
 *      rejected does not become finished because a design beside it was
 *      approved -- which is what the newest-run-only reading got wrong.
 *   2. Something WAS decided: at least one live run's anchor -- its newest
 *      version skipping show-and-tell and 'withdrawn', the rule `openVersionOf`
 *      uses -- carries 'approved' or 'dismissed'. A canvas of drafts, or of
 *      show-and-tell only, has nothing decided (the list has no shown version
 *      to make a card of, but the action does not refuse it).
 *   3. The review store owes nothing: no draft, open or answered notes and no
 *      live round -- the debt Mark complete refuses over (canvas-completion);
 *      a review store that exists but cannot be read is debt (resumable), an
 *      absent one is none. Read through the query's oracle, which the
 *      session link builds from the review store this module may not import.
 * An archived run OWES nothing -- the user tucked it away (a second reviewer,
 * condition 3) -- but an approved run that was archived is still a decision.
 * Drafts never count (#366).
 *
 * Two readings of "done" coexist on purpose. The Library's Signed-off chip
 * (canvas-library-rows) means the canvas was MARKED COMPLETE (#476); this gate
 * means the canvas is settled. Both callers check `completed` first; this
 * covers the far more common "reviewed and approved but never formally Marked
 * complete" case, which was surfacing every signed-off canvas as resumable.
 */
export function isSettled(
  record: { canvasId: string; versions: readonly CanvasVersion[] },
  reviewDebt?: CanvasLivenessQuery['reviewDebt'],
): boolean {
  const { versions } = record
  if (openVersionIdsOf(versions).length > 0) return false // still owed somewhere live
  if (rejectedRunAnchorsOf(versions).length > 0) return false // a rework still with the agent
  let decided = false
  for (const run of artifactRuns(versions)) {
    const anchor = [...run].reverse().find((v) => !v.show && v.verdict?.state !== 'withdrawn')
    if (!anchor) {
      // A LIVE run that is only show-and-tell so far is a fresh artefact nobody
      // has decided on: undecided, whatever an earlier run's approval says
      // (canvas-session-link tests). Archived, it owes and decides nothing.
      if (!run[0]?.archived) return false
      continue
    }
    const state = anchor.verdict?.state
    // An approved run stays decided when the user archives it -- archiving
    // tucks it away, it does not un-decide it (canvas-session-link tests).
    if (state === 'approved' || state === 'dismissed') { decided = true; continue }
    // A rejection still here was judged reworked above (rejectedRunAnchorsOf);
    // the rework's decision is the one that counts.
    if (state === 'rejected') continue
    if (run[0]?.archived) continue // an archived run owes nothing (a second reviewer, condition 3)
    return false // 'superseded' at the anchor, or anything else: not decided
  }
  if (!decided) return false // drafts only, or nothing: nothing has been decided
  if (reviewDebt) {
    let debt: CanvasReviewDebt
    try {
      debt = reviewDebt(record.canvasId)
    } catch {
      return false // cannot read the debt -> treat as owed
    }
    if (debt === 'unreadable') return false
    if (debt !== 'none' && debt.draftNotes + debt.openNotes + debt.addressedNotes + debt.liveRounds > 0) return false
  }
  return true
}

/**
 * Is this canvas OWNERLESS IN FLIGHT for the asking session — i.e. resumable?
 *
 * Three floors, and each closes a different hole:
 *
 *   - it is not already the caller's (resuming your own is `openOwnCanvas`,
 *     which transfers nothing);
 *   - it has versions (there is nothing to inherit from an empty canvas);
 *   - it is NOT completed. A signed-off canvas is terminal history (#476): it
 *     must not be offered as orphaned work, and — the sharper hole — must not
 *     be adoptable at all, which would hand over its private review notes AND
 *     let the adopter Reopen a sign-off it never made. Completion detached it
 *     from its owner's sessionIndex, so without this it looks exactly like an
 *     orphan;
 *   - its owner is NOT LIVE. In flight is PRIVATE to the live session that
 *     rendered it.
 *
 * Fails safe: an oracle that throws counts as live, and live means untouchable.
 */
export function isResumeCandidate(
  record: { canvasId: string; sessionId: string; versions: readonly CanvasVersion[]; completed?: unknown },
  sessionId: string,
  query: CanvasLivenessQuery,
): boolean {
  if (record.sessionId === sessionId) return false
  if (record.versions.length === 0) return false // nothing to inherit
  if (record.completed) return false
  if (isSettled(record, query.reviewDebt)) return false // a settled subject is done, not resumable
  try {
    if (query.isSessionLive(record.sessionId)) return false
  } catch {
    return false // cannot tell → treat as live → untouchable
  }
  return true
}

/**
 * Characters that reorder or hide the text around them: the bidi overrides and
 * isolates, the zero-width joiners/spaces, the line/paragraph separators and
 * every C0/C1 control.
 *
 * Stripped from the `cwd` before it leaves this process. It is a path the user
 * is shown so they can tell one canvas from another, and a `U+202E` in it flips
 * the rest of the line — `C:\work\<RLO>gnp.evil\` reads as a different
 * directory than it is. The strip happens HERE rather than in the component so
 * the value never exists in a renderable form anywhere.
 *
 * SPELLED AS UNICODE PROPERTIES, not as hand-written ranges (adversarial review,
 * 2026-08-16). The ranges had gaps that were invisible to read and measurable to
 * test: U+061C ARABIC LETTER MARK (a Bidi_Control), U+00AD SOFT HYPHEN, the C1
 * controls U+0080-U+009F, and U+2028/U+2029 all walked straight through into the
 * Library row's text and its `title` tooltip. `\p{Cf}` is the set the gaps kept
 * falling out of — it also covers the tag characters U+E0020-U+E007F, which no
 * enumeration written by hand was ever going to include. Display-only: nothing
 * downstream matches on this value (every action is addressed by canvas id).
 */
export const FORMAT_CONTROLS_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/**
 * Do two recorded working directories name the same project?
 *
 * The library's project scope compares a canvas record's stamped `cwd` against
 * the cwd of the session ASKING, and those two strings come from different
 * places at different times: the record is stamped once at first render and
 * never drifts, while the asking side is whatever the latest spawn recorded.
 * On the app-relaunch path that is a different SOURCE entirely -- `pty-handlers`
 * records `options?.resume?.cwd ?? options?.cwd`, and `resume.cwd` is the first
 * cwd string in the conversation JSONL, trimmed verbatim. So one tile's key can
 * alternate between two independent spellings across its life.
 *
 * A raw `!==` therefore fails on differences that are not differences: a
 * trailing separator, a case difference on a case-insensitive filesystem,
 * forward vs back slashes on Windows. Normalise the way the filesystem itself
 * would, matching `sameFsPath`. Deliberately LEXICAL: realpath would be
 * stronger but throws on a directory that no longer exists, which is exactly
 * the case where someone most needs to find their old canvases.
 */
export function sameProjectDir(a: string, b: string): boolean {
  return sameFsPath(cleanProjectDir(a), cleanProjectDir(b))
}

/** The shared normalisation both project comparisons use: format controls out,
 *  separators and `.` segments resolved. `path.resolve` only makes sense on an
 *  absolute path -- a relative one would resolve against the MAIN process's
 *  cwd, which has nothing to do with either session -- so it is applied only
 *  there. */
function cleanProjectDir(p: string): string {
  const stripped = p.replace(FORMAT_CONTROLS_RE, '')
  return path.isAbsolute(stripped) ? path.resolve(stripped) : stripped
}

/**
 * The same question, asked CASE-SENSITIVELY — for the destructive
 * cross-session paths only.
 *
 * `sameProjectDir` folds case whenever `process.platform` is win32 or darwin,
 * i.e. for the whole machine. Both platforms can carry case-SENSITIVE volumes
 * (an NTFS directory with the per-directory flag, an APFS case-sensitive
 * volume), on which `…\Foo` and `…\foo` are two genuinely different projects
 * that it calls equal. For a LISTING that is the right trade — the cost of a
 * false match is a row you did not need to see, and the cost of a false miss is
 * being unable to find your own work. For a DISMISS or a RESUME of somebody
 * else's canvas it is not: choosing which directory to sit in is not an attack
 * that needs any privilege.
 *
 * Still normalised the way the filesystem would for everything EXCEPT case:
  * one tile's recorded cwd legitimately alternates spelling across its life (a
 * trailing separator; a relaunch reading it out of the transcript rather than
 * the config), so raw string equality would refuse honest peers. Only case is
 * treated as a real difference.
 */
export function sameProjectDirExactCase(a: string, b: string): boolean {
  const norm = (p: string) => cleanProjectDir(p).replace(/[\\/]+$/, '')
  return norm(a) === norm(b)
}

/**
 * SAME PROJECT AND SAME CONFIG — the second factor on every destructive
 * cross-session action (dismiss, whole-canvas delete, resume).
 *
 * WHY A SECOND FACTOR. `sameProjectDir` decides case-sensitivity from
 * `process.platform`, so on Windows and macOS it folds case for the whole
 * machine. Both platforms can carry case-SENSITIVE volumes — an NTFS directory
 * with the per-directory flag set, an APFS case-sensitive volume — on which
 * `…\Foo` and `…\foo` are two genuinely different projects that this compares
 * equal. A peer sitting in `foo` could then dismiss or resume a victim's canvas
 * rooted at `Foo`, and choosing where to sit is not an attack that needs any
 * privilege.
 *
 * WHERE THE CALLER'S configId COMES FROM, since that decides whether it is worth
 * anything: main's own spawn record (`noteSessionSpawnForCanvas`, called only
 * from `pty:spawn`), captured once when the user launched the tile. It is not a
 * per-call IPC argument, so nothing reachable from a canvas channel — and in
 * particular nothing an agent can drive — chooses it. Same standing as `cwd`.
 *
 * TWO SHAPES, because the second factor is only available on the newer rows:
 *
 *   - BOTH configIds known: they must be equal, and the project may then be
 *     compared the way the filesystem would.
 *   - EITHER missing — every pre-M4 canvas, and every session not launched from
 *     a named saved config, i.e. the common and legacy case — the project must
 *     match EXACTLY, case included. Round 1 fell back to the case-folded
 *     compare here, which left the whole case-fold hole open for precisely the
 *     rows most likely to hit it.
 *
 * THE RESIDUALS, STATED:
 *   - with both configIds known, a case-only-different pair of real projects
 *     whose sessions ALSO run the same config still matches. Both factors have
 *     to collide, which a peer cannot arrange by choosing a directory name;
 *   - the exact-case fallback is STRICTER than a case-insensitive filesystem,
 *     so an honest peer whose recorded cwd differs from the record's only by
 *     case is refused a dismiss/resume. The cost is one refusal on a
 *     destructive action — their own work is still theirs, and the canvas stays
 *     until its owner returns or they delete it from their own Library — which
 *     is the right side to fail on.
 *
 * Fails closed: a caller we have no project for, or a record that records none,
 * matches nothing.
 */
export function sameWorkspace(
  mine: { cwd?: string; configId?: string },
  theirs: { cwd?: string; configId?: string },
): boolean {
  if (!mine.cwd || !theirs.cwd) return false
  if (mine.configId && theirs.configId) {
    return mine.configId === theirs.configId && sameProjectDir(mine.cwd, theirs.cwd)
  }
  return sameProjectDirExactCase(mine.cwd, theirs.cwd)
}

/**
 * The review debt of ONE canvas, from its rounds and notes.
 *
 * The four counts `isSettled` and the completion guard read (draft notes, open
 * notes and answered notes of live rounds, and live rounds), derived from a
 * snapshot of the rounds and notes. It is the ONE definition: the Library model
 * reads it over the snapshot it is given, and canvas-review-store's
 * `getReviewCountsForCanvas` takes these four fields from it over the stored
 * record, so the two cannot count a debt differently. A test keeps them equal on
 * live data of every note state (canvas-state-transitions.test.ts, "the review
 * debt of a snapshot").
 */
export function reviewDebtOfSnapshot(snapshot: {
  reviews: readonly Review[]
  annotations: readonly Annotation[]
}): Exclude<CanvasReviewDebt, 'unreadable' | 'none'> {
  const draftIds = new Set(snapshot.reviews.filter((r) => r.status === 'draft').flatMap((r) => r.annotationIds))
  const submitted = new Set<string>()
  let liveRounds = 0
  for (const r of snapshot.reviews) {
    if (r.status !== 'submitted') continue
    submitted.add(r.id)
    liveRounds++
  }
  let openNotes = 0
  let addressedNotes = 0
  for (const a of snapshot.annotations) {
    if (draftIds.has(a.id)) continue
    if (!submitted.has(a.reviewId)) continue
    if (a.state === 'open') openNotes++
    else if (a.state === 'addressed') addressedNotes++
  }
  return { draftNotes: draftIds.size, openNotes, addressedNotes, liveRounds }
}

