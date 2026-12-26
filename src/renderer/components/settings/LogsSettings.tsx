// Settings, General, Logs (2.1.3-beta.40, LOGS40 PR 4): the one group that holds every setting of the
// conversation index. It follows Sentinel and is built from the Settings parts (Section, Field, Toggle, a
// select) and ui/Dialog; it says words, not sentences.
//
//   Logging           the global switch (loggingEnabled)
//   Index <name>      one row for each assistant IN USE (the Sentinel rows' rule), from the registry (loggingOffProviders
//                     holds those turned off; one that is turned off and not shown stays off)
//   Index subagents   loggingSubagents (on unless false; a change applies to sessions started after)
//   Keep for          Forever, 1 year, 90 days, 30 days (loggingKeepDays; null is Forever)
//   Size              the index's size, Reclaim space and Delete all
//   Old terminal logs what earlier betas recorded, only while those files exist: their size and Delete, asked once in
//                     place (the same delete page 2 of "after an update" has; no window asks about them)
//
// With Logging off nothing is indexed, so the rows that would read as still working (the Index rows, Index
// subagents, Keep for) are not drawn, as Session Watchdog does not draw its options when it is off. Size stays,
// with Reclaim space and Delete all: the Logs page cannot be opened while Logging is off, and what was kept is
// still on the disk. They work when Logging was turned off in THIS run (the log service keeps running until the app
// quits). When the app was STARTED with Logging off there is no log service at all (main answers with `closed`): Size is
// the size of the index files, which main reads itself, Delete all empties them (its dialog says All conversations:
// no count is known), and Reclaim space is not drawn, as there is nothing open to compact. That run stays dark
// whatever the Logging switch says, so a failed read is a real failure and says Unavailable in the danger colour.
//
// Keep for a SHORTER time deletes index rows, so it always asks first, naming how many conversations (read when
// the choice is made, not when the page opened; 0 is a count too), with Export first (exactly those), Delete
// (saves the time; the worker deletes in steps) and Cancel (the select stays where it was). A longer time, or
// Forever, saves at once. A count that is not known (the one-time conversation build is not done: the index says
// ready false, and its 0 is no count; or the read failed) is never asked on and never saved on: Keep for is off
// until it is known. An arrow on the closed select opens its list, as a change on each press would ask about 1 year
// on the way to 30 days.
//
// What it reads: Size and the counts, when the group is on screen (a Settings page that is shown, General open:
// a hidden page's effects are let go and set up again at the show), and again when the worker says a build or a
// Keep for ended. Never at start, never on a timer.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Section, Field, Toggle } from '../SettingsPage'
import { ProviderMark } from '../sidebar/Badges'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../ui/Dialog'
import { PagePortal } from '../ui/PagePortal'
import { WaitEdge } from '../ui/Waiting'
import { DeleteDialog, type DeleteRefusal } from '../logs/DeleteDialog'
import { exportNames, isBadWord, runExport } from '../logs/useConversationActions'
import { countOf, numOf } from '../logs/list-words'
import { PROVIDER_NAMES } from '../../provider-names'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useOnChange, useOnChangeLayout } from '../../stores/paneOcclusionStore'
import { restartLogging, useLoggingNow, useOnLoggingBack } from '../../lib/logging-service'
import type { AppSettings } from '../../stores/settingsStore'
import { PROVIDER_IDS } from '../../../shared/providers'
import { formatLogBytes, isKeepDays, savedKeepDays, type KeepDays, type LogsReclaim, type LogsStorage } from '../../../shared/logs-retention'

const KEEP_LABEL: Readonly<Record<KeepDays, string>> = { 365: '1 year', 90: '90 days', 30: '30 days' }
/** The choices in the order the select lists them: Forever first, then the shorter ones. */
const KEEP_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Forever' },
  ...([365, 90, 30] as const).map((d) => ({ value: String(d), label: KEEP_LABEL[d] })),
]
/** How long a choice keeps conversations: Forever is longest. */
const span = (days: KeepDays | null): number => days ?? Infinity

const BUTTON = 'px-2.5 py-1 text-xs rounded border border-surface1 bg-surface0 text-text hover:bg-surface1 transition-colors focus-ring-strong whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed'
const WORD = 'text-xs text-[var(--text-muted)]'
const BAD: React.CSSProperties = { color: 'var(--status-danger)' }

type LogsSettingsKeys = 'loggingEnabled' | 'loggingOffProviders' | 'loggingSubagents' | 'loggingKeepDays'

