// The parts of the status strip's pills that more than one control uses
// (2.1.3-beta.38, lane PICKM38; review fix): the pill's look, the note after a
// choice saved for the next start, and the note itself. They lived in
// ModelEffortControls.tsx, which the Permissions pill (SessionStatusStrip.tsx)
// then imported from, and the look was written twice.
import React from 'react'
import { STRIP_PILL_NOTE_CLASS, STRIP_PILL_NOTE_WRAP_CLASS } from '../session-strip-layout'

/** The note after a choice saved for the next start. */
export const RESTART_TO_APPLY = 'Restart session to apply'

/** A control pill's look (with STRIP_CONTROL_PILL_CLASS for its shape). */
export const PILL_STYLE: React.CSSProperties = { background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }

/** A pill's note, after it: cut to an ellipsis as the strip tightens, its
 *  words in its title. */
export function PillNote({ text, testId }: { text: string; testId?: string }) {
  return (
    <span className={STRIP_PILL_NOTE_WRAP_CLASS}>
      <span className={STRIP_PILL_NOTE_CLASS} style={{ color: 'var(--text-muted)' }} role="status" title={text} data-testid={testId}>{text}</span>
    </span>
  )
}
