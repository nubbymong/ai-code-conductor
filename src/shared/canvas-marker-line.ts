/**
 * What an Agent Canvas marker line may be: the one chat line that tells the
 * agent a verdict or a review was filed. Main's canvas:agentMarker schema
 * (src/main/ipc/canvas-handlers.ts) bounds it and replaces every control
 * character with a space; the renderer checks a line again before it types one
 * into a Claude Code session (src/renderer/lib/claudePrompt.ts). Both read the
 * bound and the control range from here, so they cannot drift apart.
 */

/** The longest marker line the canvas channel takes. */
export const CANVAS_MARKER_MAX_LINE = 400

/** One control character: C0, DEL or C1. */
// eslint-disable-next-line no-control-regex -- matching the control range IS the point
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F-\u009F]/

/** A run of control characters, for String.replace (global). */
export const MARKER_CONTROL_CHARS_RE = new RegExp(`${CONTROL_CHAR_RE.source}+`, 'g')

/** The renderer's answer's reason for a request to type a marker into a
 *  Claude Code session that is not well formed (a line this module does not
 *  let through, a bad id or mode). No later read changes it, so main drops
 *  that marker rather than ask again. */
export const CLAUDE_MARKER_REFUSED = 'refused'

/** A marker line as the canvas channel lets one through: text, not blank,
 *  within the bound, with no control character. */
export function canvasMarkerLineOk(line: unknown): line is string {
  return typeof line === 'string'
    && line.length > 0
    && line.length <= CANVAS_MARKER_MAX_LINE
    && line.trim() !== ''
    && !CONTROL_CHAR_RE.test(line)
}

/*
 * 2.1.3-beta.31 (planning #536, RC3 and the fetching lead; plan section 3.4):
 * a marker line names its canvas and its review (or its version), so the
 * agent asks the canvas-id tools for THAT decision. Review ids repeat across
 * canvases (every canvas numbers its own R1, R2), and after a completion
 * `canvas_review R1` alone fell back to the session's newest completed canvas.
 * The lines stay short (a line and its Enter fit in one read Claude Code
 * takes the Enter of as a key, for a 24-character id and counts up to 9999).
 */

/** The decision a marker line tells, as the app's decision record keys it
 *  (canvas/decision-inbox.ts DecisionRef). */
export interface CanvasMarkerRef {
  reviewId?: string
  versionId?: string
  verdict?: 'approved'
}

/** A submitted review's line: `Review R3 · 5 notes · canvas <id>`. */
export function reviewMarkerLineFor(reviewId: string, noteCount: number, canvasId: string): string {
  return `Review ${reviewId} · ${noteCount} ${noteCount === 1 ? 'note' : 'notes'} · canvas ${canvasId}`
}

/** A clean approval's line: `Approved v3 · canvas <id>`. */
export function approvalMarkerLineFor(versionId: string, canvasId: string): string {
  return `Approved ${versionId} · canvas ${canvasId}`
}

const REVIEW_LINE_RE = /^Review (R[0-9]{1,9}) · [0-9]{1,6} notes? · canvas ([a-z0-9][a-z0-9-]{0,63})$/
const APPROVAL_LINE_RE = /^Approved (v[0-9]{1,9}) · canvas ([a-z0-9][a-z0-9-]{0,63})$/

/** What a line of the two shapes above names, or null for any other line. */
export function markerRefOf(line: string): (CanvasMarkerRef & { canvasId: string }) | null {
  const review = REVIEW_LINE_RE.exec(line)
  if (review) return { reviewId: review[1], canvasId: review[2] }
  const approval = APPROVAL_LINE_RE.exec(line)
  if (approval) return { versionId: approval[1], verdict: 'approved', canvasId: approval[2] }
  return null
}

/** Claude Code (2.1.332, measured) takes a control character as a key only in
 *  a read shorter than 64 characters: through a holder, which hands each
 *  write to the CLI whole, a longer line and its Enter in one write are typed
 *  and not sent (that tab's Enter goes apart: providers/claude/run-screen.ts).
 *  Counted in UTF-8 bytes, the stricter count. The lines above are built to
 *  fit (a test pins it). */
export const MARKER_ONE_READ_MAX = 63

/** Whether a line and its Enter fit in one read Claude Code takes the Enter
 *  of as a key. */
export function markerLineFitsOneRead(line: string): boolean {
  return new TextEncoder().encode(`${line}\r`).length <= MARKER_ONE_READ_MAX
}
