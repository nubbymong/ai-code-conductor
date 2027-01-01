// @vitest-environment jsdom
/**
 * Left running — the resume surface (SSH Persistent, Phase 3), named and drawn as the approved "Machine setup and Left running" v1
 * (2.1.3-beta.42, lane REACH41, PR 7): the group is Left running, a card is a session card with one status, the machine it is on and
 * the harness, and says no user name, no address (the machine's name as the Machines page has it) and no age.
 *
 * What these pin, in the order the owner-signed-off UX states it:
 *   - the section is EVIDENCE, not furniture: no entries, no section;
 *   - a card of a session kept under tmux (an older file) has NO state word, and a click resumes it with the ORIGINAL id + reconnect
 *     and consumes the entry, with nothing asked of main first (2.1.3-beta.42, REACH41 PR 5: the card by its state, and the press by
 *     state, are in left-running-cards.test.tsx; the window no longer pings, probes or verifies);
 *   - right-click Remove kills the remote first, and a kill FAILURE still drops
 *     the card — a card the user cannot get rid of is the worse bug;
 *   - a deleted saved config renders and offers Remove instead of crashing;
 *   - a saved config edited to point elsewhere says so and never reaches through it.
 *
 * Everything is mocked: no IPC, no network, no timers.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DetachedRemote } from '../../../src/shared/types'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const endRemote = vi.fn<[string | { sessionId: string; configId?: string }], Promise<void>>()
const reconnectHeld = vi.fn<[string], Promise<string>>()
const endTab = vi.fn<[string, (string | undefined)?], Promise<{ ok: boolean }>>(() => Promise.resolve({ ok: true }))
const addSession = vi.fn()
const persistSessionState = vi.fn()

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  configurable: true,
  value: {
    ssh: { endRemote },
    machines: { remote: { endTab } },
    session: { save: vi.fn() },
    pty: { reconnectHeld, onRemoteReach: () => () => {}, readRemoteReach: () => Promise.resolve({ machines: [], waiting: [], taken: [], ended: [], notMade: [] }) },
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
    settings: { accountAliases: {}, accountColourOverrides: {}, codexEnabled: true },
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
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { EMPTY_REACH_VIEW } = await import('../../../src/shared/reach-view')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useSshEndNoticeStore } = await import('../../../src/renderer/stores/sshEndNoticeStore')
const { takeAttachOnly, forgetAttachOnly } = await import('../../../src/renderer/utils/attachOnly')

/* ── fixtures ─────────────────────────────────────────────────────────────── */

const entry = (over: Partial<DetachedRemote> = {}): DetachedRemote => ({
  sessionId: 'det-1',
  configId: 'cfg-1',
  host: 'pi.local',
  username: 'dev',
  remotePath: '~/work',
  mux: 'tmux',
  label: 'Pi-Miner',
  detachedAt: Date.now() - 12 * 60_000,
  ...over,
})

const cfg = (over: Record<string, unknown> = {}): any => ({
  id: 'cfg-1',
  label: 'Pi-Miner',
  workingDirectory: '',
  color: '#89b4fa',
  sessionType: 'ssh',
  provider: 'claude',
  sshConfig: { host: 'pi.local', port: 22, username: 'dev', remotePath: '~/work' },
  ...over,
})


/* ── harness ──────────────────────────────────────────────────────────────── */

let container: HTMLDivElement
let root: Root
const revealed: string[] = []

async function mount(props: Partial<React.ComponentProps<typeof LeftRunningSection>> = {}) {
  await act(async () => {
    root.render(
      <LeftRunningSection
        liveSessionIds={props.liveSessionIds ?? []}
        onRevealSession={props.onRevealSession ?? ((id: string) => { revealed.push(id) })}
      />,
    )
  })
}

async function unmount() {
  await act(async () => { root.unmount() })
}

// The context menu and the dialogs are `fixed` and the section is inside a
// size container (styles.css .views), so they are drawn on the page itself
// (ui/PagePortal.tsx): queries go to the document, where the container is.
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

beforeEach(() => {
  for (const id of ['det-1', 'kept-1']) forgetAttachOnly(id)
  reconnectHeld.mockReset()
  endRemote.mockReset()
  addSession.mockReset()
  persistSessionState.mockReset()
  revealed.length = 0
  endRemote.mockResolvedValue(undefined)
  useDetachedRemotesStore.setState({ entries: [] })
  useHostAccountsStore.setState({ loaded: true, machines: [] })
  _resetReachForTest()
  useConfigStore.setState({ configs: [cfg()] })
  useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, remoteResumableCollapsed: false } }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  try { await unmount() } catch { /* already unmounted by the test */ }
  container.remove()
})
/* ── the section itself ───────────────────────────────────────────────────── */

