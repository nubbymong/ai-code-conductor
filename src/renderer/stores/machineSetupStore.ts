// One machine's set-up, above the pages (2.1.3-beta.45, the approved drawing). One record for each machine
// (`user@host:port`): its name as typed, where it stands, what it asks, what failed, its sessions. Page 2 of "after an
// update", the "Set up this machine" window and the tabs' notices all read it, so Back, Open my sessions and a second
// press find it as it is, and a set-up goes on behind Restoring. The set-up uses the doors the Machines page has:
// PREPARE and ADD for a saved config, CONNECT with a password or a key file the person gives. Nothing reaches a machine
// before a press, and no session is ended.
import { create } from 'zustand'
import type { TerminalConfig } from './configStore'
import { useConfigStore } from './configStore'
import { useSessionStore, type Session } from './sessionStore'
import { useHostAccountsStore } from './hostAccountsStore'
import { useRemoteSignInStore } from './remoteSignInStore'
import { usePasteHintStore } from './pasteHintStore'
import { useTabLinkStore } from './tabLinkStore'
import { tabRunStamp } from '../utils/tabRunStamp'
import { sessionMachine } from '../utils/hostAccounts'
import { failedState, type MachineState } from '../setup/machine-setup'
import { persistsThere, startingName, targetOf, type MachineRow, type Target, type WaitingSession } from '../setup/finish-rows'
import { machineTabNotice, routeNoteOrigin } from '../setup/machine-tab'
import { tabShowsSetUp } from '../components/sidebar/useMachineNotSetUp'
import { STEP_CONNECTING, STEP_HELPER, STEP_KEY, STEP_PASSWORD, stepBringing } from '../setup/update-words'
import type { RemoteSignInAsk } from '../../shared/remote-sign-in'
import type { RemoteFailure } from '../../shared/remote-machines'
import { machineReasonText } from '../../shared/machine-reason-words'

/** ssh's question while a step runs. */
export interface MachineQuestion {
  id: string
  kind: RemoteSignInAsk['kind']
  /** The key's path, or the user and address the password is for. */
  subject: string
  /** ssh asked again: what was typed before was not taken. */
  again: boolean
}

/** A start that happens once the machine is set up, with no second press. */
export interface WaitingStart {
  config: TerminalConfig
  /** The tab it restarts, when it restarts one. */
  tabId?: string
  then: () => void
}

export interface MachineRecord extends Target {
  /** The saved config PREPARE and CONNECT are given. */
  configId: string
  /** The name the field starts with. */
  startingName: string
  /** The name as typed; kept at every set-up. */
  name: string
  state: MachineState
  question: MachineQuestion | null
  /** The saved sessions that wait for it. */
  sessions: readonly WaitingSession[]
  /** The starts asked of the window or a tab's button. */
  starts: readonly WaitingStart[]
  /** The "Set up this machine" window is asked for. */
  windowOpen: boolean
}

export interface MachineSetupState {
  records: Readonly<Record<string, MachineRecord>>
  /** The targets whose window is asked for, first asked first. */
  windows: readonly string[]
  /** The rows of page 2: a record for each, kept as it is where there is one. */
  know: (rows: readonly MachineRow[]) => void
  /** A saved config started, or a tab's button pressed, on a machine that is not set up. False when the config names no
   *  machine. A machine already set up runs `then` at once. */
  ask: (config: TerminalConfig, then: () => void, tabId?: string, how?: { window?: boolean }) => boolean
  setName: (target: string, name: string) => void
  /** Sets the machine up, or goes on with a password or a key file. */
  run: (target: string, typed?: { password?: string; keyFile?: string }) => Promise<void>
  /** The answer to ssh's question. */
  answer: (target: string, value: string) => void
  /** Ends an unanswered question, which ends the step. */
  stop: (target: string) => void
  /** The window goes. `keepStarts`: the set-up runs on, and the starts happen when it is done. */
  closeWindow: (target: string, keepStarts?: boolean) => void
  /** The system's file box for a key file; null when none is picked. */
  browseKey: () => Promise<string | null>
}

interface Answer {
  ok: boolean
  message?: string
  did?: string
  failure?: RemoteFailure
}

/** Whether Stop can be offered: ssh is asking, or the machine is looked at or the helper is put there, where a Stop ends
 *  the step. Not while the sessions come back: the set-up is done by then. */
export function canStop(record: Pick<MachineRecord, 'state' | 'question'>): boolean {
  return record.state.kind === 'working' && (record.question !== null || !record.state.bringing)
}

