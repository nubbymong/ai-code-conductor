/**
 * SessionHeadPart - a session's header as a picture (2.1.3-beta.45, after an update): its line, its lamp, its name, its folder and where it runs.
 *
 * SessionHeader's own classes, and the group that names the machine is the header's own (Cap, as LocalGroup and the SSH group draw it). SessionHeader
 * reads the session, the settings and the links; this part takes the words.
 */
import React from 'react'
import { Cap, CapLogo, CapPart } from '../components/ui/Cap'
import { CardGlyph } from '../components/sidebar/Badges'

export interface SessionHeadPartProps {
  name: string
  /** The session's own colour. */
  color: string
  folder?: string
  /** Where it runs: on this computer (Local) or on another machine (SSH). */
  where: 'local' | 'ssh'
  /** The machine's name; this computer's when it has none is "This computer". */
  machine?: string
}

/** The group that says where it runs: its word and its mark, as the header's own two groups write them. */
const WHERE = { local: { word: 'Local', glyph: 'here' }, ssh: { word: 'SSH', glyph: 'ssh' } } as const

export default function SessionHeadPart({ name, color, folder, where, machine }: SessionHeadPartProps) {
  const at = WHERE[where]
  return (
    <div className="flex items-center gap-3 px-4 h-[38px] border-b shrink-0 relative overflow-hidden" style={{ background: 'var(--surface-panel)', borderColor: 'var(--border-subtle)' }} aria-hidden="true" data-testid="session-head-part">
      <div className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none" style={{ background: `linear-gradient(to right, ${color} 0%, ${color}80 15%, transparent 55%)` }} aria-hidden="true" />
      <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} aria-hidden="true" />
      <span className="min-w-0 max-w-[240px] truncate text-text text-xs font-medium" data-testid="session-head-part-name">{name}</span>
      {folder !== undefined && <span className="font-mono text-[11px] truncate min-w-0 flex-1" style={{ color: 'var(--text-muted)' }}>{folder}</span>}
      <span className="head-groups">
        <Cap label={at.word} testId="session-head-part-where">
          <CapLogo conn={where}>
            <CardGlyph name={at.glyph} />
            <span>{at.word}</span>
          </CapLogo>
          <CapPart name={machine || 'This computer'} s="ok" testId="session-head-part-machine" />
        </Cap>
      </span>
    </div>
  )
}