describe('Left running — presence', () => {
  it('renders nothing when the registry is empty', async () => {
    await mount()
    expect(q('[data-testid="left-running"]')).toBeNull()
  })

  it('renders the header, the count and one card per entry once entries exist', async () => {
    useDetachedRemotesStore.setState({ entries: [entry(), entry({ sessionId: 'det-2', label: 'Web Server' })] })
    await mount()
    expect(q('[data-testid="left-running"]')).toBeTruthy()
    expect(q('[data-testid="left-running-header"]')?.textContent).toContain('Left running')
    expect(q('[data-testid="left-running-header"]')?.textContent).not.toContain('Remote Resumable')
    expect(q('[data-testid="left-running-header"]')?.getAttribute('aria-label')).toBe('Collapse Left running')
    expect(q('[data-testid="left-running-count"]')?.textContent).toBe('2')
    expect(cards()).toHaveLength(2)
  })

  it('never offers an entry whose session is already live', async () => {
    useDetachedRemotesStore.setState({ entries: [entry(), entry({ sessionId: 'det-2', label: 'Web Server' })] })
    await mount({ liveSessionIds: ['det-1'] })
    expect(cards()).toHaveLength(1)
    expect(cards()[0].dataset.sessionId).toBe('det-2')
  })

  it('the whole card is one keyboard-reachable button with an aria-label', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    const card = cards()[0]
    expect(card.tagName).toBe('BUTTON')
    // The name, the machine it is on (no user name), and the word its press says: what the approved mockup's card says to a screen reader.
    expect(card.getAttribute('aria-label')).toBe('Pi-Miner, pi.local, Open')
  })

  it('shows no account, no age, no user name and no address: the name, one machine line and the harness', async () => {
    useDetachedRemotesStore.setState({ entries: [entry({ accountEmail: 'a@b.com' })] })
    await mount()
    expect(q('[data-testid="rr-account-dot"]')).toBeNull()
    const card = cards()[0]
    expect(card.textContent).not.toMatch(/ago|left \d/)
    for (const t of [card.textContent ?? '', card.title, card.getAttribute('aria-label') ?? '']) {
      expect(t).not.toContain('dev@')
      expect(t).not.toContain('a@b.com')
    }
    expect(q('[data-testid="left-running-machine"]')?.textContent).toBe('pi.local')
    expect(q('[data-testid="left-running-harness"]')).toBeTruthy()
  })

  it('names the machine as the Machines page does: the user\'s name for it, else its own host name', async () => {
    const DID = '0123456789abcdef0123456789abcdef'
    useHostAccountsStore.setState({ loaded: true, machines: [{ did: DID, label: 'pi.local', hostName: 'raspberrypi', customName: false } as any] })
    useDetachedRemotesStore.setState({ entries: [entry({ sessionId: 'kept-1', mux: 'helper', did: DID })] })
    await mount()
    expect(q('[data-testid="left-running-machine"]')?.textContent).toBe('raspberrypi')
    useHostAccountsStore.setState({ machines: [{ did: DID, label: 'The Pi in the shed', hostName: 'raspberrypi', customName: true } as any] })
    await mount()
    expect(q('[data-testid="left-running-machine"]')?.textContent).toBe('The Pi in the shed')
  })

  it('a card of a machine the Machines page does not name (its list not read yet, or the machine removed) says no machine: never the ssh host it was left on', async () => {
    const DID = '0123456789abcdef0123456789abcdef'
    useDetachedRemotesStore.setState({ entries: [entry({ sessionId: 'kept-1', mux: 'helper', did: DID, host: 'pi.local' })] })
    // Not read yet: a name that is then replaced by the page's own would show one machine under two names.
    useHostAccountsStore.setState({ loaded: false, machines: [] })
    await mount()
    expect(q('[data-testid="left-running-machine"]')).toBeNull()
    expect(cards()[0].textContent).not.toContain('pi.local')
    expect(cards()[0].getAttribute('aria-label')).not.toContain('pi.local')
    // Read, and the machine is not on it (removed): the page names no such machine, so the card does not.
    await act(async () => { useHostAccountsStore.setState({ loaded: true, machines: [{ did: 'ffffffffffffffffffffffffffffffff', label: 'other', hostName: 'other', customName: false } as any] }) })
    expect(q('[data-testid="left-running-machine"]')).toBeNull()
    expect(cards()[0].getAttribute('aria-label')).not.toContain('pi.local')
    // And when the page does name it, the card says that name, not the host.
    await act(async () => { useHostAccountsStore.setState({ machines: [{ did: DID, label: 'The Pi in the shed', hostName: 'raspberrypi', customName: true } as any] }) })
    expect(q('[data-testid="left-running-machine"]')?.textContent).toBe('The Pi in the shed')
  })

  it('shows no address where the machine has no name: an address is never the name on a card', async () => {
    useDetachedRemotesStore.setState({ entries: [entry({ host: '192.0.2.44' })] })
    await mount()
    expect(cards()[0].textContent).not.toContain('192.0.2.44')
    expect(cards()[0].title).not.toContain('192.0.2.44')
    expect(cards()[0].getAttribute('aria-label')).not.toContain('192.0.2.44')
  })

  it('draws the group as a session card group: the card has the session card\'s own class and the colour of its config', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    const card = cards()[0]
    expect(card.classList.contains('session-card')).toBe(true)
    expect(card.classList.contains('lr-card')).toBe(true)
    expect(card.getAttribute('style') ?? '').toMatch(/--sc:\s*\d+ \d+ \d+/)
    expect(card.className).not.toContain('rr-card')
  })

  it('the newest left comes first, and a state never moves a card', async () => {
    const DID = '0123456789abcdef0123456789abcdef'
    useDetachedRemotesStore.setState({ entries: [
      entry({ sessionId: 'a', label: 'Old', mux: 'helper', did: DID, detachedAt: 1_000 }),
      entry({ sessionId: 'b', label: 'Newest', mux: 'helper', did: DID, detachedAt: 3_000 }),
      entry({ sessionId: 'c', label: 'Middle', mux: 'helper', did: DID, detachedAt: 2_000 }),
    ] })
    await mount()
    expect(cards().map((c) => c.dataset.sessionId)).toEqual(['b', 'c', 'a'])
    await act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines: [{ did: DID, state: 'unreachable', since: 1 }], cards: { ready: [], ended: ['c'] } } as any) })
    expect(cards().map((c) => c.dataset.sessionId)).toEqual(['b', 'c', 'a'])
  })
})

