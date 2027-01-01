// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 4; PR 7 names and draws it): the Left running card by its state, and what a press on it does.
 *
 * The card reads what main says (the one reach view: shared/reach-view.ts, stores/reachStore.ts) and asks nothing itself: no ping, no
 * liveness probe, no verify at a click. A helper card (a session its machine's helper keeps) stands in ONE of five states, worked out
 * from that view, and says it once, as one status (a dot and a word):
 *   Ready       its machine is not in trouble (the session was there at the last look, or no look has answered yet); the cap Open;
 *   Checking    a try is open, or the machine's quick tries run (a card has no link, so Reconnecting reads Checking); the dot breathes;
 *   Unreachable the last try did not reach it, and the app keeps trying; "Next try N min" on the second row;
 *   Needs Check the app has stopped trying (a refused sign-in, a changed host key): only a press or a Check starts again;
 *   Ended       the machine answered and does not hold the session; hollow dot; the cap Continue. Ended stays until Remove.
 * A card of a session kept under tmux (a 2.1.2 file, an early beta) has NO state word and opens exactly as it always did.
 *
 * The press, by state:
 *   Ready               the attach-only start (the tab can only attach, never launch), with no verify first;
 *   Unreachable, Needs Check   the owner tries the machine now (the press door, by the card's id); no tab opens;
 *   Checking            nothing (a try is open already);
 *   Ended               a start of the user's own: reconnect, the card's own conversation, and NOT attach-only (it says Conversation
 *                       resumed as the same press on a tab does); the dead-session dialog and Start new are gone;
 *   no state (tmux)     as before: reattach with reconnect, no kept mark, no attach-only.
 * The menu, by state: Checking: Remove; Unreachable and Needs Check: Try now, Remove; Ready: Open, Remove; Ended: Continue, Remove.
 * The deleted-config and retargeted dialogs stay, and so does Remove's End, on an Ended card as on any other (an End of a session that is gone ends nothing).
 *
 * Mutants this must catch: a verify, ping or timer in the card; Ended brought back by a ready list; Ended opened attach-only; a Ready
 * press that launches; a card that names a state for a tmux card; a press that opens a tab for a machine that is out; a press on Checking
 * that asks again; the dead dialog; a state that moves a card; a user name or an address on the card.
 */
import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DetachedRemote } from '../../../src/shared/types'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const DID = '0123456789abcdef0123456789abcdef'
const U1 = '11111111-2222-3333-4444-555555555555'

const endRemote = vi.fn()
const endTab = vi.fn()
const reconnectHeld = vi.fn<[string], Promise<string>>()
const onRemoteReach = vi.fn((_cb: unknown) => () => {})
/** What main says now: the one read for a window that reloaded gives it. */
let said: unknown = { machines: [], waiting: [], taken: [], ended: [], notMade: [] }
const readRemoteReach = vi.fn(() => Promise.resolve(said))
const addSession = vi.fn()
const persistSessionState = vi.fn()

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  configurable: true,
  value: {
    ssh: { endRemote },
    machines: { remote: { endTab } },
    pty: { reconnectHeld, onRemoteReach, readRemoteReach },
    session: { save: vi.fn() },
  },
})

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel({ addSession, sessions: [] }), {
    getState: () => ({ addSession, sessions: [] }),
  }),
}))
vi.mock('../../../src/renderer/session-persistence', () => ({
  persistSessionState: (...a: unknown[]) => persistSessionState(...a),
}))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({
  useResolvedTheme: () => 'dark',
  useThemeController: () => {},
}))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ markSessionForResumePicker: vi.fn() }))
vi.mock('../../../src/renderer/stores/settingsStore', async () => {
  const { create } = await import('zustand')
  const useSettingsStore = create<any>((set: any) => ({
    isLoaded: true,
    settings: { accountAliases: {}, accountColourOverrides: {} },
    updateSettings: (patch: any) => {
      set((s: any) => ({ settings: { ...s.settings, ...patch } }))
      return Promise.resolve()
    },
  }))
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', async () => {
  const { create } = await import('zustand')
  return { useAccountProfilesStore: create(() => ({ profiles: [] })) }
})

const { default: LeftRunningSection } = await import('../../../src/renderer/components/sidebar/LeftRunningSection')
const { useDetachedRemotesStore, sanitizeRestoredDetachedRemotes } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { takeAttachOnly, forgetAttachOnly } = await import('../../../src/renderer/utils/attachOnly')
const { EMPTY_REACH_VIEW } = await import('../../../src/shared/reach-view')

