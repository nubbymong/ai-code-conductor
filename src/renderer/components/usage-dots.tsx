// The usage dots, shared (2.1.3-beta.31, nubbymong/aicc_planning#534, lane
// L14). Moved out of MultiAccountStatusline.tsx, where the bottom bar's
// minimal mode drew them as private parts, so the Accounts page draws the very
// same dots: one module, the same pixels in both places. The bottom bar
// imports them from here and passes the same words it always did.
//
// Three dots:
//  - UsageDot: a traffic-light state, told by shape as well as hue;
//  - PendingDot: nothing reported yet, and a reading is on its way;
//  - NoReadingDot: a window with no reading since its reset.
// One band rule for a share used (ragFor), everywhere a share is judged:
// the bottom bar's dots, the Accounts page's pies (its cards and its bar's
// Usage rows), and the Switch Account pill (2.1.3-beta.33, the approved "Switch
// Account" v3 and "Accounts page" v2 mockups, which both draw it).
import React from 'react'

export type RagState = 'green' | 'amber' | 'red'

/**
 * Traffic-light state for a utilisation percentage: green under half, amber
 * from half to 89, red from 90 (2.1.3-beta.33: the one band rule the approved
 * "Switch Account" v3 and "Accounts page" v2 mockups draw; a share not known
 * is the caller's grey). RateLimitBar leaves green at the same 50 (its yellow,
 * then peach from 70) and turns red at the same 90, so a dot and the bar the
 * same reading draws agree on where a share stops being fine and where it is
 * nearly gone.
 */
export const RAG_AMBER_FROM = 50
export const RAG_RED_FROM = 90
export function ragFor(percent: number): RagState {
  if (percent >= RAG_RED_FROM) return 'red'
  if (percent >= RAG_AMBER_FROM) return 'amber'
  return 'green'
}

/** The colour token each state draws in. */
export const RAG_TOKEN: Readonly<Record<RagState, string>> = {
  green: 'var(--color-green)',
  amber: 'var(--color-yellow)',
  red: 'var(--color-red)',
}

/** Each state in words, for a dot's accessible name. */
export const RAG_WORD: Readonly<Record<RagState, string>> = {
  green: 'fine',
  amber: 'running low',
  red: 'nearly exhausted',
}

/** The one size every dot is drawn at, in px. */
export const DOT_SIZE = 9

/**
 * Minimal mode's counterpart to RateLimitBarPending: an account whose statusline
 * has not reported yet. Neutral and hollow, in none of the three traffic-light
 * hues, because any of them would be a claim about usage nobody has measured.
 * planning #533 (L5.5): its words are RateLimitBarPending's. They claim no
 * wait for the status line: the session's report can be held up by other
 * things, such as Claude Code asking which account a conversation belongs to.
 */
export function PendingDot() {
  return (
    <span
      role="img"
      aria-label="no reading yet"
      title="No reading yet; it shows once the session reports one"
      data-testid="account-usage-dot-pending"
      className="statusline-pending-track"
      style={{
        width: DOT_SIZE,
        height: DOT_SIZE,
        borderRadius: 999,
        border: '1.5px dashed var(--text-muted)',
        background: 'transparent',
        flex: 'none',
        display: 'inline-block',
      }}
    />
  )
}

/**
 * One traffic-light dot.
 *
 * Shape carries the state as well as hue -- hollow ring, half-filled, solid with
 * a halo -- because the pill's own tint is the ACCOUNT IDENTITY. A state told in
 * colour alone would be a second colour language inside the same nine pixels,
 * and would be unreadable to anyone who cannot separate the two hues.
 */
export function UsageDot({ rag, title, label }: { rag: RagState; title: string; label: string }) {
  const c = RAG_TOKEN[rag]
  const base: React.CSSProperties = {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: 999,
    border: `1.5px solid ${c}`,
    flex: 'none',
  }
  const shape: React.CSSProperties =
    rag === 'green'
      ? { background: 'transparent' }
      : rag === 'amber'
        ? { backgroundColor: 'transparent', backgroundImage: `linear-gradient(180deg, transparent 0 50%, ${c} 50% 100%)` }
        : { background: c, boxShadow: `0 0 0 2.5px color-mix(in srgb, ${c} 22%, transparent)` }
  return (
    <span
      role="img"
      aria-label={label}
      title={title}
      data-testid="account-usage-dot"
      data-rag={rag}
      style={{ ...base, ...shape, display: 'inline-block' }}
    />
  )
}

/**
 * D2 in minimal mode: a window with no reading since its reset. The pending
 * dot's hollow dashed ring without its shimmer: nothing is known to be on
 * its way, and none of the three traffic-light hues, since any would be a
 * claim about usage nobody has measured.
 *
 * `label` names what has no reading; it defaults to the bottom bar's words.
 * The Accounts page's bar draws the same ring for a web session it has no
 * reading of, in its own words.
 */
export function NoReadingDot({ title, label = 'no reading since its reset' }: { title: string; label?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={title}
      data-testid="account-usage-dot-no-reading"
      style={{
        width: DOT_SIZE,
        height: DOT_SIZE,
        borderRadius: 999,
        border: '1.5px dashed var(--text-muted)',
        background: 'transparent',
        flex: 'none',
        display: 'inline-block',
      }}
    />
  )
}
