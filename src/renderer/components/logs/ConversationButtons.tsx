// The two buttons of the open conversation's head beside its View switch (LOGS40 PR 3): Resume, the one brand
// button, and Export, a menu button of Markdown, JSON and Copy text. They say nothing of their own: the words,
// what is off and why, and what a press does come from useConversationActions.
import { useState } from 'react'
import { ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import type { ExportFormat } from '../../../shared/logs-conversations'

/** Menu 46: the open conversation's Export. */
export function exportMenu(act: { exportAs: (format: ExportFormat) => void }): MenuEntry[] {
  return [
    { id: 'markdown', label: 'Markdown', run: () => act.exportAs('markdown') },
    { id: 'json', label: 'JSON', run: () => act.exportAs('json') },
    { id: 'text', label: 'Copy text', run: () => act.exportAs('text') },
  ]
}

/**
 * Resume, or Start from this. `off`: null when it can be pressed; '' while the target is not read (a real disabled
 * button: nothing to say); else the reason, which is the button's title AND is said beside it in the word `why`
 * (nothing appears on hover alone). A button that is off for a reason is aria-disabled and stays in the tab order,
 * with the word as its description, so a keyboard reader can learn why.
 */
export function ResumeButton({ label, off, why, onPress }: { label: string; off: string | null; why: string; onPress: () => void }) {
  const reasoned = off !== null && off !== ''
  return (
    <>
      {reasoned && why !== '' && <span className="lg-why" id="logs-resume-why" data-testid="logs-resume-why">{why}</span>}
      <button
        type="button"
        className="lg-go"
        disabled={off === ''}
        aria-disabled={reasoned ? true : undefined}
        aria-describedby={reasoned && why !== '' ? 'logs-resume-why' : undefined}
        title={off || undefined}
        onClick={() => { if (off === null) onPress() }}
        data-testid="logs-resume"
        data-ux-id="logs-resume"
      >
        {label}
      </button>
    </>
  )
}

export function ExportButton({ exportAs }: { exportAs: (format: ExportFormat) => void }) {
  const [at, setAt] = useState<HTMLElement | null>(null)
  return (
    <>
      <button
        type="button"
        className="lg-lb"
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(e) => { const el = e.currentTarget; setAt((x) => (x ? null : el)) }}
        data-testid="logs-export"
        data-ux-id="logs-export"
      >
        Export
        <svg className="lg-chev" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M1.5 3l2.5 2.5L6.5 3" /></svg>
      </button>
      {at && <ItemMenu label="Export" items={exportMenu({ exportAs })} at={at} onClose={() => setAt(null)} testId="logs-export-menu" />}
    </>
  )
}
