/**
 * The session parts that more than one screen draws (2.1.3-beta.43, WAIT42 PR 8, #825): the chip (harness mark, name, machine, end mark), the tray it
 * stands in, the summary capsule, the harness pill and the tick. Keep running (KeepRunningDialog), the restoring cover (RestoringCover) and the
 * Resume sessions window draw these, so a session looks the same wherever it is listed. A chip has ONE look (the design "Restoring sessions v3"):
 * its own colour as a thin edge on a quiet ground, and nothing is lit in any state: a tick alone says kept, back or chosen.
 */
import React, { useEffect } from 'react'
import { ProviderMark } from './sidebar/Badges'
import { TerminalMark } from './TerminalMark'
import { getResolvedTheme } from '../hooks/useThemeController'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { harnessName, tabHarness, tabMachine, type ChipHarness, type WhereTab } from '../utils/tabWhere'
import type { HostMachineRef } from '../utils/hostAccounts'
import { useHostAccountsStore } from '../stores/hostAccountsStore'

/** A tab as a chip reads it: the session store's record (its name, colour, harness and machine; utils/tabWhere.ts). */
export type ChipTab = WhereTab

/** The machines as the user named them (hostAccountsStore), read when any of `tabs` runs on another machine. `tabs` must keep its identity. */
export function useChipMachines(tabs: ReadonlyArray<ChipTab>): readonly HostMachineRef[] {
  const machines = useHostAccountsStore((s) => s.machines) as readonly HostMachineRef[]
  useEffect(() => {
    if (tabs.some((t) => t.sessionType === 'ssh')) void useHostAccountsStore.getState().load()
  }, [tabs])
  return machines
}

/** The words a chip says: a kept session's, and this computer's name. */
export const CHIP_WORDS = Object.freeze({ kept: 'kept', thisComputer: 'This computer' })

/** The machine a chip (and a row) names: the machine's own name, as the user gave it (utils/tabWhere.ts tabMachine), and This computer for a session here. */
export function chipMachine(t: ChipTab, machines: readonly HostMachineRef[]): string {
  return tabMachine(t, machines, CHIP_WORDS.thisComputer)
}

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

/** The session's own colour (its identity key, else its legacy colour): a chip's thin edge. */
export function ownColour(t: ChipTab, theme: 'dark' | 'light'): string {
  return resolveIdentityColor(t.identityColorKey ?? bucketLegacyColorToKey(t.color ?? ''), theme)
}

export function readTheme(): 'dark' | 'light' {
  try { return getResolvedTheme() } catch { return 'dark' }
}

/** The 16 px place at a chip's end: the green tick (kept, back, chosen), empty (not yet, or closes with the app), or, only where a press sets the tick, an
 *  outline of the empty place. `fade` while a button that takes none of them is pointed at or has the keyboard. */
export type EndState = 'tick' | 'empty' | 'outline'
export function EndMark({ state, fade = false, ...rest }: { state: EndState; fade?: boolean } & React.HTMLAttributes<HTMLSpanElement>): React.ReactElement {
  return (
    <span className="sc-mark" data-mark={state} style={fade ? { opacity: 0.28 } : undefined} {...rest}>
      <TickMark />
    </span>
  )
}

/** The flat dark harness pill with its logo in the harness's own colour
 *  (Services R1: no tile, no gradient); `n`: a count beside it. */
export function HarnessPill({ harness, n }: { harness: ChipHarness; n?: number }): React.ReactElement {
  const name = harnessName(harness)
  const label = n === undefined ? name : `${name}, ${n}`
  const tall = n !== undefined
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex items-center shrink-0 rounded-full [&>span]:!bg-transparent"
      style={{ height: tall ? 24 : 18, padding: tall ? '0 12px 0 5px' : '0 2px', gap: 2, background: 'var(--v7-pill-dark, color-mix(in srgb, var(--surface-sunken) 86%, var(--surface-panel)))', }}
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

/** The chips two abreast in the tray. `role`: a list by default; the Resume sessions window's chips are checkboxes, so its grids are not lists. */
export function ChipGrid({ testId, label, role = 'list', children }: { testId: string; label?: string; role?: string; children: React.ReactNode }): React.ReactElement {
  return (
    <div role={role} aria-label={label} className="grid grid-cols-2" style={{ gap: 3 }} data-testid={testId}>
      {children}
    </div>
  )
}

/** One part of the capsule: how many, and what of. A `kept` part is green and wears the tick. */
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
          <TickMark /><b style={{ fontWeight: 700 }}>{p.count}</b> {p.word}
        </span>
      ) : (
        <span key={p.word} className="inline-flex items-center" style={{ gap: 4, padding: '0 9px', color: 'var(--text-secondary)', background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)' }} data-testid={p.testId}><b style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{p.count}</b> {p.word}</span>
      )))}
    </div>
  )
}

/** What stands in a chip: the harness mark, the session's name, its machine (with a word about it after) and what stands at its end. `wide`: the chip
 *  carries a word at its end (the cover's kept one), so its machine takes the room and the name does not. */
export function ChipBody({ tab, machine, part, end, after, wide = false, wholeMachine = false }: { tab: ChipTab; machine: string; part: string; end?: React.ReactNode; after?: React.ReactNode; wide?: boolean; wholeMachine?: boolean }): React.ReactElement {
  return (
    <>
      <HarnessPill harness={tabHarness(tab)} />
      <span className="min-w-0 truncate text-xs font-semibold" style={{ flex: wide ? '0 1 auto' : '1 1 0', lineHeight: '18px', color: 'var(--text-primary)' }} data-testid={`${part}-name`}>{tabName(tab)}</span>
      {machine !== '' && <span className="truncate text-[10.5px]" style={{ flex: wide ? '1 1 0' : wholeMachine ? '0 0 auto' : '0 1 auto', minWidth: wide ? 24 : undefined, maxWidth: wide ? undefined : 92, textAlign: wide ? 'right' : undefined, color: 'var(--text-secondary)' }} data-testid={`${part}-machine`}>{machine}</span>}
      {after}
      {end}
    </>
  )
}

/** The Keep running dialog's chip: one session, ticked when it is kept running. */
export function SessionChip({ tab, machine, kept, quiet, theme }: { tab: ChipTab; machine: string; kept: boolean; quiet: boolean; theme: 'dark' | 'light' }): React.ReactElement {
  const name = tabName(tab)
  const where = [harnessName(tabHarness(tab)), machine, ...(kept ? [CHIP_WORDS.kept] : [])].join(', ')
  return (
    <span
      role="listitem"
      title={where}
      aria-label={name ? `${name}, ${where}` : where}
      data-testid="keep-running-chip"
      data-kept={kept ? '' : undefined}
      className={`sc-chip${kept ? '' : ' sc-chip--bare'}`}
      style={{ ['--own' as string]: ownColour(tab, theme) }}
    >
      <ChipBody
        tab={tab}
        machine={machine}
        part="keep-running-chip"
        end={kept ? <EndMark state="tick" fade={quiet} role="img" aria-label={CHIP_WORDS.kept} data-testid="keep-running-chip-kept" /> : undefined}
      />
    </span>
  )
}
