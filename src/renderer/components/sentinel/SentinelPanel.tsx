import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSentinelStore } from '../../stores/sentinelStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'
import { sentinelCodexAccountChoices, useProviderAccountsStore } from '../../stores/providerAccountsStore'
import type { AccountsSnapshot } from '../../../shared/providers'
import {
  SENTINEL_ACCOUNT_SETTING, SENTINEL_HARNESS_NAME,
  type SentinelFinding, type SentinelHarnessRecord, type SentinelProvider, type SentinelStateSnapshot,
} from '../../../shared/sentinel-types'
import {
  failWords, harnessFindings, harnessLabel, harnessNotChecked, harnessRecord, harnessResult, harnessRunning, modelsTone, modelsWord,
} from '../../../shared/sentinel-result'
import { formatFindingText, formatSentinelReportText, surfaceLabel } from './sentinel-report-text'
import { sentinelAccountRows, sentinelOffer, sentinelOfferTip, useSentinelLedger, type SentinelAccountRow } from './sentinelAccounts'
import { SENTINEL_CSS } from './sentinelCss'
import { SERVICES_CSS } from '../services/servicesCss'
import { DotsButton, ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import { sentinelHeadMenu } from './sentinelMenu'
import { useOverlayFrame } from '../services/useOverlayFrame'
import { HarnessPill } from '../sidebar/Badges'
import { ResetHours, RowDot, RowName, SharePill, useRowColour } from '../switch-account/SwitchRows'

// 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577; the owner: "We should probably uplift the
// sentinel UX as well to align with services location/format"): Sentinel
// opens where Services opens, in the same frame (services/useOverlayFrame,
// services/servicesCss), from its part in the title bar's AI Code Conductor
// group, or from an assistant's mark with that assistant's row open. One row
// for each assistant in use (Claude Code, Codex): its mark, name, version,
// one result and a chevron. Open, a row shows why its check could not run
// (with Use <account> when another account can), its findings, its checks and
// the account it ran on. States, not sentences. It never opens itself.

/** The overlay's width: the Services frame's. */
const SENTINEL_W = 380

/** What a press may land on without closing it: the part and the marks
 *  that open it, and a menu of it beside it. */
const SENTINEL_KEEP = ['[data-sentinel-part]', '[data-sen-mark]', '[data-item-menu]'] as const

/** The accounts each assistant's Settings select lists (null: every one of
 *  its accounts): Codex's, the ones a check may run on unattended. */
const SENTINEL_OFFERED: Readonly<Record<SentinelProvider, (snapshot: AccountsSnapshot | null) => string[] | null>> = {
  claude: () => null,
  codex: (snapshot) => sentinelCodexAccountChoices(snapshot).map((a) => a.id),
}

/** Auto picks only the primary sign-in on a Mac for these (main's own rule),
 *  so a row offers no other there. */
const PRIMARY_ONLY_ON_MAC: Readonly<Record<SentinelProvider, boolean>> = { claude: true, codex: false }

const SEVERITY_WORD: Readonly<Record<SentinelFinding['severity'], string>> = { high: 'Breaking', warn: 'Warning', info: 'Info' }

/** A time as the Checks group says it: 14:02. */
function clock(at: number): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** The account set in Settings for an assistant, while it is still one its
 *  select lists; else none (Auto). */
function setAccount(settings: object, h: SentinelProvider, rows: readonly SentinelAccountRow[]): string | null {
  const v = (settings as Record<string, unknown>)[SENTINEL_ACCOUNT_SETTING[h]]
  return typeof v === 'string' && rows.some((r) => r.id === v) ? v : null
}

interface Props {
  open: boolean
  onClose: () => void
  /** The part it opened from: Escape gives focus back to it. */
  returnFocusTo?: React.RefObject<HTMLElement | null>
  /** The assistants in use, in the title bar's order (SentinelDot useSentinelInUse). */
  inUse: readonly SentinelProvider[]
}

export default function SentinelPanel({ open, onClose, returnFocusTo, inUse }: Props) {
  // Over the native panes while open, as Services is.
  useMenuOccludesNativePanes(open)
  const snap = useSentinelStore((s) => s.snap)
  const focus = useSentinelStore((s) => s.focus)
  const settings = useSettingsStore((s) => s.settings)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const ref = useRef<HTMLDivElement>(null)
  const rerunRef = useRef<HTMLButtonElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ items: MenuEntry[]; at: HTMLElement } | null>(null)
  const [openRow, setOpenRow] = useState<SentinelProvider | null>(null)
  const [openEv, setOpenEv] = useState<string | null>(null)
  const [pressed, setPressed] = useState(false)
  const [note, setNote] = useState<{ text: string; ok: boolean; seq: number } | null>(null)
  const [noteOn, setNoteOn] = useState(false)
  const [more, setMore] = useState(false)
  const noteSeq = useRef(0)
  const noteTimer = useRef<number | null>(null)

  const closeMenu = useCallback(() => setMenu(null), [])
  const { entered, escape } = useOverlayFrame({ open, onClose, returnFocusTo, panelRef: ref, keep: SENTINEL_KEEP, menuOpen: !!menu, closeMenu })

  // Opened from an assistant's mark: that row opens (at each press of a mark).
  const focusSeq = focus?.seq ?? 0
  const focusHarness = focus?.harness ?? null
  useEffect(() => {
    if (!focusHarness) return
    setOpenRow(focusHarness)
    setOpenEv(null)
  }, [focusSeq, focusHarness])

  // The opened row comes into view, once it has opened.
  useEffect(() => {
    if (!openRow) return
    const t = window.setTimeout(() => {
      const row = ref.current?.querySelector<HTMLElement>(`[data-sen-h="${openRow}"]`)
      const sc = scrollRef.current
      if (!row || !sc || typeof sc.scrollTo !== 'function') return
      const c = row.getBoundingClientRect()
      const s = sc.getBoundingClientRect()
      const over = c.bottom - (s.bottom - 12)
      if (over > 0) sc.scrollTo({ top: sc.scrollTop + Math.min(over, c.top - s.top - 4), behavior: 'smooth' })
    }, 260)
    return () => window.clearTimeout(t)
  }, [openRow])

  useEffect(() => () => { if (noteTimer.current != null) window.clearTimeout(noteTimer.current) }, [])
  const say = useCallback((text: string, ok = true) => {
    setNote({ text, ok, seq: ++noteSeq.current })
    setNoteOn(true)
    if (noteTimer.current != null) window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setNoteOn(false), 2200)
  }, [])
  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      say('Copied')
    } catch {
      say('Not copied', false)
    }
  }, [say])
  // Dismiss: gone from the list and the count, kept in the file so the same quote never comes back.
  // True when main took it; the row says which in the head's note, and a row that asked for the focus back needs to know.
  const dismiss = useCallback(async (f: SentinelFinding): Promise<boolean> => {
    try {
      await window.electronAPI.sentinel.setStatus(f.id, 'dismissed')
      say('Dismissed')
      return true
    } catch {
      say('Not dismissed', false)
      return false
    }
  }, [say])

  // The sections scroll under the head: a fade while more is below.
  const measure = useCallback(() => {
    const sc = scrollRef.current
    setMore(!!sc && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1)
  }, [])
  useEffect(() => {
    window.addEventListener('resize', measure)
    const sc = scrollRef.current
    const watch = sc && typeof ResizeObserver === 'function' ? new ResizeObserver(() => measure()) : null
    if (sc && watch) {
      watch.observe(sc)
      for (const child of Array.from(sc.children)) watch.observe(child)
    }
    return () => {
      window.removeEventListener('resize', measure)
      watch?.disconnect()
    }
  }, [measure])

  // The accounts, read only while it is open.
  const items = useSentinelLedger(open)
  const accounts = useMemo(() => {
    const now = Date.now()
    const out: Partial<Record<SentinelProvider, SentinelAccountRow[]>> = {}
    for (const h of inUse) out[h] = sentinelAccountRows(items, h, SENTINEL_OFFERED[h](snapshot), now)
    return out
  }, [items, inUse, snapshot])
  const isMac = window.electronPlatform === 'darwin'

  const running = inUse.some((h) => harnessRunning(snap, h))
  const busy = pressed || running

  // A Re-run is answered at once and runs in main: once its check has run
  // and ended, a check that checked every assistant it asked for says so.
  const asked = useRef<{ of: readonly SentinelProvider[]; ran: boolean } | null>(null)
  useEffect(() => {
    const a = asked.current
    if (!a) return
    if (running) { a.ran = true; return }
    if (!a.ran) return
    asked.current = null
    if (a.of.every((h) => !harnessNotChecked(snap, h))) say('Checked')
  }, [running, snap, say])

  // Re-run: every assistant in use, or one (Use <account>).
  const rerun = useCallback(async (only: SentinelProvider | null) => {
    setPressed(true)
    asked.current = { of: only ? [only] : inUse, ran: false }
    try {
      await window.electronAPI.sentinel.rerun(only ?? undefined)
    } catch {
      asked.current = null
      say('Not checked', false)
    } finally {
      setPressed(false)
    }
  }, [inUse, say])

  // Use <account>: the set choice moves to it first (Settings shows it), then
  // that assistant is checked again. The action goes while its row runs, so
  // the focus moves to Re-run.
  const use = useCallback(async (h: SentinelProvider, to: string) => {
    if (busy) return
    if (ref.current?.contains(document.activeElement)) rerunRef.current?.focus({ preventScroll: true })
    try {
      await updateSettings({ [SENTINEL_ACCOUNT_SETTING[h]]: to })
    } catch {
      say('Not saved', false)
      return
    }
    await rerun(h)
  }, [busy, updateSettings, rerun, say])

  const toggleRow = (h: SentinelProvider) => {
    setMenu(null)
    setOpenEv(null)
    setOpenRow((k) => (k === h ? null : h))
  }

  // A press on the dots of the open menu closes it (the one menu part).
  const openMenu = (button: HTMLElement) => {
    if (menu) { setMenu(null); return }
    setMenu({
      items: sentinelHeadMenu({
        copyReport: () => { void copy(formatSentinelReportText(snap, inUse, { first: openRow })) },
        openLogs: () => { void Promise.resolve().then(() => window.electronAPI.debug?.openFolder?.()).catch(() => say('Not opened', false)) },
      }),
      at: button,
    })
  }

  return (
    <>
      <style>{SERVICES_CSS}{SENTINEL_CSS}</style>
      <div
        ref={ref}
        role="dialog"
        aria-label="Sentinel"
        tabIndex={-1}
        className="svc-panel sen-panel"
        data-testid="sentinel-panel"
        data-view="simple"
        data-open={entered ? 'true' : 'false'}
        data-running={busy ? '' : undefined}
        inert={!entered}
        style={{ left: `calc(100% - ${SENTINEL_W}px)` }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          // Prevented too, so no other listener acts on it.
          e.preventDefault()
          escape()
        }}
      >
        <div className="svc-a">
          <div className="svc-head">
            <span className="sen-title">Sentinel</span>
            <div className="svc-note" role="status" aria-live="polite" data-on={noteOn ? '' : undefined}>
              <span className="svc-note-in" data-testid="sentinel-note" data-tick={note?.ok ? '' : undefined}>
                {note?.ok ? <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" /></svg> : null}
                <span key={note?.seq ?? 0} className="svc-note-t">{note?.text ?? ''}</span>
              </span>
            </div>
            <button type="button" ref={rerunRef} className="svc-act" aria-busy={busy ? 'true' : undefined} data-testid="sentinel-rerun" onClick={() => { if (!busy) void rerun(null) }}>Re-run</button>
            <DotsButton label="Sentinel actions" expanded={!!menu} onOpen={openMenu} testId="sentinel-panel-menu" />
          </div>
          <div className="svc-scroll" ref={scrollRef} data-more={more ? '' : undefined} onScroll={measure}>
            <section className="svc-sec" aria-label="Assistants">
              <div className="svc-tray">
                {inUse.map((h) => (
                  <HarnessRow
                    key={h}
                    h={h}
                    snap={snap}
                    open={openRow === h}
                    openEv={openEv}
                    rows={accounts[h] ?? []}
                    setId={setAccount(settings, h, accounts[h] ?? [])}
                    primaryOnly={isMac && PRIMARY_ONLY_ON_MAC[h]}
                    onToggle={() => toggleRow(h)}
                    onEvidence={(id) => setOpenEv((k) => (k === id ? null : id))}
                    onCopy={(f) => { void copy(formatFindingText(f)) }}
                    onDismiss={dismiss}
                    onUse={(to) => { void use(h, to) }}
                  />
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
      {menu && <ItemMenu label="Sentinel actions" items={menu.items} at={menu.at} onClose={closeMenu} testId="services-menu" />}
    </>
  )
}

/** One assistant's row: its line, and what stands behind its result. */
function HarnessRow({ h, snap, open, openEv, rows, setId, primaryOnly, onToggle, onEvidence, onCopy, onDismiss, onUse }: {
  h: SentinelProvider
  snap: SentinelStateSnapshot | null
  open: boolean
  openEv: string | null
  rows: readonly SentinelAccountRow[]
  setId: string | null
  primaryOnly: boolean
  onToggle: () => void
  onEvidence: (id: string) => void
  onCopy: (f: SentinelFinding) => void
  onDismiss: (f: SentinelFinding) => Promise<boolean>
  onUse: (to: string) => void
}) {
  const colour = useRowColour()
  const r = harnessRecord(snap, h)
  const result = harnessResult(snap, h)
  const findings = harnessFindings(snap, h)
  const counted = result.high + result.warn + result.info
  const why = failWords(r?.failed)
  const offer = sentinelOffer(rows, r, setId, primaryOnly)
  const ranOn = r?.account ?? null
  const acct = ranOn ? rows.find((x) => x.id === ranOn.id) ?? null : null
  const name = SENTINEL_HARNESS_NAME[h]
  const detail = `sen-d-${h}`
  // The findings go inert while their assistant checks: a control of them that holds the focus then would lose it to the
  // page (and Escape with it), so the focus goes to the assistant's row first, the way Use sends it to Re-run.
  const findingsRef = useRef<HTMLDivElement>(null)
  const checking = result.state === 'busy'
  useLayoutEffect(() => {
    const group = findingsRef.current
    if (!checking || !group || !group.contains(document.activeElement)) return
    group.closest('[data-sen-h]')?.querySelector<HTMLElement>('.svc-line')?.focus({ preventScroll: true })
  }, [checking])
  return (
    <div className="svc-row sen-h" data-sen-h={h} data-state={result.state} aria-current={open ? 'true' : undefined} data-testid={`sentinel-row-${h}`}>
      <button type="button" className="svc-line" aria-expanded={open} aria-controls={detail} aria-label={`${harnessLabel(snap, h)}, ${result.word}`} onClick={onToggle} data-testid={`sentinel-row-${h}-toggle`}>
        <HarnessPill harness={h} decorative mark />
        <span className="svc-name" title={name}>{name}</span>
        {r?.installed ? <span className="sen-ver svc-meta" title="Installed">{r.installed}</span> : null}
        <span className="svc-st" data-tone={result.state} role="img" aria-label={result.word} title={result.word} data-testid={`sentinel-row-${h}-state`}>
          <span className="svc-st-in"><span className="svc-dot" /><span className="svc-st-w">{result.word}</span></span>
        </span>
        <span className="svc-exp" aria-hidden="true"><svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></span>
      </button>
      <div className="svc-fold" data-open={open ? 'true' : 'false'}>
        <div>
          <div className="sen-detail" id={detail} inert={!open} data-testid={`sentinel-row-${h}-detail`}>
            {why ? (
              <div className="svc-why" data-testid={`sentinel-row-${h}-why`}>
                <span className="svc-why-t svc-meta" data-reason>{why}</span>
                {offer ? (
                  <button
                    type="button"
                    className="svc-act sen-offer"
                    style={{ ['--id' as string]: colour(offer) } as React.CSSProperties}
                    aria-label={`Use ${offer.name}`}
                    title={sentinelOfferTip(offer)}
                    data-testid={`sentinel-row-${h}-use`}
                    onClick={() => onUse(offer.id)}
                  >
                    <span>Use</span><span className="sen-offer-dot" aria-hidden="true" /><span className="sen-offer-n">{offer.name}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
            {findings.length > 0 ? (
              <div ref={findingsRef} className="svc-use-g sen-g" role="group" aria-label="Findings" inert={checking} data-testid={`sentinel-row-${h}-findings`}>
                <div className="sen-g-head"><span className="svc-use-l">Findings</span><span className="sen-g-n svc-meta" data-testid={`sentinel-row-${h}-count`}>{counted}</span></div>
                {findings.map((f) => (
                  <Finding key={f.id} f={f} h={h} evOpen={openEv === f.id} onEvidence={() => onEvidence(f.id)} onCopy={() => onCopy(f)} onDismiss={() => onDismiss(f)} />
                ))}
              </div>
            ) : null}
            {r ? <Checks r={r} findings={findings} /> : null}
            {ranOn && acct ? (
              <div className="sen-acct-line" data-testid={`sentinel-row-${h}-account`}>
                <span className="svc-use-l">Account</span>
                <RowDot colour={colour(acct)} />
                <RowName row={{ name: acct.name, role: ranOn.auto ? 'Auto' : null }} />
                <span className="sen-use">
                  <SharePill row={acct} />
                  <span data-sen-hours><ResetHours row={acct} /></span>
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

/** A finding: its severity, its name, Mute, Dismiss, and the chevron for what was found. */
function Finding({ f, h, evOpen, onEvidence, onCopy, onDismiss }: { f: SentinelFinding; h: SentinelProvider; evOpen: boolean; onEvidence: () => void; onCopy: () => void; onDismiss: () => Promise<boolean> }) {
  const muted = f.status === 'muted'
  const at = surfaceLabel(f.surface, h)
  const ev = `sen-ev-${f.id}`
  const mute = () => { void Promise.resolve().then(() => window.electronAPI.sentinel.setStatus(f.id, muted ? 'open' : 'muted')).catch(() => {}) }
  // Dismiss takes its row (and so its own button) away: the focus moves on first, as Use moves it to Re-run, to
  // the next finding's Dismiss, else the previous one's, else the assistant's row. Only when the press is on the focused button.
  // Main refusing it leaves this row in place: the focus goes back to its own Dismiss (a press of Enter again must not
  // dismiss the neighbour, which cannot be undone), unless it has been moved on since.
  const dismiss = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const mine = e.currentTarget
    let moved: HTMLElement | null = null
    if (document.activeElement === mine) {
      const rowEl = mine.closest('[data-sen-h]')
      const all = Array.from(rowEl?.querySelectorAll<HTMLElement>('[data-testid="sentinel-finding-dismiss"]') ?? [])
      const at = all.indexOf(mine)
      moved = all[at + 1] ?? all[at - 1] ?? rowEl?.querySelector<HTMLElement>('.svc-line') ?? null
      moved?.focus({ preventScroll: true })
    }
    const taken = await onDismiss()
    if (!taken && moved && mine.isConnected && document.activeElement === moved) mine.focus({ preventScroll: true })
  }
  // A press on the name opens the details too (the chevron is the keyboard's); selecting the name to copy it is no press.
  const pressName = () => { if (!window.getSelection()?.toString()) onEvidence() }
  return (
    <div className="sen-find" role="group" aria-label={f.title} data-sev={f.severity} data-muted={muted ? '' : undefined} data-open={evOpen ? '' : undefined} data-find={f.id} data-testid="sentinel-finding">
      <div className="sen-find-line">
        <span className="sen-sev" role="img" aria-label={SEVERITY_WORD[f.severity]} title={SEVERITY_WORD[f.severity]} />
        <span className="sen-find-n" title={f.title} onClick={pressName}>{f.title}</span>
        <button type="button" className="sen-quiet" onClick={mute} data-testid="sentinel-finding-mute">{muted ? 'Unmute' : 'Mute'}</button>
        <button type="button" className="sen-quiet" title="Remove for good" onClick={dismiss} data-testid="sentinel-finding-dismiss">Dismiss</button>
        <button type="button" className="svc-exp" aria-label="Details" title="Details" aria-expanded={evOpen} aria-controls={ev} onClick={onEvidence} data-testid="sentinel-finding-open"><svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></button>
      </div>
      <div className="svc-fold" data-open={evOpen ? 'true' : 'false'} id={ev}>
        <div inert={!evOpen}>
          {at || f.ccVersionTo ? (
            <div className="svc-kv">
              {at ? <span className="svc-kv-i" title="Where the app meets it"><span className="svc-k">At</span><span className="svc-v">{at}</span></span> : null}
              {f.ccVersionTo ? <span className="svc-kv-i" title="First version with the change"><span className="svc-k">Since</span><span className="svc-v" data-hot="">{f.ccVersionTo}</span></span> : null}
            </div>
          ) : null}
          {/* 2.1.3-beta.42 (#845): an info finding shows its note (a mild one's says what the release notes call it). */}
          {f.severity === 'info' && f.badgeText ? <div className="sen-ev"><span className="sen-ev-t svc-meta">{f.badgeText}</span></div> : null}
          <div className="sen-ev" data-testid="sentinel-finding-evidence">
            <span className="sen-ev-t svc-meta" title={f.evidence}>{f.evidence}</span>
            <button type="button" className="sen-quiet" onClick={onCopy} data-testid="sentinel-finding-copy">Copy</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The checks: when it last ran (not checked, where the time stands, after a
 *  check that could not run: the time returns with the next that does), its
 *  version against the newest tested, and the models it offers against the
 *  ones the app knows. */
function Checks({ r, findings }: { r: SentinelHarnessRecord; findings: readonly SentinelFinding[] }) {
  const models = modelsWord(r.modelsFound, r.modelsKnown, r.modelsUnread)
  const newer = r.versionState === 'newer' || r.versionState === 'untested'
  return (
    <div className="svc-use-g sen-g" role="group" aria-label="Checks">
      <div className="sen-g-head">
        <span className="svc-use-l">Checks</span>
        {r.failed ? (
          <span className="sen-g-n sen-check-s" data-state="void" title="Not checked" data-testid="sentinel-checks-void"><span className="svc-dot" /><span className="sen-check-w">not checked</span></span>
        ) : r.checkedAt ? <span className="sen-g-n sen-at svc-meta" title="Checked at">{clock(r.checkedAt)}</span> : null}
      </div>
      {r.installed || r.tested ? (
        <div className="sen-check">
          <span className="sen-check-n">Version</span>
          <span className="sen-check-f">
            <span className="svc-kv-i" title="Installed"><span className="svc-k">Found</span><span className="svc-v" data-hot={newer ? '' : undefined}>{r.installed ?? '-'}</span></span>
            <span className="svc-kv-i" title="Newest tested"><span className="svc-k">Tested</span><span className="svc-v">{r.tested ?? '-'}</span></span>
          </span>
          {r.versionState ? <span className="sen-check-s" data-state={r.versionState === 'untested' ? 'warn' : 'ok'}><span className="svc-dot" /><span className="sen-check-w">{r.versionState}</span></span> : <span />}
        </div>
      ) : null}
      {models ? (
        <div className="sen-check">
          <span className="sen-check-n">Models</span>
          <span className="sen-check-f">
            {models.unread ? null : (
              <>
                <span className="svc-kv-i" title="Models offered"><span className="svc-k">Found</span><span className="svc-v">{r.modelsFound}</span></span>
                <span className="svc-kv-i" title="Models the app knows"><span className="svc-k">Known</span><span className="svc-v">{r.modelsKnown}</span></span>
              </>
            )}
          </span>
          <span className="sen-check-s" data-state={models.unread ? 'void' : models.ok ? 'ok' : modelsTone(findings)}><span className="svc-dot" /><span className="sen-check-w">{models.word}</span></span>
        </div>
      ) : null}
    </div>
  )
}
