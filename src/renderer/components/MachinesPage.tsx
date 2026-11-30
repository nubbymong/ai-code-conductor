import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import PageFrame from './PageFrame'
import { DialogButton } from './ui/Dialog'
import { MACHINES_NO_ANSWER, type HeldSession, type HelperState, type MachineActionResult, type MachineStatus, type SelfTestResult } from '../../shared/machines'
import type { ProviderId } from '../../shared/providers'
import { showHeldTerminalTab } from '../utils/heldTerminalTab'
import { PROVIDER_NAMES } from '../provider-names'
import RemoteMachinesSection from './RemoteMachinesSection'
import { profilesInAddedOrder, useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSettingsStore } from '../stores/settingsStore'
import { hostAccountNamer } from '../utils/hostAccounts'
import { isAccountActive } from '../../shared/account-types'
import type { MachineKind } from '../../shared/machine-kinds'
import { MARK_LABELS, MachineMark } from './MachineMark'
import { ProviderMark } from './sidebar/Badges'
import { ROW_CLASS, RowButton, RowState, TerminalBadge } from './MachineRows'
import type { RowTone } from '../utils/machineList'

// The Machines page (2.1.3-beta.6, plan section C): the This computer card.
// It shows what the session helper is doing and the terminals it holds, and
// lets you run the helper's self-test, re-attach a terminal and end one. It
// reads on open, each time its tab comes back to the front, on Refresh and
// after each action; nothing is pushed to it. Below it (2.1.3-beta.17, plan
// section A2, Windows): the Linux machines added for remote sessions through
// the session helper (RemoteMachinesSection).
//
// 2.1.3-beta.23 (aicc_planning#464, the approved mockup "machines-464"): This
// computer is a card like the other machines', led by its system's mark,
// with its OS and architecture, the helper's version and self-test, and this
// computer's accounts with Manage (Settings, Accounts); the terminals the
// helper holds are a card beside it.

const headerIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
)

/** This computer's mark, and its system's plain name, while main has not
 *  said its system: before its first answer, or when main's read of it
 *  failed (that answer carries no system). */
const PLATFORM_KIND: Readonly<Record<string, MachineKind>> = { win32: 'windows', darwin: 'macos', linux: 'linux' }

const STATE_LABEL: Record<HelperState, string> = {
  off: 'Off',
  'not-installed': 'Not installed',
  starting: 'Starting',
  ready: 'Ready',
  failed: 'Failed',
}

const STATE_COLOR: Record<HelperState, string> = {
  off: 'var(--text-muted)',
  'not-installed': 'var(--status-warning)',
  starting: 'var(--status-info)',
  ready: 'var(--status-success)',
  failed: 'var(--status-danger)',
}

const STATE_SENTENCE: Record<HelperState, string> = {
  off: 'The session helper is off. Switch it on in Settings, General, under Terminal.',
  'not-installed': 'The session helper is not installed on this computer.',
  starting: 'The session helper is starting.',
  ready: 'The session helper is ready.',
  failed: 'The session helper failed.',
}

const EMPTY_LIST = 'The session helper holds no terminals right now.'
// An empty list from a helper that is starting, failed or unknown is not the same as
// "holds none": the helper may well hold terminals it cannot list yet.
const LIST_UNAVAILABLE = 'The list of held terminals is not available until the session helper is ready.'

/** The self-test needs a helper that is running (or one to retry after a failure). */
function canAct(state: HelperState): boolean {
  return state === 'ready' || state === 'failed'
}

/** States in which an empty list truly means "none held": the helper is ready, or it is off or not installed. */
function listIsKnown(state: HelperState | undefined): boolean {
  return state === 'ready' || state === 'off' || state === 'not-installed'
}

/** "10:32" for today, "Nov 15, 10:32" for another day, and a plain fallback for a bad number. */
function formatWhen(ms: number, now: number = Date.now()): string {
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return 'an unknown time'
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === new Date(now).toDateString()) return time
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