const helper = (over: Partial<DetachedRemote> = {}): DetachedRemote => ({
  sessionId: 'det-1', configId: 'cfg-1', host: 'pi.local', username: 'dev', remotePath: '~/work', mux: 'helper', did: DID,
  label: 'Pi-Miner', detachedAt: Date.now() - 12 * 60_000, ...over,
})
const tmux = (over: Partial<DetachedRemote> = {}): DetachedRemote => ({
  sessionId: 'det-2', configId: 'cfg-1', host: 'pi.local', username: 'dev', remotePath: '~/work', mux: 'tmux',
  label: 'Pi-Old', detachedAt: Date.now() - 60 * 60_000, ...over,
})
const cfg = (over: Record<string, unknown> = {}): any => ({
  id: 'cfg-1', label: 'Pi-Miner', workingDirectory: '', color: '#89b4fa', sessionType: 'ssh', provider: 'claude',
  sshConfig: { host: 'pi.local', port: 22, username: 'dev', remotePath: '~/work' }, ...over,
})

type MachineState = 'reconnecting' | 'checking' | 'unreachable' | 'needs-check'
const machine = (state: MachineState, how?: string) => ({ did: DID, state, since: 1, ...(how ? { how } : {}) }) as any
/** What main says: the machine in this state (or none), the cards ready, the cards ended. */
function say(o: { machine?: MachineState; how?: string; ready?: string[]; ended?: string[] } = {}): void {
  const view = {
    ...EMPTY_REACH_VIEW,
    machines: o.machine ? [machine(o.machine, o.how)] : [],
    ...((o.ready?.length || o.ended?.length) ? { cards: { ready: o.ready ?? [], ended: o.ended ?? [] } } : {}),
  }
  said = view
  applyReachView(view as any)
}

let container: HTMLDivElement
let root: Root
const revealed: string[] = []

async function mount(liveSessionIds: string[] = []) {
  await act(async () => {
    root.render(<LeftRunningSection liveSessionIds={liveSessionIds} onRevealSession={(id: string) => { revealed.push(id) }} />)
  })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const qa = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[]
const cards = () => qa('[data-testid="left-running-card"]')
const click = async (el: HTMLElement | null) => {
  expect(el, 'element to click exists').toBeTruthy()
  await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}
const rightClick = async (el: HTMLElement | null) => {
  expect(el, 'element to right-click exists').toBeTruthy()
  await act(async () => { el!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 20 })) })
}
const states = () => qa('[data-testid="left-running-state"]').map((p) => p.dataset.lr)
const words = () => qa('[data-testid="left-running-state"]').map((p) => p.textContent)

beforeEach(() => {
  for (const id of ['det-1', 'det-2']) forgetAttachOnly(id)
  for (const m of [endRemote, endTab, reconnectHeld, addSession, persistSessionState, onRemoteReach, readRemoteReach]) m.mockClear()
  said = { machines: [], waiting: [], taken: [], ended: [], notMade: [] }
  reconnectHeld.mockResolvedValue('started')
  endRemote.mockResolvedValue(undefined)
  endTab.mockResolvedValue(undefined)
  revealed.length = 0
  _resetReachForTest()
  useDetachedRemotesStore.setState({ entries: [] })
  // The Machines page's list holds the machine the helper cards are on: a card names its machine as that page does.
  useHostAccountsStore.setState({ loaded: true, machines: [{ did: DID, label: 'pi.local', hostName: 'pi.local', customName: false } as any] })
  useConfigStore.setState({ configs: [cfg()] })
  useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, remoteResumableCollapsed: false } }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  try { await act(async () => { root.unmount() }) } catch { /* already */ }
  container.remove()
})

