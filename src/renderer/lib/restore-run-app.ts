/**
 * The app's one restore runner (2.1.3-beta.42, WAIT42 PR 7, #825): lib/restore-run.ts wired to the stores, and nothing else.
 *
 *   start    a tab behind the one in front is begun the way the old Start the rest began it: useStartNowStore.start lays it out behind the front
 *            tab so its own view builds its terminal and spawns exactly as at a first click, at the width the one rule of terminal widths gives it
 *            (components/terminal/terminalSize.ts), so nothing is resized at the user's first click. No other way to start a CLI exists here.
 *   read     ready = the session has drawn at the tab's own size and its card has its status; or it cannot start by rule (Not started). Drawn:
 *            the spawn answered, its link is live and, for a session that runs a CLI, its first output has come. The screen the app before left,
 *            written at its holder's width (shared/replay-at-holder-size.ts), is not that output, nor is anything before main says that screen is
 *            over (all of it sent, and the tab's size gone to the program): the program's own drawing after that is (2.1.3-beta.43, #877). What
 *            comes after that word while the screen is still being written counts once the write ends. A terminal only tab waits too, when main
 *            says its start took over a held terminal, or it was sent such a screen.
 *            Status: only a session taken over whose card showed one before (hadStatus, markSavedForUpdate) is waited for; a tab that had none, a
 *            run that started anew and a terminal have none to wait for. A tab whose last start reached nothing is unreached; a start that opened
 *            a question for the user is an ask. A CLI tab that has printed nothing yet but whose machine main says has answered (a session-helper
 *            tab's first attach), one of a machine that waits for its status, and any tab, a terminal-only one included, whose machine took the
 *            helper update and whose new start has not come back yet, is answered.
 *   wouldAsk what a first click on the tab would ask the user, read from the same rules the view uses (shouldGateAccountChoice, the launch step):
 *            such a tab is kept and its start is not begun, so no pile of dialogs waits under the cover. A sign-in question main has open for the
 *            tab's machine (its password, a key's passphrase) is one too. A password or a sudo password that ssh asks for in the terminal itself is
 *            not something the app is told of, so it is not read here.
 *
 * It tests no assistant by name: the account question is the view's own predicate (sessionLaunch), the sign-in question is the launch step's (launchAccount).
 */
import { useSyncExternalStore } from 'react'
import { createRestoreRunner, type Reading, type RestoreRunner, type RestoreView, type RunDeps } from './restore-run'
import { useSessionStore } from '../stores/sessionStore'
import { useTabLinkStore, isStartAwaited } from '../stores/tabLinkStore'
import { useAccountGateStore } from '../stores/accountGateStore'
import { useLaunchAckStore } from '../stores/launchAckStore'
import { useRemoteSignInStore } from '../stores/remoteSignInStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useStartNowStore } from '../components/terminal/coveredPane'
import { terminalSize } from '../components/terminal/terminalSize'
import { hasSpawned, isTakenOver, onSpawned } from '../ptyTracker'
import { shouldGateAccountChoice } from '../utils/sessionLaunch'
import { isReplayOver, readReplayAtHolderSize } from '../../shared/replay-at-holder-size'
import { unknownAssistantOf } from '../../shared/providers/ids'
import { resolveLaunchAccount, launchStep, providerOffForLaunch, launchStepRunsHere } from '../utils/launchAccount'

/** What the cover says of a session waiting for the user. */
export const ASK_WORDS = Object.freeze({
  account: 'Choose account',
  signIn: 'Confirm sign-in',
  password: 'Password sign-in',
  passphrase: 'Key passphrase',
})

/** Tabs whose first output of their own has been heard in this run of the app (a CLI that says nothing is not back). */
const firstOutput = new Set<string>()
/** The length of the replay a tab is about to be sent at its holder's size: the screen the app before left, at its width. */
const oldScreenLength = new Map<string, number>()
/** Tabs sent that screen, and whether main has said it is over: they wait for what their program draws after that, at their own width. */
const redrawOwed = new Map<string, boolean>()
/** Tabs whose program drew after that word while the screen was still being written: back once the write ends. */
const drewWhileWriting = new Set<string>()
/** Whether a tab's own screen is drawn. */
const drawn = (id: string): boolean => firstOutput.has(id) || (drewWhileWriting.has(id) && !terminalSize.replaying(id))
const listening = new Map<string, () => void>()
/** Who is told of a tab's first output: the run, once it watches, whether the tab was listened for before it began or not. */
const tellAtFirstOutput = new Map<string, () => void>()
/** Tabs whose machine main says has answered (its CLI runs there, or its helper update passed), whatever they have printed; heard from with their
 *  output. */
const answered = new Set<string>()
/** Tabs whose machine's helper main says it is updating, so their own time in a run does not count; heard with their output too. */
const updating = new Set<string>()