/** The CLI an agent session's row names (2.1.3-beta.7); null for a plain or
 *  partner terminal, and for a kind this version does not know. */
function agentName(kind: HeldSession['kind']): string | null {
  return Object.prototype.hasOwnProperty.call(PROVIDER_NAMES, kind) ? PROVIDER_NAMES[kind as ProviderId] : null
}

/** What a held terminal is doing (2.1.3-beta.23, the approved mockup's
 *  one-line rows): a dot, a few words, and the sentence as the hover text.
 *  An agent session no tab shows is one a crash or a quit left: it is being
 *  ended, never shown again. One an update kept for its restored tab
 *  (tabOpen) waits for that tab. */
function sessionState(s: Pick<HeldSession, 'attached' | 'tabOpen' | 'kind'>): { tone: RowTone; text: string; more?: string } {
  if (agentName(s.kind) !== null && !s.attached && !s.tabOpen) return { tone: 'none', text: 'Being ended', more: 'A crash or a quit left it, and the app is ending it.' }
  if (s.attached) {
    return s.tabOpen
      ? { tone: 'ok', text: 'Attached' }
      : { tone: 'ok', text: 'Attached, no tab shows it', more: 'Attached to the app. No tab shows it.' }
  }
  return s.tabOpen
    ? { tone: 'warn', text: 'Detached', more: 'Waiting for the app.' }
    : { tone: 'warn', text: 'Detached, no tab shows it', more: 'Waiting for the app. No tab shows it.' }
}

/** What each kind is called on its row: a terminal by its kind, an agent
 *  session by its CLI (2.1.3-beta.7). */
const KIND_TEXT: Readonly<Record<HeldSession['kind'], string>> = { plain: 'Terminal', partner: 'Partner terminal', ...PROVIDER_NAMES }

/** Which kinds Re-attach can show in a tab: an agent session is ended, never re-attached. */
const REATTACHABLE: Readonly<Partial<Record<HeldSession['kind'], boolean>>> = { plain: true, partner: true }

function kindText(kind: HeldSession['kind']): string {
  return KIND_TEXT[kind] ?? 'Terminal'
}

/** A kind this version does not know is not offered Re-attach either. */
function canReattach(kind: HeldSession['kind']): boolean {
  return REATTACHABLE[kind] === true
}

function newer(a: SelfTestResult | undefined, b: SelfTestResult | undefined): SelfTestResult | undefined {
  if (!a) return b
  if (!b) return a
  return b.at > a.at ? b : a
}

/** "Self-test passed 09:14" (the approved mockup's), with what it found as
 *  the hover text, and read out after it. The mockup draws only a passing
 *  test: a failed one prints its reason after the words ("Self-test failed
 *  09:14. No reply."), so the card says why without a hover. */
function SelfTestLine({ result }: { result: SelfTestResult | undefined }) {
  if (!result) return <span data-testid="machines-self-test-result">Self-test not run yet</span>
  const color = result.ok ? 'var(--status-success)' : 'var(--status-danger)'
  return (
    <span data-testid="machines-self-test-result" title={(result.ok && result.detail) || undefined}>
      Self-test <span style={{ color }}>{result.ok ? 'passed' : 'failed'}</span> {formatWhen(result.at)}
      {result.detail && (result.ok
        ? <span className="sr-only">{`. ${result.detail}`}</span>
        : <span style={{ color: 'var(--text-primary)' }} data-testid="machines-self-test-why">{`. ${result.detail}`}</span>)}
    </span>
  )
}

interface Notice { ok: boolean; text: string }

