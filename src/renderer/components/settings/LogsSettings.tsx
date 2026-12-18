// Settings, General, Logs (2.1.3-beta.40, LOGS40 PR 4): the one group that holds every setting of the
// conversation index. It follows Sentinel and is built from the Settings parts (Section, Field, Toggle, a
// select) and ui/Dialog; it says words, not sentences.
//
//   Logging           the global switch (loggingEnabled)
//   Index <name>      one row for each assistant, from the registry (loggingOffProviders holds those turned off)
//   Index subagents   loggingSubagents (on unless false; a change applies to conversations started after)
//   Keep for          Forever, 1 year, 90 days, 30 days (loggingKeepDays; null is Forever)
//   Size              the index's size, and Reclaim space
//
// Keep for a SHORTER time deletes index rows, so it always asks first, naming how many conversations (read when
// the choice is made, not when the page opened; 0 is a count too), with Export first (exactly those), Delete
// (saves the time; the worker deletes in steps) and Cancel (the select stays where it was). A longer time, or
// Forever, saves at once. A count that is not known (the one-time conversation build is not done: the index says
// ready false, and its 0 is no count; or the read failed) is never asked on and never saved on: Keep for is off
// until it is known.
//
// What it reads: Size and the counts, when the group is on screen (a Settings page that is shown, General open:
// a hidden page's effects are let go and set up again at the show), and again when the worker says a build or a
// Keep for ended. Never at start, never on a timer.
import { useEffect, useRef, useState } from 'react'
import { Section, Field, Toggle } from '../SettingsPage'
import { ProviderMark } from '../sidebar/Badges'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../ui/Dialog'
import { PagePortal } from '../ui/PagePortal'
import { exportNames, runExport } from '../logs/useConversationActions'
import { countOf } from '../logs/list-words'
import { PROVIDER_NAMES } from '../../provider-names'
import { useOnChangeLayout } from '../../stores/paneOcclusionStore'
import type { AppSettings } from '../../stores/settingsStore'
import { PROVIDER_IDS } from '../../../shared/providers'
import { formatPictureBytes } from '../../../shared/pictures'
import { isKeepDays, savedKeepDays, type KeepDays, type LogsReclaim, type LogsStorage } from '../../../shared/logs-retention'

const KEEP_LABEL: Readonly<Record<KeepDays, string>> = { 365: '1 year', 90: '90 days', 30: '30 days' }
/** The choices in the order the select lists them: Forever first, then the shorter ones. */
const KEEP_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Forever' },
  ...([365, 90, 30] as const).map((d) => ({ value: String(d), label: KEEP_LABEL[d] })),
]
/** How long a choice keeps conversations: Forever is longest. */
const span = (days: KeepDays | null): number => days ?? Infinity

const BUTTON = 'px-2.5 py-1 text-xs rounded border border-surface1 bg-surface0 text-text hover:bg-surface1 transition-colors focus-ring-strong disabled:opacity-40 disabled:cursor-not-allowed'
const WORD = 'text-xs text-[var(--text-muted)]'

type LogsSettingsKeys = 'loggingEnabled' | 'loggingOffProviders' | 'loggingSubagents' | 'loggingKeepDays'

export interface LogsSettingsProps {
  settings: Pick<AppSettings, LogsSettingsKeys>
  save: (updates: Partial<AppSettings>) => Promise<void> | void
  /** The number of a link that names this group (0 when none): the group is scrolled into view, then onRevealed takes the ask back. */
  reveal: number
  onRevealed: () => void
}

/** What the page's Reclaim space did, in words. */
function reclaimWords(r: LogsReclaim | 'failed'): string {
  if (r === 'failed') return 'Failed'
  if ('noRoom' in r) return `Not enough room, needs ${formatPictureBytes(r.need)}`
  return `${formatPictureBytes(r.before)} \u2192 ${formatPictureBytes(r.after)}`
}

