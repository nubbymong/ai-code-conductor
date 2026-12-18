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

/** Resume, or Start from this; off with its reason as its title ('' for none). */
export function ResumeButton({ label, off, onPress }: { label: string; off: string | null; onPress: () => void }) {
  return (
    <button type="button" className="lg-go" disabled={off !== null} title={off || undefined} onClick={onPress} data-testid="logs-resume" data-ux-id="logs-resume">
      {label}
    </button>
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
