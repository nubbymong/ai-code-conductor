// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5,
 * its tab this computer's session helper holds): Reconnect beside the status
 * line's Restart on a tab on this computer that the session helper holds
 * (utils/heldLink.ts, components/RemoteRestartControl.tsx HeldReconnect,
 * components/RestartControl.tsx).
 *
 * - Shown only once main said the tab's link (a tab the helper holds); not on
 *   a tab main never said one for.
 * - Held back while the link is up: a press asks main nothing.
 * - Its link off: the tab's link reads off, its toast says Disconnected (the
 *   mockup's reason on its hover) with Reconnect, and Reconnect on the status
 *   line is live; Restart is held, as the mockup holds it.
 * - A press (the status line's, or the toast's) asks main to attach again
 *   (pty.reconnectHeld) with the tab's id, once; it never kills or restarts
 *   the tab. The link reads re-attaching and the toast goes; main's `up`
 *   makes it live again, with Reconnect held.
 * - A failed reconnect (main's `off` again, or no answer) leaves Disconnected
 *   with Reconnect live.
 * - A word of an earlier terminal of the tab never overrides a later one's;
 *   `none` takes Reconnect away and lets go of the link this set.
 * - Held while the install step of a restart runs.
 *
 * Mutants this must catch: Reconnect live while the link is up; a press that
 * kills or restarts; a press not sent to main, or sent twice; a failed
 * reconnect that leaves the link re-attaching; a stale word taken; Reconnect
 * drawn on a tab the helper does not hold.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const killSessionPty = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...a: unknown[]) => killSessionPty(...a),
  clearSpawned: vi.fn(),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({ readSessionScreen: () => null, readSessionTitle: () => null }))

const { RestartControl } = await import('../../../src/renderer/components/RestartControl')
const { heldLinkWord, reconnectHeldTab, useHeldLinkStore, _resetHeldLinksForTest, HELD_LINK_WHY, HELD_LINK_ORIGIN, listenForHeldLinks } = await import('../../../src/renderer/utils/heldLink')
const { hasReconnect } = await import('../../../src/renderer/lib/restartControl')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useRestartFlowStore } = await import('../../../src/renderer/stores/restartFlowStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')

const ID = 'lt1'
function makeSession(over: Partial<Session> = {}): Session {
  return { id: ID, label: 'here', workingDirectory: 'C:\\work', model: '', color: '#ff0000', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...over } as Session
}

