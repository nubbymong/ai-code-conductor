/**
 * What a press of Restart puts together for one tab, in one place: the kind of
 * tab, the update that waits, the machine, what ends first, the busy marks,
 * and what the warning says and does. The status line's Restart
 * (components/RestartControl.tsx) and a session card's
 * (components/sidebar/RestartFromMenu.tsx) draw their warning from it, so
 * every Restart with a warning is one road into lib/restartRun.
 */
import { useEffect, useRef, useState } from 'react'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { useRestartFlowStore } from '../stores/restartFlowStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { readSessionScreen } from '../components/terminal/screenRegistry'
import { isRestarting } from '../components/RestartWord'
import { hasSpawned } from '../ptyTracker'
import { tabRunStamp } from '../components/TabToast'
import { remoteProgramName, updateInstalledOnScreen } from '../lib/remoteProgramRestart'
import { readSign, type SessionSign, type SignReadOptions } from '../lib/sessionSign'
import { machineCliVersion } from '../utils/hostProviderAccounts'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { restartPicksConversation } from '../utils/launchAccount'
import { tryGetRendererProvider } from '../providers/core'
import {
  installKey,
  isFarKind,
  machineFlavour,
  restartTabKind,
  waitingUpdate,
  warningChips,
  warningFocus,
  type RestartTabKind,
  type WaitingUpdate,
} from '../lib/restartControl'
import { dropWaitingTell, runRestart, tellSession } from '../lib/restartRun'

/** How often the shown tab's screen is read for its harness's update notice
 *  and its background tasks. */
export const SCREEN_READ_MS = 3000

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

/** Nothing runs in the tab: never started, its process ended, or no terminal of it has started. */
export function nothingRuns(session: Pick<Session, 'id' | 'neverStarted' | 'ptyExited'>): boolean {
  return !!session.neverStarted || !!session.ptyExited || !hasSpawned(session.id)
}

/** A Restart is held: one is under way (the install step, the end of its tmux
 *  session, the restart itself), or the tab has no link. */
export function useRestartHeld(sessionId: string): boolean {
  const linked = useTabLinkStore((s) => !!s.links[sessionId])
  const updating = useRestartFlowStore((s) => !!s.updating[sessionId])
  const ending = useRestartFlowStore((s) => !!s.ending[sessionId])
  return linked || updating || ending
}

/** Open a tab's Restart warning, unless a Restart of it is held (read now, so
 *  a press never acts on a render a step behind). `at`: from a card's menu. */
export function openRestartWarning(sessionId: string, at?: 'card'): void {
  const flow = useRestartFlowStore.getState()
  if (useTabLinkStore.getState().links[sessionId] || flow.updating[sessionId] || flow.ending[sessionId]) return
  flow.openWarning(sessionId, at ? { at } : undefined)
}

export function useRestartInput(session: Session, viaHelper: boolean) {
  const sessionId = session.id
  const provider = session.provider ?? DEFAULT_PROVIDER_ID
  const harness = !session.shellOnly
  const kind: RestartTabKind = restartTabKind(session, viaHelper)
  const far = isFarKind(kind)
  const restarting = useTabLinkStore((s) => s.links[sessionId] === 'restarting')
  const linked = useTabLinkStore((s) => !!s.links[sessionId])
  const updating = useRestartFlowStore((s) => !!s.updating[sessionId])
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
  const held = useRestartHeld(sessionId)
  useEffect(() => {
    if (warning && held) useRestartFlowStore.getState().closeWarning(sessionId)
  }, [warning, held, sessionId])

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
  // on a machine that word alone decides, so the package's word that decides it on this computer (restartPicksConversation) lets no
  // harness through there whatever its descriptor says.
  const listsOnMachine = tryGetRendererProvider(provider)?.remoteConversationList === true
  const offerPick = harness && session.kind !== 'ask' && (kind === 'remote' ? listsOnMachine : !restartPicksConversation(session.provider))
  const latestSession = useRef(session)
  latestSession.current = session

  const busyNow = () => isRestarting(sessionId) || !!useRestartFlowStore.getState().updating[sessionId] || !!useRestartFlowStore.getState().ending[sessionId]
  const open = () => openRestartWarning(sessionId)
  const restartNow = (withUpdate: boolean, close: (refocus: boolean) => void) => {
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
  /** What the warning draws and does (RestartWarning), but for where it is:
   *  `close` closes it, giving the keyboard back where it was opened from when
   *  asked to. */
  const warningProps = (close: (refocus: boolean) => void) => ({
    pick: warning?.pick === true,
    ...(offerPick ? { onPick: () => useRestartFlowStore.getState().setPick(sessionId, warning?.pick !== true) } : {}),
    chips: warningChips(working, signs.background, brings, far ? machine : null),
    focus: warningFocus(working, signs.background, harness),
    canTell: harness,
    told,
    danger: working,
    onTell: () => { close(true); void tellSession(sessionId, brings ? brings.name : null, stamp) },
    onCancel: () => { dropWaitingTell(sessionId); close(true) },
    onDismiss: () => { dropWaitingTell(sessionId); close(false) },
    onRestart: () => restartNow(!asIs, close),
  })

  return { sessionId, kind, restarting, linked, updating, ending, told, warning, update, busyNow, open, warningProps }
}