export interface LogsSettingsProps {
  settings: Pick<AppSettings, LogsSettingsKeys>
  /** The assistants in use (provider ids), by the rule Sentinel's rows use: the Index rows are theirs. */
  inUse: readonly string[]
  save: (updates: Partial<AppSettings>) => Promise<void> | void
  /** The number of a link that names this group (0 when none): the group is scrolled into view, then onRevealed takes the ask back. */
  reveal: number
  onRevealed: () => void
}

/** A word and whether it says something did not work (drawn in the danger colour, kept apart by data-tone). */
interface Said { word: string; bad: boolean }
const NOTHING: Said = { word: '', bad: false }

/** What Reclaim space did, in words. */
function reclaimWords(r: LogsReclaim): Said {
  if ('noRoom' in r) return { word: `Not enough room, needs ${formatLogBytes(r.need)}`, bad: true }
  return { word: `Freed ${formatLogBytes(Math.max(0, r.before - r.after))}`, bad: false }
}

/** What the index said: its answer, that it could not be read, or nothing yet. */
type Read = LogsStorage | 'failed' | null

/** An arrow on the closed select opens its list (where the browser can), so the key does not commit a choice on each press. */
function openListOnArrow(e: KeyboardEvent<HTMLSelectElement>): void {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const el = e.currentTarget as HTMLSelectElement & { showPicker?: () => void }
  if (typeof el.showPicker !== 'function') return
  try {
    el.showPicker()
    e.preventDefault()
  } catch { /* the list cannot be opened by script just now: the key does what it always did */ }
}