function SessionRow({
  session, busy, confirming, onReattach, onAskEnd, onConfirmEnd, onCancelEnd,
}: {
  session: HeldSession
  busy: boolean
  confirming: boolean
  onReattach: () => void
  onAskEnd: () => void
  onConfirmEnd: () => void
  onCancelEnd: () => void
}) {
  const warnId = useId()
  const rowRef = useRef<HTMLLIElement>(null)
  const backedOut = useRef(false)
  // An agent session ends its CLI, not a terminal's scrollback: its tab keeps
  // that, and can resume the conversation. A report the app runs on its own
  // (2.1.3-beta.9, an Insights report) has no tab: ending it fails the report.
  const agent = agentName(session.kind)
  const report = agent !== null && session.run === true
  const endWord = report ? 'End report' : agent ? 'End session' : 'End terminal'
  // Keyboard and screen-reader users keep their place. The question opens on its
  // safe answer (Keep it). Backing out (and only that) puts focus back on this
  // row's End. The question closing for any other reason, such as another row's
  // End being pressed or End being confirmed, never takes focus: where focus goes
  // after a confirmed End is the page's business (it lands on the list heading).
  useEffect(() => {
    const row = rowRef.current
    if (confirming) {
      row?.querySelector<HTMLElement>('[data-machines-keep]')?.focus()
    } else if (backedOut.current) {
      backedOut.current = false
      row?.querySelector<HTMLElement>('[data-machines-end]')?.focus()
    }
  }, [confirming])
  const keepIt = () => {
    backedOut.current = true
    onCancelEnd()
  }
  const st = sessionState(session)
  const started = formatWhen(session.startedAt)
  const known = Number.isFinite(new Date(session.startedAt).getTime())
  return (
    <li
      ref={rowRef}
      className="flex flex-col gap-1.5"
      data-testid="machines-session"
      data-session-id={session.id}
    >
      {/* The approved mockup's one-line row: a mark, the name with its kind and start time, a dot with its state, small buttons. */}
      <div className={`${ROW_CLASS} grid-cols-[16px_minmax(0,1fr)_auto_auto]`}>
        <TerminalBadge title="Terminal held by the session helper" />
        <span className="truncate min-w-0 font-medium" style={{ color: 'var(--text-primary)' }} title={session.label}>
          {session.label}
          <small className="ml-2 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }} title={`Started at ${started}`} data-testid="machines-session-kind">
            {kindText(session.kind)}{known ? ` · ${started}` : ''}
          </small>
        </span>
        <RowState tone={st.tone} text={st.text} more={st.more} testId="machines-session-state" />
        <span className="justify-self-end flex items-center gap-1.5">
          {!confirming && canReattach(session.kind) && (
            <RowButton
              onClick={onReattach}
              disabled={busy || session.attached}
              title={session.attached ? 'Already attached to the app' : 'Attach this terminal to the app again'}
              aria-label={`Re-attach ${session.label}`}
            >
              Re-attach
            </RowButton>
          )}
          {!confirming && (
            <RowButton
              danger
              onClick={onAskEnd}
              disabled={busy}
              aria-label={`End ${session.label}`}
              data-machines-end=""
            >
              End
            </RowButton>
          )}
        </span>
      </div>
      {confirming && (
        <div
          role="group"
          aria-label={`Confirm ending ${session.label}`}
          aria-describedby={warnId}
          className="flex items-center gap-2 flex-wrap rounded-md px-2.5 py-2"
          style={{ background: 'color-mix(in srgb, var(--status-danger) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--status-danger) 40%, transparent)' }}
          data-testid="machines-end-confirm"
        >
          <span id={warnId} className="text-xs flex-1 min-w-[12rem]" style={{ color: 'var(--text-primary)' }}>
            {report
              ? `End this ${session.label}? ${agent} stops and the report fails.`
              : agent
                ? `End this ${agent} session? Its CLI stops. Its tab can resume the conversation.`
                : 'End this terminal? Whatever is running in it stops, and its scrollback is lost.'}
          </span>
          {/* The name starts with the visible words, so "click End terminal" finds it (WCAG 2.5.3). */}
          <DialogButton variant="danger-solid" onClick={onConfirmEnd} disabled={busy} aria-label={`${endWord} ${session.label}`} aria-describedby={warnId}>
            {endWord}
          </DialogButton>
          <DialogButton variant="ghost" onClick={keepIt} disabled={busy} data-machines-keep="" aria-describedby={warnId}>
            Keep it
          </DialogButton>
        </div>
      )}
    </li>
  )
}