function listenForFirstOutput(id: string, onHeard?: () => void): void {
  if (firstOutput.has(id)) return
  if (onHeard) tellAtFirstOutput.set(id, onHeard)
  if (listening.has(id)) return
  // Heard with the output and before the tab's view hears it: main says it just before the replay it names.
  const offReplay = window.electronAPI?.pty?.onReplayAtHolderSize?.(id, (said) => {
    const notice = readReplayAtHolderSize(said)
    if (notice) oldScreenLength.set(id, notice.length)
    else if (isReplayOver(said) && redrawOwed.has(id)) redrawOwed.set(id, true)
  })
  const off = window.electronAPI?.pty?.onData?.(id, (data) => {
    if (firstOutput.has(id)) return
    const old = oldScreenLength.get(id)
    if (old !== undefined) {
      oldScreenLength.delete(id)
      if (data.length === old) { redrawOwed.set(id, false); return }
    }
    // Before main's word, what comes is the old screen still, or was drawn at its width. After it, the program may draw while the tab is
    // still writing that screen, and nothing more: that counts once the write ends.
    const over = redrawOwed.get(id)
    if (over === false) return
    if (over && terminalSize.replaying(id)) { drewWhileWriting.add(id); return }
    firstOutput.add(id)
    listening.get(id)?.()
    listening.delete(id)
    const tell = tellAtFirstOutput.get(id)
    tellAtFirstOutput.delete(id)
    tell?.()
  })
  // Listened for with the output and as early: the attach can come while the restore is still landing.
  const offFlow = window.electronAPI?.ssh?.onFlowState?.(id, (msg) => {
    if (msg.running !== true || answered.has(id)) return
    answered.add(id)
    tellAtFirstOutput.get(id)?.()
  })
  // Its machine's helper update: said before the tab's start comes back, and over at any later word.
  const offUpdate = window.electronAPI?.machines?.remote?.onHelperUpdate?.((n) => {
    if (n.sessionId !== id) return
    if (n.state === 'updating') updating.add(id)
    else updating.delete(id)
    if (n.state === 'updated') answered.add(id)
  })
  if (typeof off === 'function') listening.set(id, () => { off(); if (typeof offReplay === 'function') offReplay(); if (typeof offFlow === 'function') offFlow(); if (typeof offUpdate === 'function') offUpdate(); updating.delete(id) })
}

function sessionOf(id: string) {
  return useSessionStore.getState().sessions.find((s) => s.id === id)
}

/** The machine a tab runs on (one key per host and port), or null for this computer. The sign-in question is not keyed by this: a tab with another
 *  user name on the same machine is another sign-in and is asked about on its own (openSignInWord). */
export function machineKeyOf(id: string): string | null {
  const s = sessionOf(id)
  if (!s?.sshConfig) return null
  return `${s.sshConfig.host.trim().toLowerCase()}:${s.sshConfig.port}`
}

/** The word of a sign-in question main has open for this tab's machine (main names the machine `user@host:port`), or null. One whose wait has run
 *  out is over, whether or not it was ever drawn. */
function openSignInWord(s: ReturnType<typeof sessionOf>): string | null {
  if (!s?.sshConfig) return null
  const machine = `${s.sshConfig.username}@${s.sshConfig.host}:${s.sshConfig.port}`.toLowerCase()
  const now = Date.now()
  const ask = useRemoteSignInStore.getState().asks.find((a) => a.machine.toLowerCase() === machine && a.arrivedAt + a.waitMs > now)
  if (!ask) return null
  return ask.kind === 'password' ? ASK_WORDS.password : ASK_WORDS.passphrase
}

/** What a first click on this tab would ask the user, as the view that starts it would ask it; null when it asks nothing. */
export function wouldAskTab(id: string): string | null {
  const s = sessionOf(id)
  if (!s) return null
  const signIn = openSignInWord(s)
  if (signIn) return signIn
  const gate = useAccountGateStore.getState()
  const snapshot = useProviderAccountsStore.getState().snapshot
  // The account choice: the view's own rule (a resumed session on its own account was marked predetermined and asks nothing).
  const eligible = shouldGateAccountChoice({
    shellOnly: s.shellOnly,
    hasSession: true,
    profileCount: useAccountProfilesStore.getState().profiles.length,
    provider: s.provider,
    isSsh: !!s.sshConfig,
  })
  // No assistant is named here: a session with no provider recorded asks nothing in this reading (its own view asks what it asks, and that is read as an ask).
  const provider = s.provider
  if (provider === undefined || unknownAssistantOf(provider) !== undefined) return null
  const off = providerOffForLaunch(provider, snapshot)
  if (eligible && !gate.predetermined.includes(id) && !off) return ASK_WORDS.account
  // The launch step: a sign-in the user has not confirmed for this launch (the snapshot not loaded yet is read by the view; a question it opens is read as an ask).
  if (launchStepRunsHere({ shellOnly: s.shellOnly, isSsh: !!s.sshConfig }) && snapshot && !off) {
    const plan = resolveLaunchAccount(snapshot, provider, s.providerAccountId)
    if (launchStep(snapshot, plan, false).kind === 'ask') return ASK_WORDS.signIn
  }
  return null
}

