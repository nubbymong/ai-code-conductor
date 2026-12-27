// What a view of one machine's set-up is given, from its record, and what its controls call (2.1.3-beta.45). Page 2 after an update, the window of an
// older config and the tab of a machine not set up all go through this one place, so the three say and do the same.
import { useEffect, useState } from 'react'
import { useConfigStore, type TerminalConfig } from '../stores/configStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useRemoteSignInStore } from '../stores/remoteSignInStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { canStop, useMachineSetupStore, type MachineRecord } from '../stores/machineSetupStore'
import { isStartAwaited, useTabLinkStore } from '../stores/tabLinkStore'
import { hasSpawned, onSpawned } from '../ptyTracker'
import { useResolvedTheme } from '../hooks/useThemeController'
import { entryHarness } from '../components/sidebar/Badges'
import { bucketLegacyColorToKey, resolveIdentityColor } from '../../shared/identity-colors'
import { unsupportedIssueUrl } from '../../shared/unsupported-machine'
import { STEP_HELPER, STEP_KEY, STEP_PASSWORD } from './update-words'
import type { MachineState } from './machine-setup'
import type { WaitingSession } from './finish-rows'
import type { MachineCalls, MachineLook, SessionLook } from './look/types'
import { LiveCard } from './LiveCard'

/** How far a set-up is, for its line: the steps are few and none says how long it takes. */
export function progressOf(state: MachineState): number {
  if (state.kind !== 'working') return 0
  if (state.bringing) return 0.85
  if (state.step === STEP_HELPER) return 0.55
  return state.step === STEP_PASSWORD || state.step === STEP_KEY ? 0.3 : 0.15
}

/** A saved session or config as its card shows it: its name, its colour and its assistant's mark. */
export function sessionLook(s: WaitingSession, config: TerminalConfig | undefined, theme: 'dark' | 'light'): SessionLook {
  const colour = s.identityColorKey ?? config?.identityColorKey ?? bucketLegacyColorToKey(s.color ?? config?.color ?? '')
  return { id: s.id, name: s.customName?.trim() || s.label, color: resolveIdentityColor(colour, theme), harness: entryHarness(s.provider || s.shellOnly ? s : config ?? {}), machine: '' }
}

/** What waits for a machine: the saved sessions about to come back, or else what was started or asked for (the window, a tab). */
export function waitingOf(record: MachineRecord, tabs: readonly Session[]): WaitingSession[] {
  if (record.sessions.length > 0) return [...record.sessions]
  const out = new Map<string, WaitingSession>()
  for (const start of record.starts) {
    const tab = start.tabId ? tabs.find((t) => t.id === start.tabId) : undefined
    const c = start.config
    const id = start.tabId ?? c.id
    out.set(id, tab ? { ...tab, id } : { id, label: c.label, configId: c.id, color: c.color, identityColorKey: c.identityColorKey, provider: c.provider, shellOnly: c.shellOnly })
  }
  return [...out.values()]
}

/** Where a session that waited stands once its machine is set up, from its own tab: running, ended or not started, or
 *  still on the way (no tab yet, a start that has not come back, a screen that is still held back). */
function arrival(id: string, tabs: readonly Session[]): 'back' | 'gone' | 'coming' {
  const tab = tabs.find((t) => t.id === id)
  if (!tab || isStartAwaited(id)) return 'coming'
  const { links, nothing } = useTabLinkStore.getState()
  // A refusal noted before the start now under way was issued is that start's to clear.
  if (tab.ptyExited || tab.neverStarted || links[id] === 'off' || (nothing[id] === 'refused' && hasSpawned(id))) return 'gone'
  return hasSpawned(id) && links[id] === undefined && nothing[id] === undefined ? 'back' : 'coming'
}

/** The machines named, as their views take them, and what their controls call. While one of them runs a step, this place asks ssh's question itself. */
export function useMachineLooks(targets: readonly string[]): { looks: MachineLook[]; calls: MachineCalls } {
  const records = useMachineSetupStore((s) => s.records)
  const configs = useConfigStore((s) => s.configs)
  const tabs = useSessionStore((s) => s.sessions)
  const machines = useHostAccountsStore((s) => s.machines)
  const theme = useResolvedTheme()
  // What a session's arrival is read from: its link and its refusal, a start that comes back, and a spawn. All end with this place.
  useTabLinkStore((s) => s.links)
  useTabLinkStore((s) => s.nothing)
  useTabLinkStore((s) => s.answers)
  const [, setSpawns] = useState(0)
  useEffect(() => onSpawned(() => setSpawns((n) => n + 1)), [])
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const [keyFiles, setKeyFiles] = useState<Readonly<Record<string, string>>>({})

  // When this place goes, or the step ends, the app's own box has the question again at once.
  const working = targets.filter((t) => records[t]?.state.kind === 'working').join('\n')
  useEffect(() => {
    if (!working) return
    const held = working.split('\n')
    for (const t of held) useRemoteSignInStore.getState().claim(t)
    return () => { for (const t of held) useRemoteSignInStore.getState().unclaim(t) }
  }, [working])

  const looks = targets.flatMap((target): MachineLook[] => {
    const r = records[target]
    if (!r) return []
    const state = r.state
    const sessions = waitingOf(r, tabs).map((s) => sessionLook(s, configs.find((c) => c.id === (s.configId ?? r.configId)), theme))
    return [{
      id: target,
      name: r.name,
      fallback: r.startingName,
      user: r.user,
      address: r.host,
      os: state.kind === 'done' ? machines.find((m) => m.did === state.did)?.kind : undefined,
      sessions,
      state,
      question: r.question ? { kind: r.question.kind, again: r.question.again } : null,
      canStop: canStop(r),
      progress: progressOf(state),
      coming: state.kind === 'done' ? sessions.filter((x) => arrival(x.id, tabs) === 'coming').map((x) => x.id) : undefined,
      gone: state.kind === 'done' ? sessions.filter((x) => arrival(x.id, tabs) === 'gone').map((x) => x.id) : undefined,
      card: state.kind === 'done' ? LiveCard : undefined,
      asked: asked.has(target),
      keyFile: keyFiles[target],
    }]
  })

  const store = () => useMachineSetupStore.getState()
  const calls: MachineCalls = {
    onName: (id, name) => store().setName(id, name),
    onGo: (id) => { void store().run(id) },
    onAnswer: (id, value) => {
      const r = store().records[id]
      if (!r) return
      if (r.question) store().answer(id, value)
      else if (r.state.kind === 'password') void store().run(id, { password: value })
      else if (r.state.kind === 'key') {
        setKeyFiles(({ [id]: _used, ...rest }) => rest)
        void store().run(id, { keyFile: value.trim() })
      }
    },
    onBrowse: (id) => { void store().browseKey().then((path) => { if (path) setKeyFiles((k) => ({ ...k, [id]: path })) }) },
    onStop: (id) => store().stop(id),
    onAskGitHub: (id) => {
      const state = store().records[id]?.state
      if (state?.kind !== 'unsupported') return
      void window.electronAPI.shell.openExternal(unsupportedIssueUrl(state.machine))
      setAsked((now) => new Set(now).add(id))
    },
  }
  return { looks, calls }
}
