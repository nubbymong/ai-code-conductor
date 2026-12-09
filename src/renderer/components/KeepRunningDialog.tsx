import React, { useEffect, useMemo, useRef, useState } from 'react'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { ProviderMark } from './sidebar/Badges'
import { TerminalMark } from './TerminalMark'
import { useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { getResolvedTheme } from '../hooks/useThemeController'
import { machineLabel, sessionMachine, type HostMachineRef } from '../utils/hostAccounts'
import { sshKeepsRunning, updateKeepQuestion, type CloseDialogTab } from '../utils/closeDialogText'
import { NOTHING_KEPT, updateKeepCountsFrom, type UpdateKeepCounts } from '../../shared/update-keep'
import { resolveIdentityColor, bucketLegacyColorToKey, type IdentityColorKey } from '../../shared/identity-colors'
import { PROVIDER_NAMES } from '../provider-names'
import { DEFAULT_PROVIDER_ID, type ProviderId } from '../../shared/providers/ids'

/**
 * 2.1.3-beta.32 (lane L15; planning #566 and #532's dialog uplift; the
 * approved "Notices and dialogs" mockup v1, its v7-nd dialog): Update and
 * restart, and Close the app, with sessions open. The mockup's words only
 * (#565: a state and 1-3 word actions, no sentence): its title (an update's
 * version on its right), one capsule of how many run and how many are kept,
 * the sessions as chips two abreast in a tray (each a card cut down to its
 * harness logo, its session's name and its machine's own name; a kept one
 * lit in the session's own colour, with the kept mark), counts by harness
 * and by machine where there are many, and Close all (apart, on the left),
 * Cancel and Keep running (focused). Under Close all every light goes off.
 * Keep running saves the sessions and goes on (what Save sessions did); Close
 * all closes them (Close sessions). A click on the dim does not close it;
 * Escape is Cancel. Its overlay and buttons keep CloseDialog's test ids
 * (close-dialog, -save, -discard, -cancel), which the real-app checks
 * (tests/e2e/remote-app-machine.spec.ts E4) press.
 */

/** A tab as the dialog reads it once, when it opens: the session store's
 *  record (its name, colour, harness and machine). */
export type KeepRunningTab = CloseDialogTab & {
  provider?: ProviderId
  label?: string
  customName?: string
  color?: string
  identityColorKey?: IdentityColorKey
  remoteDid?: string
  sshConfig?: { detachable?: boolean; host?: string; port?: number; username?: string }
}

/** One of the footer's buttons. Its look is the stylesheet's alone (.kr-btn,
 *  the approved mockup's .btn, with its hover), so it is a plain button and
 *  not a DialogButton, whose variants write their own colours inline. */
function KeepRunningButton({ testId, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { testId: string }) {
  return <button type="button" className={`kr-btn inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors focus-ring h-7 text-xs ${className}`} data-testid={testId} {...rest} />
}

export const KEEP_RUNNING_WORDS = Object.freeze({
  update: 'Update and restart',
  close: 'Close the app',
  running: 'running',
  kept: 'kept',
  closeAll: 'Close all',
  cancel: 'Cancel',
  keepRunning: 'Keep running',
  local: 'Local',
  terminal: 'Terminal',
  sessions: 'Sessions',
  version: 'Version',
})

/** More chips than this: counts by harness and by machine instead. */
export const CHIPS_MAX = 8

/** A chip's harness: its CLI's (a provider id), or a plain terminal. */
export type ChipHarness = { kind: 'cli'; provider: ProviderId } | { kind: 'terminal' }

export function tabHarness(t: KeepRunningTab): ChipHarness {
  return t.shellOnly ? { kind: 'terminal' } : { kind: 'cli', provider: t.provider ?? DEFAULT_PROVIDER_ID }
}

/** The harness as words (its title and label). */
export function harnessName(h: ChipHarness): string {
  return h.kind === 'terminal' ? KEEP_RUNNING_WORDS.terminal : PROVIDER_NAMES[h.provider] ?? PROVIDER_NAMES[DEFAULT_PROVIDER_ID]
}

/** A tab's session name: the one the user gave it, else its config's. */
export function tabName(t: KeepRunningTab): string {
  return t.customName?.trim() || t.label?.trim() || ''
}

/** The machine a tab runs on, by the machine's own name (carry-notes: never
 *  a session's or a config's): Local; else the added machine's name, as
 *  every surface names it (machineLabel: its host's own name, or the one the
 *  user gave it); else, for a machine not added, the address its SSH config
 *  reaches. */
export function tabMachine(t: KeepRunningTab, machines: readonly HostMachineRef[]): string {
  if (t.sessionType === 'local') return KEEP_RUNNING_WORDS.local
  const ssh = t.sshConfig
  const m = ssh?.host ? sessionMachine({ ...(t.remoteDid ? { remoteDid: t.remoteDid } : {}), sshConfig: { host: ssh.host, port: ssh.port ?? 22, username: ssh.username ?? '' } }, machines) : undefined
  return (m ? machineLabel(m) : '') || ssh?.host?.trim() || 'SSH'
}

/** How many of `tabs` an update now keeps running here (main's answer, as
 *  Save sessions read it); a quit keeps none here. Null while asked. */
function useKeptHere(mode: 'close' | 'update', tabs: ReadonlyArray<KeepRunningTab>): UpdateKeepCounts | null {
  const [kept, setKept] = useState<UpdateKeepCounts | null>(mode === 'update' ? null : NOTHING_KEPT)
  useEffect(() => {
    const question = updateKeepQuestion(tabs)
    const ask = window.electronAPI?.update?.sessionsKept
    if (mode !== 'update' || !ask || question.agents.length + question.terminals.length === 0) {
      setKept(NOTHING_KEPT)
      return
    }
    let live = true
    setKept(null)
    Promise.resolve()
      .then(() => ask(question))
      .then((answer) => { if (live) setKept(updateKeepCountsFrom(answer) ?? NOTHING_KEPT) }, () => { if (live) setKept(NOTHING_KEPT) })
    return () => { live = false }
  }, [mode, tabs])
  return kept
}

/** Which tabs keep running: an SSH tab its machine keeps, and here, in an
 *  update, each kind whose every tab main says is kept. */
export function keptTabIds(mode: 'close' | 'update', tabs: ReadonlyArray<KeepRunningTab>, here: UpdateKeepCounts): Set<string> {
  const ids = new Set(tabs.filter((t) => t.sessionType === 'ssh' && sshKeepsRunning(t)).map((t) => t.id))
  if (mode === 'update') {
    const q = updateKeepQuestion(tabs)
    if (q.agents.length > 0 && here.agents >= q.agents.length) for (const id of q.agents) ids.add(id)
    if (q.terminals.length > 0 && here.terminals >= q.terminals.length) for (const id of q.terminals) ids.add(id)
  }
  return ids
}

/** The kept count: SSH tabs kept there, and those an update keeps here. */
export function keptCount(mode: 'close' | 'update', tabs: ReadonlyArray<KeepRunningTab>, here: UpdateKeepCounts): number {
  const remote = tabs.filter((t) => t.sessionType === 'ssh' && sshKeepsRunning(t)).length
  return remote + (mode === 'update' ? here.agents + here.terminals : 0)
}

function counted<T>(items: T[], key: (t: T) => string): Array<[T, number]> {
  const m = new Map<string, [T, number]>()
  for (const t of items) {
    const k = key(t)
    const had = m.get(k)
    m.set(k, had ? [had[0], had[1] + 1] : [t, 1])
  }
  return [...m.values()]
}

const harnessKey = (h: ChipHarness): string => (h.kind === 'terminal' ? 'terminal' : h.provider)

/** The session's own colour (its identity key, else its legacy colour), the
 *  light a kept chip is lit in. */
function ownColour(t: KeepRunningTab, theme: 'dark' | 'light'): string {
  return resolveIdentityColor(t.identityColorKey ?? bucketLegacyColorToKey(t.color ?? ''), theme)
}

function readTheme(): 'dark' | 'light' {
  try { return getResolvedTheme() } catch { return 'dark' }
}

/** The kept mark: the link, the mockup's #i-link. */
function LinkMark({ size = 9 }: { size?: number }): React.ReactElement {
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
function HarnessPill({ harness, n, quiet = false }: { harness: ChipHarness; n?: number; quiet?: boolean }): React.ReactElement {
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
      data-harness={harnessKey(harness)}
    >
      {harness.kind === 'terminal' ? <TerminalMark size={tall ? 18 : 16} /> : <ProviderMark providerId={harness.provider} size={tall ? 18 : 16} />}
      {tall && <b className="text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{n}</b>}
    </span>
  )
}

/** One session: a card cut down to its harness, its name and its machine. */
function SessionChip({ tab, machine, kept, quiet, theme }: { tab: KeepRunningTab; machine: string; kept: boolean; quiet: boolean; theme: 'dark' | 'light' }): React.ReactElement {
  const harness = tabHarness(tab)
  const name = tabName(tab)
  const lit = kept && !quiet
  const where = [harnessName(harness), machine, ...(kept ? [KEEP_RUNNING_WORDS.kept] : [])].join(', ')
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
        <span role="img" aria-label={KEEP_RUNNING_WORDS.kept} className="shrink-0 grid place-items-center rounded-full" style={{ width: 16, height: 16, color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 15%, transparent)', opacity: lit ? 1 : 0.28 }} data-testid="keep-running-chip-kept">
          <LinkMark />
        </span>
      )}
    </span>
  )
}

interface KeepRunningDialogProps {
  mode: 'close' | 'update'
  /** The tabs open when it opens; it reads them once. */
  tabs: ReadonlyArray<KeepRunningTab>
  onKeepRunning: () => void
  onCloseAll: () => void
  onCancel: () => void
}

export default function KeepRunningDialog({ mode, tabs, onKeepRunning, onCloseAll, onCancel }: KeepRunningDialogProps) {
  useDialogEscape(onCancel)
  const panelRef = useRef<HTMLDivElement>(null)
  useContainFocus(panelRef, true, { topmost: true })
  useOccludesNativePanes()
  const [open] = useState(tabs)
  const [theme] = useState(readTheme)
  const here = useKeptHere(mode, open)
  const [version, setVersion] = useState<string | null>(null)
  const [closingAll, setClosingAll] = useState(false)
  // The machines' own names, as every surface reads them (hostAccountsStore).
  const machines = useHostAccountsStore((s) => s.machines)
  useEffect(() => {
    if (open.some((t) => t.sessionType === 'ssh')) void useHostAccountsStore.getState().load()
  }, [open])
  useEffect(() => {
    if (mode !== 'update') return
    let live = true
    const get = window.electronAPI?.update?.getVersion
    if (typeof get === 'function') Promise.resolve().then(() => get()).then((v) => { if (live && typeof v === 'string' && v) setVersion(v) }, () => {})
    return () => { live = false }
  }, [mode])
  const kept = useMemo(() => (here ? keptTabIds(mode, open, here) : new Set<string>()), [here, mode, open])
  const keptN = here ? keptCount(mode, open, here) : null
  const many = open.length > CHIPS_MAX
  const machineOf = (t: KeepRunningTab): string => tabMachine(t, machines as readonly HostMachineRef[])
  const title = mode === 'update' ? KEEP_RUNNING_WORDS.update : KEEP_RUNNING_WORDS.close
  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} testId="close-dialog">
      <DialogPanel width="w-[540px]" labelledBy="keep-running-title" panelRef={panelRef}>
        <DialogHeader
          titleId="keep-running-title"
          title={title}
          plain
          right={version ? (
            <span title={KEEP_RUNNING_WORDS.version} className="inline-flex items-center shrink-0 rounded-full self-center" style={{ height: 18, padding: '0 8px', fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: 10.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--brand)', background: 'color-mix(in srgb, var(--brand) 15%, transparent)' }} data-testid="keep-running-version">{version}</span>
          ) : undefined}
        />
        <DialogBody className="!pt-0">
          <div className="inline-flex items-stretch rounded-full overflow-hidden whitespace-nowrap" style={{ height: 18, gap: 1, fontSize: 10, fontWeight: 600, letterSpacing: '.01em', fontVariantNumeric: 'tabular-nums' }} data-testid="keep-running-summary">
            <span className="inline-flex items-center" style={{ gap: 4, padding: '0 9px', color: 'var(--text-secondary)', background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)' }}><b style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{open.length}</b> {KEEP_RUNNING_WORDS.running}</span>
            {keptN !== null && keptN > 0 && (
              <span className="inline-flex items-center" style={{ gap: 4, padding: '0 9px 0 8px', color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 14%, transparent)' }} data-testid="keep-running-kept">
                <LinkMark /><b style={{ fontWeight: 700 }}>{keptN}</b> {KEEP_RUNNING_WORDS.kept}
              </span>
            )}
          </div>
          <div className="mt-[11px] rounded-[10px]" style={{ padding: 4, border: '1px solid color-mix(in srgb, var(--border-strong) 72%, var(--surface-panel))', background: 'color-mix(in srgb, var(--surface-panel) 64%, var(--surface-raised))', boxShadow: 'inset 0 1px 2px rgba(0,0,0,.22)' }} data-testid="keep-running-tray">
            {many ? (
              <div role="list" aria-label={KEEP_RUNNING_WORDS.sessions} className="flex items-center flex-wrap" style={{ gap: 6, padding: '7px 8px' }} data-testid="keep-running-counts">
                {counted(open.map(tabHarness), harnessKey).map(([h, n]) => (
                  <span key={`h-${harnessKey(h)}`} role="listitem" className="inline-flex"><HarnessPill harness={h} n={n} /></span>
                ))}
                <span aria-hidden="true" style={{ width: 1, height: 14, margin: '0 5px', background: 'var(--border-strong)' }} />
                {counted(open.map(machineOf), (x) => x).map(([name, n]) => (
                  <span key={`m-${name}`} role="listitem" title={`${name}, ${n}`} className="inline-flex items-center rounded-full shrink-0" style={{ gap: 7, height: 24, padding: '0 10px', background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)' }}>
                    <span className="truncate" style={{ maxWidth: 120, fontSize: 10.5, color: 'var(--text-secondary)' }}>{name}</span>
                    <b className="tabular-nums" style={{ fontSize: 12, lineHeight: 1, fontWeight: 700, color: 'var(--text-primary)' }}>{n}</b>
                  </span>
                ))}
              </div>
            ) : (
              <div role="list" aria-label={KEEP_RUNNING_WORDS.sessions} className="grid grid-cols-2" style={{ gap: 3 }} data-testid="keep-running-chips">
                {open.map((t) => <SessionChip key={t.id} tab={t} machine={machineOf(t)} kept={kept.has(t.id)} quiet={closingAll} theme={theme} />)}
              </div>
            )}
          </div>
        </DialogBody>
        {/* 2.1.3-beta.33 (lane V1, the Fable review of the released beta.32,
            finding 22; the approved "Notices and dialogs" mockup v1, its .btn
            and .btn--go): Close all and Cancel are bordered buttons, Keep
            running an outlined one in the brand colour (styles.css
            .kr-btn); Close all takes the danger tint while it is pointed at
            or has the keyboard. */}
        <DialogFooter plain left={<KeepRunningButton data-danger={closingAll ? '' : undefined} onClick={onCloseAll} onMouseEnter={() => setClosingAll(true)} onMouseLeave={() => setClosingAll(false)} onFocus={() => setClosingAll(true)} onBlur={() => setClosingAll(false)} testId="close-dialog-discard">{KEEP_RUNNING_WORDS.closeAll}</KeepRunningButton>}>
          <KeepRunningButton onClick={onCancel} testId="close-dialog-cancel">{KEEP_RUNNING_WORDS.cancel}</KeepRunningButton>
          <KeepRunningButton className="kr-btn--go" onClick={onKeepRunning} testId="close-dialog-save" autoFocus>{KEEP_RUNNING_WORDS.keepRunning}</KeepRunningButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