export function LogsSettings({ settings, save, reveal, onRevealed }: LogsSettingsProps) {
  const sectionRef = useRef<HTMLDivElement>(null)
  const [storage, setStorage] = useState<LogsStorage | null>(null)
  /** The counts are real: read, and the index's conversation build is done. */
  const known = storage !== null && storage.ready
  const [asked, setAsked] = useState<{ days: KeepDays; count: number } | null>(null)
  const [reclaiming, setReclaiming] = useState(false)
  const [reclaimed, setReclaimed] = useState('')

  // A link to this group (app:openSettings, section logs): scrolled into view once, then taken back.
  useOnChangeLayout(() => {
    if (reveal > 0) {
      sectionRef.current?.scrollIntoView({ block: 'start' })
      onRevealed()
    }
  }, [reveal])

  // Size and the counts: read when the group appears, and when the worker says a build or a Keep for ended.
  useEffect(() => {
    let live = true
    const read = () => { void window.electronAPI.logs2.storage().then((s) => { if (live) setStorage(s) }, () => {}) }
    read()
    const off = window.electronAPI.logs2.onNewMessages((e) => { if (e.built) read() })
    return () => { live = false; off() }
  }, [])

  const off = Array.isArray(settings.loggingOffProviders) ? (settings.loggingOffProviders as unknown[]).filter((x): x is string => typeof x === 'string') : []
  const keep = savedKeepDays(settings)

  const chooseKeep = async (value: string) => {
    if (!known) return // (the select is off then; a change that arrives all the same changes nothing)
    const n = Number(value)
    const days: KeepDays | null = value !== '' && isKeepDays(n) ? n : null
    if (span(days) >= span(keep)) { await save({ loggingKeepDays: days }); return }
    // Shorter: the count of this moment, which may be 0 (it asks all the same). A count that is not known saves nothing and asks nothing.
    try {
      const s = await window.electronAPI.logs2.storage()
      setStorage(s)
      if (!s.ready) return
      setAsked({ days: days as KeepDays, count: s.older[days as KeepDays] })
    } catch { /* no count: nothing is asked, nothing is saved */ }
  }

  const reclaim = async () => {
    if (reclaiming) return
    setReclaiming(true)
    setReclaimed('')
    try {
      const r = await window.electronAPI.logs2.reclaim()
      setReclaimed(reclaimWords(r))
      if (!('noRoom' in r)) setStorage((s) => (s ? { ...s, bytes: r.after } : s))
    } catch {
      setReclaimed(reclaimWords('failed'))
    } finally {
      setReclaiming(false)
    }
  }

  return (
    <>
      <Section ref={sectionRef} title="Logs" testId="settings-logs" icon={<path d="M2 3h12M2 6h10M2 9h12M2 12h8" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" />}>
        <Field label="Logging" testId="settings-logs-row-logging">
          <Toggle
            on={settings.loggingEnabled !== false}
            onClick={() => save({ loggingEnabled: settings.loggingEnabled === false })}
            label="Logging"
            asSwitch
            testId="settings-logs-switch-logging"
          />
        </Field>
        {PROVIDER_IDS.map((id) => {
          const on = !off.includes(id)
          return (
            <div key={id} className="flex items-center justify-between gap-4" data-testid={`settings-logs-row-${id}`}>
              <span className="text-sm text-text shrink-0 inline-flex items-center gap-2">
                <ProviderMark providerId={id} size={14} />
                {`Index ${PROVIDER_NAMES[id]}`}
              </span>
              <div className="flex-1 max-w-xs">
                <Toggle
                  on={on}
                  onClick={() => save({ loggingOffProviders: on ? [...off, id] : off.filter((x) => x !== id) })}
                  label={`Index ${PROVIDER_NAMES[id]}`}
                  asSwitch
                  testId={`settings-logs-switch-${id}`}
                />
              </div>
            </div>
          )
        })}
        <Field label="Index subagents" testId="settings-logs-row-subagents">
          <Toggle
            on={settings.loggingSubagents !== false}
            onClick={() => save({ loggingSubagents: settings.loggingSubagents === false })}
            label="Index subagents"
            asSwitch
            testId="settings-logs-switch-subagents"
          />
        </Field>
        <Field label="Keep for" testId="settings-logs-row-keep">
          <select
            value={keep === null ? '' : String(keep)}
            onChange={(e) => void chooseKeep(e.target.value)}
            aria-label="Keep for"
            disabled={!known}
            data-testid="settings-logs-keep"
            className="bg-crust/60 border border-surface0/80 rounded-lg px-3 py-2 text-sm text-text w-full focus-ring-strong focus:border-blue/50 transition-colors"
          >
            {KEEP_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Size" testId="settings-logs-row-size">
          <div className="flex items-center gap-3">
            <span className="text-sm text-text tabular-nums" data-testid="settings-logs-size">{storage ? formatPictureBytes(storage.bytes) : ''}</span>
            <button type="button" className={BUTTON} onClick={() => void reclaim()} disabled={reclaiming} data-testid="settings-logs-reclaim">Reclaim space</button>
            {reclaimed && <span className={WORD} role="status" data-testid="settings-logs-reclaimed">{reclaimed}</span>}
          </div>
        </Field>
      </Section>
      {asked && (
        <PagePortal>
          <KeepDialog days={asked.days} count={asked.count} onDelete={() => { void save({ loggingKeepDays: asked.days }); setAsked(null) }} onCancel={() => setAsked(null)} />
        </PagePortal>
      )}
    </>
  )
}

/** Keep for a shorter time: how many conversations it takes, Export first, Delete, Cancel. */
function KeepDialog({ days, count, onDelete, onCancel }: { days: KeepDays; count: number; onDelete: () => void; onCancel: () => void }) {
  const [word, setWord] = useState('')
  const [exporting, setExporting] = useState(false)
  useDialogEscape(onCancel)
  const exportFirst = () => {
    if (exporting) return
    setExporting(true)
    void runExport({ all: true, format: 'markdown', names: exportNames(), olderThanDays: days }, (w) => setWord(w)).finally(() => setExporting(false))
  }
  return (
    <DialogOverlay testId="settings-logs-keep-overlay">
      <DialogPanel labelledBy="settings-logs-keep-title" testId="settings-logs-keep-dialog">
        <DialogHeader title={`Keep for ${KEEP_LABEL[days]}`} titleId="settings-logs-keep-title" onClose={onCancel} />
        <DialogBody>
          <div className="text-sm text-text" data-testid="settings-logs-keep-count">{countOf(count, 'conversation')}</div>
          <div className={WORD}>{`Older than ${KEEP_LABEL[days]}`}</div>
        </DialogBody>
        <DialogFooter
          left={(
            <>
              <DialogButton onClick={exportFirst} disabled={exporting} testId="settings-logs-keep-export">Export first</DialogButton>
              {word && <span className={WORD} role="status" data-testid="settings-logs-keep-word">{word}</span>}
            </>
          )}
        >
          <DialogButton onClick={onCancel}>Cancel</DialogButton>
          <DialogButton variant="danger-solid" onClick={onDelete} disabled={exporting} testId="settings-logs-keep-delete">Delete</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
