// @vitest-environment jsdom
/**
 * Then 2.1.3-beta.34 (the approved "Restart session" mockup
 * v2, canvas 838cdcb5): the status line's one Restart on a tab that runs
 * Claude Code or Codex on another machine through the session helper
 * (components/RestartControl.tsx, lib/restartRun.ts,
 * lib/remoteProgramRestart.ts), and its Reconnect
 * (components/RemoteRestartControl.tsx).
 *
 * - A press opens the warning; only its Restart restarts. The restart asks
 *   main first (machines.remote.restartProgram: the CLI there is ended at
 *   the kill, never attached to again) and only on its ok restarts the tab,
 *   keeping its partner terminal; a refusal says so in the tab's toast and
 *   nothing is restarted.
 * - An update waiting (Claude Code's notice on its screen, or a newer Codex
 *   release than the machine's) reads "<Name> update" beside Restart; its
 *   Restart runs the install step on the machine first (program-update:run),
 *   then the restart; a failed one ends nothing and offers Retry and
 *   "Restart without update".
 * - Codex's update is read from versions, here and on this computer, and is
 *   advertised as Claude Code's is.
 * - Reconnect (the re-attach a plain Restart did before) is drawn only for a
 *   tab its machine keeps, and asks main nothing.
 *
 * QWARN40: "working" is what the tab's SCREEN says (a turn on it), the Restart
 * warning's chip and its danger tint and its Retry's busy check alike (lib/sessionSign.ts):
 * session.status is never working in the running app, so a warning built on it never said so.
 *
 * Mutants this must catch: a restart before main's answer or on its refusal;
 * a restart that kills the partner too; a restart on the press itself; an
 * update with no install step on the machine; a failed install that restarts
 * anyway; no Codex update advertised; Reconnect routed through main's door;
 * what a step said kept under the host (not the machine's id) while the
 * record is unread, so it is lost when the record is read.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import * as S from '../shared/claude-screens'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const killSessionPty = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...a: unknown[]) => killSessionPty(...a),
  clearSpawned: vi.fn(),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))
let screen: Array<{ text: string; typed: string }> | null = null
// How many times a screen was read (QWARN40 round 2, the check's NIT 8: one read a pass serves the update notice and the state).
let screenReads = 0
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({
  // Keyed by the tab's id: the control reads its own terminal's screen, never another's (a partner terminal's).
  readSessionScreen: (id: string) => { screenReads++; return id === 'rs1' ? screen : null },
  // 2.1.3-beta.38 (lane PICKM38): the harness packages' model controls bring
  // the composer door's module in, which names the title reader too.
  readSessionTitle: () => null,
}))

const { RestartControl } = await import('../../../src/renderer/components/RestartControl')
const { RemoteReconnect } = await import('../../../src/renderer/components/RemoteRestartControl')
const { restartProgramOnMachine, updateInstalledOnScreen, backgroundTasksOnScreen } = await import('../../../src/renderer/lib/remoteProgramRestart')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useRestartFlowStore } = await import('../../../src/renderer/stores/restartFlowStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { getRendererProvider } = await import('../../../src/renderer/providers/core')
// The names and the update rule are each provider's own word (its renderer
// descriptor), as the app composes them at load.
composeRendererProviders()

const DOT = String.fromCharCode(0xb7)
const RULE = { text: String.fromCharCode(0x2500).repeat(80), typed: String.fromCharCode(0x2500).repeat(80) }
const PROMPT = { text: String.fromCharCode(0x276f), typed: String.fromCharCode(0x276f) }
const footer = (t: string) => ({ text: t, typed: t })
const WITH_NOTICE = [RULE, PROMPT, RULE, footer(`  ? for shortcuts      Update installed ${DOT} /restart to apply`)]
const WITHOUT_NOTICE = [RULE, PROMPT, RULE, footer('  ? for shortcuts')]
// Claude Code mid-turn: its busy row ("esc to interrupt") above the prompt box.
const BUSY_SCREEN = S.BUSY
// Codex mid-turn: its composer with the queue hint under it.
const CODEX_BUSY_SCREEN = [footer('  Tip: New Build faster with Codex.'), footer(''), { text: `${String.fromCharCode(0x203a)} Ask Codex to do anything`, typed: String.fromCharCode(0x203a) }, footer(''), footer(`  gpt-5.5 medium ${DOT} ~/work`), footer('  tab to queue message')]
const DID = 'a'.repeat(32)
const MACHINE = { did: DID, label: 'Pi', name: 'Pi', target: 'dev@pi.lan:22', checked: true, lastCheck: { at: 1, ok: true }, claudeVersion: '2.1.300', codexVersion: '0.170.0' }

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 'rs1', label: 'pi work', workingDirectory: '~/work', model: '', color: '#ff0000', status: 'idle', createdAt: 1,
    sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }, remoteVia: 'helper', remoteDid: DID, ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root
let restartProgram: ReturnType<typeof vi.fn>
let install: ReturnType<typeof vi.fn>
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  killSessionPty.mockReset()
  // A Restart pressed in an earlier test leaves its tab's link restarting (nothing here draws the terminal that ends it).
  useTabLinkStore.setState({ links: {} })
  useRestartFlowStore.setState({ warning: {}, told: {}, updating: {}, ending: {}, noInstall: {}, reading: { latest: {}, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
  useHostAccountsStore.setState({ machines: [MACHINE as any], loaded: true })
  useProviderAccountsStore.setState({ snapshot: { providers: [{ providerId: 'codex', version: '0.170.0' }, { providerId: 'claude', version: '2.1.300' }] } as any })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  screen = WITHOUT_NOTICE
  restartProgram = vi.fn(async () => ({ ok: true, message: 'Restarting Claude Code on its machine.' }))
  install = vi.fn(async () => ({ ok: true, machine: 'Pi' }))
  ;(globalThis as any).window.electronAPI = {
    pty: { kill: vi.fn(), submitPrompt: vi.fn(async () => ({ outcome: 'sent' })) },
    machines: { remote: { restartProgram } },
    programUpdate: { reading: vi.fn(async () => null), run: install, onChanged: vi.fn(() => () => {}) },
  }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.querySelectorAll('[data-testid="restart-warning"]').forEach((n) => n.remove())
})

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() })
}
function renderWith(s: Session, viaHelper = true) {
  useSessionStore.setState({ sessions: [s], activeSessionId: s.id, isRestoring: false })
  act(() => { root.render(<RestartControl session={s} viaHelper={viaHelper} pillClass="pill" />) })
}
const control = () => container.querySelector('[data-testid="strip-restart"]') as HTMLButtonElement
const warning = () => document.body.querySelector('[data-testid="restart-warning"]')
const chip = (kind: string) => document.body.querySelector(`[data-testid="restart-chip-${kind}"]`)?.textContent ?? null
const press = (id: string) => act(() => { (document.body.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement).click() })
const notice = () => usePasteHintStore.getState().notices.rs1
async function restartFromWarning(): Promise<void> {
  act(() => { control().click() })
  expect(warning()).not.toBeNull()
  await act(async () => { (document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement).click() })
  await settle()
}

describe('the one Restart of a tab on another machine (2.1.3-beta.34)', () => {
  it('a press opens the warning (title, idle, the machine) and restarts nothing', () => {
    renderWith(makeSession())
    expect(control().textContent).toBe('Restart')
    act(() => { control().click() })
    expect(warning()!.textContent).toContain('Restart session')
    expect(chip('state')).toBe('idle')
    expect(chip('machine')).toBe('Pi')
    expect(chip('update')).toBeNull()
    expect(restartProgram).not.toHaveBeenCalled()
    expect(killSessionPty).not.toHaveBeenCalled()
    // Cancel: nothing restarts.
    press('restart-warning-cancel')
    expect(warning()).toBeNull()
    expect(killSessionPty).not.toHaveBeenCalled()
  })

  it('its Restart asks main first, then restarts the tab, keeping its partner terminal: Restarting', async () => {
    renderWith(makeSession())
    await restartFromWarning()
    expect(restartProgram).toHaveBeenCalledWith('rs1')
    expect(killSessionPty).toHaveBeenCalledTimes(1)
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
    expect(restartProgram.mock.invocationCallOrder[0]).toBeLessThan(killSessionPty.mock.invocationCallOrder[0])
    expect(useTabLinkStore.getState().links.rs1).toBe('restarting')
    expect(control().textContent).toBe('Restarting')
    // No update waited: no install step.
    expect(install).not.toHaveBeenCalled()
  })

  it('a refusal is said in the tab\'s toast, and nothing is restarted', async () => {
    restartProgram.mockResolvedValueOnce({ ok: false, message: 'This tab runs no Claude Code or Codex on its machine.' })
    renderWith(makeSession())
    await restartFromWarning()
    expect(killSessionPty).not.toHaveBeenCalled()
    expect(notice()?.text).toBe('Not restarted')
    expect(notice()?.copy).toBe('This tab runs no Claude Code or Codex on its machine.')
    expect(useTabLinkStore.getState().links.rs1).toBeUndefined()
  })

  it('Claude Code\'s update notice: "Claude Code update" beside Restart; its Restart installs on the machine, then restarts, then says Updated', async () => {
    screen = WITH_NOTICE
    renderWith(makeSession())
    expect(control().textContent).toBe(`Claude Code update${DOT}Restart`)
    expect(control().hasAttribute('data-adapt')).toBe(true)
    act(() => { control().click() })
    expect(chip('update')).toBe('Claude Code')
    await act(async () => { (document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement).click() })
    await settle()
    expect(install).toHaveBeenCalledWith({ sessionId: 'rs1', providerId: 'claude' })
    expect(install.mock.invocationCallOrder[0]).toBeLessThan(restartProgram.mock.invocationCallOrder[0])
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
    expect(notice()?.text).toBe('Updating Claude Code')
    expect(notice()?.where).toBe('Pi')
    expect(notice()?.ms).toBeNull()
    // The new start's first output: Updated, for 3.2 s.
    act(() => { useTabLinkStore.getState().set('rs1', null) })
    expect(notice()?.text).toBe('Updated')
    expect(notice()?.hint).toEqual(['Claude Code'])
    expect(notice()?.ms).toBe(3200)
  })

  it('a newer Codex release than the machine\'s: "Codex update", its version on the chip, installed there first', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    renderWith(makeSession({ provider: 'codex' }))
    expect(control().textContent).toBe(`Codex update${DOT}Restart`)
    act(() => { control().click() })
    expect(chip('update')).toBe('Codex 0.172.0')
    await act(async () => { (document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement).click() })
    await settle()
    expect(install).toHaveBeenCalledWith({ sessionId: 'rs1', providerId: 'codex' })
    expect(restartProgram).toHaveBeenCalledWith('rs1')
    act(() => { useTabLinkStore.getState().set('rs1', null) })
    expect(notice()?.hint).toEqual(['Codex 0.172.0'])
  })

  it('after the update on its machine the control reads Restart again: the machine is read again before the restart', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    // Main checks the machine once the step passed; the page reads that record again.
    const state = vi.fn(async () => ({ available: true, machines: [{ ...MACHINE, codexVersion: '0.172.0' }] }))
    // The page's own reads, as the app has them (a read that awaits nothing
    // would leave the store's one read in flight for good).
    resetHostAccountsStore()
    useHostAccountsStore.setState({ machines: [MACHINE as any], loaded: true })
    Object.assign((window as any).electronAPI.machines.remote, { state, accounts: vi.fn(async () => ({ machines: [] })) })
    renderWith(makeSession({ provider: 'codex' }))
    expect(control().textContent).toBe(`Codex update${DOT}Restart`)
    await restartFromWarning()
    expect(state).toHaveBeenCalledTimes(1)
    expect(state.mock.invocationCallOrder[0]).toBeLessThan(restartProgram.mock.invocationCallOrder[0])
    act(() => { useTabLinkStore.getState().set('rs1', null) })
    expect(notice()?.text).toBe('Updated')
    expect(control().textContent).toBe('Restart')
  })

  it('a read of the machines already under way when the update passes is waited for, then the machine is read again', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    // The tab's own first read is still out when the step passes: it began
    // before the update, so it answers with the old version.
    let answerFirst: (v: unknown) => void = () => {}
    const first = new Promise((r) => { answerFirst = r })
    const state = vi.fn()
      .mockImplementationOnce(() => first)
      .mockImplementation(async () => ({ available: true, machines: [{ ...MACHINE, codexVersion: '0.172.0' }] }))
    resetHostAccountsStore()
    useHostAccountsStore.setState({ machines: [MACHINE as any], loaded: false })
    Object.assign((window as any).electronAPI.machines.remote, { state, accounts: vi.fn(async () => ({ machines: [] })) })
    renderWith(makeSession({ provider: 'codex' }))
    expect(state).toHaveBeenCalledTimes(1)
    await restartFromWarning()
    expect(restartProgram).not.toHaveBeenCalled()
    await act(async () => { answerFirst({ available: true, machines: [MACHINE] }) })
    await settle()
    expect(state).toHaveBeenCalledTimes(2)
    expect(restartProgram).toHaveBeenCalledTimes(1)
    act(() => { useTabLinkStore.getState().set('rs1', null) })
    expect(control().textContent).toBe('Restart')
  })

  it('no update is advertised where its install step can never run: a kind of machine it refuses, or one where it said so', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: { codex: ['windows'] } } })
    useHostAccountsStore.setState({ machines: [{ ...MACHINE, kind: 'windows' } as any] })
    renderWith(makeSession({ provider: 'codex' }))
    expect(control().textContent).toBe('Restart')
    act(() => { root.unmount() })
    root = createRoot(container)
    // A POSIX machine: advertised, until its step says it never installs there.
    useHostAccountsStore.setState({ machines: [{ ...MACHINE, kind: 'linux' } as any] })
    install.mockResolvedValueOnce({ ok: false, reason: 'Installer only', line: 'Installer only', machine: 'Pi' })
    renderWith(makeSession({ provider: 'codex' }))
    expect(control().textContent).toBe(`Codex update${DOT}Restart`)
    await restartFromWarning()
    expect(notice()?.text).toBe('Update failed')
    expect(control().textContent).toBe('Restart')
  })

  it('what a step said about a machine is kept under the machine\'s id, whether or not its record is read yet', async () => {
    // The tab runs through the session helper on a machine whose record is
    // not read yet: its Claude Code says it installed an update, and the
    // install step answers that it never installs there.
    useHostAccountsStore.setState({ machines: [], loaded: true })
    screen = WITH_NOTICE
    install.mockResolvedValueOnce({ ok: false, reason: 'Installer only', line: 'Installer only', machine: 'Pi' })
    renderWith(makeSession())
    expect(control().textContent).toBe(`Claude Code update${DOT}Restart`)
    await restartFromWarning()
    expect(install).toHaveBeenCalledTimes(1)
    expect(notice()?.text).toBe('Update failed')
    expect(useRestartFlowStore.getState().noInstall[`${DID}|claude`]).toBe(true)
    // The machines are read: the same tab, now with its record. What was
    // learned before is seen under the same key, so its Restart installs
    // nothing again (it only applies what the CLI installed itself).
    act(() => { useHostAccountsStore.setState({ machines: [MACHINE as any] }) })
    await restartFromWarning()
    expect(install).toHaveBeenCalledTimes(1)
    expect(restartProgram).toHaveBeenCalledTimes(1)
    // Another machine's id is not this one's: the same harness there still installs.
    const OTHER = 'b'.repeat(32)
    act(() => { root.unmount() })
    root = createRoot(container)
    useTabLinkStore.setState({ links: {} })
    useHostAccountsStore.setState({ machines: [{ ...MACHINE, did: OTHER, target: 'dev@elsewhere.lan:22' } as any] })
    renderWith(makeSession({ remoteDid: OTHER, sshConfig: { host: 'elsewhere.lan', port: 22, username: 'dev', remotePath: '~/work' } }))
    await restartFromWarning()
    expect(install).toHaveBeenCalledTimes(2)
  })

  it('a release newer than the newest tested one: the warning says so beside the update', () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: { codex: '0.171.0' }, remoteNoInstall: {} } })
    renderWith(makeSession({ provider: 'codex' }))
    act(() => { control().click() })
    expect(chip('update')).toBe('Codex 0.172.0')
    expect(chip('untested')).toBe('newer than tested')
  })

  it('a Codex tab on this computer: a newer release is advertised and installed here (no machine)', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    renderWith(makeSession({ provider: 'codex', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }), false)
    expect(control().textContent).toBe(`Codex update${DOT}Restart`)
    act(() => { control().click() })
    expect(chip('machine')).toBeNull()
    await act(async () => { (document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement).click() })
    await settle()
    expect(install).toHaveBeenCalledWith({ sessionId: 'rs1', providerId: 'codex' })
    expect(restartProgram).not.toHaveBeenCalled()
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true })
  })

  it('Codex at the newest release, or with no release read: no update is said', () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.170.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    renderWith(makeSession({ provider: 'codex' }))
    expect(control().textContent).toBe('Restart')
    act(() => { root.unmount() })
    root = createRoot(container)
    useRestartFlowStore.setState({ reading: { latest: {}, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    renderWith(makeSession({ provider: 'codex' }))
    expect(control().textContent).toBe('Restart')
  })

  it('a failed install ends nothing: Update failed, the machine\'s reason, Retry and Restart without update', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    install.mockResolvedValueOnce({ ok: false, reason: 'Permission denied', line: 'npm error code EACCES', machine: 'Pi' })
    renderWith(makeSession({ provider: 'codex' }))
    await restartFromWarning()
    expect(killSessionPty).not.toHaveBeenCalled()
    expect(restartProgram).not.toHaveBeenCalled()
    const n = notice()!
    expect(n.text).toBe('Update failed')
    expect(n.tone).toBe('error')
    expect(n.hint).toEqual(['Permission denied'])
    expect(n.where).toBe('Pi')
    expect(n.copy).toBe('npm error code EACCES')
    expect(n.action?.label).toBe('Retry')
    expect(n.menu?.map((m) => m.label)).toEqual(['Restart without update'])
    // Back to the update words.
    expect(control().textContent).toBe(`Codex update${DOT}Restart`)
    // Retry (idle): Updating then Restarting, no second warning.
    await act(async () => { n.action!.run() })
    await settle()
    expect(install).toHaveBeenCalledTimes(2)
    expect(warning()).toBeNull()
    expect(restartProgram).toHaveBeenCalledTimes(1)
  })

  it('Retry while the session is not idle (working, or background tasks on its screen) opens the warning first', async () => {
    for (const notIdle of ['working', 'background'] as const) {
      install.mockReset()
      install.mockResolvedValueOnce({ ok: false, reason: 'No answer', line: 'No answer', machine: 'Pi' })
      usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
      useRestartFlowStore.setState({ warning: {}, told: {}, updating: {} })
      screen = WITH_NOTICE
      const s = makeSession()
      renderWith(s)
      await restartFromWarning()
      const n = notice()!
      expect(n.text, notIdle).toBe('Update failed')
      if (notIdle === 'working') screen = BUSY_SCREEN
      else screen = [RULE, PROMPT, RULE, footer('  ? for shortcuts      2 background tasks')]
      await act(async () => { n.action!.run() })
      await settle()
      expect(warning(), notIdle).not.toBeNull()
      expect(install, notIdle).toHaveBeenCalledTimes(1)
      expect(restartProgram, notIdle).not.toHaveBeenCalled()
      act(() => { root.render(<></>) })
      document.body.querySelectorAll('[data-testid="restart-warning"]').forEach((x) => x.remove())
    }
  })

  it('"Restart without update" restarts with no install step', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    install.mockResolvedValueOnce({ ok: false, reason: 'Not reachable', line: 'Not reachable', machine: 'Pi' })
    renderWith(makeSession({ provider: 'codex' }))
    await restartFromWarning()
    await act(async () => { notice()!.menu![0].run() })
    await settle()
    expect(install).toHaveBeenCalledTimes(1)
    expect(restartProgram).toHaveBeenCalledTimes(1)
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
  })

  it('"Restart without update" while the session works opens the warning with no update on it; its Restart installs nothing', async () => {
    useRestartFlowStore.setState({ reading: { latest: { codex: '0.172.0' }, localInstall: ['codex'], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} } })
    install.mockResolvedValueOnce({ ok: false, reason: 'Not reachable', line: 'Not reachable', machine: 'Pi' })
    const s = makeSession({ provider: 'codex' })
    renderWith(s)
    await restartFromWarning()
    screen = CODEX_BUSY_SCREEN
    await act(async () => { notice()!.menu![0].run() })
    await settle()
    expect(warning()).not.toBeNull()
    expect(chip('update')).toBeNull()
    expect(restartProgram).not.toHaveBeenCalled()
    await act(async () => { press('restart-warning-restart') })
    await settle()
    expect(install).toHaveBeenCalledTimes(1)
    expect(restartProgram).toHaveBeenCalledTimes(1)
  })

  it('the state chip is read from the screen: a status of working with an idle screen says idle, a turn on the screen says working', () => {
    screen = WITHOUT_NOTICE
    renderWith(makeSession({ status: 'working' }))
    act(() => { control().click() })
    expect(chip('state')).toBe('idle')
    expect(document.body.querySelector('[data-testid="restart-warning-restart"]')!.hasAttribute('data-danger')).toBe(false)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    screen = BUSY_SCREEN
    act(() => { root.render(<></>) })
    renderWith(makeSession({ status: 'idle' }))
    act(() => { control().click() })
    expect(chip('state')).toBe('working')
    expect(document.body.querySelector('[data-testid="restart-warning-restart"]')!.hasAttribute('data-danger')).toBe(true)
  })

  it('reads the tab\'s screen once a pass, for its update notice and its state alike', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      screen = [RULE, PROMPT, RULE, footer('  ? for shortcuts      2 background tasks')]
      screenReads = 0
      renderWith(makeSession())
      expect(screenReads, 'the first pass, at mount').toBe(1)
      await act(async () => { vi.advanceTimersByTime(3000) })
      expect(screenReads, 'one more pass').toBe(2)
      // The one read still says the state (the update notice's own tests above read it from the same pass).
      act(() => { control().click() })
      expect(chip('state')).toBe('idle + 2 background tasks')
    } finally {
      vi.useRealTimers()
    }
  })

  it('an idle screen with background tasks says idle + the count, and the danger tint is for working alone', () => {
    screen = [RULE, PROMPT, RULE, footer('  ? for shortcuts      2 background tasks')]
    renderWith(makeSession())
    act(() => { control().click() })
    expect(chip('state')).toBe('idle + 2 background tasks')
    expect(document.body.querySelector('[data-testid="restart-warning-restart"]')!.hasAttribute('data-danger')).toBe(false)
  })

  it('Tell session types the heads-up; the control reads Told; nothing restarts until Restart is pressed', async () => {
    screen = BUSY_SCREEN
    renderWith(makeSession())
    act(() => { control().click() })
    expect(chip('state')).toBe('working')
    // Working: it opens on Tell session, and Restart is the danger colour.
    expect(document.activeElement?.getAttribute('data-testid')).toBe('restart-warning-tell')
    expect(document.body.querySelector('[data-testid="restart-warning-restart"]')!.hasAttribute('data-danger')).toBe(true)
    await act(async () => { press('restart-warning-tell') })
    await settle()
    const submit = (window as any).electronAPI.pty.submitPrompt
    expect(submit).toHaveBeenCalledWith({ sessionId: 'rs1', text: 'Restarting soon: stop background agents and commands, write a resume prompt, then say ready.' }, expect.any(Function))
    expect(warning()).toBeNull()
    expect(document.activeElement).toBe(control())
    expect(control().textContent).toBe(`Told${DOT}Restart`)
    expect(killSessionPty).not.toHaveBeenCalled()
    act(() => { control().click() })
    expect(document.body.querySelector('[data-testid="restart-warning-tell"]')!.textContent).toBe('Tell again')
  })
})

describe('a heads-up that waits for a turn to end (2.1.3-beta.42, #853)', () => {
  const telling = () => {
    const drop = vi.fn()
    ;(window as any).electronAPI.pty.submitPrompt = vi.fn((_a: unknown, onWaiting: (d: () => void) => void) => { onWaiting(drop); return new Promise(() => {}) })
    return drop
  }

  it.each(['restart-warning-cancel', 'restart-warning-restart'])('is taken back by %s of the warning opened again', async (button) => {
    const drop = telling()
    screen = BUSY_SCREEN
    renderWith(makeSession())
    act(() => { control().click() })
    await act(async () => { press('restart-warning-tell') })
    await settle()
    expect(notice()?.text).toMatch(/^Waiting for /)
    expect(drop).not.toHaveBeenCalled()
    act(() => { control().click() })
    await act(async () => { press(button) })
    await settle()
    expect(drop).toHaveBeenCalledTimes(1)
    expect(notice()?.text ?? '').not.toMatch(/^Waiting for /)
  })
})

describe('the warning, by keyboard and pointer (the approved mockup)', () => {
  const focused = () => document.activeElement?.getAttribute('data-testid')
  const tab = (shiftKey = false) => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })) })

  it('Tab stays inside the warning, both ways', () => {
    screen = BUSY_SCREEN
    renderWith(makeSession())
    act(() => { control().click() })
    expect(focused()).toBe('restart-warning-tell')
    tab()
    expect(focused()).toBe('restart-warning-cancel')
    tab()
    expect(focused()).toBe('restart-warning-restart')
    // 2.1.3-beta.42 (D28, D40): a tab on a machine offers Pick a conversation too, first in the warning: the ring takes it in.
    tab()
    expect(focused()).toBe('restart-warning-pick')
    tab()
    expect(focused()).toBe('restart-warning-tell')
    tab(true)
    expect(focused()).toBe('restart-warning-pick')
    tab(true)
    expect(focused()).toBe('restart-warning-restart')
  })

  it('a press outside closes it and leaves the focus where the press put it; Cancel and Escape go back to Restart', () => {
    renderWith(makeSession())
    act(() => { control().click() })
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    act(() => { outside.focus(); outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(warning()).toBeNull()
    expect(document.activeElement).toBe(outside)
    outside.remove()
    act(() => { control().click() })
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(warning()).toBeNull()
    expect(document.activeElement).toBe(control())
  })

  // The lane's recheck (2.1.3-beta.38): no caller opens the warning with a
  // pick, so the head's own "pick a conversation" could not be reached; it is
  // gone, and the pressed choice is the one place a pick is said.
  it('the head says only the title: a tab with no Pick a conversation choice says no pick, whatever the warning holds', () => {
    renderWith(makeSession({ provider: 'claude', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }), false)
    act(() => { control().click() })
    expect(warning()).not.toBeNull()
    act(() => { useRestartFlowStore.setState((st) => ({ warning: { ...st.warning, rs1: { pick: true } } })) })
    expect(document.body.querySelector('[data-testid="restart-warning-pick"]')).toBeNull()
    expect(chip('pick')).toBeNull()
    expect(document.body.querySelector('.restart-dlg-head')!.textContent).toBe('Restart session')
  })

  // CXF38 part 2 (2.1.3-beta.38): the header's caret is gone (the owner:
  // "pick a conversation this is a divergence from what claude has"), and
  // "I would keep it": Pick a conversation is one choice inside a Codex
  // tab's warning. On, it is pressed and its Restart opens Codex's list;
  // pressed again, it is off. (The pressed choice is the one place a pick is
  // said: one state, one place.) A tab on another machine offers it too, for
  // both assistants, kept or not (2.1.3-beta.42, D28 and D40: below).
  const pickChoice = () => document.body.querySelector('[data-testid="restart-warning-pick"]') as HTMLButtonElement | null
  it('a Codex tab\'s warning offers Pick a conversation: on, it is pressed (once, not also in the head) and its Restart opens the list', async () => {
    renderWith(makeSession({ provider: 'codex', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }), false)
    act(() => { control().click() })
    expect(pickChoice()!.textContent).toBe('Pick a conversation')
    expect(pickChoice()!.getAttribute('aria-pressed')).toBe('false')
    expect(chip('pick')).toBeNull()
    press('restart-warning-pick')
    // On: the pressed choice alone says so, the head does not say it twice.
    expect(pickChoice()!.getAttribute('aria-pressed')).toBe('true')
    expect(chip('pick')).toBeNull()
    press('restart-warning-pick')
    expect(pickChoice()!.getAttribute('aria-pressed')).toBe('false')
    expect(chip('pick')).toBeNull()
    press('restart-warning-pick')
    shouldUseResumePicker('rs1')
    await act(async () => { (document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement).click() })
    await settle()
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true })
    expect(shouldUseResumePicker('rs1')).toBe(true)
  })

  it('without the choice, a Codex tab\'s Restart opens no list', async () => {
    renderWith(makeSession({ provider: 'codex', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }), false)
    shouldUseResumePicker('rs1')
    await restartFromWarning()
    expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true })
    expect(shouldUseResumePicker('rs1')).toBe(false)
  })

  it('no choice on a Claude tab here or a shell-only tab', () => {
    const cases: Array<[string, Partial<Session>, boolean]> = [
      ['a Claude tab here', { provider: 'claude', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }, false],
      ['a shell-only tab', { provider: 'codex', shellOnly: true, sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }, false],
    ]
    for (const [what, over, viaHelper] of cases) {
      renderWith(makeSession(over), viaHelper)
      act(() => { control().click() })
      expect(warning(), what).not.toBeNull()
      expect(pickChoice(), what).toBeNull()
      press('restart-warning-cancel')
    }
    // A Codex tab over SSH its machine does not keep has it (main opens Codex's list there).
    renderWith(makeSession({ provider: 'codex', remoteVia: undefined, remoteDid: undefined, sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false } as Session['sshConfig'] }), false)
    act(() => { control().click() })
    expect(pickChoice()).not.toBeNull()
  })
})

describe('Reconnect (the re-attach a Restart did before)', () => {
  it('is drawn for a tab its machine keeps, not for one it does not keep or a usual SSH tab', () => {
    renderWith(makeSession())
    expect(container.querySelector('[data-testid="strip-reconnect"]')).not.toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    renderWith(makeSession({ remoteNotKept: true }))
    expect(container.querySelector('[data-testid="strip-reconnect"]')).toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    renderWith(makeSession({ remoteVia: undefined }), false)
    expect(container.querySelector('[data-testid="strip-reconnect"]')).toBeNull()
  })

  // 2.1.3-beta.42 (REACH41 PR 3): the press goes to main's door only. `restart` (nothing held to attach to: a launch not made, a refused start)
  // runs the tab's own Restart, keeping its partner; any other answer starts nothing.
  for (const [answer, restarts] of [['restart', true], ['started', false], ['linked', false], ['ended', false], ['gone', false]] as const) {
    it(`asks main's door, which says ${answer}: ${restarts ? 'the tab\'s own Restart runs, keeping its partner' : 'nothing is started'}`, async () => {
      const door = vi.fn(async (_id: string) => answer)
      ;(window as unknown as { electronAPI: unknown }).electronAPI = { pty: { reconnectHeld: door } }
      const s = makeSession()
      useSessionStore.setState({ sessions: [s], activeSessionId: s.id, isRestoring: false })
      act(() => { root.render(<RemoteReconnect session={s} pillClass="pill" />) })
      act(() => { (container.querySelector('[data-testid="strip-reconnect"]') as HTMLButtonElement).click() })
      await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
      expect(door).toHaveBeenCalledWith('rs1')
      expect(restartProgram).not.toHaveBeenCalled()
      if (restarts) expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
      else expect(killSessionPty).not.toHaveBeenCalled()
    })
  }
})

describe('the screen rules each harness gives', () => {
  it('reads the notice by the rule its provider gives: Claude Code\'s, a tab with no provider as Claude Code, none for Codex', () => {
    expect(updateInstalledOnScreen('claude', WITH_NOTICE)).toBe(true)
    expect(updateInstalledOnScreen(undefined, WITH_NOTICE)).toBe(true)
    expect(updateInstalledOnScreen('claude', WITHOUT_NOTICE)).toBe(false)
    expect(updateInstalledOnScreen('codex', WITH_NOTICE)).toBe(false)
    expect(updateInstalledOnScreen('claude', null)).toBe(false)
  })

  it('counts the background tasks by Claude Code\'s rule; none for Codex', () => {
    const withTasks = [RULE, PROMPT, RULE, footer('  ? for shortcuts      2 background tasks')]
    expect(backgroundTasksOnScreen('claude', withTasks)).toBe(2)
    expect(backgroundTasksOnScreen('claude', WITHOUT_NOTICE)).toBe(0)
    expect(backgroundTasksOnScreen('codex', withTasks)).toBe(0)
  })
})

describe('restartProgramOnMachine', () => {
  it('a door that throws restarts nothing and says why', async () => {
    const restart = vi.fn(() => true)
    const r = await restartProgramOnMachine(makeSession(), { ask: async () => { throw new Error('no answer') }, restart, refuse: () => false })
    expect(r).toEqual({ ok: false, message: 'Claude Code was not restarted on its machine: no answer' })
    expect(restart).not.toHaveBeenCalled()
  })

  it('a Restart the tab refuses after main\'s ok says so', async () => {
    const r = await restartProgramOnMachine(makeSession(), { ask: async () => ({ ok: true, message: 'Restarting.' }), restart: () => false, refuse: () => false })
    expect(r).toEqual({ ok: false, message: 'The tab could not be restarted now.' })
  })

  it('a pick is handed to the tab\'s Restart', async () => {
    const restart = vi.fn(() => true)
    await restartProgramOnMachine(makeSession(), { ask: async () => ({ ok: true, message: 'Restarting.' }), restart, refuse: () => false }, { pickConversation: true })
    expect(restart).toHaveBeenCalledWith(expect.objectContaining({ id: 'rs1' }), { pickConversation: true })
  })
})

/**
 * 2.1.3-beta.42 (PARI42 PR 4, D5; it was the plain restart of 2.1.3-beta.40, issue 805): a far helper tab whose terminal is not
 * running any more (it ended, or its start started nothing) is restarted as a live one is. The plain restart attached to the CLI
 * its machine may still keep for the tab and ended nothing, so the user's Restart did not restart the CLI. Now main is asked
 * first, as for a live tab, and takes the tab's mark (with no link there is nothing to end yet: the tab's next start ends a CLI
 * still kept for it first, then launches one), then the tab restarts, its partner terminal kept. The tab's own refusal (the Multi
 * Spawn rule) is asked BEFORE main, so a refused restart leaves no mark behind for a Reconnect to run into; a restart that fails
 * after main said ok takes the mark back.
 *
 * Mutants this must catch: the plain branch kept (main not asked for an ended tab); the tab's refusal asked after main (a mark
 * left behind); a failed restart that leaves the mark; Updated withheld after an update on such a tab.
 */