/** What the stores say of a tab now. */
export function readTab(id: string): Reading {
  const s = sessionOf(id)
  if (!s) return 'gone'
  if (useAccountGateStore.getState().isPending(id)) return { asks: ASK_WORDS.account }
  if (useLaunchAckStore.getState().isPending(id)) return { asks: ASK_WORDS.signIn }
  const start = readStart(id, s)
  if (start !== 'pending' && start !== 'answered' && start !== 'updating') return start
  // Not back, and its machine waits for the user's answer: that is what it waits for.
  const signIn = openSignInWord(s)
  return signIn ? { asks: signIn } : start
}

/** Where the tab's own start stands. */
function readStart(id: string, s: NonNullable<ReturnType<typeof sessionOf>>): 'pending' | 'answered' | 'updating' | 'ready' | 'unreached' {
  const nothing = useTabLinkStore.getState().nothing[id]
  if (nothing === 'unreached') return 'unreached'
  // Not started by rule (its provider is off, a refusal, Not now): settled, and counted as ready.
  if (nothing === 'refused' || s.neverStarted || s.ptyExited) return 'ready'
  if (updating.has(id)) return 'updating'
  // Its start has not come back. A machine that has already answered (the update before the app's own restart) is no silent one.
  if (!hasSpawned(id) || isStartAwaited(id)) return answered.has(id) ? 'answered' : 'pending'
  // Its machine has answered and nothing of its own is printed yet: its screen may still be held back for that output, and one sent its old
  // screen has sent that much already; neither is silence of the machine's.
  const heard = (!s.shellOnly && answered.has(id)) || (redrawOwed.has(id) && machineKeyOf(id) !== null)
  if (heard && !drawn(id)) return 'answered'
  if (useTabLinkStore.getState().links[id] !== undefined) return 'pending'
  // A held terminal that was taken over (main's answer) prints its old screen after its start has answered: it waits for that as any tab does.
  if ((!s.shellOnly || redrawOwed.has(id) || isTakenOver(id)) && !drawn(id)) return 'pending'
  // Its card showed a status before and its session runs on: here main shows the last one as it takes the session over, a machine's holder sends its
  // newest at the attach. A machine that has drawn has answered, so it is never said to be silent for this.
  if (!s.shellOnly && s.hadStatus === true && s.contextPercent == null && isTakenOver(id)) return machineKeyOf(id) === null ? 'pending' : 'answered'
  return 'ready'
}

/** Begin the tab behind the one in front; its view takes the rule's width. */
export function startRestoredTab(id: string): void {
  useStartNowStore.getState().start([id])
}

/**
 * Begin hearing these tabs' first output. App calls it before a restore puts the tabs in the store: a tab's view can start it, and it can print (a kept
 * session replays its screen at once), while the restore is still landing and before the run begins. Heard only then, such a tab would read pending
 * until its time ran out.
 */
export function hearFirstOutput(ids: readonly string[]): void {
  for (const id of ids) listenForFirstOutput(id)
}

/** Stop hearing these tabs: their run has ended, or their restore did not land. A tab that printed nothing leaves no listener behind. */
export function stopHearing(ids: readonly string[]): void {
  for (const id of ids) {
    listening.get(id)?.()
    listening.delete(id)
    tellAtFirstOutput.delete(id)
    answered.delete(id)
    oldScreenLength.delete(id)
    redrawOwed.delete(id)
    drewWhileWriting.delete(id)
  }
}

function watchTabs(ids: readonly string[], fn: () => void): () => void {
  const offs: Array<() => void> = []
  for (const id of ids) listenForFirstOutput(id, fn)
  offs.push(useSessionStore.subscribe(fn))
  offs.push(useTabLinkStore.subscribe(fn))
  offs.push(useAccountGateStore.subscribe(fn))
  offs.push(useLaunchAckStore.subscribe(fn))
  offs.push(useRemoteSignInStore.subscribe(fn))
  // Told as a start is marked, which is before its view notes it as awaited (the same turn): read now, a terminal only tab would be back before
  // its start had answered. Read just after.
  offs.push(onSpawned(() => queueMicrotask(fn)))
  offs.push(terminalSize.onMeasured(fn))
  return () => { for (const off of offs) off(); stopHearing(ids) }
}

const deps: RunDeps = {
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  read: readTab,
  start: startRestoredTab,
  sized: () => terminalSize.measured(),
  machineOf: machineKeyOf,
  wouldAsk: wouldAskTab,
  watch: watchTabs,
}

/** The one runner of the app. */
export const restoreRunner: RestoreRunner = createRestoreRunner(deps)

/** The cover's state: null when no restore is under way and no cover stands. */
export function useRestoreView(): RestoreView | null {
  return useSyncExternalStore(restoreRunner.subscribe, restoreRunner.view)
}

/** Tests only: forget what this module heard. */
export function resetRestoreRunForTests(): void {
  for (const off of listening.values()) off()
  listening.clear()
  tellAtFirstOutput.clear()
  firstOutput.clear()
  oldScreenLength.clear()
  redrawOwed.clear()
  drewWhileWriting.clear()
  answered.clear()
}
