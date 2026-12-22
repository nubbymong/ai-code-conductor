/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5;
 * D1 to D3): the status line's one Restart, on every kind of tab and for
 * every harness, and its warning.
 *
 * - The control: Restart, with its state eased in to the left of the word
 *   (the word never moves): "<up> <Name> update · Restart" while an update
 *   is waiting, "<tick> Told · Restart" once the session was told; Updating
 *   while the install step runs; Restarting until the new start's first
 *   output (RestartWord). Beside it on a tab its machine keeps through the
 *   session helper: Reconnect, the re-attach a Restart did before, under its
 *   true name; and on a tab this computer's session helper holds: Reconnect,
 *   held back while its link is up, live once it is off (HeldReconnect).
 * - Every press opens the warning (RestartWarning): "Restart session", its
 *   chips (the session's state, the update, the machine) and, in the same
 *   row, Pick a conversation (offerPick: a harness whose plain Restart opens
 *   no list, on a tab its machine does not keep; CXF38 part 2,
 *   2.1.3-beta.38, in place of the header's caret): pressed while it is on,
 *   and then the only place that says so (the head says "pick a
 *   conversation" only on a tab with no such choice). Its buttons are Tell
 *   session, Cancel, Restart. Tab stays inside it; Escape and
 *   Cancel go back to the control; a press outside closes it and leaves
 *   the keyboard where that press put it. Nothing restarts until its Restart is pressed, and
 *   nothing restarts by itself, ever. Restart is the danger colour while the
 *   session works.
 * - What Restart does is lib/restartRun.ts; the words and the rules are
 *   lib/restartControl.ts.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { useRestartFlowStore } from '../stores/restartFlowStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useMenuOccludesNativePanes } from '../stores/paneOcclusionStore'
import { readSessionScreen } from './terminal/screenRegistry'
import { RESTART_RAISED_STYLE, RestartWord, isRestarting } from './RestartWord'
import { tabRunStamp } from './TabToast'
import { HeldReconnect, RemoteReconnect } from './RemoteRestartControl'
import { useHeldLinkStore } from '../utils/heldLink'
import { remoteProgramName, updateInstalledOnScreen } from '../lib/remoteProgramRestart'
import { readSign, type SessionSign, type SignReadOptions } from '../lib/sessionSign'
import { machineCliVersion } from '../utils/hostProviderAccounts'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { restartPicksConversation } from '../utils/launchAccount'
import { tryGetRendererProvider } from '../providers/core'
import {
  RESTART_WORDS,
  hasReconnect,
  installKey,
  isFarKind,
  machineFlavour,
  restartFace,
  restartTabKind,
  waitingUpdate,
  warningChips,
  warningFocus,
  type RestartTabKind,
  type WaitingUpdate,
  type WarningChip,
} from '../lib/restartControl'
import { dropWaitingTell, runRestart, tellSession } from '../lib/restartRun'

/** How often the shown tab's screen is read for its harness's update notice
 *  and its background tasks. */
export const SCREEN_READ_MS = 3000

const UP_MARK = (
  <svg className="restart-mark restart-mark--up" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8 13V3.5M3.8 7.6L8 3.4l4.2 4.2" />
  </svg>
)
const TICK_MARK = (
  <svg className="restart-mark restart-mark--tick" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3.2 8.6l3 3 6.4-7.2" />
  </svg>
)

/** The tab's sign: the one reader of the close dialog's rows (lib/sessionSign.ts), never session.status, which nothing
 *  sets to working (QWARN40). `opts`: the screen just read, and the last sign (readSign). */
function tabSign(s: Session, opts?: SignReadOptions): SessionSign {
  return readSign({ id: s.id, provider: s.provider, shellOnly: s.shellOnly, transient: s.transient, neverStarted: s.neverStarted, ptyExited: s.ptyExited }, opts)
}

/** Whether a sign says a turn runs now, and how many background tasks it holds. */
function busyOf(sign: SessionSign): { working: boolean; background: number } {
  return sign.kind === 'live' ? { working: sign.working, background: sign.background } : { working: false, background: 0 }
}

/** What the shown tab's screen says, read every SCREEN_READ_MS. */
function useScreenSigns(session: Session, provider: Session['provider'], harness: boolean): { onScreen: boolean; background: number; working: boolean } {
  const sessionId = session.id
  const [signs, setSigns] = useState({ onScreen: false, background: 0, working: false })
  const latest = useRef(session)
  latest.current = session
  useEffect(() => {
    if (!harness) { setSigns({ onScreen: false, background: 0, working: false }); return }
    let last: SessionSign | undefined
    const read = () => {
      // One read of the screen a pass serves both readers: the update notice and the state (QWARN40 round 2).
      const lines = readSessionScreen(sessionId)
      last = tabSign(latest.current, { lines, prev: last })
      const next = { onScreen: updateInstalledOnScreen(provider, lines), ...busyOf(last) }
      setSigns((prev) => (prev.onScreen === next.onScreen && prev.background === next.background && prev.working === next.working ? prev : next))
    }
    read()
    const t = setInterval(read, SCREEN_READ_MS)
    return () => { clearInterval(t); setSigns({ onScreen: false, background: 0, working: false }) }
  }, [sessionId, provider, harness])
  return signs
}

/** The control's look: tinted while an update waits or once told; raised
 *  while it restarts; else the muted ghost, the danger tint under the
 *  pointer. */
function controlStyle(restarting: boolean, adapt: boolean): React.CSSProperties {
  if (restarting) return RESTART_RAISED_STYLE
  if (adapt) return { background: 'color-mix(in srgb, var(--brand) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 42%, transparent)', color: 'var(--brand)' }
  return { background: 'transparent', border: '1px solid transparent', color: 'var(--text-muted)' }
}

export function RestartControl({ session, viaHelper, pillClass }: {
  session: Session
  /** The tab runs through the session helper on its machine now. */
  viaHelper: boolean
  /** The strip's control pill class. */
  pillClass: string
}) {
  const sessionId = session.id
  const provider = session.provider ?? DEFAULT_PROVIDER_ID
  const harness = !session.shellOnly
  const kind: RestartTabKind = restartTabKind(session, viaHelper)
  const far = isFarKind(kind)
  const restarting = useTabLinkStore((s) => s.links[sessionId] === 'restarting')
  const linked = useTabLinkStore((s) => !!s.links[sessionId])
  const updating = useRestartFlowStore((s) => !!s.updating[sessionId])
  // A tab on this computer the session helper holds (main said its link).
  const heldHere = useHeldLinkStore((s) => !!s.tabs[sessionId])
  // An SSH tab under tmux: its tmux session there is being ended before the
  // restart. The control reads Restarting, as it does once the tab restarts.
  const ending = useRestartFlowStore((s) => !!s.ending[sessionId])
  const stamp = useSessionStore((s) => tabRunStamp(s.sessions.find((x) => x.id === sessionId)))
  const told = useRestartFlowStore((s) => s.told[sessionId] === stamp)
  const warning = useRestartFlowStore((s) => s.warning[sessionId])
  const reading = useRestartFlowStore((s) => s.reading)
  const noInstall = useRestartFlowStore((s) => s.noInstall)
  const localVersion = useProviderAccountsStore((s) => s.snapshot?.providers.find((p) => p.providerId === provider)?.version)
  const machines = useHostAccountsStore((s) => s.machines)
  useEffect(() => { useRestartFlowStore.getState().load() }, [])
  useEffect(() => { if (far) void useHostAccountsStore.getState().load() }, [far])
  const signs = useScreenSigns(session, provider, harness)
  // A warning open when the tab stops being live (it restarts, re-attaches
  // or its link is off) or its install step starts closes: its Restart would
  // end a CLI that is starting.
  useEffect(() => {
    if (warning && (linked || updating || ending)) useRestartFlowStore.getState().closeWarning(sessionId)
  }, [warning, linked, updating, ending, sessionId])

  const m = far ? sessionMachine(session, machines) : undefined
  const machine = far ? (m ? machineLabel(m) : session.sshConfig?.host ?? null) : null
  const did = !viaHelper && far && m ? m.did : undefined
  // Where an install step for this tab runs, for what it learned there: the
  // machine's id (the tab's own, or its record's) while there is one, so the
  // key does not change when the machines are read; the host only for an SSH
  // tab with no added machine.
  const where = installKey(far ? session.remoteDid ?? m?.did ?? session.sshConfig?.host ?? 'far' : 'here', provider)
  // An update is advertised only where its install step can run: here, for
  // the install main's discovery resolved (reading.localInstall); there, on
  // a kind of machine the harness's step does not refuse outright; and
  // nowhere it already said it never installs (Unknown install, Installer
  // only), for this run of the app.
  const flavour = machineFlavour(m)
  const notOnThisMachine = !!flavour && (reading.remoteNoInstall[provider] ?? []).includes(flavour)
  const update: WaitingUpdate | null = harness
    ? waitingUpdate({
      name: remoteProgramName(provider),
      kind,
      onScreen: signs.onScreen,
      installed: far ? (m ? machineCliVersion(m, provider) : undefined) : localVersion,
      latest: reading.latest[provider],
      localInstall: reading.localInstall.includes(provider) && !noInstall[where],
      machineInstall: (kind === 'remote' || (!!m && m.checked)) && !notOnThisMachine && !noInstall[where],
      maxTested: reading.maxTested[provider],
    })
    : null
  const phase = updating ? 'updating' : restarting || ending ? 'restarting' : 'idle'
  const face = restartFace(phase, update, told)
  const working = signs.working
  // The warning of "Restart without update" (asked while busy) brings no
  // update: no update chip, a heads-up with none, a Restart without it.
  const asIs = warning?.asIs === true
  const brings = asIs ? null : update
  // CXF38 part 2 (2.1.3-beta.38): the warning's Pick a conversation choice,
  // where the header's caret was: a harness whose plain Restart opens no
  // list. 2.1.3-beta.42 (PARI42 PR 4, D28 and D40): and on a tab on another
  // machine through the session helper, for both assistants, kept there or
  // not: its Restart ends the CLI there first (main is asked, then the tab
  // restarts: lib/remoteProgramRestart.ts), so even a tab its machine keeps
  // has a list to open. The plain Restart carries no pick: it resumes the
  // conversation by its id.
  // Whether a harness lists its conversations on a machine is its descriptor's word, never its name (remoteConversationList): on a tab
  // on a machine that word alone decides, so the name check that decides it on this computer (restartPicksConversation) lets no
  // harness through there whatever its descriptor says.
  const listsOnMachine = tryGetRendererProvider(provider)?.remoteConversationList === true
  const offerPick = harness && session.kind !== 'ask' && (kind === 'remote' ? listsOnMachine : !restartPicksConversation(session.provider))
  const btnRef = useRef<HTMLButtonElement>(null)
  const latestSession = useRef(session)
  latestSession.current = session

  const busyNow = () => isRestarting(sessionId) || !!useRestartFlowStore.getState().updating[sessionId] || !!useRestartFlowStore.getState().ending[sessionId]
  const open = () => {
    if (busyNow()) return
    if (useTabLinkStore.getState().links[sessionId]) return
    useRestartFlowStore.getState().openWarning(sessionId)
  }
  const close = useCallback((refocus: boolean) => {
    useRestartFlowStore.getState().closeWarning(sessionId)
    if (refocus) btnRef.current?.focus()
  }, [sessionId])
  const restartNow = (withUpdate: boolean) => {
    const pick = warning?.pick === true
    close(false)
    // The restart goes on; it does not wait for a heads-up that does (#853).
    dropWaitingTell(sessionId)
    void runRestart({
      sessionId,
      kind,
      update: withUpdate ? update : null,
      machine,
      ...(did ? { did } : {}),
      endsFirst: reading.localEndsFirst.includes(provider),
      installKey: where,
      pick,
      // Not idle, for a Retry: a turn on its screen, or background tasks on it
      // now (read afresh, as the warning's chip is).
      busy: () => {
        if (!harness) return false
        const now = busyOf(tabSign(latestSession.current))
        return now.working || now.background > 0
      },
    })
  }
  const tell = () => {
    close(true)
    void tellSession(sessionId, brings ? brings.name : null, stamp)
  }

  const [hover, setHover] = useState(false)
  const base = controlStyle(restarting || ending, face.adapt)
  const style = hover && !restarting && !ending && !face.busy && !face.adapt ? { ...base, background: 'color-mix(in srgb, var(--status-danger) 14%, transparent)', color: 'var(--status-danger)' } : base

  return (
    <span className="flex items-center gap-1 shrink-0" data-strip-restart="">
      {hasReconnect(session, kind, heldHere) && (kind === 'local' ? <HeldReconnect session={session} pillClass={pillClass} /> : <RemoteReconnect session={session} pillClass={pillClass} />)}
      <button
        ref={btnRef}
        onClick={open}
        className={`${pillClass} restart-ctl`}
        style={style}
        onMouseEnter={() => { if (!busyNow()) setHover(true) }}
        onMouseLeave={() => setHover(false)}
        aria-disabled={face.busy || linked || undefined}
        aria-haspopup="dialog"
        aria-expanded={warning ? true : undefined}
        title={RESTART_WORDS.title}
        data-adapt={face.adapt ? '' : undefined}
        data-testid="strip-restart"
      >
        <span className="restart-state" data-on={face.state ? '' : undefined} data-testid="restart-state">
          {face.state && (
            <span className="restart-state-in">
              {face.state.mark === 'up' ? UP_MARK : TICK_MARK}
              <span>{face.state.text}</span>
              <span className="restart-sep" aria-hidden>·</span>
            </span>
          )}
        </span>
        <RestartWord key={sessionId} sessionId={sessionId} busyWord={updating ? RESTART_WORDS.updating : ending ? RESTART_WORDS.restarting : undefined} />
      </button>
      {warning && btnRef.current && (
        <RestartWarning
          trigger={btnRef.current}
          pick={warning.pick === true}
          {...(offerPick ? { onPick: () => useRestartFlowStore.getState().setPick(sessionId, warning.pick !== true) } : {})}
          chips={warningChips(working, signs.background, brings, far ? machine : null)}
          focus={warningFocus(working, signs.background, harness)}
          canTell={harness}
          told={told}
          danger={working}
          onTell={tell}
          onCancel={() => { dropWaitingTell(sessionId); close(true) }}
          onDismiss={() => { dropWaitingTell(sessionId); close(false) }}
          onRestart={() => restartNow(!asIs)}
        />
      )}
    </span>
  )
}

/** The warning (the mockup's .dlg): over the status line, end-aligned to the
 *  control, portalled onto the body so no clip cuts it. */
export function RestartWarning({ trigger, pick = false, onPick, chips, focus, canTell, told, danger, onTell, onCancel, onDismiss, onRestart }: {
  trigger: HTMLElement
  /** Its Restart opens the conversation list: the choice (`onPick`) is
   *  pressed, the one place that says so. */
  pick?: boolean
  /** Given, the warning offers Pick a conversation, pressed while `pick`
   *  is on; a press turns it on or off. */
  onPick?: () => void
  chips: readonly WarningChip[]
  focus: 'tell' | 'restart'
  canTell: boolean
  told: boolean
  danger: boolean
  onTell: () => void
  /** Escape and Cancel: closed, the keyboard back on the control. */
  onCancel: () => void
  /** A press outside: closed, the keyboard left where that press put it. */
  onDismiss: () => void
  onRestart: () => void
}) {
  useMenuOccludesNativePanes(true, { onBody: true })
  const ref = useRef<HTMLDivElement>(null)
  const tellRef = useRef<HTMLButtonElement>(null)
  const restartRef = useRef<HTMLButtonElement>(null)
  const r = trigger.getBoundingClientRect()
  const style: React.CSSProperties = {
    position: 'fixed',
    right: Math.max(8, window.innerWidth - (r.right + 6)),
    bottom: Math.max(8, window.innerHeight - (r.top - 8)),
  }
  useLayoutEffect(() => {
    ;(focus === 'tell' && tellRef.current ? tellRef.current : restartRef.current)?.focus()
    // Opened once: the button it opens on does not move under the keyboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || trigger.contains(t)) return
      onDismiss()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); return }
      // Tab stays inside the warning, both ways.
      if (e.key !== 'Tab') return
      const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      if (btns.length === 0) return
      e.preventDefault()
      const at = btns.indexOf(document.activeElement as HTMLButtonElement)
      btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [trigger, onCancel, onDismiss])
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="false" aria-labelledby="restart-warning-title" className="restart-dlg" style={style} data-testid="restart-warning">
      <div className="restart-dlg-head">
        <div id="restart-warning-title" className="restart-dlg-title">{RESTART_WORDS.title}</div>
      </div>
      <div className="restart-dlg-chips" data-testid="restart-warning-chips">
        {chips.map((c, i) => (
          <span key={i} className="restart-chip" data-kind={c.kind} data-tone={c.tone} data-testid={`restart-chip-${c.kind}`}>
            {c.kind === 'update' && UP_MARK}
            {c.text}
          </span>
        ))}
        {onPick && (
          <button type="button" className="restart-chip restart-choice" aria-pressed={pick} onClick={onPick} data-testid="restart-warning-pick">
            {RESTART_WORDS.pickChoice}
          </button>
        )}
      </div>
      <div className="restart-dlg-btns">
        {canTell && (
          <button ref={tellRef} type="button" className="restart-btn" onClick={onTell} data-testid="restart-warning-tell">
            {told ? RESTART_WORDS.tellAgain : RESTART_WORDS.tell}
          </button>
        )}
        <span className="flex-1" aria-hidden />
        <button type="button" className="restart-btn" onClick={onCancel} data-testid="restart-warning-cancel">
          {RESTART_WORDS.cancel}
        </button>
        <button ref={restartRef} type="button" className="restart-btn restart-btn--go" data-danger={danger ? '' : undefined} onClick={onRestart} data-testid="restart-warning-restart">
          {RESTART_WORDS.restart}
        </button>
      </div>
    </div>,
    document.body,
  )
}
