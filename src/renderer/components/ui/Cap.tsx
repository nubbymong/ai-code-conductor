import React from 'react'

/**
 * 2.1.3-beta.33 (lane V3; the approved "Sidebar and title bar" mockup v8,
 * canvas 5b62f2d2c19a90a247b94b0e, its joined group): one capsule for every
 * status in the title bar and the tab header (styles.css .cap). A logo says
 * whose the parts are; each part is a dot and a name. A part that is not fine
 * is tinted in its state's colour and says the state in one word; a part that
 * needs the user has one action. There are no sentences: a reason is a hover.
 */

/** A part's state, by its dot: fine, needs a look, down, off (a ring), or
 *  not known yet (grey). */
export type CapState = 'ok' | 'warn' | 'down' | 'off' | 'wait'
/** The tint of a part that is not fine. */
export type CapTone = 'info' | 'warn' | 'partial' | 'down'

/** One joined group: `label` names it to a reader. `uxId`: the approved
 *  mockup's name for the group (data-ux-id), where it has one. */
export function Cap({ label, testId, title, uxId, children }: { label: string; testId?: string; title?: string; uxId?: string; children: React.ReactNode }) {
  return (
    <span className="cap" role="group" aria-label={label} title={title} data-testid={testId} data-ux-id={uxId}>
      {children}
    </span>
  )
}

/** The group's logo segment. `brand`: the app's own (aicc) or GitHub's;
 *  `harness`: a CLI's, in its harness colour; `conn`: SSH's, by how it is kept,
 *  or this computer's (2.1.3-beta.37, UXS1): `local`, and `plocal` while the
 *  session helper on this computer holds the session, in green as SSH's kept
 *  one is; `partner`: the partner terminal's (Command buttons v1), in green,
 *  its shell mark and its name. */
export function CapLogo({ brand, harness, conn, partner, testId, children }: {
  brand?: 'aicc' | 'github'
  harness?: string
  conn?: 'ssh' | 'pssh' | 'box' | 'local' | 'plocal'
  partner?: boolean
  testId?: string
  children: React.ReactNode
}) {
  return (
    <span className="cap-logo" data-brand={brand} data-harness={harness} data-conn={conn} data-partner={partner ? '' : undefined} aria-hidden data-testid={testId}>
      {children}
    </span>
  )
}

/**
 * A part's state in one word, beside its name (the mockup v8's .jg-word). It
 * is always there, so a change of state eases instead of jumping: it opens
 * when the part has a word, and shuts again when it has none, keeping its
 * last word while it shuts (styles.css .cap-word[data-on]; at once under
 * reduced motion). Shut, it is hidden from assistive technology.
 */
export function CapWord({ word }: { word?: string | null }) {
  const last = React.useRef(word)
  if (word) last.current = word
  return (
    <span className="cap-word" data-on={word ? '' : undefined} aria-hidden={word ? undefined : true}>
      {word || last.current}
    </span>
  )
}

interface CapPartProps {
  /** The part's name, drawn beside its dot. */
  name: React.ReactNode
  s?: CapState
  /** The tint while it is not fine; with it, `word` is drawn in the tone. */
  tone?: CapTone
  /** The state in one word (tinted with `tone`, quiet without it). */
  word?: string
  title?: string
  testId?: string
  /** The approved mockup's name for the part (data-ux-id), where it has one. */
  uxId?: string
  /** A dot of the part's own (an account's colour); else the state's dot. */
  dot?: React.ReactNode
  /** The part is a button: pressed, it does this. */
  onPress?: (e: React.MouseEvent<HTMLButtonElement>) => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void
  pressed?: boolean
  hasPopup?: 'dialog' | 'menu'
  /** What the part opens stands open. */
  expanded?: boolean
  /** The part is a door of the Switch account list: which one. */
  door?: string
  ariaLabel?: string
  /** What follows the word: the part's one action, or its small control. */
  children?: React.ReactNode
}

/** One part of a group: its dot, its name, its word, then its action. */
export function CapPart({ name, s, tone, word, title, testId, uxId, dot, onPress, onKeyDown, pressed, hasPopup, expanded, door, ariaLabel, children }: CapPartProps) {
  const inner = (
    <>
      {dot ?? <span className="cap-dot" aria-hidden />}
      <span className="cap-name">{name}</span>
      <CapWord word={word} />
      {children}
    </>
  )
  const common = {
    className: 'cap-part',
    'data-s': s,
    'data-tone': tone,
    'data-say': word && !tone ? '' : undefined,
    title,
    'data-testid': testId,
    'data-ux-id': uxId,
  }
  if (onPress) {
    return (
      <button
        type="button"
        onClick={onPress}
        onKeyDown={onKeyDown}
        aria-pressed={pressed}
        aria-haspopup={hasPopup}
        aria-expanded={expanded}
        data-switch-door={door}
        aria-label={ariaLabel}
        {...common}
      >
        {inner}
      </button>
    )
  }
  return <span {...common}>{inner}</span>
}

/** A part's one action (Sign in, Configure). It eases in as it appears
 *  (styles.css .cap-act, one run; at once under reduced motion). */
export function CapAction({ label, onPress, testId }: { label: string; onPress: () => void; testId?: string }) {
  return (
    <button type="button" className="cap-act" onClick={onPress} data-testid={testId}>
      {label}
    </button>
  )
}

/** The loading bar an account part shows until it is known. */
export function CapSkeleton() {
  return <span className="cap-skel statusline-pending-track" aria-hidden data-testid="session-auth-skeleton" />
}