describe('Restart on a far helper tab that has ended (D5)', () => {
  const ENDED = [['ended (ptyExited)', { ptyExited: true }], ['one whose start started nothing (neverStarted)', { neverStarted: true }]] as const
  for (const [what, over] of ENDED) {
    it(`${what}: the warning's Restart asks main first, then restarts the tab, keeping its partner`, async () => {
      renderWith(makeSession(over))
      await restartFromWarning()
      expect(restartProgram).toHaveBeenCalledWith('rs1')
      expect(killSessionPty).toHaveBeenCalledTimes(1)
      expect(killSessionPty).toHaveBeenCalledWith('rs1', { restart: true, keepPartner: true })
      expect(restartProgram.mock.invocationCallOrder[0]).toBeLessThan(killSessionPty.mock.invocationCallOrder[0])
      expect(useTabLinkStore.getState().links.rs1).toBe('restarting')
      expect(notice()?.text).not.toBe('Not restarted')
    })

    it(`Restart to Update on a tab that is ${what}: the update installs, main is asked, and Updated is said once it restarted`, async () => {
      screen = WITH_NOTICE
      renderWith(makeSession(over))
      await restartFromWarning()
      expect(install).toHaveBeenCalledWith({ sessionId: 'rs1', providerId: 'claude' })
      expect(restartProgram).toHaveBeenCalledWith('rs1')
      expect(useTabLinkStore.getState().links.rs1).toBe('restarting')
      act(() => { useTabLinkStore.getState().set('rs1', null) })
      await settle()
      expect(notice()?.text).toBe('Updated')
    })
  }

  it('a tab that runs asks main first too, though the flags are false', async () => {
    renderWith(makeSession({ ptyExited: false, neverStarted: false }))
    await restartFromWarning()
    expect(restartProgram).toHaveBeenCalledWith('rs1')
  })

  it('main refusing says Not restarted with its own words, and the tab restarts nothing', async () => {
    restartProgram.mockResolvedValueOnce({ ok: false, message: 'This tab is not running through the session helper now.' })
    renderWith(makeSession({ ptyExited: true }))
    await restartFromWarning()
    expect(killSessionPty).not.toHaveBeenCalled()
    expect(notice()?.text).toBe('Not restarted')
    expect(notice()?.title).toBe('This tab is not running through the session helper now.')
  })

  it('restartProgramOnMachine itself: the tab\'s own refusal is asked before main, and main is not asked when it refuses', async () => {
    const order: string[] = []
    const ask = vi.fn(async () => { order.push('main'); return { ok: true as const, message: 'Restarting.' } })
    const restart = vi.fn(() => { order.push('restart'); return true })
    const refuse = vi.fn(() => { order.push('refuse'); return false })
    const r = await restartProgramOnMachine(makeSession({ ptyExited: true }), { ask, restart, refuse }, { pickConversation: true })
    expect(order).toEqual(['refuse', 'main', 'restart'])
    expect(restart).toHaveBeenCalledWith(expect.objectContaining({ id: 'rs1' }), { pickConversation: true })
    expect(r.ok).toBe(true)
    order.length = 0
    ask.mockClear()
    const refused = await restartProgramOnMachine(makeSession({ neverStarted: true }), { ask, restart, refuse: () => true })
    expect(ask).not.toHaveBeenCalled()
    expect(refused).toEqual({ ok: false, message: 'The tab could not be restarted now.' })
  })

  it('a restart that fails after main said ok takes the mark back: main is asked again, with no mark', async () => {
    const ask = vi.fn(async (_id: string, _mark?: boolean) => ({ ok: true as const, message: 'Restarting.' }))
    const refused = await restartProgramOnMachine(makeSession({ ptyExited: true }), { ask, restart: () => false, refuse: () => false })
    expect(ask.mock.calls).toEqual([['rs1'], ['rs1', false]])
    expect(refused).toEqual({ ok: false, message: 'The tab could not be restarted now.' })
  })

  it('the take-back that cannot be asked changes nothing else: the refusal is still the answer', async () => {
    let calls = 0
    const ask = vi.fn(async (_id: string, mark?: boolean) => { calls++; if (mark === false) throw new Error('gone'); return { ok: true as const, message: 'Restarting.' } })
    const refused = await restartProgramOnMachine(makeSession({ ptyExited: true }), { ask, restart: () => false, refuse: () => false })
    expect(calls).toBe(2)
    expect(refused).toEqual({ ok: false, message: 'The tab could not be restarted now.' })
  })
})