/* ── a card of a session kept under tmux ──────────────────────────────────── */

describe('Left running — a tmux card', () => {
  it('has no state word: no status, no breathing dot, and the cap of its press', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    expect(qa('[data-testid="left-running-state"]')).toHaveLength(0)
    expect(q('.rr-host-check')).toBeNull()
    expect(cards()[0].dataset.state).toBeUndefined()
    expect(q('[data-testid="left-running-cap"]')?.textContent).toBe('Open')
    expect(cards()[0].title).toBe('Open')
  })

  it('a click resumes with the ORIGINAL id + reconnect, drops the entry and reveals the tile, asking main nothing first', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await click(cards()[0])

    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(addSession).toHaveBeenCalledTimes(1)
    const session = addSession.mock.calls[0][0]
    expect(session.id).toBe('det-1')
    expect(session.sshReachedClaudeRunning).toBe(true)
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(persistSessionState).toHaveBeenCalled()
    expect(revealed).toEqual(['det-1'])
  })

  // 2.1.3-beta.42 (lane WAIT42, PR 1): an entry of the shape Don't open makes
  // for a remote tab its machine keeps (session-persistence.ts
  // closeDeclinedTabs): the helper's mark and its machine's device id, the port
  // and runtime the saved tab records. This case builds it by hand and reads
  // the section's side: it shows a card, and a click resumes the session on its
  // original id, marked as kept there. That closeDeclinedTabs makes such an
  // entry is proved in detached-remotes-store.test.ts, which builds it from a
  // saved tab.
  it('a helper entry shows its card, and a click resumes it on its original id, marked as kept on its machine', async () => {
    const DID = '0123456789abcdef0123456789abcdef'
    useDetachedRemotesStore.setState({ entries: [entry({ sessionId: 'kept-1', mux: 'helper', did: DID, port: 22, runtime: { type: 'host' } })] })
    await mount()
    expect(cards()).toHaveLength(1)
    await click(cards()[0])
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(addSession.mock.calls[0][0]).toMatchObject({ id: 'kept-1', remoteVia: 'helper', remoteDid: DID })
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(revealed).toEqual(['kept-1'])
    // 2.1.3-beta.42 (REACH41 PR 4): the press can only attach: its spawn carries attachOnly (utils/attachOnly.ts), once. The card is
    // gone from the list as the tab opens, so a machine that holds no session says so on the tab and never starts a new one.
    expect(takeAttachOnly('kept-1')).toBe(true)
    expect(takeAttachOnly('kept-1')).toBe(false)
  })

  it('a tmux entry\'s press (the entry\'s own old way) is not marked: it is not a session the helper keeps', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await click(cards()[0])
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(takeAttachOnly('det-1')).toBe(false)
  })

  it('there is no dead-session dialog and no Start new', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await click(cards()[0])
    expect(q('[data-testid="rr-dead-dialog"]')).toBeNull()
    expect(q('[data-testid="rr-dead-start-new"]')).toBeNull()
  })
})