describe('the card by its state', () => {
  it('no word from main yet: Ready (a session is taken to be there until a look says it is not), with the cap Open', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    expect(states()).toEqual(['ready'])
    expect(words()).toEqual(['Ready'])
    expect(cards()[0].dataset.state).toBe('ready')
    expect(q('[data-testid="left-running-cap"]')?.textContent).toBe('Open')
    expect(cards()[0].title).toBe('Open')
    expect(cards()[0].getAttribute('aria-label')).toBe('Pi-Miner, pi.local, Ready, Open')
  })

  it('the machine lists the session (ready): Ready', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ready: ['det-1'] })
    await mount()
    expect(states()).toEqual(['ready'])
    expect(words()).toEqual(['Ready'])
  })

  it('the quick tries of a machine that stopped answering, and a try open now, both read Checking: no cap, no next try, and the one breathing dot', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    for (const m of ['reconnecting', 'checking'] as const) {
      await act(async () => { say({ machine: m }) })
      expect(states(), m).toEqual(['checking'])
      expect(words(), m).toEqual(['Checking'])
      expect(q('[data-testid="left-running-cap"]'), m).toBeNull()
      expect(q('[data-testid="left-running-next"]'), m).toBeNull()
      expect(cards()[0].getAttribute('aria-label'), m).toBe('Pi-Miner, pi.local, Checking')
    }
    // The dot breathes (the one motion; the same beat and the same stop under reduced motion as the bottom bar's), on Checking alone.
    expect(q('[data-testid="left-running-dot"]')!.classList.contains('rr-host-check')).toBe(true)
    for (const s of [{ ready: ['det-1'] }, { machine: 'unreachable' as const }, { machine: 'needs-check' as const }, { ended: ['det-1'] }]) {
      await act(async () => { say(s) })
      expect(q('[data-testid="left-running-dot"]')!.classList.contains('rr-host-check'), JSON.stringify(s)).toBe(false)
    }
  })

  it('every state says its one word once: a dot and a word in one status, and the tone of the state', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    const seen: Record<string, string> = {}
    for (const [name, s] of [['ready', { ready: ['det-1'] }], ['checking', { machine: 'checking' as const }], ['unreachable', { machine: 'unreachable' as const }], ['needs-check', { machine: 'needs-check' as const }], ['ended', { ended: ['det-1'] }]] as const) {
      await act(async () => { say(s as any) })
      const st = q('[data-testid="left-running-state"]')!
      expect(st.querySelectorAll('[data-testid="left-running-dot"]')).toHaveLength(1)
      expect(st.textContent).toBe({ ready: 'Ready', checking: 'Checking', unreachable: 'Unreachable', 'needs-check': 'Needs Check', ended: 'Ended' }[name])
      expect(cards()[0].textContent!.match(new RegExp(st.textContent!, 'g'))).toHaveLength(1)
      seen[name] = st.dataset.tone ?? ''
    }
    // Ready is the success tone, Unreachable the danger tone, Needs Check the warning tone; Checking and Ended are neutral.
    expect(seen).toEqual({ ready: 'success', checking: 'neutral', unreachable: 'danger', 'needs-check': 'warning', ended: 'neutral' })
  })

  it('Ended has a hollow dot and the cap Continue; Unreachable and Needs Check have no cap, and a press says Try now', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await act(async () => { say({ ended: ['det-1'] }) })
    expect(q('[data-testid="left-running-dot"]')!.dataset.hollow).toBe('')
    expect(q('[data-testid="left-running-cap"]')?.textContent).toBe('Continue')
    expect(cards()[0].title).toBe('Continue')
    expect(cards()[0].getAttribute('aria-label')).toBe('Pi-Miner, pi.local, Ended, Continue')
    for (const m of ['unreachable', 'needs-check'] as const) {
      await act(async () => { say({ machine: m }) })
      expect(q('[data-testid="left-running-cap"]'), m).toBeNull()
      expect(q('[data-testid="left-running-dot"]')!.dataset.hollow, m).toBeUndefined()
      expect(cards()[0].title, m).toBe('Try now')
    }
  })

  it('Unreachable says when the next try is, in whole minutes rounded up, from the time main gives; Needs Check says none', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    // The clock holds still (only Date is faked): the cases below sit one millisecond from a minute, and a real clock that moves on
    // between the time the view is given and the time the card is drawn would make them pass only sometimes.
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] })
    try {
      const at = (ms: number | undefined, state: MachineState = 'unreachable'): Promise<void> => act(async () => {
        applyReachView({ ...EMPTY_REACH_VIEW, machines: [{ did: DID, state, since: 1, ...(ms !== undefined ? { nextAt: Date.now() + ms } : {}) }] } as any)
      })
      const next = (): string | undefined => q('[data-testid="left-running-next"]')?.textContent ?? undefined
      await at(4 * 60_000); expect(next()).toBe('Next try 4 min')
      await at(3 * 60_000 + 1); expect(next()).toBe('Next try 4 min')
      await at(3 * 60_000 - 1); expect(next()).toBe('Next try 3 min')
      await at(61_000); expect(next()).toBe('Next try 2 min')
      await at(1_000); expect(next()).toBe('Next try 1 min')
      expect(cards()[0].getAttribute('aria-label')).toBe('Pi-Miner, pi.local, Unreachable, Next try 1 min')
      // No time given, or one that is past: nothing is said that is not known.
      await at(undefined); expect(next()).toBeUndefined()
      await at(-5_000); expect(next()).toBeUndefined()
      // The app has stopped trying: no next try to say.
      await at(4 * 60_000, 'needs-check'); expect(next()).toBeUndefined()
      // Not on any other state.
      await at(4 * 60_000, 'checking'); expect(next()).toBeUndefined()
    } finally { vi.useRealTimers() }
  })

  it('the dot before the next try is drawn only after a machine name: a card that names none has no stray dot', async () => {
    // jsdom draws no pseudo-element, so the stylesheet's own selectors are read and asked of the card the app renders.
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const before = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)]
      .flatMap((m) => m[1].split(','))
      .map((s) => s.trim())
      .filter((s) => /\.lr-next::before$/.test(s))
      .map((s) => s.replace(/::before$/, ''))
    expect(before.length, 'no rule draws the dot').toBeGreaterThan(0)
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines: [{ did: DID, state: 'unreachable', since: 1, nextAt: Date.now() + 4 * 60_000 }] } as any) })
    const dotted = (): boolean => before.some((sel) => q('[data-testid="left-running-next"]')!.matches(sel))
    expect(q('[data-testid="left-running-machine"]')).toBeTruthy()
    expect(dotted(), 'after a name').toBe(true)
    // The Machines page's list not read yet: the card names no machine, and the next try stands alone.
    await act(async () => { useHostAccountsStore.setState({ loaded: false, machines: [] }) })
    expect(q('[data-testid="left-running-machine"]')).toBeNull()
    expect(q('[data-testid="left-running-next"]')).toBeTruthy()
    expect(dotted(), 'with no name before it').toBe(false)
  })

  it('unreachable reads Unreachable in the danger tone; needs-check reads Needs Check in the warning tone', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await act(async () => { say({ machine: 'unreachable' }) })
    expect(states()).toEqual(['unreachable'])
    expect(q('[data-testid="left-running-state"]')!.dataset.tone).toBe('danger')
    await act(async () => { say({ machine: 'needs-check' }) })
    expect(states()).toEqual(['needs-check'])
    expect(words()).toEqual(['Needs Check'])
    expect(q('[data-testid="left-running-state"]')!.dataset.tone).toBe('warning')
  })

  it('the hover of a card whose machine is out says how far the last try got, in the words the tab and the Machines page use; the status stays one word', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    const said = (how: string, machineState: MachineState = 'unreachable'): Promise<void> => act(async () => { say({ machine: machineState, how }) })
    const NO_WORD = ['No answer', 'Name not found', 'SSH refused', 'Ping only']
    await said('silent')
    expect(cards()[0].title).toBe('Try now \u00b7 No answer')
    expect(cards()[0].getAttribute('aria-label')).toContain('No answer')
    expect(cards()[0].textContent).not.toContain('No answer')
    await said('name')
    expect(cards()[0].title).toContain('Name not found')
    await said('refused')
    expect(cards()[0].title).toContain('SSH refused')
    await said('ping')
    expect(cards()[0].title).toContain('Ping only')
    // Checking holds the last words too, with no press word: a press does nothing there.
    await said('silent', 'checking')
    expect(cards()[0].title).toBe('No answer')
    await said('silent', 'needs-check')
    expect(cards()[0].title).toBe('Try now \u00b7 No answer')
    // A try that ended with no detail word says none: lost, and the final answers, which are Needs Check's own state.
    for (const how of ['lost', 'sign-in', 'host-key', 'this-pc', 'helper']) {
      await said(how)
      for (const w of NO_WORD) expect(cards()[0].title, how).not.toContain(w)
    }
    // No word of how for a machine that is not in trouble.
    await act(async () => { say({ ready: ['det-1'] }) })
    for (const w of NO_WORD) expect(cards()[0].title).not.toContain(w)
  })

  it('the hover of a card whose machine is out also says Address changed when main says so, and never an address', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    const changed = { was: '192.0.2.7', now: '198.51.100.9' }
    const sayChanged = (how: string, state: MachineState = 'unreachable'): Promise<void> => act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines: [{ did: DID, state, since: 1, how, changed }] } as any) })
    await sayChanged('silent')
    expect(cards()[0].title).toContain('No answer \u00b7 Address changed')
    expect(cards()[0].getAttribute('aria-label')).toContain('Address changed')
    await sayChanged('ping', 'reconnecting')
    expect(cards()[0].title).toContain('Ping only \u00b7 Address changed')
    await sayChanged('lost')
    expect(cards()[0].title).toContain('Address changed')
    for (const w of [cards()[0].title, cards()[0].getAttribute('aria-label') ?? '', cards()[0].textContent ?? '']) {
      expect(w).not.toContain('192.0.2.7')
      expect(w).not.toContain('198.51.100.9')
    }
    // Not for a card that is not in trouble, and not once main stops saying it.
    await act(async () => { say({ ready: ['det-1'] }) })
    expect(cards()[0].title).not.toContain('Address changed')
    await act(async () => { say({ machine: 'unreachable', how: 'silent' }) })
    expect(cards()[0].title).toContain('No answer')
    expect(cards()[0].title).not.toContain('Address changed')
  })

  it('the hover, the accessible name and the card say no user name, no address and no inside word, in any state', async () => {
    useDetachedRemotesStore.setState({ entries: [helper({ accountEmail: 'a@b.com' })] })
    await mount()
    for (const s of [{ ready: ['det-1'] }, { machine: 'checking' as const, how: 'silent' }, { machine: 'reconnecting' as const, how: 'silent' }, { machine: 'unreachable' as const, how: 'silent' }, { machine: 'needs-check' as const, how: 'silent' }, { ended: ['det-1'] }]) {
      await act(async () => { say(s as any) })
      const texts = [cards()[0].title, cards()[0].getAttribute('aria-label') ?? '', cards()[0].textContent ?? '']
      for (const t of texts) {
        expect(t, JSON.stringify(s)).not.toMatch(/\bmain\b/i)
        expect(t, JSON.stringify(s)).not.toContain('dev@')
        expect(t, JSON.stringify(s)).not.toContain('a@b.com')
        expect(t, JSON.stringify(s)).not.toMatch(/\bago\b/)
      }
      expect(cards()[0].getAttribute('aria-label'), JSON.stringify(s)).toContain('Pi-Miner')
    }
  })

  it('Ended wins over everything and STAYS: the machine back, a ready list naming it, a machine in trouble: still Ended, until Remove', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    expect(states()).toEqual(['ended'])
    await act(async () => { say({ ended: ['det-1'], machine: 'unreachable' }) })
    expect(states()).toEqual(['ended'])
    await act(async () => { say({ ready: ['det-1'], ended: ['det-1'] }) })
    expect(states()).toEqual(['ended'])
    expect(cards()).toHaveLength(1)
  })

  it('a card of another machine is not coloured by this one\'s trouble', async () => {
    useDetachedRemotesStore.setState({ entries: [helper({ did: 'f'.repeat(32) })] })
    say({ machine: 'unreachable' })
    await mount()
    expect(states()).toEqual(['ready'])
  })

  it('a card with no machine (a tmux or psmux card from a 2.1.2 file) has NO state word and is never asked after', async () => {
    const v212 = JSON.parse(JSON.stringify([tmux(), tmux({ sessionId: 'det-3', mux: 'psmux' })]))
    useDetachedRemotesStore.getState().hydrate(v212)
    say({ machine: 'unreachable', ended: ['det-2', 'det-3'] })
    await mount()
    expect(cards()).toHaveLength(2)
    expect(states()).toEqual([])
    expect(cards().map((c) => c.dataset.state)).toEqual([undefined, undefined])
  })

  it('a beta.31 file (the destination fields, no helper mark) reads the same: no state word', async () => {
    const beta31 = JSON.parse(JSON.stringify([tmux({ port: 22, runtime: { type: 'host' }, accountEmail: 'a@b.com' })]))
    useDetachedRemotesStore.getState().hydrate(beta31)
    await mount()
    expect(states()).toEqual([])
    expect(cards()).toHaveLength(1)
  })

  it('listens for main\'s view once for the app, and asks main nothing else: no ping, no liveness read', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    expect(onRemoteReach).toHaveBeenCalledTimes(1)
    expect(readRemoteReach).toHaveBeenCalledTimes(1)
  })

  it('the harness mark is the config\'s own harness, named for a screen reader, with no user name or address', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    const h = q('[data-testid="left-running-harness"]')!
    expect(h.dataset.harness).toBe('claude')
    expect(h.getAttribute('role')).toBe('img')
    expect(h.getAttribute('aria-label')).toBe('Claude')
    useConfigStore.setState({ configs: [cfg({ provider: 'codex' })] })
    await mount()
    expect(q('[data-testid="left-running-harness"]')!.dataset.harness).toBe('codex')
    // A card whose config is gone shows none: its harness is not known.
    useConfigStore.setState({ configs: [] })
    await mount()
    expect(q('[data-testid="left-running-harness"]')).toBeNull()
  })
})