export function LogsSettings({ settings, inUse, save, reveal, onRevealed }: LogsSettingsProps) {
  const sectionRef = useRef<HTMLDivElement>(null)
  const [storage, setStorage] = useState<Read>(null)
  const [asked, setAsked] = useState<{ days: KeepDays; count: number } | null>(null)
  const [deleting, setDeleting] = useState<{ busy: boolean; failed: DeleteRefusal | null } | null>(null)
  const [reclaiming, setReclaiming] = useState(false)
  const [said, setSaid] = useState<Said>(NOTHING)
  // The old terminal logs of earlier betas: their size while the files exist, and where the delete stands.
  const [old, setOld] = useState(0)
  const [oldStep, setOldStep] = useState<'ask' | 'sure' | 'busy'>('ask')
  const [oldFailed, setOldFailed] = useState(false)
  const read = storage && storage !== 'failed' ? storage : null // (an answer that is not a size is no size)
  /** The counts are real: read, and the index's conversation build is done. */
  const known = read !== null && read.ready
  const loggingOn = settings.loggingEnabled !== false
  // WAIT42 PR 4: a Transcripts that does not answer, or is restarting, is said on the Size line (the Services row's own state, so the two never
  // disagree), what needs the index is off meanwhile, and the size is read again when it listens.
  const logging = useLoggingNow()
  const silent = logging === 'not-answering' || logging === 'restarting'

  // A link to this group (app:openSettings, section logs): scrolled into view once, focus on its first control, then the ask is taken back.
  useOnChangeLayout(() => {
    if (reveal > 0) {
      sectionRef.current?.scrollIntoView({ block: 'start' })
      sectionRef.current?.querySelector<HTMLElement>('[data-testid="settings-logs-switch-logging"]')?.focus({ preventScroll: true })
      onRevealed()
    }
  }, [reveal])

  // Size and the counts: read when the group appears, and when the worker says a build or a Keep for ended.
  const alive = useRef(false)
  const ask = useCallback(() => {
    void window.electronAPI.logs2.storage().then(
      (s) => { if (alive.current) setStorage(s) },
      () => { if (alive.current) setStorage('failed') },
    )
  }, [])
  const askOld = useCallback(async (): Promise<number> => {
    const bytes = await window.electronAPI.logsWipe.detect().then((d) => (d.present ? d.totalBytes : 0))
    if (alive.current) setOld(bytes)
    return bytes
  }, [])
  const deleteOld = async () => {
    setOldStep('busy')
    setOldFailed(false)
    try {
      await window.electronAPI.logsWipe.confirm()
      // What is left is what is said: a file in use stays.
      if ((await askOld()) > 0 && alive.current) setOldFailed(true)
    } catch {
      if (alive.current) setOldFailed(true)
    }
    if (alive.current) setOldStep('ask')
  }
  useOnLoggingBack(ask)
  useEffect(() => {
    alive.current = true
    ask()
    // A look that does not answer leaves the line out.
    void askOld().catch(() => undefined)
    const off = window.electronAPI.logs2.onNewMessages((e) => { if (e.built) ask() })
    return () => { alive.current = false; off() }
  }, [ask])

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
    setSaid(NOTHING)
    try {
      const r = await window.electronAPI.logs2.reclaim()
      setSaid(reclaimWords(r))
      if (!('noRoom' in r)) setStorage((s) => (s && s !== 'failed' ? { ...s, bytes: r.after } : s))
    } catch {
      setSaid({ word: 'Failed', bad: true })
    } finally {
      setReclaiming(false)
    }
  }

  const deleteAll = async () => {
    if (!deleting || deleting.busy) return
    setDeleting({ busy: true, failed: null })
    try {
      await window.electronAPI.logs2.clearAll()
      setDeleting(null)
      setSaid(NOTHING)
      ask()
    } catch {
      setDeleting({ busy: false, failed: 'failed' })
      ask() // (what a stopped delete left is the Size under the dialog when it closes: a file in use leaves a tail)
    }
  }

  const sizeBad = storage === 'failed' && !silent
  return (
    <>
      <Section ref={sectionRef} title="Transcripts" hover="Logs before 2.1.3" testId="settings-logs" icon={<path d="M2 3h12M2 6h10M2 9h12M2 12h8" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" />}>
        <Field label="Indexing" testId="settings-logs-row-logging">
          <Toggle
            on={loggingOn}
            onClick={() => save({ loggingEnabled: settings.loggingEnabled === false })}
            label="Indexing"
            asSwitch
            testId="settings-logs-switch-logging"
          />
        </Field>
        {loggingOn && PROVIDER_IDS.filter((id) => inUse.includes(id)).map((id) => {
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
        {loggingOn && (
          <Field label="Index subagents" testId="settings-logs-row-subagents">
            <Toggle
              on={settings.loggingSubagents !== false}
              onClick={() => save({ loggingSubagents: settings.loggingSubagents === false })}
              label="Index subagents"
              asSwitch
              testId="settings-logs-switch-subagents"
            />
          </Field>
        )}
        {loggingOn && (
          <Field label="Keep for" testId="settings-logs-row-keep">
            <select
              value={keep === null ? '' : String(keep)}
              onChange={(e) => void chooseKeep(e.target.value)}
              onKeyDown={openListOnArrow}
              aria-label="Keep for"
              disabled={!known || silent}
              data-testid="settings-logs-keep"
              className="bg-crust/60 border border-surface0/80 rounded-lg px-3 py-2 text-sm text-text w-full focus-ring-strong focus:border-blue/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {KEEP_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
        )}
        <Field label="Size" testId="settings-logs-row-size">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-sm text-text tabular-nums" style={sizeBad ? BAD : undefined} data-tone={sizeBad ? 'bad' : undefined} data-testid="settings-logs-size">
              {logging === 'not-answering' ? 'Not answering' : logging === 'restarting' ? <span className="relative"><WaitEdge word="Restarting" appearAfterMs={0} testId="settings-logs-restarting-wait" /></span> : read ? formatLogBytes(read.bytes) : sizeBad ? 'Unavailable' : ''}
            </span>
            {logging === 'not-answering' && <button type="button" className={BUTTON} onClick={restartLogging} data-testid="settings-logs-restart">Restart</button>}
            {!read?.closed && <button type="button" className={BUTTON} onClick={() => void reclaim()} disabled={read === null || silent || reclaiming} data-testid="settings-logs-reclaim">Reclaim space</button>}
            <button type="button" className={BUTTON} style={BAD} onClick={() => setDeleting({ busy: false, failed: null })} disabled={read === null || silent || deleting !== null} data-testid="settings-logs-delete-all">Delete all</button>
            {/* the place for the word is always on the page, so a screen reader announces it when it comes */}
            <span className={WORD} style={said.bad ? BAD : undefined} role="status" data-tone={said.bad ? 'bad' : undefined} data-testid="settings-logs-reclaimed">{reclaiming ? <span className="relative"><WaitEdge word="Reclaiming" appearAfterMs={0} testId="settings-logs-reclaim-wait" /></span> : said.word}</span>
          </div>
        </Field>
        {old > 0 && (
          <Field label="Old terminal logs" testId="settings-logs-row-old">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-sm text-text tabular-nums" data-testid="settings-logs-old-size">{formatLogBytes(old)}</span>
              {oldStep === 'ask' && <button type="button" className={BUTTON} style={BAD} onClick={() => setOldStep('sure')} data-testid="settings-logs-old-delete">Delete</button>}
              {oldStep === 'sure' && (
                <>
                  <button type="button" className={BUTTON} style={BAD} onClick={() => void deleteOld()} data-testid="settings-logs-old-sure">{`Delete ${formatLogBytes(old)}`}</button>
                  <button type="button" className={BUTTON} onClick={() => setOldStep('ask')} data-testid="settings-logs-old-cancel">Cancel</button>
                </>
              )}
              {oldStep === 'busy' && <span className="relative"><WaitEdge word="Deleting" appearAfterMs={0} testId="settings-logs-old-wait" /></span>}
              <span className={WORD} style={BAD} role="status" data-testid="settings-logs-old-word">{oldFailed && oldStep === 'ask' ? 'Not deleted' : ''}</span>
            </div>
          </Field>
        )}
      </Section>
      {asked && (
        <PagePortal>
          <KeepDialog days={asked.days} count={asked.count} onDelete={() => { void save({ loggingKeepDays: asked.days }); setAsked(null) }} onCancel={() => setAsked(null)} />
        </PagePortal>
      )}
      {deleting && (
        <PagePortal>
          <DeleteDialog
            all
            name={known && read ? countOf(read.conversations, 'conversation') : 'All conversations'}
            busy={deleting.busy}
            failed={deleting.failed}
            onConfirm={() => void deleteAll()}
            onCancel={() => { if (!deleting.busy) setDeleting(null) }}
          />
        </PagePortal>
      )}
    </>
  )
}

/** Keep for a shorter time: how many conversations it takes, Export first, Delete (Delete anyway after an export that left some out), Cancel. */
function KeepDialog({ days, count, onDelete, onCancel }: { days: KeepDays; count: number; onDelete: () => void; onCancel: () => void }) {
  const [said, setSaid] = useState<Said>(NOTHING)
  const [exporting, setExporting] = useState(false)
  /** What the last export that ran to its end left out, said: '' when nothing. */
  const [missed, setMissed] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  // Modal: Escape and Cancel are off while an export runs (its word would be lost), Tab stays inside, and focus goes back to Keep for.
  useDialogEscape(onCancel, !exporting)
  useFocusTrap(panelRef, true)
  // The trap puts focus on the first control (the close glyph); Cancel is the safe place to start, never the red Delete.
  useOnChange(() => { cancelRef.current?.focus() }, [])
  const exportFirst = () => {
    if (exporting) return
    setExporting(true)
    void runExport(
      { all: true, format: 'markdown', names: exportNames(), olderThanDays: days },
      (word, how) => setSaid({ word, bad: how?.bad ?? isBadWord(word) }),
    ).then((res) => {
      if (res && !('written' in res)) { if (missed) setSaid({ word: missed, bad: true }); return } // cancelled, or another one runs: what the last one left out stands
      const n = res ? res.failed ?? 0 : count
      const word = n === 0 ? '' : `${res ? `${numOf(res.written)} saved, ` : ''}${numOf(n)} not exported`
      setMissed(word)
      if (word) setSaid({ word, bad: true })
    }).finally(() => setExporting(false))
  }
  return (
    <DialogOverlay testId="settings-logs-keep-overlay">
      <DialogPanel labelledBy="settings-logs-keep-title" testId="settings-logs-keep-dialog" panelRef={panelRef}>
        <DialogHeader title={`Keep for ${KEEP_LABEL[days]}`} titleId="settings-logs-keep-title" onClose={exporting ? undefined : onCancel} />
        <DialogBody>
          <div className="text-sm" style={{ color: 'var(--text-primary)' }} data-testid="settings-logs-keep-count">{`${countOf(count, 'conversation')} older`}</div>
        </DialogBody>
        <DialogFooter
          left={(
            <>
              <DialogButton onClick={exportFirst} disabled={exporting} className="relative overflow-hidden" testId="settings-logs-keep-export">
                Export first
                {exporting && <WaitEdge word="Exporting" showWord={false} appearAfterMs={0} testId="settings-logs-export-wait" />}
              </DialogButton>
              <span className={WORD} style={said.bad ? BAD : undefined} role="status" data-tone={said.bad ? 'bad' : undefined} data-testid="settings-logs-keep-word">{said.word}</span>
            </>
          )}
        >
          <DialogButton ref={cancelRef} onClick={onCancel} disabled={exporting}>Cancel</DialogButton>
          <DialogButton variant="danger-solid" onClick={onDelete} disabled={exporting} testId="settings-logs-keep-delete">{missed ? 'Delete anyway' : 'Delete'}</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