/** The steps under way, and the ones the person stopped. */
const running = new Set<string>()
const stopped = new Set<string>()
/** The steps under way in which main took a password, or a key's passphrase, the person gave to ssh's own question. */
const passwordGiven = new Set<string>()
const passphraseGiven = new Set<string>()
/** By question id: an answer is on its way to main, or main did not take it. */
const answering = new Set<string>()
const notTaken = new Set<string>()
/** By target: the token of the Add under way, which is what a Stop of it names. */
const adds = new Map<string, string>()
/** By target: the name of the Connect that checks a password or a key file now, which a Stop of it names. */
const checks = new Map<string, string>()
/** By target: which run is the live one. A run a Stop left behind writes nothing when it answers. */
const runs = new Map<string, number>()

/** A name of 32 hex, for main to end a Connect by. */
const freshName = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

const tabTargetOf = (tab: Session): string | null => targetOf(useConfigStore.getState().configs.find((c) => c.id === tab.configId))?.target ?? null

/** The saved config a set-up of `r` goes by: one whose address is this machine's now, the record's own where it still is. */
function configFor(r: MachineRecord): TerminalConfig | undefined {
  const here = useConfigStore.getState().configs.filter((c) => targetOf(c)?.target === r.target)
  return here.find((c) => c.id === r.configId) ?? here[0]
}

/** The tabs of `target` whose last start came to nothing (stores/tabLinkStore.ts): what a set-up starts again. A tab
 *  the person ended stays ended. */
function refusedTabs(r: MachineRecord): Session[] {
  const { nothing } = useTabLinkStore.getState()
  return useSessionStore.getState().sessions.filter((t) => tabTargetOf(t) === r.target && nothing[t.id] !== undefined)
}

/** The tabs of `target` that show nothing running, or are waiting for it. */
function waitingTabs(r: MachineRecord): Session[] {
  const waits = new Set(r.sessions.map((s) => s.id))
  return useSessionStore.getState().sessions.filter((t) => tabTargetOf(t) === r.target && (waits.has(t.id) || t.ptyExited === true))
}

