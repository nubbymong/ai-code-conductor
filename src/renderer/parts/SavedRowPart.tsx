/**
 * SavedRowPart - a saved config's row as a picture (2.1.3-beta.45, after an update): its colour, its assistant's mark and its name.
 * EntryRow's own classes (q2-row, sv-dot, q2-lead, q2-face, q2-name) and mark; the row starts a session and this part does not.
 */
import React from 'react'
import { HarnessGlyph, type Harness } from '../components/sidebar/Badges'

export default function SavedRowPart({ name, color, harness, label }: { name: string; color: string; harness: Harness; label: string }) {
  return (
    <span className="q2-row" role="img" aria-label={label} data-harness={harness} data-state="ready" style={{ ['--own' as string]: color } as React.CSSProperties} data-testid="saved-row-part">
      <span className="sv-dot" aria-hidden="true" />
      <span className="q2-lead"><span className="q2-face q2-logo"><HarnessGlyph harness={harness} /></span></span>
      <span className="q2-name">{name}</span>
    </span>
  )
}
