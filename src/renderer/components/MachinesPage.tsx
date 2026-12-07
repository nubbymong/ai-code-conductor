import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import PageFrame from './PageFrame'
import { DialogButton } from './ui/Dialog'
import { MACHINES_NO_ANSWER, type HeldSession, type HelperState, type MachineActionResult, type MachineStatus, type SelfTestResult } from '../../shared/machines'
import type { ProviderId } from '../../shared/providers'
import { showHeldTerminalTab } from '../utils/heldTerminalTab'
import { goToSession } from '../lib/goToSession'
import { useSessionStore } from '../stores/sessionStore'
import { PROVIDER_NAMES } from '../provider-names'
import RemoteMachinesSection from './RemoteMachinesSection'
import type { MachineKind } from '../../shared/machine-kinds'
import { MARK_LABELS, MachineMark } from './MachineMark'
import {
  Fact, Facts, HeadPill, MACHINE_CARD_CLASS, MachineHead, QUESTION_STYLE, ROWS_LAST_PAD, ROW_QUESTION_CLASS, SessionList, SessionRow, SessionSection, SystemFact,
  machineCardStyle, useRowAccounts, type RowAccount,
} from './MachineRows'
import { LineButton, ListHeading } from './rows/RowParts'
import { STRIP_CONTROL_HEIGHT } from './rows/layout'
import { agentName, heldState, offersGoToTab } from '../utils/heldRows'

// The Machines page (2.1.3-beta.6, plan section C): the This computer card.
// It shows what the session helper is doing and the terminals it holds, and
// lets you run the helper's self-test, re-attach a terminal and end one. It
// reads on open, each time its tab comes back to the front, on Refresh and
// after each action; nothing is pushed to it. Below it (2.1.3-beta.17, plan
// section A2, Windows): the Linux machines added for remote sessions through
// the session helper (RemoteMachinesSection).
//
// Planning #518 (the approved mockup "machines-uniform" v4, step 1): the
// Accounts page's row language. This computer is one full-width card: its
// head (its name, the helper's state, its system, the helper's version and
// self-test, Run self-test) and the sessions running on it, in columns under
// "Running on this computer". Each row names the account it runs on, says
// first whether a tab of the app shows it, and offers Go to tab where one
// does. Accounts live on the Accounts page: the card lists none.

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

/** The list's heading, and its name for a screen reader (section 6). */
const THIS_COMPUTER_LIST = 'Running on this computer'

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