describe('the minute clock for Next try', () => {
  /** The window's visibility, as the card reads it. */
  let visible = true
  beforeEach(() => {
    visible = true
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => !visible })
    vi.useFakeTimers({ now: 1_800_000_000_000 })
  })
  afterEach(() => {
    vi.useRealTimers()
    delete (document as any).visibilityState
    delete (document as any).hidden
  })
  const outFor = (ms: number): Promise<void> => act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines: [{ did: DID, state: 'unreachable', since: 1, nextAt: Date.now() + ms }] } as any) })
  const next = (): string | undefined => q('[data-testid="left-running-next"]')?.textContent ?? undefined

  it('redraws once a minute while an Unreachable card is on screen, and tries nothing', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await outFor(4 * 60_000)
    expect(next()).toBe('Next try 4 min')
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => { vi.advanceTimersByTime(59_999) })
    expect(next()).toBe('Next try 4 min')
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(next()).toBe('Next try 3 min')
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(next()).toBe('Next try 2 min')
    // A clock that tries nothing: no press door, no read, no ping, no listener added.
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(readRemoteReach).toHaveBeenCalledTimes(1)
    expect(endTab).not.toHaveBeenCalled()
  })

  it('has no timer for a card that is not Unreachable, a card with no time to say, or none at all', async () => {
    await mount()
    expect(vi.getTimerCount()).toBe(0)
    useDetachedRemotesStore.setState({ entries: [helper(), tmux()] })
    await mount()
    for (const s of [{}, { ready: ['det-1'] }, { machine: 'checking' as const }, { machine: 'needs-check' as const }, { ended: ['det-1'] }]) {
      await act(async () => { say(s as any) })
      expect(vi.getTimerCount(), JSON.stringify(s)).toBe(0)
    }
    // Unreachable with no time main gives: nothing to count down.
    await act(async () => { say({ machine: 'unreachable' }) })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops when the card leaves Unreachable, when the section is folded away, and when it goes', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await outFor(4 * 60_000)
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => { say({ ready: ['det-1'] }) })
    expect(vi.getTimerCount()).toBe(0)
    await outFor(4 * 60_000)
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => { useSettingsStore.getState().updateSettings({ remoteResumableCollapsed: true }) })
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => { useSettingsStore.getState().updateSettings({ remoteResumableCollapsed: false }) })
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => { root.unmount() })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not run while the window is hidden, and reads the time at once when it is shown again', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await outFor(4 * 60_000)
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => { visible = false; document.dispatchEvent(new Event('visibilitychange')) })
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => { vi.advanceTimersByTime(3 * 60_000) })
    await act(async () => { visible = true; document.dispatchEvent(new Event('visibilitychange')) })
    expect(next()).toBe('Next try 1 min')
    expect(vi.getTimerCount()).toBe(1)
  })
})