export const useMachineSetupStore = create<MachineSetupState>((set, get) => {
  const patch = (target: string, change: Partial<MachineRecord>): void => {
    const now = get().records[target]
    if (!now) return
    const next = { ...now, ...change }
    set((s) => ({ records: { ...s.records, [target]: next } }))
    if (next.state !== now.state || next.question?.id !== now.question?.id) tellTabs(next)
  }

  /** The waiting tabs say where the set-up stands, with the button that goes on. */
  function tellTabs(r: MachineRecord): void {
    for (const tab of waitingTabs(r)) {
      const origin = routeNoteOrigin(tab.id)
      const notice = machineTabNotice({ name: r.name.trim() || r.startingName, state: r.state, asks: r.question?.kind ?? null, persistent: persistsThere(useConfigStore.getState().configs.find((c) => c.id === tab.configId)) })
      // A tab whose own pane says it gets no notice beside it.
      if (!notice || tabShowsSetUp(tab)) { usePasteHintStore.getState().resolve(tab.id, origin); continue }
      const config = useConfigStore.getState().configs.find((c) => c.id === tab.configId)
      usePasteHintStore.getState().notify(tab.id, {
        text: notice.text,
        ...(notice.hint ? { hint: [notice.hint], title: `${notice.text}. ${notice.hint}` } : {}),
        tone: 'needs',
        ms: null,
        origin,
        run: tabRunStamp(tab),
        ...(notice.action && config ? { action: { label: notice.action, run: () => { get().ask(config, () => { void restartTabs([tab.id]) }, tab.id) } } } : {}),
      })
    }
  }

  // Loaded at the moment of use: the launch hook asks this store, and the restart reads the launch hook.
  async function restartTabs(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    const { restartSessionNow } = await import('../hooks/useRestartSession')
    for (const id of ids) {
      const tab = useSessionStore.getState().getSession(id)
      if (tab) restartSessionNow(tab, undefined, { keepPartner: true })
    }
  }

  /** The helper is in place: the name is kept, the machine is read again, and what waited comes back. */
  async function finish(target: string, did: string): Promise<void> {
    const r = get().records[target]
    if (!r) return
    // A machine of another address is not the one this row sets up: it is neither named for it nor shown done.
    const kept = await window.electronAPI.machines.remote.state().catch(() => null)
    const made = kept?.machines.find((m) => m.did === did)
    if (made && made.target !== target) {
      patch(target, { state: { kind: 'helper', reason: '' }, question: null })
      return
    }
    const first = r.sessions[0]?.label ?? r.starts[0]?.config.label ?? r.name
    patch(target, { state: { kind: 'working', step: stepBringing(Math.max(1, r.sessions.length), first), bringing: true }, question: null })
    const name = get().records[target]!.name.trim() || r.startingName
    await window.electronAPI.machines.remote.rename(did, name).catch(() => undefined)
    // The list is read again first, so a start that follows finds the machine.
    await Promise.resolve(useHostAccountsStore.getState().load({ force: true })).catch(() => undefined)
    const now = get().records[target]!
    const asked = new Set(now.starts.map((s) => s.tabId).filter(Boolean))
    const restarted = refusedTabs(now).filter((t) => !asked.has(t.id)).map((t) => t.id)
    await restartTabs(restarted)
    for (const s of now.starts) s.then()
    set((st) => ({ windows: st.windows.filter((w) => w !== target) }))
    patch(target, { state: { kind: 'done', did }, starts: [], windowOpen: false })
  }

  return {
    records: {},
    windows: [],

    know: (rows) => {
      set((s) => {
        let changed = false
        const records = { ...s.records }
        for (const row of rows) {
          const had = records[row.target]
          if (had) {
            if (had.sessions.length === row.sessions.length && had.sessions.every((x, i) => x.id === row.sessions[i].id)) continue
            records[row.target] = { ...had, sessions: row.sessions }
          } else {
            records[row.target] = {
              target: row.target, user: row.user, host: row.host, port: row.port, configId: row.configId, startingName: row.name,
              name: row.name, state: { kind: 'ready' }, question: null, sessions: row.sessions, starts: [], windowOpen: false,
            }
          }
          changed = true
        }
        return changed ? { records } : s
      })
    },

    ask: (config, then, tabId, how) => {
      const t = targetOf(config)
      if (!t) return false
      const hosts = useHostAccountsStore.getState()
      if (hosts.loaded && sessionMachine(config, hosts.machines)) { then(); return true }
      const had = get().records[t.target]
      const base: MachineRecord = had ?? {
        ...t, configId: config.id, startingName: startingName(t.host, config.label), name: startingName(t.host, config.label),
        state: { kind: 'ready' }, question: null, sessions: [], starts: [], windowOpen: false,
      }
      const starts = base.starts.some((x) => x.config.id === config.id && x.tabId === tabId) ? base.starts : [...base.starts, { config, tabId, then }]
      // Set up once and taken off the machines list since: it is to set up again.
      const state: MachineState = base.state.kind === 'done' ? { kind: 'ready' } : base.state
      // A tab's own view sets the machine up in place: no window.
      const inWindow = how?.window !== false
      set((s) => ({
        records: { ...s.records, [t.target]: { ...base, configId: base.state.kind === 'done' ? config.id : base.configId, starts, state, windowOpen: inWindow || base.windowOpen } },
        windows: !inWindow || s.windows.includes(t.target) ? s.windows : [...s.windows, t.target],
      }))
      return true
    },

    setName: (target, name) => patch(target, { name }),

    run: async (target, given) => {
      const r = get().records[target]
      if (!r || r.state.kind === 'working' || r.state.kind === 'done' || running.has(target)) return
      // The key file whose passphrase was not taken goes again, so ssh asks for it again.
      const typed = given ?? (r.state.kind === 'passphrase' && r.state.keyFile ? { keyFile: r.state.keyFile } : undefined)
      const config = configFor(r)
      if (!config) { patch(target, { state: { kind: 'helper', reason: machineReasonText('config-not-found') }, question: null }); return }
      running.add(target)
      stopped.delete(target)
      passwordGiven.delete(target)
      passphraseGiven.delete(target)
      const mine = (runs.get(target) ?? 0) + 1
      runs.set(target, mine)
      const left = (): boolean => runs.get(target) !== mine
      const asked: Array<Pick<MachineQuestion, 'id' | 'kind' | 'subject'>> = []
      const ask = (): void => {
        if (left()) return
        const a = useRemoteSignInStore.getState().asks.find((x) => x.machine === target)
        if (a && !asked.some((x) => x.id === a.id)) asked.push({ id: a.id, kind: a.kind, subject: a.subject })
        // Asked again for the same thing: the answer before was not taken. A question of another kind is a first one.
        const again = !!a && asked.slice(0, asked.findIndex((x) => x.id === a.id)).some((x) => x.kind === a.kind && x.subject === a.subject)
        const question = a ? { id: a.id, kind: a.kind, subject: a.subject, again } : null
        if (get().records[target]?.question?.id !== question?.id) patch(target, { question })
      }
      // Sent with the step, or given to ssh's question while it ran: a sign-in refused after either was that password.
      const passwordTried = (): boolean => !!typed?.password || passwordGiven.has(target)
      const failed = (x: { message?: string; failure?: RemoteFailure }): void => {
        const after = failedState(x, passwordTried(), passphraseGiven.has(target))
        const state: MachineState = stopped.has(target) ? { kind: 'ready', stopped: true }
          : after.kind === 'passphrase' && typed?.keyFile ? { ...after, keyFile: typed.keyFile } : after
        patch(target, { state, question: null })
      }
      patch(target, { state: { kind: 'working', step: typed?.password ? STEP_PASSWORD : typed?.keyFile ? STEP_KEY : STEP_CONNECTING }, question: null })
      const unwatch = useRemoteSignInStore.subscribe(ask)
      ask()
      try {
        const remote = window.electronAPI.machines.remote
        let token: string
        if (typed?.password || typed?.keyFile) {
          const stopToken = freshName()
          checks.set(target, stopToken)
          const c = await remote.connect({
            host: r.host, user: r.user, port: r.port, fromConfig: config.id, thisAddress: true, stopToken,
            ...(typed.keyFile ? { signIn: 'key' as const, keyFile: typed.keyFile } : { signIn: 'password' as const, password: typed.password }),
          })
          if (left()) return
          checks.delete(target)
          if (!c.ok) return failed(c)
          if (stopped.has(target)) return failed({})
          if (c.kind === 'existing') { await finish(target, c.existing.did); return }
          token = c.ask.token
        } else {
          const q = await remote.prepare(config.id)
          if (!q.ok) return failed(q)
          if (stopped.has(target)) return failed({})
          token = q.token
        }
        const add = (asked: string): Promise<Answer & { again?: { token: string } }> => { adds.set(target, asked); return remote.add(asked) }
        patch(target, { state: { kind: 'working', step: STEP_HELPER } })
        let res = await add(token)
        // The machine is the other system: nothing was sent, and the same press adds the files for it.
        if (res.again && !stopped.has(target)) res = await add(res.again.token)
        if (!res.ok || !res.did) return failed(res)
        await finish(target, res.did)
      } catch {
        if (!left()) patch(target, { state: { kind: 'silent' }, question: null })
      } finally {
        unwatch()
        // A question main did not take an answer to is not open there any more: it goes with the run that asked it.
        for (const q of asked) if (notTaken.delete(q.id)) useRemoteSignInStore.getState().drop(q.id)
        if (!left()) {
          running.delete(target)
          adds.delete(target)
          checks.delete(target)
        }
      }
    },

    answer: (target, value) => {
      const q = get().records[target]?.question
      if (!q || answering.has(q.id)) return
      answering.add(q.id)
      // The question stays until main has taken the answer; one it does not take stays too.
      void Promise.resolve(window.electronAPI.machines.remote.signInAnswer({ id: q.id, answer: value, keep: false }))
        .then((taken) => {
          if (!taken) { notTaken.add(q.id); return }
          (q.kind === 'password' ? passwordGiven : passphraseGiven).add(target)
          useRemoteSignInStore.getState().drop(q.id)
        })
        .catch(() => undefined)
        .finally(() => answering.delete(q.id))
    },

    stop: (target) => {
      const r = get().records[target]
      if (!r || !canStop(r)) return
      stopped.add(target)
      const q = r.question
      // An Add under way is ended in main, which records nothing; any other step ends on its own, and nothing is added after it.
      const under = adds.get(target)
      if (under !== undefined) void Promise.resolve(window.electronAPI.machines.remote.addStop(under)).catch(() => undefined)
      // A password or a key file being checked: main ends that connection, the row is stopped at once and a press works again.
      const checking = checks.get(target)
      if (checking !== undefined) {
        checks.delete(target)
        runs.set(target, (runs.get(target) ?? 0) + 1)
        running.delete(target)
        void Promise.resolve(window.electronAPI.machines.remote.addStop(checking)).catch(() => undefined)
        patch(target, { state: { kind: 'ready', stopped: true }, question: null })
      }
      if (!q) return
      void Promise.resolve(window.electronAPI.machines.remote.signInAnswer({ id: q.id, answer: null, keep: false })).catch(() => undefined)
      useRemoteSignInStore.getState().drop(q.id)
    },

    closeWindow: (target, keepStarts = false) => {
      set((s) => ({ windows: s.windows.filter((w) => w !== target) }))
      patch(target, { windowOpen: false, ...(keepStarts ? {} : { starts: [] }) })
    },

    browseKey: () => window.electronAPI.machines.remote.pickKeyFile().then((p) => p ?? null, () => null),
  }
})

/** Test seam: no record, nothing under way. */
export function resetMachineSetup(): void {
  running.clear()
  stopped.clear()
  adds.clear()
  checks.clear()
  runs.clear()
  passwordGiven.clear()
  passphraseGiven.clear()
  answering.clear()
  notTaken.clear()
  useMachineSetupStore.setState({ records: {}, windows: [] })
}