/* ── right-click ──────────────────────────────────────────────────────────── */

describe('Left running — a card paired with a config of an assistant this version does not have', () => {
  it.each([['ready'], ['unreachable']] as const)('a press opens and tries nothing, and the menu offers Remove alone (its machine %s)', async (state) => {
    const did = '0123456789abcdef0123456789abcdef'
    useConfigStore.setState({ configs: [cfg({ provider: 'futureai' })] })
    useDetachedRemotesStore.setState({ entries: [entry({ mux: 'helper', did, assistant: 'futureai' })] })
    await mount()
    await act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines: state === 'ready' ? [] : [{ did, state, how: 'silent', since: 1 }] }) })
    expect(cards()[0].dataset.state).toBe(state)
    expect(cards()[0].dataset.pairing).toBe('paired')
    await click(cards()[0])
    expect(addSession).not.toHaveBeenCalled()
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(1)
    await rightClick(cards()[0])
    expect(q('[data-testid="left-running-menu-open"]')).toBeNull()
    expect(q('[data-testid="left-running-menu-try"]')).toBeNull()
    expect(q('[data-testid="left-running-menu-remove"]')).toBeTruthy()
  })
})

describe('Left running — context menu', () => {
  it('right-click opens Open + Remove', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await rightClick(cards()[0])
    expect(q('[data-testid="left-running-menu"]')).toBeTruthy()
    expect(q('[data-testid="left-running-menu-open"]')?.textContent).toContain('Open')
    expect(q('[data-testid="left-running-menu-remove"]')?.textContent).toContain('Remove')
    // Drawn on the page, not inside the panel's size container (PagePortal).
    expect(container.contains(q('[data-testid="left-running-menu"]'))).toBe(false)
    expect(q('[data-testid="left-running-menu-open"]')).toBeTruthy()
    expect(q('[data-testid="left-running-menu-remove"]')).toBeTruthy()
  })

  it('Remove KILLS the remote first, then drops the entry', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    // Phase 3.5: BOTH ids. Main has no captured target for a DETACHED remote
    // (killPty dropped it), so without the configId to rebuild the connection
    // from the saved config the kill is a silent no-op and the remote lives on.
    expect(endRemote).toHaveBeenCalledWith({ sessionId: 'det-1', configId: 'cfg-1' })
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(persistSessionState).toHaveBeenCalled()
  })

  it('names the config the entry pairs with NOW, following a re-created config to its new id', async () => {
    useConfigStore.setState({ configs: [cfg({ id: 'cfgrecreated' })] })
    useDetachedRemotesStore.setState({ entries: [entry({ configId: 'cfgdeleted' })] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endRemote).toHaveBeenCalledWith({ sessionId: 'det-1', configId: 'cfgrecreated' })
  })

  it('a kill FAILURE still drops the entry', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    endRemote.mockRejectedValue(new Error('host unreachable'))
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endRemote).toHaveBeenCalledWith({ sessionId: 'det-1', configId: 'cfg-1' })
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  // Live T24 (2026-09-25): End can SAY that Claude may still be running in a
  // rootful container (sudo wanted a password nobody saved). Remove raises the
  // one End notice with the stop command, and does not wait for End to drop
  // the card. Mutation to prove this can fail: call endRemote directly again
  // instead of endRemoteAndReport in removeRemote.
  it('an End that reports Claude may remain in a container raises the End notice', async () => {
    useSshEndNoticeStore.setState({ notices: [] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    endRemote.mockResolvedValue({ outcome: 'container-needs-sudo', container: { engine: 'podman', name: 'ccc-test', host: 'box' } } as never)
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    await act(async () => { await Promise.resolve() })
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(useSshEndNoticeStore.getState().notices.map((n) => n.command)).toEqual([
      `sudo podman exec ccc-test sh -c '` +
      String.raw`rm -f ~/.claude/settings-det-1.json ~/.claude/mcp-det-1.json ~/.claude/ccc-status-det-1.url ~/.claude/ccc-attn-det-1.key ~/.claude/ccc-attn-det-1.up 2>/dev/null; exec pkill -f "/settings-det-1\.json"` +
      `'`,
    ])
    useSshEndNoticeStore.setState({ notices: [] })
  })

  // 2.1.3-beta.40 (lane LEG39, PR 6, review round 1): a session left under tmux
  // that End did not end (failed, or no-target: the machine is not added, or the
  // config no longer reaches it) is said once, with the command that ends it by
  // hand, while the card still goes. Mutation to prove this can fail: drop the
  // third argument of endRemoteAndReport in removeRemote.
  it.each(['failed', 'no-target'])('an End that answered %s raises the notice of a session that may still run, and the card goes', async (outcome) => {
    useSshEndNoticeStore.setState({ notices: [] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    endRemote.mockResolvedValue({ outcome } as never)
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    await act(async () => { await Promise.resolve() })
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
    expect(useSshEndNoticeStore.getState().notices).toMatchObject([{ kind: 'tmux', host: 'dev@pi.local', command: "tmux kill-session -t '=ccc-det-1'" }])
    useSshEndNoticeStore.setState({ notices: [] })
  })

  it('an End that completed raises nothing', async () => {
    useSshEndNoticeStore.setState({ notices: [] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    endRemote.mockResolvedValue({ outcome: 'completed' } as never)
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    await act(async () => { await Promise.resolve() })
    expect(useSshEndNoticeStore.getState().notices).toEqual([])
  })

  // End is not awaited any more, so the ORDER is the contract: main reads the
  // End target as the call arrives, so End must go out before the entry is
  // dropped and the session state is saved. Mutation to prove this can fail:
  // move the endRemoteAndReport call after dropEntry in removeRemote.
  it('Remove calls End before it drops the entry and saves the session state', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    let entriesAtEnd = -1
    endRemote.mockImplementationOnce(async () => { entriesAtEnd = useDetachedRemotesStore.getState().entries.length })
    await mount()
    persistSessionState.mockClear()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endRemote).toHaveBeenCalledTimes(1)
    expect(entriesAtEnd).toBe(1)
    expect(persistSessionState).toHaveBeenCalled()
    expect(endRemote.mock.invocationCallOrder[0]).toBeLessThan(persistSessionState.mock.invocationCallOrder[0])
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('Shift+F10 and the Menu key open the same menu from the keyboard, and Escape puts the focus back on the card', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    const card = cards()[0]
    card.focus()
    await act(async () => { card.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })) })
    expect(q('[data-testid="left-running-menu"]')).toBeTruthy()
    expect(q('[data-testid="left-running-menu-open"]')).toBeTruthy()
    await act(async () => { q('[data-testid="left-running-menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(q('[data-testid="left-running-menu"]')).toBeNull()
    expect(document.activeElement).toBe(card)
    await act(async () => { card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true })) })
    expect(q('[data-testid="left-running-menu"]')).toBeTruthy()
  })

  it('Open from the menu is the same press as a click', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await rightClick(cards()[0])
    await click(q('[data-testid="left-running-menu-open"]'))
    expect(addSession.mock.calls[0][0].id).toBe('det-1')
  })
})

