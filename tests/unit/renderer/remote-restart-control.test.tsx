// @vitest-environment jsdom
/**
 * planning #498: the status strip's Restart for a tab that runs Claude Code
 * (or Codex) on another machine through the session helper
 * (components/RemoteRestartControl.tsx, lib/remoteProgramRestart.ts).
 *
 * - Its Restart is a menu: "Restart" (the tab's Restart, as before) and
 *   "Restart Claude Code on <machine>" (Codex for a Codex tab).
 * - That action asks main first (machines.remote.restartProgram) and only on
 *   its ok restarts the tab, keeping its partner terminal; a refusal is
 *   shown as the strip's note and nothing is restarted.
 * - While the tab's screen shows Claude Code's "Update installed ... restart
 *   to apply" notice, the action is offered in one click; never for Codex.
 *
 * Mutants this must catch: a restart before main's answer or on its refusal;
 * a restart that kills the partner too; an offer shown with no notice on
 * screen; the plain Restart routed through main's door.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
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
let screen: Array<{ text: string; typed: string }> | null = null
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({
  // Keyed by the tab's id: the control reads its own terminal's screen, never another's (a partner terminal's).
  readSessionScreen: (id: string) => (id === 'rs1' ? screen : null),
}))

const { RemoteRestartControl } = await import('../../../src/renderer/components/RemoteRestartControl')
const { restartProgramOnMachine, restartProgramLabel } = await import('../../../src/renderer/lib/remoteProgramRestart')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { updateInstalledOnScreen } = await import('../../../src/renderer/lib/remoteProgramRestart')
// The names and the update rule are each provider's own word (its renderer
// descriptor), as the app composes them at load.
composeRendererProviders()

const DOT = String.fromCharCode(0xb7)
const RULE = { text: String.fromCharCode(0x2500).repeat(80), typed: String.fromCharCode(0x2500).repeat(80) }
const PROMPT = { text: String.fromCharCode(0x276f), typed: String.fromCharCode(0x276f) }
const footer = (t: string) => ({ text: t, typed: t })
const WITH_NOTICE = [RULE, PROMPT, RULE, footer(`  ? for shortcuts      Update installed ${DOT} /restart to apply`)]
const WITHOUT_NOTICE = [RULE, PROMPT, RULE, footer('  ? for shortcuts')]

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 'rs1', label: 'pi work', workingDirectory: '~/work', model: '', color: '#ff0000', status: 'idle', createdAt: 1,
    sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }, remoteVia: 'helper', ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root
let restartProgram: ReturnType<typeof vi.fn>
let notes: Array<string | null>
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  killSessionPty.mockReset()
  // A Restart pressed in an earlier test leaves its tab's link restarting (nothing here draws the terminal that ends it).
  useTabLinkStore.setState({ links: {} })
  screen = WITHOUT_NOTICE
  notes = []
  restartProgram = vi.fn(async () => ({ ok: true, message: 'Restarting Claude Code on its machine.' }))
  ;(globalThis as any).window.electronAPI = { pty: { kill: vi.fn() }, machines: { remote: { restartProgram } } }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() })
}
function renderWith(s: Session) {
  useSessionStore.setState({ sessions: [s], activeSessionId: s.id, isRestoring: false })
  act(() => { root.render(<RemoteRestartControl session={s} machine="Pi" onNote={(t) => { notes.push(t) }} pillClass="pill" />) })
}
const openMenu = () => act(() => { (container.querySelector('[data-testid="remote-restart"]') as HTMLButtonElement).click() })
const item = (key: string) => document.body.querySelector(`[data-testid="remote-restart-${key}"]`) as HTMLButtonElement | null
const offer = () => container.querySelector('[data-testid="remote-update-offer"]') as HTMLButtonElement | null

describe('the strip\'s Restart for a tab on another machine (planning #498)', () => {
  it('is a menu of Restart and Restart <CLI> on <machine>', () => {
    renderWith(makeSession())
    openMenu()
    expect(item('tab')!.textContent).toContain('Restart')
    expect(item('program')!.textContent).toContain('Restart Claude Code on Pi')
    expect(restartProgramLabel('codex', 'Pi')).toBe('Restart Codex on Pi')
    expect(restartProgramLabel('claude', '')).toBe('Restart Claude Code on its machine')
  })

  it('Restart <CLI> on <machine> asks main first, then restarts the tab, keeping its partner terminal', async () => {
    renderWith(makeSession())
    openMenu()
    await act(async () => { item('program')!.click() })
    await settle()
    expect(restartProgram).toHaveBeenCalledWith('rs1')
    expect(killSessionPty).toHaveBeenCalledTimes(1)
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
    expect(restartProgram.mock.invocationCallOrder[0]).toBeLessThan(killSessionPty.mock.invocationCallOrder[0])
    expect(notes.filter((n) => n !== null)).toEqual([])
  })

  it('a refusal is shown as the strip\'s note, and nothing is restarted', async () => {
    restartProgram.mockResolvedValueOnce({ ok: false, message: 'This tab runs no Claude Code or Codex on its machine. Use Restart.' })
    renderWith(makeSession())
    openMenu()
    await act(async () => { item('program')!.click() })
    await settle()
    expect(killSessionPty).not.toHaveBeenCalled()
    expect(notes.at(-1)).toBe('This tab runs no Claude Code or Codex on its machine. Use Restart.')
  })

  it('the plain Restart restarts the tab as before, without asking main', async () => {
    renderWith(makeSession())
    openMenu()
    await act(async () => { item('tab')!.click() })
    await settle()
    expect(restartProgram).not.toHaveBeenCalled()
    expect(killSessionPty).toHaveBeenCalledTimes(1)
    expect(killSessionPty.mock.calls[0][1]).toEqual({ restart: true })
  })

  it('offers the action in one click while Claude Code\'s update notice shows, and not otherwise', async () => {
    renderWith(makeSession())
    expect(offer()).toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    screen = WITH_NOTICE
    renderWith(makeSession())
    expect(offer()!.textContent).toBe('Update installed: restart Claude Code')
    await act(async () => { offer()!.click() })
    await settle()
    expect(restartProgram).toHaveBeenCalledWith('rs1')
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
  })

  it('makes no offer for a Codex tab, whose notice asks for an install first', () => {
    screen = WITH_NOTICE
    renderWith(makeSession({ provider: 'codex' }))
    expect(offer()).toBeNull()
    openMenu()
    expect(item('program')!.textContent).toContain('Restart Codex on Pi')
  })

  it('reads the notice by the rule its provider gives: Claude Code\'s, a tab with no provider as Claude Code, none for Codex', () => {
    expect(updateInstalledOnScreen('claude', WITH_NOTICE)).toBe(true)
    expect(updateInstalledOnScreen(undefined, WITH_NOTICE)).toBe(true)
    expect(updateInstalledOnScreen('claude', WITHOUT_NOTICE)).toBe(false)
    expect(updateInstalledOnScreen('codex', WITH_NOTICE)).toBe(false)
    expect(updateInstalledOnScreen('claude', null)).toBe(false)
  })
})

describe('restartProgramOnMachine', () => {
  it('a door that throws restarts nothing and says why', async () => {
    const restart = vi.fn(() => true)
    const r = await restartProgramOnMachine(makeSession(), { ask: async () => { throw new Error('no answer') }, restart })
    expect(r).toEqual({ ok: false, message: 'Claude Code was not restarted on its machine: no answer' })
    expect(restart).not.toHaveBeenCalled()
  })

  it('a Restart the tab refuses after main\'s ok says so', async () => {
    const r = await restartProgramOnMachine(makeSession(), { ask: async () => ({ ok: true, message: 'Restarting.' }), restart: () => false })
    expect(r).toEqual({ ok: false, message: 'The tab could not be restarted now.' })
  })
})
