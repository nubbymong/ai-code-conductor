// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 4): the left-running card by its state, and what a press on it does.
 *
 * The card reads what main says (the one reach view: shared/reach-view.ts, stores/reachStore.ts) and asks nothing itself: no ping, no
 * liveness probe, no timer, no verify at a click. A helper card (a session its machine's helper keeps) stands in ONE of five states,
 * worked out from that view:
 *   Resumable   its machine is not in trouble (the session was there at the last look, or no look has answered yet);
 *   Checking    a try is open, or the machine's quick tries run (a card has no link, so Reconnecting reads Checking);
 *   Unreachable the last try did not reach it, and the app keeps trying;
 *   Needs Check the app has stopped trying (a refused sign-in, a changed host key): only a press or a Check starts again;
 *   Ended       the machine answered and does not hold the session. Ended stays until Remove: no later list brings it back.
 * A card of a session kept under tmux (a 2.1.2 file, an early beta) has NO state word and opens exactly as it always did.
 *
 * The press, by state:
 *   Resumable           the attach-only start (the tab can only attach, never launch), with no verify first;
 *   Checking, Unreachable, Needs Check   the owner tries the machine now (the press door, by the card's id); no tab opens;
 *   Ended               a start of the user's own: reconnect, the card's own conversation, and NOT attach-only (it says Conversation
 *                       resumed as the same press on a tab does); the dead-session dialog and Start new are gone;
 *   no state (tmux)     as before: reattach with reconnect, no kept mark, no attach-only.
 * The deleted-config and retargeted dialogs stay, and so does Remove's End, on an Ended card as on any other (an End of a session that is gone ends nothing).
 *
 * Mutants this must catch: a verify, ping or timer in the card; Ended brought back by a ready list; Ended opened attach-only; a Resumable
 * press that launches; a card that names a state for a tmux card; a press that opens a tab for a machine that is out; the dead dialog.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DetachedRemote } from '../../../src/shared/types'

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

const { default: RemoteResumableSection } = await import('../../../src/renderer/components/sidebar/RemoteResumableSection')
const { useDetachedRemotesStore, sanitizeRestoredDetachedRemotes } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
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
    root.render(<RemoteResumableSection liveSessionIds={liveSessionIds} onRevealSession={(id: string) => { revealed.push(id) }} />)
  })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const qa = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[]
const cards = () => qa('[data-testid="remote-resumable-card"]')
const click = async (el: HTMLElement | null) => {
  expect(el, 'element to click exists').toBeTruthy()
  await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}
