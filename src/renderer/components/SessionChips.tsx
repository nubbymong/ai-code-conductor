/**
 * The session parts that more than one screen draws (2.1.3-beta.43, WAIT42 PR 8, #825): the chip (harness mark, name, machine, end mark), the tray it
 * stands in, the summary capsule, the harness pill and the marks. Keep running (KeepRunningDialog), the restoring cover (RestoringCover) and the
 * Resume sessions window draw these, so a session looks the same wherever it is listed. Moved out of KeepRunningDialog.tsx with no change on screen.
 */
import React from 'react'
import { ProviderMark } from './sidebar/Badges'
import { TerminalMark } from './TerminalMark'
import { getResolvedTheme } from '../hooks/useThemeController'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { harnessName, tabHarness, type ChipHarness, type WhereTab } from '../utils/tabWhere'

/** A tab as a chip reads it: the session store's record (its name, colour, harness and machine; utils/tabWhere.ts). */
export type ChipTab = WhereTab

/** The word a kept session says (its title and its reader's label). */
export const CHIP_WORDS = Object.freeze({ kept: 'kept' })

/** A tab's session name: the one the user gave it, else its config's. */
export function tabName(t: ChipTab): string {
  return t.customName?.trim() || t.label?.trim() || ''
}

export const harnessKey = (h: ChipHarness): string => (h.kind === 'terminal' ? 'terminal' : h.provider)

export function TickMark(): React.ReactElement {
  return (
    <svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M3.2 8.6l3 3 6.4-7.2" />
    </svg>
  )
}

/** The session's own colour (its identity key, else its legacy colour), the
 *  light a kept chip is lit in. */
export function ownColour(t: ChipTab, theme: 'dark' | 'light'): string {
  return resolveIdentityColor(t.identityColorKey ?? bucketLegacyColorToKey(t.color ?? ''), theme)
}

export function readTheme(): 'dark' | 'light' {
  try { return getResolvedTheme() } catch { return 'dark' }
}

/** The kept mark: the link, the mockup's #i-link. */
export function LinkMark({ size = 9 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </g>
    </svg>
  )
}

/** The flat dark harness pill with its logo in the harness's own colour
 *  (Services R1: no tile, no gradient); `n`: a count beside it. */
export function HarnessPill({ harness, n, quiet = false }: { harness: ChipHarness; n?: number; quiet?: boolean }): React.ReactElement {
  const name = harnessName(harness)
  const label = n === undefined ? name : `${name}, ${n}`
  const tall = n !== undefined
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex items-center shrink-0 rounded-full [&>span]:!bg-transparent"
      style={{ height: tall ? 24 : 18, padding: tall ? '0 12px 0 5px' : '0 2px', gap: 2, background: 'var(--v7-pill-dark, color-mix(in srgb, var(--surface-sunken) 86%, var(--surface-panel)))', opacity: quiet ? 0.54 : 1, transition: 'opacity 300ms cubic-bezier(0.2, 0, 0, 1)' }}
      data-testid="harness-pill"
      data-harness={harnessKey(harness)}
    >
      {harness.kind === 'terminal' ? <TerminalMark size={tall ? 18 : 16} /> : <ProviderMark providerId={harness.provider} size={tall ? 18 : 16} />}
      {tall && <b className="text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{n}</b>}
    </span>
  )
}

/** The tray the sessions stand in. */
export function SessionTray({ testId, children }: { testId: string; children: React.ReactNode }): React.ReactElement {
  return (
    <div className="mt-[11px] rounded-[10px]" style={{ padding: 4, border: '1px solid color-mix(in srgb, var(--border-strong) 72%, var(--surface-panel))', background: 'color-mix(in srgb, var(--surface-panel) 64%, var(--surface-raised))', boxShadow: 'inset 0 1px 2px rgba(0,0,0,.22)' }} data-testid={testId}>
      {children}
    </div>
  )
}

/** The chips two abreast in the tray. */
export function ChipGrid({ testId, label, children }: { testId: string; label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <div role="list" aria-label={label} className="grid grid-cols-2" style={{ gap: 3 }} data-testid={testId}>
      {children}
    </div>
  )
}

/** One part of the capsule: how many, and what of. A `kept` part is green and wears the kept mark. */
export interface CapsulePart {
  count: number
  word: string
  kept?: boolean
  testId?: string
}

