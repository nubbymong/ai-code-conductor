import React from 'react'

/**
 * 2.1.3-beta.32 (lane L15 review; the approved "Notices and dialogs" mockup
 * v1, its Update and restart / Close the app chips): a plain terminal's
 * harness logo, as ProviderMark is an assistant's. The sidebar ShellBadge's
 * glyph (a prompt chevron and a block cursor) in the terminal's own sky,
 * with no tile: it sits in the flat dark harness pill (Services R1).
 */
export function TerminalMark({ size }: { size: number }): React.ReactElement {
  const glyph = Math.round(size * 0.625)
  return (
    <span className="inline-flex items-center justify-center shrink-0 text-sky" style={{ width: size, height: size }} aria-hidden="true" data-testid="harness-mark-terminal">
      <svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="4 6 10 12 4 18" fill="none" />
        <rect x="12.5" y="14.5" width="8" height="4" rx="1" stroke="none" />
      </svg>
    </span>
  )
}