/* ── deleted saved config ─────────────────────────────────────────────────── */

describe('Left running — deleted saved config', () => {
  it('renders the card from the recorded label and offers Remove instead of resuming', async () => {
    useConfigStore.setState({ configs: [] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()

    const card = cards()[0]
    expect(card.textContent).toContain('Pi-Miner')
    expect(card.getAttribute('aria-label')).toContain('saved config deleted')

    await click(card)
    // Nothing was started: there is no config to build a target from.
    expect(addSession).not.toHaveBeenCalled()
    const dialog = q('[data-testid="rr-missing-config-dialog"]')
    expect(dialog).toBeTruthy()
    expect(dialog!.textContent).toContain('its saved config was deleted')

    await click(q('[data-testid="rr-missing-remove"]'))
    // Nothing pairs with it any more, so the id recorded at detach time is the
    // best (and only) thing to name. Main finds no config, so the kill no-ops —
    // and the card still goes, which is what the user asked for.
    expect(endRemote).toHaveBeenCalledWith({ sessionId: 'det-1', configId: 'cfg-1' })
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('its context-menu Resume is disabled, and Remove still works', async () => {
    useConfigStore.setState({ configs: [] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await rightClick(cards()[0])
    // Refused the one way an item is (the one menu part): aria-disabled, with its why.
    expect(q('[data-testid="left-running-menu-open"]')!.getAttribute('aria-disabled')).toBe('true')
    expect(q('[data-testid="left-running-menu-open-why"]')!.textContent).toBe('Config deleted')
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(0)
  })

  it('an entry whose config was re-created at the same host still resumes (the fallback match)', async () => {
    useConfigStore.setState({ configs: [cfg({ id: 'cfg-recreated' })] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    await click(cards()[0])
    expect(addSession.mock.calls[0][0].configId).toBe('cfg-recreated')
    expect(addSession.mock.calls[0][0].id).toBe('det-1')
  })
})
/* ── wiring: nothing of its own ───────────────────────────────────────────── */

describe('Left running — wiring', () => {
  it('asks main nothing at mount, at a re-render, at a collapse or at a window focus: no probe, no ping, no timer', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    vi.useFakeTimers()
    try {
      await mount()
      await mount()
      await act(async () => { useSettingsStore.getState().updateSettings({ remoteResumableCollapsed: true }) })
      await act(async () => { useSettingsStore.getState().updateSettings({ remoteResumableCollapsed: false }) })
      await act(async () => { window.dispatchEvent(new Event('focus')) })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(endRemote).not.toHaveBeenCalled()
  })

  it('collapsing hides the cards but keeps the header and the count', async () => {
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    expect(cards()).toHaveLength(1)
    await act(async () => { useSettingsStore.getState().updateSettings({ remoteResumableCollapsed: true }) })
    expect(cards()).toHaveLength(0)
    expect(q('[data-testid="left-running-count"]')?.textContent).toBe('1')
  })
})

/* ── #54: the saved config was EDITED to point elsewhere ───────────────────── */

describe('Left running — retargeted saved config (#54)', () => {
  const recorded = () => entry({ port: 22, runtime: { type: 'host' } })
  const movedAway = () => cfg({ sshConfig: { host: 'other.box', port: 2222, username: 'dev', remotePath: '~/work' } })

  beforeEach(() => {
    useConfigStore.setState({ configs: [movedAway()] })
    useDetachedRemotesStore.setState({ entries: [recorded()] })
  })

  it('renders the card as retargeted and never asks the NEW host about the OLD session', async () => {
    await mount()
    expect(cards()).toHaveLength(1)
    expect(cards()[0].dataset.pairing).toBe('retargeted')
    expect(cards()[0].getAttribute('aria-label')).toMatch(/points elsewhere/)
    // Nothing was started or asked through the edited config.
    expect(addSession).not.toHaveBeenCalled()
    expect(reconnectHeld).not.toHaveBeenCalled()
  })

  it('a click opens the retargeted dialog naming where it was left and where the config points now', async () => {
    await mount()
    await click(cards()[0])
    const dialog = q('[data-testid="rr-retargeted-dialog"]')
    expect(dialog).toBeTruthy()
    expect(dialog!.textContent).toMatch(/dev@pi\.local/)          // was
    expect(dialog!.textContent).toMatch(/dev@other\.box:2222/)    // now (non-default port shown)
    // The exact-match target, quoted for any shell (zsh expands an unquoted `=word`).
    expect(dialog!.textContent).toContain("tmux kill-session -t '=ccc-det-1'")
    expect(q('[data-testid="rr-retargeted-remove"]')).toBeTruthy()
    expect(q('[data-testid="rr-dead-start-new"]')).toBeNull()      // no resume, no start-new
    expect(addSession).not.toHaveBeenCalled()
  })

  it('names the tmux session as main creates it: every character outside [A-Za-z0-9_-] becomes _', async () => {
    useDetachedRemotesStore.setState({ entries: [entry({ sessionId: 'det 1;x$y', port: 22, runtime: { type: 'host' } })] })
    await mount()
    await click(cards()[0])
    const text = q('[data-testid="rr-retargeted-dialog"]')!.textContent ?? ''
    expect(text).toContain("tmux kill-session -t '=ccc-det_1_x_y'")
    expect(text).not.toContain('det 1;x$y)')
  })

  it('Remove from the dialog forgets the card WITHOUT ending through the edited config', async () => {
    endTab.mockClear()
    await mount()
    await click(cards()[0])
    await click(q('[data-testid="rr-retargeted-remove"]'))
    expect(endRemote).not.toHaveBeenCalled() // would have killed ccc-det-1 on other.box
    expect(endTab).not.toHaveBeenCalled() // a session kept under tmux has no helper to end it: forget only
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
    expect(persistSessionState).toHaveBeenCalled()
    expect(q('[data-testid="rr-retargeted-dialog"]')).toBeNull()
  })

  // A session its machine's helper keeps is found there by its id, whatever the config says now: the dialog's Remove is the menu's.
  const helperCard = () => entry({ port: 22, runtime: { type: 'host' }, mux: 'helper', did: 'did-1' })

  it('a session the helper keeps: the dialog says Remove ends it on the machine it was left on, and names no command', async () => {
    useDetachedRemotesStore.setState({ entries: [helperCard()] })
    await mount()
    await click(cards()[0])
    const text = q('[data-testid="rr-retargeted-dialog"]')!.textContent ?? ''
    expect(text).toContain('Removing ends the session on dev@pi.local, the machine it was left on, and forgets the card.')
    expect(text).not.toContain('tmux')
    expect(text).not.toContain('keeps running')
  })

  it('a session the helper keeps: Remove from the dialog ends it on its own machine, never through the edited config', async () => {
    endTab.mockClear()
    useDetachedRemotesStore.setState({ entries: [helperCard()] })
    await mount()
    await click(cards()[0])
    await click(q('[data-testid="rr-retargeted-remove"]'))
    expect(endTab).toHaveBeenCalledTimes(1)
    expect(endTab).toHaveBeenCalledWith('det-1', 'did-1')
    expect(endRemote).not.toHaveBeenCalled()
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
  })

  it('what the app knows says what Remove does for each kind, as the dialog does', () => {
    const said = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(said).toContain('For a session the session helper keeps, Remove ends it on the machine it was left on. For one an older version kept under tmux, Remove only forgets the card, and the dialog names the command that ends it there.')
    expect(said).not.toContain('offers only Remove, together with the command')
  })

  it('Cancel keeps the card and the entry', async () => {
    await mount()
    await click(cards()[0])
    await click(q('[data-testid="rr-retargeted-cancel"]'))
    expect(useDetachedRemotesStore.getState().entries).toHaveLength(1)
    expect(cards()).toHaveLength(1)
  })

  it('context menu: Resume is disabled with the retargeted reason; Remove forgets without an end call', async () => {
    await mount()
    await rightClick(cards()[0])
    const resume = q('[data-testid="left-running-menu-open"]') as HTMLButtonElement
    expect(resume.getAttribute('aria-disabled')).toBe('true')
    expect(q('[data-testid="left-running-menu-open-why"]')!.textContent).toBe('Config changed')
    expect(resume.title).toMatch(/different destination/)
    await click(q('[data-testid="left-running-menu-remove"]'))
    expect(endRemote).not.toHaveBeenCalled()
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
  })

  it('a RE-CREATED config at the recorded destination pairs and resumes, even beside the edited one', async () => {
    useConfigStore.setState({ configs: [movedAway(), cfg({ id: 'cfg-recreated', label: 'Pi again' })] })
    await mount()
    expect(cards()[0].dataset.pairing).toBe('paired')
    await click(cards()[0])
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(addSession.mock.calls[0][0]).toMatchObject({ id: 'det-1', configId: 'cfg-recreated' })
  })

  it('a PRE-#54 entry (no port/runtime recorded) beside its unchanged config still pairs', async () => {
    useConfigStore.setState({ configs: [cfg()] })
    useDetachedRemotesStore.setState({ entries: [entry()] })
    await mount()
    expect(cards()[0].dataset.pairing).toBe('paired')
  })
})