export function SummaryCapsule({ testId, parts }: { testId: string; parts: ReadonlyArray<CapsulePart> }): React.ReactElement {
  return (
    <div className="inline-flex items-stretch rounded-full overflow-hidden whitespace-nowrap" style={{ height: 18, gap: 1, fontSize: 10, fontWeight: 600, letterSpacing: '.01em', fontVariantNumeric: 'tabular-nums' }} data-testid={testId}>
      {parts.map((p) => (p.kept ? (
        <span key={p.word} className="inline-flex items-center" style={{ gap: 4, padding: '0 9px 0 8px', color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 14%, transparent)' }} data-testid={p.testId}>
          <LinkMark /><b style={{ fontWeight: 700 }}>{p.count}</b> {p.word}
        </span>
      ) : (
        <span key={p.word} className="inline-flex items-center" style={{ gap: 4, padding: '0 9px', color: 'var(--text-secondary)', background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)' }} data-testid={p.testId}><b style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{p.count}</b> {p.word}</span>
      )))}
    </div>
  )
}

/** One session: a card cut down to its harness, its name and its machine. */
export function SessionChip({ tab, machine, kept, quiet, theme }: { tab: ChipTab; machine: string; kept: boolean; quiet: boolean; theme: 'dark' | 'light' }): React.ReactElement {
  const harness = tabHarness(tab)
  const name = tabName(tab)
  const lit = kept && !quiet
  const where = [harnessName(harness), machine, ...(kept ? [CHIP_WORDS.kept] : [])].join(', ')
  const own = ownColour(tab, theme)
  return (
    <span
      role="listitem"
      title={where}
      aria-label={name ? `${name}, ${where}` : where}
      data-testid="keep-running-chip"
      data-kept={kept ? '' : undefined}
      data-lit={lit ? '' : undefined}
      className="relative flex items-center min-w-0"
      style={{
        ['--own' as string]: own,
        gap: 8,
        height: 30,
        padding: kept ? '0 7px 0 11px' : '0 31px 0 11px',
        borderRadius: 7,
        border: `1px solid ${lit ? 'color-mix(in srgb, var(--own) 42%, var(--border-strong))' : 'color-mix(in srgb, var(--border-strong) 34%, var(--surface-panel))'}`,
        background: lit
          ? 'linear-gradient(90deg, var(--own) 0, var(--own) 2.5px, transparent 3.5px) no-repeat, radial-gradient(ellipse 52% 135% at 0% 50%, color-mix(in srgb, var(--own) 23%, transparent) 0%, color-mix(in srgb, var(--own) 10%, transparent) 46%, transparent 100%) no-repeat, color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised))'
          : 'linear-gradient(90deg, color-mix(in srgb, var(--own) 34%, transparent) 0, color-mix(in srgb, var(--own) 34%, transparent) 2.5px, transparent 3.5px) no-repeat, color-mix(in srgb, var(--surface-raised) 40%, var(--surface-panel))',
        boxShadow: lit ? 'inset 0 1px 0 rgba(255,255,255,.04), 0 6px 12px -8px rgba(0,0,0,.6)' : undefined,
        transition: 'border-color 300ms cubic-bezier(0.2, 0, 0, 1), background 300ms cubic-bezier(0.2, 0, 0, 1)',
      }}
    >
      <HarnessPill harness={harness} quiet={!lit} />
      <span className="flex-1 min-w-0 truncate text-xs font-semibold" style={{ lineHeight: '18px', color: lit ? 'var(--text-primary)' : 'color-mix(in srgb, var(--text-primary) 48%, var(--text-muted))' }} data-testid="keep-running-chip-name">{name}</span>
      <span className="shrink-0 truncate text-[10.5px]" style={{ maxWidth: 92, color: lit ? 'var(--text-secondary)' : 'color-mix(in srgb, var(--text-muted) 80%, var(--surface-panel))' }} data-testid="keep-running-chip-machine">{machine}</span>
      {kept && (
        <span role="img" aria-label={CHIP_WORDS.kept} className="shrink-0 grid place-items-center rounded-full" style={{ width: 16, height: 16, color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 15%, transparent)', opacity: lit ? 1 : 0.28 }} data-testid="keep-running-chip-kept">
          <LinkMark />
        </span>
      )}
    </span>
  )
}
