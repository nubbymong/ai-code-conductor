import React, { useEffect, useMemo, useRef, useState } from 'react'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { sshKeepsRunning, updateKeepQuestion, type CloseDialogTab } from '../utils/closeDialogText'
import { NOTHING_KEPT, updateKeepCountsFrom, type UpdateKeepCounts } from '../../shared/update-keep'
import { PROVIDER_NAMES } from '../provider-names'
import { DEFAULT_PROVIDER_ID, type ProviderId } from '../../shared/providers/ids'

/**
 * 2.1.3-beta.32 (lane L15; planning #566 and #532's dialog uplift; the
 * approved "Notices and dialogs" mockup v1): Update and restart, and Close
 * the app, with sessions open. The mockup's words only (#565: a state and
 * 1-3 word actions, no sentence): its title (an update's with the version it
 * installs), how many run and how many are kept, each tab as a chip (its
 * assistant and machine, a kept mark on one that keeps running), counts
 * where there are many, and Close all, Cancel and Keep running (focused).
 * Keep running saves the sessions and goes on (what Save sessions did); Close
 * all closes them (Close sessions). A click on the dim does not close it;
 * Escape is Cancel. Its overlay and buttons keep CloseDialog's test ids
 * (close-dialog, -save, -discard, -cancel), which the real-app checks
 * (tests/e2e/remote-app-machine.spec.ts E4) press.
 */

/** A tab as the dialog reads it once, when it opens. */
export type KeepRunningTab = CloseDialogTab & { provider?: ProviderId; machineName?: string; sshConfig?: { detachable?: boolean; host?: string } }

export const KEEP_RUNNING_WORDS = Object.freeze({
  update: 'Update and restart',
  close: 'Close the app',
  running: 'running',
  kept: 'kept',
  closeAll: 'Close all',
  cancel: 'Cancel',
  keepRunning: 'Keep running',
  local: 'Local',
  sessions: 'Sessions',
})

/** More chips than this: counts by assistant and by machine instead. */
export const CHIPS_MAX = 8

/** The machine a tab runs on, by its own name: Local, else its machine's. */
export function tabMachine(t: KeepRunningTab): string {
  if (t.sessionType === 'local') return KEEP_RUNNING_WORDS.local
  return t.machineName?.trim() || t.sshConfig?.host?.trim() || 'SSH'
}

function tabHarness(t: KeepRunningTab): string {
  return PROVIDER_NAMES[t.provider ?? DEFAULT_PROVIDER_ID] ?? PROVIDER_NAMES[DEFAULT_PROVIDER_ID]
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

function counted(names: string[]): Array<[string, number]> {
  const m = new Map<string, number>()
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1)
  return [...m.entries()]
}

function LinkMark(): React.ReactElement {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 014 4l-1 1M9 11.5l-1 1a2.8 2.8 0 01-4-4l1-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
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
  const here = useKeptHere(mode, open)
  const [version, setVersion] = useState<string | null>(null)
  const [closingAll, setClosingAll] = useState(false)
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
  const title = mode === 'update' ? KEEP_RUNNING_WORDS.update : KEEP_RUNNING_WORDS.close
  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} testId="close-dialog">
      <DialogPanel width="w-[420px]" labelledBy="keep-running-title" panelRef={panelRef}>
        <DialogHeader
          titleId="keep-running-title"
          title={<span className="inline-flex items-center gap-2">{title}{version && <span className="rounded-full px-1.5 py-px text-[10.5px] font-medium" style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)' }} data-testid="keep-running-version">{version}</span>}</span>}
        />
        <DialogBody>
          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }} data-testid="keep-running-summary">
            <span><b style={{ color: 'var(--text-primary)' }}>{open.length}</b> {KEEP_RUNNING_WORDS.running}</span>
            {keptN !== null && keptN > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-px" style={{ background: 'var(--surface-sunken)' }} data-testid="keep-running-kept">
                <LinkMark /><b style={{ color: 'var(--text-primary)' }}>{keptN}</b> {KEEP_RUNNING_WORDS.kept}
              </span>
            )}
          </div>
          <div role="list" aria-label={KEEP_RUNNING_WORDS.sessions} className="mt-3 flex flex-wrap gap-1.5" data-testid="keep-running-chips" style={{ opacity: closingAll ? 0.5 : 1 }}>
            {many
              ? [...counted(open.map(tabHarness)), ...counted(open.map(tabMachine))].map(([name, n], i) => (
                  <span key={`${i}-${name}`} role="listitem" className="rounded-full px-2 py-px text-[11px]" style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)' }}>{`${name}, ${n}`}</span>
                ))
              : open.map((t) => {
                  const k = kept.has(t.id)
                  const label = [tabHarness(t), tabMachine(t), ...(k ? [KEEP_RUNNING_WORDS.kept] : [])].join(', ')
                  return (
                    <span key={t.id} role="listitem" title={label} aria-label={label} className="inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px]" style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)' }}>
                      {tabHarness(t)}<span style={{ color: 'var(--text-muted)' }}>{tabMachine(t)}</span>
                      {k && <span aria-label={KEEP_RUNNING_WORDS.kept} role="img" style={{ color: 'var(--brand)' }}><LinkMark /></span>}
                    </span>
                  )
                })}
          </div>
        </DialogBody>
        <DialogFooter left={<DialogButton variant={closingAll ? 'danger' : 'ghost'} onClick={onCloseAll} onMouseEnter={() => setClosingAll(true)} onMouseLeave={() => setClosingAll(false)} onFocus={() => setClosingAll(true)} onBlur={() => setClosingAll(false)} testId="close-dialog-discard">{KEEP_RUNNING_WORDS.closeAll}</DialogButton>}>
          <DialogButton variant="ghost" onClick={onCancel} testId="close-dialog-cancel">{KEEP_RUNNING_WORDS.cancel}</DialogButton>
          <DialogButton variant="primary" onClick={onKeepRunning} testId="close-dialog-save" autoFocus>{KEEP_RUNNING_WORDS.keepRunning}</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
