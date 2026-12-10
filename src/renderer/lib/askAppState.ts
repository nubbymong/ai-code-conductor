// The app state Ask Conductor reads (2.1.3-beta.34, the approved "Ask
// Conductor with mods" v2, canvas 5811407c), built from what the window
// already holds and draws: the Services overlay's helper cards (one rule for
// each machine's helper state), the Machines page's list of machines, the
// tabs, and the Switch Account list of the Ask session's own assistant (the
// Accounts page's figures, least used first). The shape and its allowlist are
// shared/ask-app-state.ts; main rebuilds what it is handed by that allowlist
// before the Conductor MCP server's read-only app_state tool answers it.
//
// Names only as those surfaces write them, figures and states as words:
// never a path, an address, an e-mail or an id.
import { ASK_APP_STATE_VERSION, askBandOf, type AskAccount, type AskAppState, type AskBand, type AskHelperState, type AskMachine, type AskMachineState, type AskSession, type AskSessionState } from '../../shared/ask-app-state'
import type { RemoteMachineView } from '../../shared/remote-machines'
import type { HelperCardModel } from '../components/services/servicesModel'
import type { SwitchRow } from '../components/switch-account/model'
import { sessionMachine } from '../utils/hostAccounts'
import type { Session } from '../stores/sessionStore'

/** The tab fields the state reads. */
export type AskStateSession = Pick<Session, 'id' | 'kind' | 'label' | 'customName' | 'status' | 'needsAttention' | 'ptyExited' | 'neverStarted' | 'shellOnly' | 'sshConfig' | 'remoteDid'>

/** The helper's state in the band's three words: healthy (the card's ok),
 *  needs a check (the card needs you), none (off, not there, or on its way:
 *  starting, reconnecting, reading). */
export function askHelperState(card: Pick<HelperCardModel, 'state'>): AskHelperState {
  if (card.state.tone === 'ok') return 'healthy'
  if (card.state.tone === 'needs') return 'needs-check'
  return 'none'
}

/** The machine's state as the Machines page words it: This computer is
 *  Ready; an added machine is Not reachable at its last Check, Needs Check
 *  before one answered, else Reachable. */
export function askMachineState(card: Pick<HelperCardModel, 'remote' | 'reachable'>, view: Pick<RemoteMachineView, 'reachable' | 'checked'> | undefined): AskMachineState {
  if (!card.remote) return 'ready'
  if (view ? !view.reachable : !card.reachable) return 'not-reachable'
  if (view && !view.checked) return 'needs-check'
  return 'reachable'
}

/** A tab's state: waiting on the person, working, or idle. */
export function askSessionState(s: Pick<Session, 'status' | 'needsAttention'>): AskSessionState {
  if (s.needsAttention === true) return 'needs-you'
  return s.status === 'working' ? 'working' : 'idle'
}

/** The tab's name as its card writes it. */
function tabName(s: Pick<Session, 'label' | 'customName'>): string {
  const own = typeof s.customName === 'string' ? s.customName.trim() : ''
  return own || s.label
}

/** A tab of an assistant running now: not a terminal tab, not ended, not
 *  waiting for its first start, and not Ask Conductor itself. */
function runningAgentTab(s: AskStateSession): boolean {
  return s.kind !== 'ask' && s.shellOnly !== true && s.ptyExited !== true && s.neverStarted !== true
}

/** The version a card's system line names after "helper", or null. */
function helperVersionOf(card: Pick<HelperCardModel, 'system'>): string | null {
  const m = /(?:^|\s)helper (\S+)$/.exec(card.system)
  return m ? m[1] : null
}

export interface AskAppStateInput {
  app: string
  now: number
  cards: readonly HelperCardModel[]
  machines: readonly RemoteMachineView[]
  sessions: readonly AskStateSession[]
  /** The Switch Account list of the Ask session (its assistant's accounts). */
  accounts: readonly SwitchRow[]
  /** The tabs on each account, by the account's `<provider>:<id>` key. */
  running: Readonly<Record<string, readonly string[]>>
}

export function buildAskAppState(input: AskAppStateInput): AskAppState {
  const byDid = new Map(input.machines.map((m) => [m.did, m] as const))
  const agentTabs = input.sessions.filter(runningAgentTab)
  const machines: AskMachine[] = input.cards.map((card) => {
    const view = card.remote ? byDid.get(card.key) : undefined
    const tabs = card.remote
      ? agentTabs.filter((s) => !!s.sshConfig && sessionMachine(s, input.machines)?.did === card.key)
      : agentTabs.filter((s) => !s.sshConfig)
    const sessions: AskSession[] = tabs.map((s) => ({ name: tabName(s), state: askSessionState(s) }))
    return {
      name: card.name,
      here: !card.remote,
      state: askMachineState(card, view),
      helper: askHelperState(card),
      helperVersion: helperVersionOf(card),
      // This computer's is main's own reading (the app_state tool adds it).
      claudeCode: view?.claudeVersion ?? null,
      sessions,
    }
  })
  const accounts: AskAccount[] = input.accounts.map((row) => {
    const band: AskBand = row.used === null ? 'none' : row.band === 'none' ? askBandOf(row.used) : row.band
    return {
      name: row.name,
      weekly: row.used,
      band,
      resetsInHours: row.hours,
      inUse: row.inUse,
      session: input.running[row.key]?.[0] ?? null,
    }
  })
  return { v: ASK_APP_STATE_VERSION, app: input.app, at: input.now, machines, accounts }
}

/** The value without its time, to tell a change from a repeat. */
export function askAppStateKey(state: AskAppState): string {
  return JSON.stringify({ ...state, at: 0 })
}