function HeldRow({
  session, account, goTo, busy, confirming, onGoTo, onReattach, onAskEnd, onConfirmEnd, onCancelEnd,
}: {
  session: HeldSession
  /** The account its tab runs on, as the Accounts page names it. */
  account: RowAccount | undefined
  /** Its tab is open: Go to tab brings it forward. */
  goTo: boolean
  busy: boolean
  confirming: boolean
  onGoTo: () => void
  onReattach: () => void
  onAskEnd: () => void
  onConfirmEnd: () => void
  onCancelEnd: () => void
}) {
  const warnId = useId()
  const rowRef = useRef<HTMLDivElement>(null)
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
  const st = heldState(session)
  const started = formatWhen(session.startedAt)
  const known = Number.isFinite(new Date(session.startedAt).getTime())
  // A terminal attached in its tab has nothing to re-attach: Go to tab takes
  // its place (planning #518, section 5). Until main names that tab, or while
  // the app has it closed, it keeps the disabled Re-attach, as before.
  const reattach = canReattach(session.kind) && !(goTo && session.attached)
  return (
    <SessionRow
      rowRef={rowRef}
      testId="machines-session"
      idData={{ 'data-session-id': session.id }}
      label={session.label}
      state={{ ...st, testId: 'machines-session-state' }}
      account={account}
      facts={known ? [kindText(session.kind), started] : [kindText(session.kind)]}
      factsTitle={`Started at ${started}`}
      factsTestId="machines-session-kind"
      buttons={!confirming && (
        <>
          {goTo && (
            <LineButton onClick={onGoTo} disabled={busy} title="Show its tab" aria-label={`Go to tab ${session.label}`} testId="machines-session-goto">
              Go to tab
            </LineButton>
          )}
          {reattach && (
            <LineButton
              onClick={onReattach}
              disabled={busy || session.attached}
              title={session.attached ? 'Already attached to the app' : 'Attach this terminal to the app again'}
              aria-label={`Re-attach ${session.label}`}
            >
              Re-attach
            </LineButton>
          )}
          <LineButton danger onClick={onAskEnd} disabled={busy} aria-label={`End ${session.label}`} data-machines-end="">
            End
          </LineButton>
        </>
      )}
      question={confirming && (
        <div
          role="group"
          aria-label={`Confirm ending ${session.label}`}
          aria-describedby={warnId}
          className={ROW_QUESTION_CLASS}
          style={QUESTION_STYLE}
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
    />
  )
}

export default function MachinesPage({ active = true }: { active?: boolean }) {
  const [status, setStatus] = useState<MachineStatus | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [ranSelfTest, setRanSelfTest] = useState<SelfTestResult | undefined>(undefined)
  // Planning #518: each row names the account its tab runs on, as the
  // Accounts page does, and goes to its tab while the app has it open.
  const accountOf = useRowAccounts()
  const openSessions = useSessionStore((s) => s.sessions)
  const openTabs = useMemo(() => new Set(openSessions.map((s) => s.id)), [openSessions])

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

  // The header's strip is as tall as the Accounts page's (PAGE_STRIP_PX, 43
  // px: Refresh stands in a box as tall as that page's Segmented), so the two
  // never differ.
  const refreshButton = (
    <span className={`${STRIP_CONTROL_HEIGHT} flex items-center`} data-testid="page-strip-controls">
      <LineButton onClick={() => { void refresh() }} disabled={working} aria-label="Refresh" title="Read the session helper again">
        Refresh
      </LineButton>
    </span>
  )

  const system = status?.system
  const mark: MachineKind = system?.kind ?? PLATFORM_KIND[window.electronPlatform ?? ''] ?? 'unknown'
  // The mark is never shown without its system's name (a Mac's is a neutral
  // glyph, so its name says what it is): without main's read, the plain name.
  const systemName = system?.name ?? (mark === 'unknown' ? '' : MARK_LABELS[mark])
  // The account an agent session's tab runs on; a terminal runs on none.
  const accountFor = (s: HeldSession): RowAccount | undefined => (agentName(s.kind) !== null ? accountOf(s.kind as ProviderId, s.accountId) : undefined)

  return (
    <PageFrame icon={headerIcon} iconAccent="sky" title="Machines" context="This computer" actions={refreshButton}>
      <div className="px-6 pt-4 pb-8 min-w-0" data-testid="machines-page">
        {/* Screens S3 and S4 v2: a card that ends with its rows keeps 8 px under the last. */}
        <section aria-label="This computer" className={status && sessions.length > 0 && !notice ? `${MACHINE_CARD_CLASS} ${ROWS_LAST_PAD}` : MACHINE_CARD_CLASS} style={machineCardStyle()} data-testid="machines-this-card">
          <MachineMark kind={mark} />
          <MachineHead
            name={status?.name || 'This computer'}
            nameLevel="h2"
            status={state && (
              <HeadPill color={stateColor} title={stateText} testId="machines-state">
                {STATE_LABEL[state] ?? 'Unknown'}
              </HeadPill>
            )}
            facts={(systemName || status) && (
              <Facts>
                {systemName && <SystemFact os={systemName} arch={system?.arch} testId="machines-system" />}
                {status && (
                  <Fact>
                    {/* "Helper 0.4.1", or in words when there is none (the helper off, say). */}
                    {helper?.version
                      ? <span>Helper <span style={{ color: 'var(--text-primary)' }} data-testid="machines-version">{helper.version}</span></span>
                      : <span data-testid="machines-version">Helper version not known</span>}
                  </Fact>
                )}
                {/* A live region that is always there, so a finished (or failed) self-test is
                    announced without moving focus. */}
                {status && <Fact role="status" aria-live="polite"><SelfTestLine result={selfTest} /></Fact>}
              </Facts>
            )}
            actions={status && (
              <LineButton
                onClick={() => { void onSelfTest() }}
                disabled={working || !state || !canAct(state)}
                title={state && canAct(state) ? 'Ask the session helper to test itself' : 'The self-test needs a running session helper'}
              >
                {busy === 'self-test' ? 'Running...' : 'Run self-test'}
              </LineButton>
            )}
          >
            {!status && !readFailed && (
              <p role="status" className="mt-1 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }}>Reading the session helper...</p>
            )}
            {readFailed && (
              <p role="alert" className="mt-1 text-[12px] leading-5" style={{ color: 'var(--status-danger)' }} data-testid="machines-read-failed">
                This page could not read the session helper. Press Refresh to try again.
              </p>
            )}
            {/* Ready says so in its pill; every other state says what it means, and what to do. */}
            {status && state !== 'ready' && <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--text-primary)' }} data-testid="machines-state-text">{stateText}</p>}
            {status && helper?.detail && (
              <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} data-testid="machines-detail">{helper.detail}</p>
            )}
          </MachineHead>

          {status && (
            // Screens S3 and S4 v2 (as approved): the list is a part of the card on
            // its text edge, 12 px under the head (SessionSection).
            <SessionSection testId="machines-held">
              <ListHeading
                level="h3"
                gutter=""
                title={THIS_COMPUTER_LIST}
                count={sessions.length > 0 ? sessions.length : null}
                headingRef={listHeading}
                focusable
              />
              {sessions.length === 0 ? (
                <p className="py-1 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="machines-empty">{emptyListText}</p>
              ) : (
                <SessionList label={THIS_COMPUTER_LIST} testId="machines-sessions">
                  {sessions.map((s) => {
                    const goTo = offersGoToTab(s, openTabs)
                    return (
                      <HeldRow
                        key={s.id}
                        session={s}
                        account={accountFor(s)}
                        goTo={goTo}
                        busy={working}
                        confirming={confirmEndId === s.id}
                        onGoTo={() => { if (s.tabId) goToSession(s.tabId, { partner: s.kind === 'partner' }) }}
                        onReattach={() => { void onReattach(s) }}
                        onAskEnd={() => setConfirmEndId(s.id)}
                        onConfirmEnd={() => { void onEnd(s) }}
                        onCancelEnd={() => setConfirmEndId(null)}
                      />
                    )
                  })}
                </SessionList>
              )}
              {/* A live region that stays mounted (so a screen reader announces what an
                  action reports) and in the accessibility tree. It sits in this block,
                  not as the card's last child, so the card's spacing gives an empty one
                  no room. */}
              <div role="status" aria-live="polite" data-testid="machines-notice">
                {notice && (
                  <p className="pt-2 text-[12px] leading-5" style={{ color: notice.ok ? 'var(--status-success)' : 'var(--status-danger)' }}>
                    {notice.text}
                  </p>
                )}
              </div>
            </SessionSection>
          )}
        </section>
        <RemoteMachinesSection active={active} />
      </div>
    </PageFrame>
  )
}