let container: HTMLDivElement
let root: Root
let reconnectHeld: ReturnType<typeof vi.fn>
let ptyKill: ReturnType<typeof vi.fn>
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  killSessionPty.mockReset()
  _resetHeldLinksForTest()
  useTabLinkStore.setState({ links: {} })
  useRestartFlowStore.setState({ warning: {}, told: {}, updating: {}, ending: {}, noInstall: {}, reading: { latest: {}, localInstall: [], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  reconnectHeld = vi.fn(async () => 'started')
  ptyKill = vi.fn()
  ;(globalThis as any).window.electronAPI = {
    pty: { kill: ptyKill, reconnectHeld, submitPrompt: vi.fn() },
    programUpdate: { reading: vi.fn(async () => null), run: vi.fn(), onChanged: vi.fn(() => () => {}) },
  }
  const s = makeSession()
  useSessionStore.setState({ sessions: [s], activeSessionId: s.id, isRestoring: false })
  act(() => { root.render(<RestartControl session={s} viaHelper={false} pillClass="pill" />) })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.querySelectorAll('[data-testid="restart-warning"]').forEach((n) => n.remove())
})

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
const reconnect = () => container.querySelector('[data-testid="strip-reconnect"]') as HTMLButtonElement | null
const restart = () => container.querySelector('[data-testid="strip-restart"]') as HTMLButtonElement
const word = (link: 'up' | 'off' | 'none', terminal = 1) => act(() => { heldLinkWord({ sessionId: ID, link, terminal }) })
const toast = () => usePasteHintStore.getState().held[ID] ?? usePasteHintStore.getState().notices[ID]
const link = () => useTabLinkStore.getState().links[ID]
const pressReconnect = async () => { await act(async () => { reconnect()!.click() }); await settle() }

describe('Reconnect on a tab this computer\'s session helper holds', () => {
  it('is not drawn on a tab main never said a link for', () => {
    expect(reconnect()).toBeNull()
    expect(restart()).not.toBeNull()
  })

  it('is drawn once its link is up, held back: a press asks main nothing and ends nothing', async () => {
    word('up')
    expect(reconnect()).not.toBeNull()
    expect(reconnect()!.textContent).toBe('Reconnect')
    expect(reconnect()!.getAttribute('aria-disabled')).toBe('true')
    expect(reconnect()!.getAttribute('data-held-reconnect')).toBe('held')
    await pressReconnect()
    expect(reconnectHeld).not.toHaveBeenCalled()
    expect(killSessionPty).not.toHaveBeenCalled()
    expect(ptyKill).not.toHaveBeenCalled()
  })

  it('its link off: the link reads off, Disconnected with the reason and Reconnect, Reconnect live and Restart held', () => {
    word('up')
    word('off')
    expect(link()).toBe('off')
    expect(toast()).toMatchObject({ text: 'Disconnected', title: HELD_LINK_WHY, tone: 'error', icon: 'off', ms: null, origin: HELD_LINK_ORIGIN, action: { label: 'Reconnect' } })
    expect(HELD_LINK_WHY).toBe('The session helper did not answer.')
    expect(reconnect()!.getAttribute('aria-disabled')).toBeNull()
    expect(reconnect()!.getAttribute('data-held-reconnect')).toBe('live')
    expect(restart().getAttribute('aria-disabled')).toBe('true')
  })

  it('a press asks main to attach again, once, by the tab\'s id, and never kills or restarts; main\'s up makes it live again', async () => {
    word('up')
    word('off')
    let answer!: (a: string) => void
    reconnectHeld.mockImplementationOnce(() => new Promise((r) => { answer = r }))
    await pressReconnect()
    expect(reconnectHeld).toHaveBeenCalledTimes(1)
    expect(reconnectHeld).toHaveBeenCalledWith(ID)
    expect(link()).toBe('attaching')
    expect(toast()).toBeUndefined()
    // Pressed again before main answers: nothing more is asked.
    expect(reconnect()!.getAttribute('aria-disabled')).toBe('true')
    await act(async () => { await reconnectHeldTab(ID) })
    expect(reconnectHeld).toHaveBeenCalledTimes(1)
    answer('started')
    await settle()
    expect(link()).toBe('attaching')
    word('up')
    expect(link()).toBeUndefined()
    expect(reconnect()!.getAttribute('aria-disabled')).toBe('true')
    expect(killSessionPty).not.toHaveBeenCalled()
    expect(ptyKill).not.toHaveBeenCalled()
  })

  // 2.1.3-beta.40 (issue 805, review NIT 5): Disconnected is said on the tab's session
  // run alone, so a restart of its partner terminal does not resolve it while the link is off.
  it('the Disconnected toast is said on the session\'s run alone (created at, session generation), not on its partners\'', () => {
    useSessionStore.setState({ sessions: [makeSession({ sessionGeneration: 2, partnerGeneration: 5, herePartnerGeneration: 1 })], activeSessionId: ID, isRestoring: false })
    word('up')
    word('off')
    expect(toast()!.run).toBe('1/2')
  })

  it('the toast\'s Reconnect is the same press', async () => {
    word('up')
    word('off')
    await act(async () => { toast()!.action!.run() })
    await settle()
    expect(reconnectHeld).toHaveBeenCalledWith(ID)
    expect(link()).toBe('attaching')
  })

  it('a reconnect that failed (main\'s off again) leaves Disconnected, with Reconnect live', async () => {
    word('up')
    word('off')
    await pressReconnect()
    word('off')
    expect(link()).toBe('off')
    expect(toast()).toMatchObject({ text: 'Disconnected', action: { label: 'Reconnect' } })
    expect(reconnect()!.getAttribute('aria-disabled')).toBeNull()
    await pressReconnect()
    expect(reconnectHeld).toHaveBeenCalledTimes(2)
  })

  it('no answer from main: Disconnected again, with Reconnect live', async () => {
    word('up')
    word('off')
    reconnectHeld.mockRejectedValueOnce(new Error('no answer'))
    await pressReconnect()
    expect(link()).toBe('off')
    expect(toast()).toMatchObject({ text: 'Disconnected' })
    expect(reconnect()!.getAttribute('aria-disabled')).toBeNull()
  })

  it('main says its link was up, or it is gone: the link this set is let go of, and Reconnect held', async () => {
    for (const a of ['linked', 'gone']) {
      word('up')
      word('off')
      reconnectHeld.mockResolvedValueOnce(a)
      await pressReconnect()
      expect(link()).toBeUndefined()
      expect(reconnect()!.getAttribute('aria-disabled')).toBe('true')
    }
  })

  it('an earlier terminal\'s word never overrides a later one\'s; none takes Reconnect away and lets go of the off link', () => {
    word('up', 2)
    word('off', 1)
    word('none', 1)
    expect(link()).toBeUndefined()
    expect(useHeldLinkStore.getState().tabs[ID]).toEqual({ terminal: 2, off: false, pressed: false })
    word('off', 2)
    expect(link()).toBe('off')
    word('none', 2)
    expect(link()).toBeUndefined()
    expect(toast()).toBeUndefined()
    expect(reconnect()).toBeNull()
  })

  it('none lets go of no link this did not set (a Restart\'s restarting)', () => {
    word('up')
    word('off')
    act(() => { useTabLinkStore.getState().set(ID, 'restarting') })
    word('none')
    expect(link()).toBe('restarting')
  })

  it('held while a restart\'s install step runs: a press asks main nothing', async () => {
    word('up')
    word('off')
    act(() => { useRestartFlowStore.setState({ updating: { [ID]: true } }) })
    expect(reconnect()!.getAttribute('aria-disabled')).toBe('true')
    await pressReconnect()
    expect(reconnectHeld).not.toHaveBeenCalled()
  })

  it('hears main once for the app', () => {
    _resetHeldLinksForTest()
    let cb: ((w: { sessionId: string; link: 'up' | 'off' | 'none'; terminal: number }) => void) | undefined
    const onHeldLink = vi.fn((f: typeof cb) => { cb = f; return () => {} })
    listenForHeldLinks({ onHeldLink })
    listenForHeldLinks({ onHeldLink })
    expect(onHeldLink).toHaveBeenCalledTimes(1)
    act(() => { cb!({ sessionId: ID, link: 'up', terminal: 1 }) })
    expect(reconnect()).not.toBeNull()
    // The terminal view starts the listener, as it starts the helper's update one.
    const tv = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/TerminalView.tsx'), 'utf8')
    expect(tv).toMatch(/\n\s*listenForHeldLinks\(\)/)
  })
})

describe('hasReconnect', () => {
  it('on this computer only beside a tab the session helper holds; on another machine as before', () => {
    expect(hasReconnect({}, 'local', true)).toBe(true)
    expect(hasReconnect({}, 'local', false)).toBe(false)
    expect(hasReconnect({}, 'local')).toBe(false)
    expect(hasReconnect({ remoteVia: 'helper' }, 'remote', false)).toBe(true)
    expect(hasReconnect({ remoteVia: 'helper' }, 'ssh', true)).toBe(false)
  })
})