export default function MachinesPage({ active = true }: { active?: boolean }) {
  const [status, setStatus] = useState<MachineStatus | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [ranSelfTest, setRanSelfTest] = useState<SelfTestResult | undefined>(undefined)
  // 2.1.3-beta.23: this computer's accounts on its card, in Settings,
  // Accounts' order, each named as the other machines' cards name it.
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const aliases = useSettingsStore((s) => s.settings.accountAliases)

  const mounted = useRef(true)
  // Newest read wins: an answer that arrives after a later read began is dropped.
  const readSeq = useRef(0)
  // After a confirmed End the row (and the button that had focus) is gone; focus then
  // goes to the list heading, once the action has finished and the controls are back.
  const listHeading = useRef<HTMLHeadingElement>(null)
  const focusListWhenDone = useRef(false)

  const refresh = useCallback(async () => {
    const seq = ++readSeq.current
    try {
      const next = await window.electronAPI.machines.status()
      if (!mounted.current || seq !== readSeq.current) return
      setStatus(next)
      setReadFailed(false)
      // A self-test this page ran says nothing about a helper that is no longer running
      // (switched off, not installed, starting again): drop it, so the card does not
      // show "Passed" next to a helper that is off. The helper's own report stays.
      const st = next?.helper?.state
      if (st !== 'ready' && st !== 'failed') setRanSelfTest(undefined)
    } catch {
      if (!mounted.current || seq !== readSeq.current) return
      setReadFailed(true)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // Read on open, and again each time the tab comes back to the front: the app
  // keeps an open page mounted while another tab is showing, so mounting alone
  // would leave the list as old as the last visit.
  useEffect(() => {
    if (active) void refresh()
  }, [active, refresh])
  // Leaving the page clears the last action's notice, as the Linux machines
  // section's does (2.1.3-beta.19 release smoke).
  useEffect(() => {
    if (!active) setNotice(null)
  }, [active])

  useEffect(() => {
    if (busy === null && focusListWhenDone.current) {
      focusListWhenDone.current = false
      listHeading.current?.focus()
    }
  }, [busy])

  const run = useCallback(async (key: string, work: () => Promise<void>) => {
    setBusy(key)
    setNotice(null)
    try {
      await work()
    } finally {
      await refresh()
      if (mounted.current) setBusy(null)
    }
  }, [refresh])

  const onSelfTest = () => run('self-test', async () => {
    let result: SelfTestResult
    try {
      result = await window.electronAPI.machines.runSelfTest()
    } catch {
      result = { ok: false, at: Date.now(), detail: MACHINES_NO_ANSWER }
    }
    if (mounted.current) setRanSelfTest(result)
  })

  const onReattach = (s: HeldSession) => run(`reattach:${s.id}`, async () => {
    let text: string
    let ok: boolean
    try {
      const r: MachineActionResult = await window.electronAPI.machines.reattach(s.id)
      // The helper names the tab that shows it: the open one, or a new one.
      ok = r.ok && showHeldTerminalTab(r.tab)
      text = ok ? `Attached ${s.label} to the app.` : (r.message ?? `Could not attach ${s.label}.`)
    } catch {
      ok = false
      text = MACHINES_NO_ANSWER
    }
    if (mounted.current) setNotice({ ok, text })
  })

  const onEnd = (s: HeldSession) => {
    setConfirmEndId(null)
    focusListWhenDone.current = true
    return run(`end:${s.id}`, async () => {
      let text: string
      let ok: boolean
      try {
        const r = await window.electronAPI.machines.endSession(s.id)
        ok = r.ok
        text = r.ok ? `Ended ${s.label}.` : (r.message ?? `Could not end ${s.label}.`)
      } catch {
        ok = false
        text = MACHINES_NO_ANSWER
      }
      if (mounted.current) setNotice({ ok, text })
    })
  }

  const helper = status?.helper
  const state: HelperState | undefined = helper?.state
  const rawSessions: unknown = status?.sessions
  const sessions: HeldSession[] = Array.isArray(rawSessions) ? (rawSessions as HeldSession[]) : []
  const emptyListText = listIsKnown(state) ? EMPTY_LIST : LIST_UNAVAILABLE
  const selfTest = newer(helper?.selfTest, ranSelfTest)
  const stateText = state ? (STATE_SENTENCE[state] ?? 'The session helper is in a state this version does not know.') : ''
  const stateColor = state ? (STATE_COLOR[state] ?? 'var(--text-muted)') : 'var(--text-muted)'
  const working = busy !== null

  const refreshButton = (
    <button
      type="button"
      onClick={() => { void refresh() }}
      disabled={working}
      aria-label="Refresh"
      title="Read the session helper again"
      className="text-[11px] px-2 py-0.5 rounded-md text-[var(--text-muted)] hover:text-text hover:bg-surface0 transition-colors focus-ring disabled:opacity-40"
    >
      Refresh
    </button>
  )

  const system = status?.system
  const mark: MachineKind = system?.kind ?? PLATFORM_KIND[window.electronPlatform ?? ''] ?? 'unknown'
  // The mark is never shown without its system's name (a Mac's is a neutral
  // glyph, so its name says what it is): without main's read, the plain name.
  const systemName = system?.name ?? (mark === 'unknown' ? '' : MARK_LABELS[mark])
  const rowName = hostAccountNamer(profiles, aliases, 'Account')
  const accounts = profilesInAddedOrder(profiles)
  const card = 'rounded-[10px] p-3 flex flex-col gap-2.5 min-w-0'
  const cardStyle: React.CSSProperties = { background: 'var(--surface-base)', border: '1px solid var(--border-subtle)' }

  return (
    <PageFrame icon={headerIcon} iconAccent="sky" title="Machines" context="This computer" actions={refreshButton}>
      <div className="max-w-[1100px] mx-auto p-5 space-y-4" data-testid="machines-page">
        <section
          aria-label="This computer"
          className="rounded-xl p-4"
          style={{ background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))' }}>
            <div className={card} style={cardStyle} data-testid="machines-this-card">
              <div className="flex items-start gap-3">
                <MachineMark kind={mark} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap min-h-[20px]">
                    <h2 className="text-sm font-semibold text-text truncate">{status?.name || 'This computer'}</h2>
                    {state && (
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full"
                        data-testid="machines-state"
                        title={stateText}
                        style={{ color: stateColor, background: `color-mix(in srgb, ${stateColor} 14%, transparent)` }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ background: stateColor }} aria-hidden />
                        {STATE_LABEL[state] ?? 'Unknown'}
                      </span>
                    )}
                  </div>
                  {systemName && (
                    <div className="flex items-center gap-1.5 flex-wrap mt-[3px] text-xs" style={{ color: 'var(--text-secondary)' }} data-testid="machines-system">
                      <span>{systemName}</span>
                      {system?.arch && <span className="font-mono text-[10.5px] leading-[14px] px-[5px] rounded border" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>{system.arch}</span>}
                    </div>
                  )}
                  {status && (
                    <div className="text-[11px] mt-[3px] leading-4" style={{ color: 'var(--text-muted)' }}>
                      {/* "Helper 0.4.1", or in words when there is none (the helper off, say). */}
                      {helper?.version
                        ? <>Helper <span style={{ color: 'var(--text-primary)' }} data-testid="machines-version">{helper.version}</span></>
                        : <span data-testid="machines-version">Helper version not known</span>}
                      {' · '}
                      {/* A live region that is always there, so a finished (or failed) self-test is
                          announced without moving focus. */}
                      <span role="status" aria-live="polite">
                        <SelfTestLine result={selfTest} />
                      </span>
                    </div>
                  )}
                </div>
                {status && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <DialogButton
                      variant="secondary"
                      onClick={() => { void onSelfTest() }}
                      disabled={working || !state || !canAct(state)}
                      title={state && canAct(state) ? 'Ask the session helper to test itself' : 'The self-test needs a running session helper'}
                    >
                      {busy === 'self-test' ? 'Running...' : 'Run self-test'}
                    </DialogButton>
                  </div>
                )}
              </div>

              {!status && !readFailed && (
                <p role="status" className="text-xs" style={{ color: 'var(--text-muted)' }}>Reading the session helper...</p>
              )}
              {readFailed && (
                <p role="alert" className="text-xs" style={{ color: 'var(--status-danger)' }} data-testid="machines-read-failed">
                  This page could not read the session helper. Press Refresh to try again.
                </p>
              )}

              {/* Ready says so in its pill; every other state says what it means, and what to do. */}
              {status && (state !== 'ready' || helper?.detail) && (
                <div>
                  {state !== 'ready' && <p className="text-xs" style={{ color: 'var(--text-primary)' }} data-testid="machines-state-text">{stateText}</p>}
                  {helper?.detail && (
                    <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }} data-testid="machines-detail">{helper.detail}</p>
                  )}
                </div>
              )}

              {accounts.length > 0 && (
                <div className="flex items-center gap-2.5 border-t pt-1.5" style={{ borderColor: 'var(--border-subtle)' }} data-testid="machines-accounts-here">
                  <ul className="flex-1 min-w-0 flex flex-col" aria-label="Accounts on this computer">
                    {accounts.map((p) => {
                      const on = isAccountActive(p)
                      const signedIn = on && !!p.accountEmail
                      return (
                        <li key={p.id} className={`${ROW_CLASS} grid-cols-[16px_minmax(0,1fr)_minmax(104px,auto)]`} data-testid="machines-account" data-who={rowName(p.id)}>
                          <span title={PROVIDER_NAMES.claude}><ProviderMark providerId="claude" size={14} /></span>
                          <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{rowName(p.id)}<span className="sr-only"> {PROVIDER_NAMES.claude}</span></span>
                          <RowState tone={signedIn ? 'ok' : 'none'} text={!on ? 'Inactive' : signedIn ? 'Signed in' : 'Not signed in'} muted={!signedIn} testId="machines-account-state" />
                        </li>
                      )
                    })}
                  </ul>
                  <RowButton
                    title="Add or remove accounts in Settings, Accounts"
                    onClick={() => window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'accounts' } }))}
                    data-testid="machines-accounts-manage"
                  >
                    Manage
                  </RowButton>
                </div>
              )}
            </div>

            {status && (
              <div className={card} style={cardStyle} data-testid="machines-held">
                <h3
                  ref={listHeading}
                  tabIndex={-1}
                  className="text-[10px] uppercase tracking-wider font-semibold outline-none"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Held terminals
                </h3>
                {sessions.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-testid="machines-empty">{emptyListText}</p>
                ) : (
                  <ul className="flex flex-col">
                    {sessions.map((s) => (
                      <SessionRow
                        key={s.id}
                        session={s}
                        busy={working}
                        confirming={confirmEndId === s.id}
                        onReattach={() => { void onReattach(s) }}
                        onAskEnd={() => setConfirmEndId(s.id)}
                        onConfirmEnd={() => { void onEnd(s) }}
                        onCancelEnd={() => setConfirmEndId(null)}
                      />
                    ))}
                  </ul>
                )}
                {/* A live region that stays mounted (so a screen reader announces what an
                    action reports) and in the accessibility tree. It sits in this block,
                    not as the card's last child, so the card's spacing gives an empty one
                    no room. */}
                <div role="status" aria-live="polite" data-testid="machines-notice">
                  {notice && (
                    <p className="text-xs" style={{ color: notice.ok ? 'var(--status-success)' : 'var(--status-danger)' }}>
                      {notice.text}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
        <RemoteMachinesSection active={active} />
      </div>
    </PageFrame>
  )
}