describe('the press', () => {
  it('Ready: the attach-only start on the original id, marked as kept on its machine, with no verify and nothing asked of main first', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ready: ['det-1'] })
    await mount()
    await click(cards()[0])
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(addSession.mock.calls[0][0]).toMatchObject({ id: 'det-1', remoteVia: 'helper', remoteDid: DID, sshReachedClaudeRunning: true })
    expect(takeAttachOnly('det-1')).toBe(true)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(persistSessionState).toHaveBeenCalled()
    expect(revealed).toEqual(['det-1'])
  })

  it('Checking: a press does nothing, asks nobody and opens nothing (a try is open already)', async () => {
    for (const m of ['checking', 'reconnecting'] as const) {
      useDetachedRemotesStore.setState({ entries: [helper()] })
      say({ machine: m })
      await mount()
      await click(cards()[0])
      expect(reconnectHeld, m).not.toHaveBeenCalled()
      expect(addSession, m).not.toHaveBeenCalled()
      expect(useDetachedRemotesStore.getState().entries, m).toHaveLength(1)
      expect(revealed).toEqual([])
    }
  })

  it('Unreachable and Needs Check: the owner tries the machine now, by the card\'s id; no tab opens and the card stays', async () => {
    for (const m of ['unreachable', 'needs-check'] as const) {
      reconnectHeld.mockClear()
      useDetachedRemotesStore.setState({ entries: [helper()] })
      say({ machine: m })
      await mount()
      await click(cards()[0])
      expect(reconnectHeld, m).toHaveBeenCalledWith('det-1')
      expect(addSession, m).not.toHaveBeenCalled()
      expect(useDetachedRemotesStore.getState().entries, m).toHaveLength(1)
      expect(revealed).toEqual([])
    }
  })

  it('a press main answers gone (it read no such card) opens the card the way a Ready one opens: attach-only', async () => {
    reconnectHeld.mockResolvedValue('gone')
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ machine: 'unreachable' })
    await mount()
    await click(cards()[0])
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('det-1')).toBe(true)
  })

  it('a press on an Unreachable card that main answers ended starts nothing: the card then reads Ended, and Continue is the next press', async () => {
    // The window had not heard yet that the session is over: its card read Unreachable, the press was a try, and the answer was ended.
    reconnectHeld.mockResolvedValue('ended')
    useDetachedRemotesStore.setState({ entries: [helper({ resumeUuid: U1, resumeCwd: '/work/a' })] })
    say({ machine: 'unreachable' })
    await mount()
    await click(cards()[0])
    expect(reconnectHeld).toHaveBeenCalledWith('det-1')
    expect(addSession).not.toHaveBeenCalled()
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(1)
    expect(revealed).toEqual([])
    // Main's view then says it (the push that follows): the card is Ended, with its own cap, and a press now continues.
    await act(async () => { say({ ended: ['det-1'] }) })
    expect(states()).toEqual(['ended'])
    expect(q('[data-testid="left-running-cap"]')?.textContent).toBe('Continue')
    await click(cards()[0])
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('det-1')).toBe(false)
    expect(revealed).toEqual(['det-1'])
  })

  it('Ended: a start of the user\'s own on the card\'s conversation: reconnect, kept on its machine, NOT attach-only; the card is consumed', async () => {
    useDetachedRemotesStore.setState({ entries: [helper({ resumeUuid: U1, resumeCwd: '/work/a' })] })
    say({ ended: ['det-1'] })
    await mount()
    await click(cards()[0])
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(addSession.mock.calls[0][0]).toMatchObject({ id: 'det-1', remoteVia: 'helper', remoteDid: DID, sshReachedClaudeRunning: true, resumeUuid: U1, resumeCwd: '/work/a' })
    expect(takeAttachOnly('det-1')).toBe(false)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(revealed).toEqual(['det-1'])
    expect(q('[data-testid="rr-dead-dialog"]')).toBeNull()
  })

  it('Ended with no conversation recorded: the same start, with none to carry on', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await click(cards()[0])
    expect(addSession.mock.calls[0][0].resumeUuid).toBeUndefined()
    expect(takeAttachOnly('det-1')).toBe(false)
  })

  it('there is no dead-session dialog and no Start new', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await click(cards()[0])
    expect(q('[data-testid="rr-dead-dialog"]')).toBeNull()
    expect(q('[data-testid="rr-dead-start-new"]')).toBeNull()
    expect(document.body.textContent).not.toContain('the remote session has ended')
  })

  it('the tab a press or Continue makes starts with the card\'s yes or no of full access, and with none where the card has none', async () => {
    for (const s of [{ ready: ['det-1'] }, { ended: ['det-1'] }]) {
      for (const given of [true, false, undefined]) {
        addSession.mockClear()
        forgetAttachOnly('det-1')
        useDetachedRemotesStore.setState({ entries: [helper(given === undefined ? {} : { fullAccessGiven: given })] })
        say(s)
        await mount()
        await click(cards()[0])
        expect(addSession, JSON.stringify([s, given])).toHaveBeenCalledTimes(1)
        expect(addSession.mock.calls[0][0].fullAccessGiven, JSON.stringify([s, given])).toBe(given)
      }
    }
  })

  it('a tmux card opens as it always did: reattach on its id with reconnect, no kept mark, no attach-only', async () => {
    useDetachedRemotesStore.getState().hydrate(JSON.parse(JSON.stringify([tmux()])))
    await mount()
    await click(cards()[0])
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(addSession).toHaveBeenCalledTimes(1)
    const s = addSession.mock.calls[0][0]
    expect(s).toMatchObject({ id: 'det-2', sshReachedClaudeRunning: true })
    expect(s.remoteVia).toBeUndefined()
    expect(takeAttachOnly('det-2')).toBe(false)
  })

  it('the deleted-config and retargeted dialogs stay: nothing is started, whatever the card\'s state', async () => {
    useConfigStore.setState({ configs: [] })
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await click(cards()[0])
    expect(q('[data-testid="rr-missing-config-dialog"]')).toBeTruthy()
    expect(addSession).not.toHaveBeenCalled()
    await click(q('[data-testid="rr-missing-cancel"]'))
    await act(async () => {
      useConfigStore.setState({ configs: [cfg({ sshConfig: { host: 'other.box', port: 2222, username: 'dev', remotePath: '~/work' } })] })
      useDetachedRemotesStore.setState({ entries: [helper({ port: 22, runtime: { type: 'host' } })] })
    })
    await click(cards()[0])
    expect(q('[data-testid="rr-retargeted-dialog"]')).toBeTruthy()
    expect(addSession).not.toHaveBeenCalled()
  })
})