const rightClick = async (el: HTMLElement | null) => {
  expect(el, 'element to right-click exists').toBeTruthy()
  await act(async () => { el!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 20 })) })
}
const pills = () => qa('[data-testid^="rr-pill-"]').map((p) => p.dataset.testid)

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
  it('no word from main yet: Resumable (a session is taken to be there until a look says it is not)', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    expect(pills()).toEqual(['rr-pill-resumable'])
    expect(cards()[0].dataset.state).toBe('resumable')
  })

  it('the machine lists the session (ready): Resumable', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ready: ['det-1'] })
    await mount()
    expect(pills()).toEqual(['rr-pill-resumable'])
  })

  it('the quick tries of a machine that stopped answering, and a try open now, both read Checking: a card has no link to reconnect', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    for (const m of ['reconnecting', 'checking'] as const) {
      await act(async () => { say({ machine: m }) })
      expect(pills(), m).toEqual(['rr-pill-checking'])
      expect(cards()[0].textContent).toContain('Checking')
    }
    // The held word has the one small pulsing mark on the host line (the waiting-words list names it).
    expect(q('[data-testid="rr-host-checking"]')).toBeTruthy()
  })

  it('unreachable reads Unreachable with the danger tint; needs-check reads Needs Check; neither pulses', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    await act(async () => { say({ machine: 'unreachable' }) })
    expect(pills()).toEqual(['rr-pill-unreachable'])
    expect(cards()[0].getAttribute('style')).toContain('var(--status-danger)')
    expect(q('[data-testid="rr-host-checking"]')).toBeNull()
    await act(async () => { say({ machine: 'needs-check' }) })
    expect(pills()).toEqual(['rr-pill-needs-check'])
    expect(cards()[0].textContent).toContain('Needs Check')
    expect(q('[data-testid="rr-host-checking"]')).toBeNull()
  })

  it('the hover of a card whose machine is out says how far the last try got, in the words the tab and the Machines page use; the pill stays one word', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    const said = (how: string, machineState: MachineState = 'unreachable'): Promise<void> => act(async () => { say({ machine: machineState, how }) })
    const NO_WORD = ['No answer', 'Name not found', 'SSH refused', 'Ping only']
    await said('silent')
    expect(cards()[0].title).toContain('No answer')
    expect(cards()[0].getAttribute('aria-label')).toContain('No answer')
    expect(cards()[0].textContent).not.toContain('No answer')
    await said('name')
    expect(cards()[0].title).toContain('Name not found')
    await said('refused')
    expect(cards()[0].title).toContain('SSH refused')
    await said('ping')
    expect(cards()[0].title).toContain('Ping only')
    await said('silent', 'checking')
    expect(cards()[0].title).toContain('No answer')
    await said('silent', 'needs-check')
    expect(cards()[0].title).toContain('No answer')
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

  it('the hover and the accessible name say no inside word and none the mockup still decides: not "main", not "try now"; they say the card can check again', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    for (const m of ['checking', 'reconnecting', 'unreachable', 'needs-check'] as const) {
      await act(async () => { say({ machine: m, how: 'silent' }) })
      const texts = [cards()[0].title, cards()[0].getAttribute('aria-label') ?? '']
      for (const t of texts) {
        expect(t, m).not.toMatch(/\bmain\b/i)
        expect(t, m).not.toMatch(/try now/i)
        expect(t, m).toMatch(/check again/i)
        expect(t, m).toContain('Pi-Miner')
      }
      expect(cards()[0].title, m).toContain('dev@pi.local')
    }
    // The pill and the host line carry the one word only, as before.
    expect(cards()[0].textContent).not.toMatch(/check again/i)
  })

  it('Ended wins over everything and STAYS: the machine back, a ready list naming it, a machine in trouble: still Ended, until Remove', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    expect(pills()).toEqual(['rr-pill-ended'])
    await act(async () => { say({ ended: ['det-1'], machine: 'unreachable' }) })
    expect(pills()).toEqual(['rr-pill-ended'])
    await act(async () => { say({ ready: ['det-1'], ended: ['det-1'] }) })
    expect(pills()).toEqual(['rr-pill-ended'])
    expect(cards()).toHaveLength(1)
  })

  it('a card of another machine is not coloured by this one\'s trouble', async () => {
    useDetachedRemotesStore.setState({ entries: [helper({ did: 'f'.repeat(32) })] })
    say({ machine: 'unreachable' })
    await mount()
    expect(pills()).toEqual(['rr-pill-resumable'])
  })

  it('a card with no machine (a tmux or psmux card from a 2.1.2 file) has NO state word and is never asked after', async () => {
    const v212 = JSON.parse(JSON.stringify([tmux(), tmux({ sessionId: 'det-3', mux: 'psmux' })]))
    useDetachedRemotesStore.getState().hydrate(v212)
    say({ machine: 'unreachable', ended: ['det-2', 'det-3'] })
    await mount()
    expect(cards()).toHaveLength(2)
    expect(pills()).toEqual([])
    expect(cards().map((c) => c.dataset.state)).toEqual([undefined, undefined])
  })

  it('a beta.31 file (the destination fields, no helper mark) reads the same: no state word', async () => {
    const beta31 = JSON.parse(JSON.stringify([tmux({ port: 22, runtime: { type: 'host' }, accountEmail: 'a@b.com' })]))
    useDetachedRemotesStore.getState().hydrate(beta31)
    await mount()
    expect(pills()).toEqual([])
    expect(cards()).toHaveLength(1)
  })

  it('listens for main\'s view once for the app, and asks main nothing else: no ping, no liveness read', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    await mount()
    expect(onRemoteReach).toHaveBeenCalledTimes(1)
    expect(readRemoteReach).toHaveBeenCalledTimes(1)
  })
})

describe('the press', () => {
  it('Resumable: the attach-only start on the original id, marked as kept on its machine, with no verify and nothing asked of main first', async () => {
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

  it('Checking, Unreachable and Needs Check: the owner tries the machine now, by the card\'s id; no tab opens and the card stays', async () => {
    for (const m of ['checking', 'reconnecting', 'unreachable', 'needs-check'] as const) {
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

  it('a press main answers gone (it read no such card) opens the card the way a Resumable one opens: attach-only', async () => {
    reconnectHeld.mockResolvedValue('gone')
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ machine: 'unreachable' })
    await mount()
    await click(cards()[0])
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('det-1')).toBe(true)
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
    await click(q('[data-testid="rr-ctx-remove"]'))
    expect(endTab).toHaveBeenCalledWith('det-1', DID)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(persistSessionState).toHaveBeenCalled()
  })

  it('an Ended card is ended through its machine too, then forgotten: a holder with nothing launched in it or an away clock reads Ended and is still there', async () => {
    useDetachedRemotesStore.setState({ entries: [helper()] })
    say({ ended: ['det-1'] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="rr-ctx-remove"]'))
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
    await click(q('[data-testid="rr-ctx-remove"]'))
    expect(endTab).toHaveBeenCalledTimes(1)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('the menu\'s Resume on an Ended card is the same press as a click', async () => {
    useDetachedRemotesStore.setState({ entries: [helper({ resumeUuid: U1, resumeCwd: '/work/a' })] })
    say({ ended: ['det-1'] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="rr-ctx-resume"]'))
    expect(addSession.mock.calls[0][0]).toMatchObject({ id: 'det-1', resumeUuid: U1 })
    expect(takeAttachOnly('det-1')).toBe(false)
  })
})

describe('what is read from a file', () => {
  it('a card carries its conversation through the registry only as a conversation id with a folder', () => {
    const [ok] = sanitizeRestoredDetachedRemotes([helper({ resumeUuid: U1, resumeCwd: '/w' })])
    expect(ok).toMatchObject({ resumeUuid: U1, resumeCwd: '/w' })
  })
})