// 2.1.3-beta.42 (PARI42 PR 4, D28 and D40): Restart and pick a conversation is offered on a tab on another machine, for both
// assistants, kept there or not. A Restart there ends the CLI first and launches it again (the one door: main is asked first),
// so there is a list to open and a conversation to pick; the choice used to be withheld on a tab its machine keeps, where a
// Restart attached to the session kept. A plain Restart carries no pick (it resumes the conversation by id); only the pressed
// choice does, and then the tab's restart marks the resume picker, which opens the CLI's own list.
//
// Mutants this must catch: the choice withheld for a kept tab, for Claude Code, or for a Codex tab on a machine; offered on a
// tab on this computer whose Restart already resumes by id, on a shell-only or Ask tab; a plain Restart that carries the pick;
// the pressed choice that does not reach the restart; main not asked first.
describe('Pick a conversation on a tab on another machine (D28, D40)', () => {
  const pickChoice = () => document.body.querySelector('[data-testid="restart-warning-pick"]') as HTMLButtonElement | null
  const KEPT_ON = { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true } as Session['sshConfig']
  const AWAY = { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false } as Session['sshConfig']

  for (const provider of ['claude', 'codex'] as const) {
    for (const [what, sshConfig] of [['kept on its machine', KEPT_ON], ['with the away clock', AWAY]] as const) {
      it(`a ${provider} tab ${what}: the warning offers the choice, and its Restart after it asks main first, then opens the CLI's own list`, async () => {
        renderWith(makeSession({ provider, sshConfig }), true)
        act(() => { control().click() })
        expect(pickChoice()).not.toBeNull()
        expect(pickChoice()!.textContent).toBe('Pick a conversation')
        press('restart-warning-pick')
        expect(pickChoice()!.getAttribute('aria-pressed')).toBe('true')
        shouldUseResumePicker('rs1')
        await act(async () => { (document.body.querySelector('[data-testid="restart-warning-restart"]') as HTMLButtonElement).click() })
        await settle()
        expect(restartProgram).toHaveBeenCalledWith('rs1')
        expect(restartProgram.mock.invocationCallOrder[0]).toBeLessThan(killSessionPty.mock.invocationCallOrder[0])
        expect(shouldUseResumePicker('rs1')).toBe(true)
      })

      it(`a ${provider} tab ${what}: a plain Restart carries no pick, so it resumes the conversation by id`, async () => {
        renderWith(makeSession({ provider, sshConfig }), true)
        shouldUseResumePicker('rs1')
        await restartFromWarning()
        expect(restartProgram).toHaveBeenCalledWith('rs1')
        expect(killSessionPty).toHaveBeenCalledWith('rs1', expect.objectContaining({ restart: true }))
        expect(shouldUseResumePicker('rs1')).toBe(false)
      })
    }
  }

  // The choice on a machine is the harness's own word, never its name: the descriptor's remoteConversationList says its launch there can
  // open the CLI's own list (main's package says the same: tests/wp1/provider-conformance.test.ts). A harness that does not say so (a
  // third assistant that has no such list) is offered nothing there. Mutant: the choice offered for every tab on a machine.
  it('a harness whose descriptor does not list conversations on a machine has no choice there, kept or not', () => {
    // Claude Code's plain Restart resumes by id and opens no list, so on a machine the choice is the descriptor's word alone (a Codex
    // tab is offered it anyway, as on this computer: restartPicksConversation).
    const d = getRendererProvider('claude') as { remoteConversationList?: true }
    const was = d.remoteConversationList
    expect(was, 'the Claude Code descriptor says it lists conversations on a machine').toBe(true)
    delete d.remoteConversationList
    try {
      for (const sshConfig of [KEPT_ON, AWAY]) {
        renderWith(makeSession({ provider: 'claude', sshConfig }), true)
        act(() => { control().click() })
        expect(warning()).not.toBeNull()
        expect(pickChoice()).toBeNull()
        press('restart-warning-cancel')
      }
    } finally {
      d.remoteConversationList = was
    }
  })

  // Recheck of PARI42 PR 4: on a machine the descriptor's word decides for every harness, Codex included. The name check that lets a Codex tab
  // on this computer pick (restartPicksConversation) must not let one through on a machine whatever its descriptor says.
  it('a Codex tab on a machine whose descriptor does not list conversations has no choice there either, kept or not; on this computer it keeps its own', () => {
    const d = getRendererProvider('codex') as { remoteConversationList?: true }
    const was = d.remoteConversationList
    expect(was, 'the Codex descriptor says it lists conversations on a machine').toBe(true)
    delete d.remoteConversationList
    try {
      for (const sshConfig of [KEPT_ON, AWAY]) {
        renderWith(makeSession({ provider: 'codex', sshConfig }), true)
        act(() => { control().click() })
        expect(warning()).not.toBeNull()
        expect(pickChoice()).toBeNull()
        press('restart-warning-cancel')
      }
      renderWith(makeSession({ provider: 'codex', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }), false)
      act(() => { control().click() })
      expect(pickChoice(), 'a Codex tab on this computer is offered its choice by its name check, as before').not.toBeNull()
      press('restart-warning-cancel')
    } finally {
      d.remoteConversationList = was
    }
  })

  it('no choice where a Restart already resumes by id or there is nothing to resume: a Claude tab here, a shell-only tab and an Ask tab', () => {
    const cases: Array<[string, Partial<Session>, boolean]> = [
      ['a Claude tab here', { provider: 'claude', sessionType: 'local', sshConfig: undefined, remoteVia: undefined, remoteDid: undefined }, false],
      ['a shell-only tab on a machine', { shellOnly: true }, true],
      ['an Ask tab on a machine', { kind: 'ask' } as Partial<Session>, true],
    ]
    for (const [what, over, viaHelper] of cases) {
      renderWith(makeSession(over), viaHelper)
      act(() => { control().click() })
      expect(warning(), what).not.toBeNull()
      expect(pickChoice(), what).toBeNull()
      press('restart-warning-cancel')
    }
  })
})