describe('Remove', () => {
  it('a card that may be live is ended through its machine, then forgotten', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ready: ['det-1'] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endTab).toHaveBeenCalledWith('det-1', DID)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(persistSessionState).toHaveBeenCalled()
  })

  it('an Ended card is ended through its machine too, then forgotten: a holder with nothing launched in it or an away clock reads Ended and is still there', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endTab).toHaveBeenCalledWith('det-1', DID)
    expect(endRemote).not.toHaveBeenCalled()
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('the same from the dialog of a card whose saved config was deleted: Remove ends it through its machine, then forgets it', async () => {
    useConfigStore.setState({ configs: [] })
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await click(cards()[0])
    await click(q('[data-testid="rr-missing-remove"]'))
    expect(endTab).toHaveBeenCalledWith('det-1', DID)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('an End that does not reach its machine (it answers an error) never keeps the card', async () => {
    endTab.mockRejectedValue(new Error('no route'))
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endTab).toHaveBeenCalledTimes(1)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('the menu\'s Continue on an Ended card is the same press as a click', async () => {
    useDetachedRemotesStore.setState({ entries: [helper({ resumeUuid: U1, resumeCwd: '/work/a' })] })
    say({ ended: ['det-1'] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-continue"]'))
    expect(addSession.mock.calls[0][0]).toMatchObject({ id: 'det-1', resumeUuid: U1 })
    expect(takeAttachOnly('det-1')).toBe(false)
  })
})

describe('the menu, by state', () => {
  const items = () => qa('[data-testid="left-running-menu"] [role^="menuitem"]').map((i) => [i.dataset.testid, i.textContent?.trim()])

  it('Checking: Remove alone; Unreachable and Needs Check: Try now, then Remove; Ready: Open, Remove; Ended: Continue, Remove', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    const cases: Array<[string, any, Array<[string, string]>]> = [
      ['checking', { machine: 'checking' }, [['left-running-menu-remove', 'Remove']]],
      ['reconnecting', { machine: 'reconnecting' }, [['left-running-menu-remove', 'Remove']]],
      ['unreachable', { machine: 'unreachable' }, [['left-running-menu-try', 'Try now'], ['left-running-menu-remove', 'Remove']]],
      ['needs-check', { machine: 'needs-check' }, [['left-running-menu-try', 'Try now'], ['left-running-menu-remove', 'Remove']]],
      ['ready', { ready: ['det-1'] }, [['left-running-menu-open', 'Open'], ['left-running-menu-remove', 'Remove']]],
      ['ended', { ended: ['det-1'] }, [['left-running-menu-continue', 'Continue'], ['left-running-menu-remove', 'Remove']]],
    ]
    for (const [name, s, want] of cases) {
      await act(async () => { say(s) })
      await rightClick(cards()[0])
      expect(items(), name).toEqual(want)
      await act(async () => { q('[data-testid="left-running-menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
      expect(q('[data-testid="left-running-menu"]'), name).toBeNull()
    }
  })

  it('Try now is the same press as a click on an Unreachable card', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ machine: 'unreachable' })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-try"]'))
    expect(reconnectHeld).toHaveBeenCalledWith('det-1')
    expect(addSession).not.toHaveBeenCalled()
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(1)
  })

  it('Remove on a card that reads Checking ends it through its machine and forgets it, as on any other', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ machine: 'checking' })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endTab).toHaveBeenCalledWith('det-1', DID)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('a card whose saved config is gone has no cap: its press asks about Remove, and its menu refuses the press with its why', async () => {
    useConfigStore.setState({ configs: [] })
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ready: ['det-1'] })
    await mount()
    expect(q('[data-testid="left-running-cap"]')).toBeNull()
    await rightClick(cards()[0])
    expect(q('[data-testid="left-running-menu-open"]')!.getAttribute('aria-disabled')).toBe('true')
    expect(q('[data-testid="left-running-menu-open-why"]')!.textContent).toBe('Config deleted')
  })
})

describe('what is read from a file', () => {
  it('a card carries its conversation through the registry only as a conversation id with a folder', () => {
    const [ok] = sanitizeRestoredDetachedRemotes([helper({ resumeUuid: U1, resumeCwd: '/w' })])
    expect(ok).toMatchObject({ resumeUuid: U1, resumeCwd: '/w' })
  })
})
