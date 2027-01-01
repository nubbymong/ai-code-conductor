// @vitest-environment jsdom
/**
 * WP2 commit 6 (canvas F7): a Codex session's Restart menu in the session
 * header. 2.1.3-beta.34 (the approved "Restart session" mockup v2, D1): the
 * status line's Restart is the one Restart, and the header's caret kept only
 * "Pick a conversation". CXF38 part 2 (2.1.3-beta.38; the owner, 14 Dec
 * 2026: "Bit confused by this dropdown here - pick a conversation this is a
 * divergence from what claude has"): the caret is gone. Pick a conversation
 * is a choice inside the Restart warning (remote-restart-control.test.tsx),
 * and the Codex CLI part has Claude's refresh in its place, which checks
 * both sign-ins again. A restart with `pick` (lib/restartRun.ts runRestart)
 * still marks the session for the resume picker; a plain one does not.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
// The Ask header names the app version (a build-time define).
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

const killSessionPty = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...a: unknown[]) => killSessionPty(...a),
  clearSpawned: vi.fn(),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))
const markSessionForResumePicker = vi.fn()
vi.mock('../../../src/renderer/utils/resumePicker', () => ({
  markSessionForResumePicker: (...a: unknown[]) => markSessionForResumePicker(...a),
  shouldUseResumePicker: vi.fn(() => false),
}))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { useRestartFlowStore } = await import('../../../src/renderer/stores/restartFlowStore')
const { runRestart } = await import('../../../src/renderer/lib/restartRun')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import { APP_NAME } from '../../../src/shared/app-name'
import '../../helpers/window-providers'

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'api-server', workingDirectory: 'C:/proj', model: '', color: '#ff0000', status: 'idle',
    createdAt: 1, sessionType: 'local', provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  killSessionPty.mockReset()
  markSessionForResumePicker.mockReset()
  ;(globalThis as any).window.electronAPI = {
    accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
    pty: { kill: vi.fn() },
  }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function renderWith(s: Session) {
  useSessionStore.setState({ sessions: [s], activeSessionId: s.id, isRestoring: false })
  act(() => { root.render(<SessionHeader session={s} />) })
}
const caret = () => container.querySelector('[data-testid="codex-restart"]')

describe('Codex Restart menu', () => {
  beforeEach(() => { useRestartFlowStore.setState({ warning: {}, told: {}, updating: {} }) })
  const pickRun = (kind: 'local' | 'ssh', pick: boolean) => runRestart({ sessionId: 's1', kind, update: null, machine: null, endsFirst: false, pick })

  it('no tab has the conversation caret: not a Codex tab here or over SSH, kept or not, nor Claude, Ask Conductor or shell-only', () => {
    const SSH_HOST = { host: 'linux-box.lan', port: 22, username: 'ops', remotePath: '~' }
    for (const over of [{}, { sessionType: 'ssh', sshConfig: { ...SSH_HOST, detachable: false } }, { sessionType: 'ssh', sshConfig: { ...SSH_HOST, detachable: true } }, { provider: 'claude', codexOptions: undefined }, { kind: 'ask' }, { shellOnly: true }] as Partial<Session>[]) {
      renderWith(makeSession(over))
      expect(caret(), JSON.stringify(over)).toBeNull()
      expect(document.body.querySelector('[role="menu"][aria-label="Restart this session"]')).toBeNull()
    }
    expect(useRestartFlowStore.getState().warning.s1).toBeUndefined()
    expect(killSessionPty).not.toHaveBeenCalled()
  })

  it('the warning\'s Restart after "Pick a conversation" marks the resume picker, then restarts', async () => {
    renderWith(makeSession())
    await act(async () => { await pickRun('local', true) })
    expect(markSessionForResumePicker).toHaveBeenCalledWith('s1')
    expect(killSessionPty).toHaveBeenCalledWith('s1', { restart: true })
    // Restarted: re-added with a fresh createdAt, so its terminal remounts.
    expect(useSessionStore.getState().getSession('s1')!.createdAt).toBeGreaterThan(1)
  })

  it('a plain restart (the status line\'s) restarts without the picker (a new conversation)', async () => {
    renderWith(makeSession())
    await act(async () => { await pickRun('local', false) })
    expect(killSessionPty).toHaveBeenCalledWith('s1', { restart: true })
    expect(markSessionForResumePicker).not.toHaveBeenCalled()
  })

  // 2.1.3-beta.25 phase 2, review round 2 (finding 1): on another machine the
  // pick is honoured (main opens Codex's own list there), so it is marked as
  // here; a session its machine keeps has no pick (its warning offers none),
  // as there is nothing to pick there.
  const SSH = { host: 'linux-box.lan', port: 22, username: 'ops', remotePath: '~' }
  it('a Codex session over SSH: a restart after "Pick a conversation" marks the resume picker, a plain one does not', async () => {
    renderWith(makeSession({ sessionType: 'ssh', sshConfig: { ...SSH, detachable: false } } as Partial<Session>))
    await act(async () => { await pickRun('ssh', true) })
    expect(markSessionForResumePicker).toHaveBeenCalledWith('s1')
    expect(killSessionPty).toHaveBeenCalledWith('s1', { restart: true })
    markSessionForResumePicker.mockReset()
    await act(async () => { await pickRun('ssh', false) })
    expect(markSessionForResumePicker).not.toHaveBeenCalled()
  })

  it('a Claude Code session over SSH is still never marked by its Restart; one on this computer still is', () => {
    const claudeSsh = makeSession({ provider: 'claude', codexOptions: undefined, sessionType: 'ssh', sshConfig: { ...SSH, detachable: false } } as Partial<Session>)
    useSessionStore.setState({ sessions: [claudeSsh], activeSessionId: claudeSsh.id, isRestoring: false })
    act(() => { restartSessionNow(claudeSsh) })
    expect(markSessionForResumePicker).not.toHaveBeenCalled()
    const claudeHere = makeSession({ provider: 'claude', codexOptions: undefined })
    useSessionStore.setState({ sessions: [claudeHere], activeSessionId: claudeHere.id, isRestoring: false })
    act(() => { restartSessionNow(claudeHere) })
    expect(markSessionForResumePicker).toHaveBeenCalledWith('s1')
  })

})

describe("the Codex mark before a Codex session's name (canvas F7)", () => {
  it("draws the app's own Codex mark, before the name", () => {
    renderWith(makeSession())
    const mark = container.querySelector('[data-testid="provider-mark-codex"]')!
    expect(mark).not.toBeNull()
    expect(mark.getAttribute('title')).toBe('Codex')
    const name = Array.from(container.querySelectorAll('*')).find((el) => el.children.length === 0 && el.textContent === 'api-server')!
    // The mark comes first in document order.
    expect(mark.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('no mark for a Claude or a shell-only session', () => {
    renderWith(makeSession({ provider: 'claude', codexOptions: undefined }))
    expect(container.querySelector('[data-testid="provider-mark-codex"]')).toBeNull()
    renderWith(makeSession({ shellOnly: true }))
    expect(container.querySelector('[data-testid="provider-mark-codex"]')).toBeNull()
  })
})

// 2.1.3-beta.33 (lane V3; the approved mockup v8's Codex tab): a Codex tab's
// header is [AICC | account | Watchdog], then [Codex | chatgpt.com | Codex
// CLI]; no Claude group. A part that needs the user is its dot and one
// action. CXF38 part 2 (2.1.3-beta.38): Codex CLI carries Claude's refresh
// where the caret was.
describe('the Codex group (lane V3, mockup v8)', () => {
  const ACCT = 'acct-00112233445566778899'
  const names = () => Array.from(container.querySelectorAll('[data-testid="session-header-groups"] > .cap')).map((g) => g.getAttribute('aria-label'))
  const part = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  let providers: typeof import('../../../src/renderer/stores/providerAccountsStore')
  let web: typeof import('../../../src/renderer/stores/codexWebStore')
  let harness: typeof import('./accounts-snapshot-harness')
  beforeEach(async () => {
    providers = await import('../../../src/renderer/stores/providerAccountsStore')
    web = await import('../../../src/renderer/stores/codexWebStore')
    harness = await import('./accounts-snapshot-harness')
  })
  afterEach(() => {
    providers.useProviderAccountsStore.setState({ snapshot: null })
    web.useCodexWebStore.setState({ byAccount: {} })
  })
  const withAccount = (state: 'signed-in' | 'signed-out' | 'expired' | 'unknown') => {
    const a = harness.account({ id: ACCT, providerId: 'codex', identityId: 'idn-00112233445566778899', providerLabel: 'alex@work.example', isProviderDefault: true, lastKnownAuthState: state })
    act(() => { providers.useProviderAccountsStore.setState({ snapshot: harness.snapshot({ accounts: [a, harness.claudeMain] }) }) })
  }

  it('with no account known: Codex CLI grey, no refresh (nothing to check), no chatgpt.com; never a Claude group', () => {
    renderWith(makeSession())
    // 2.1.3-beta.37 (UXS1): a local tab's connection group, Local, after the harness group.
    expect(names()).toEqual(['Codex', 'Local', 'GitHub'])
    const cli = part('session-pill-codexcli')!
    expect(cli.getAttribute('data-s')).toBe('wait')
    expect(cli.querySelector('[data-testid="codex-restart"]')).toBeNull()
    // A button that could never act is not drawn (a Claude tab with no profile
    // has no group at all).
    expect(cli.querySelector('[data-testid="session-pill-refresh"]')).toBeNull()
    expect(part('session-pill-chatgpt')).toBeNull()
    expect(part('session-pill-claudeai')).toBeNull()
  })

  // CXF38 part 2 (2.1.3-beta.38), parity with a Claude tab: the same refresh
  // (its glyph, its class, its words) re-checks both sign-ins, the CLI's
  // (codex login status, the Accounts page's Check sign-in) and chatgpt.com's,
  // and is held while they run.
  it('Codex CLI has Claude\'s refresh: it checks both sign-ins again, held while they run', async () => {
    withAccount('signed-in')
    let finish: () => void = () => {}
    const refreshStatus = vi.fn(() => new Promise((resolve) => { finish = () => resolve({ ok: true, state: 'signed-in' }) }))
    const status = vi.fn(async () => ({ ok: true, web: { status: 'active' } }))
    ;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, providerAccounts: { refreshStatus }, codexWeb: { status } }
    act(() => { web.useCodexWebStore.setState({ byAccount: { [ACCT]: { status: 'active' } as never } }) })
    renderWith(makeSession())
    const refresh = part('session-pill-codexcli')!.querySelector('[data-testid="session-pill-refresh"]') as HTMLButtonElement
    expect(refresh.getAttribute('aria-label')).toBe('Refresh auth status')
    expect(refresh.getAttribute('title')).toBe('Refresh auth status')
    expect(refresh.disabled).toBe(false)
    status.mockClear()
    await act(async () => { refresh.click() })
    expect(refreshStatus).toHaveBeenCalledWith(ACCT)
    expect(status).toHaveBeenCalledWith(ACCT)
    expect((part('session-pill-codexcli')!.querySelector('[data-testid="session-pill-refresh"]') as HTMLButtonElement).disabled).toBe(true)
    await act(async () => { refresh.click() })
    expect(refreshStatus).toHaveBeenCalledTimes(1)
    await act(async () => { finish(); await Promise.resolve() })
    expect((part('session-pill-codexcli')!.querySelector('[data-testid="session-pill-refresh"]') as HTMLButtonElement).disabled).toBe(false)
    // The same glyph as a Claude tab's refresh (SessionHeader's REFRESH_GLYPH).
    expect(refresh.querySelector('svg path')!.getAttribute('d')).toBe('M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6')
  })

  it('its account and Watchdog lead in the app\'s group; chatgpt.com not signed in: its dot and Sign in; Codex CLI signed in: green', () => {
    withAccount('signed-in')
    act(() => { web.useCodexWebStore.setState({ byAccount: { [ACCT]: { status: 'none' } as never } }) })
    const signIn = vi.fn(async () => {})
    act(() => { web.useCodexWebStore.setState({ signIn, refresh: vi.fn(async () => {}) } as never) })
    renderWith(makeSession({ watchdog: { status: 'monitoring', waitUntil: null, gaveUp: false, unavailable: ['safeguard'] } as Session['watchdog'] }))
    // 2.1.3-beta.37 (UXS1): [AICC], the harness group, the connection group, then [GitHub].
    expect(names()).toEqual([APP_NAME, 'Codex', 'Local', 'GitHub'])
    expect(part('session-pill-account')).not.toBeNull()
    expect(part('session-pill-watchdog')).not.toBeNull()
    const chat = part('session-pill-chatgpt')!
    expect(chat.getAttribute('data-s')).toBe('warn')
    expect(chat.querySelector('.cap-word[data-on]')).toBeNull()
    const acts = Array.from(chat.querySelectorAll('.cap-act')) as HTMLButtonElement[]
    expect(acts.map((b) => b.textContent)).toEqual(['Sign in'])
    act(() => { acts[0].click() })
    expect(signIn).toHaveBeenCalledWith(ACCT)
    expect(part('session-pill-codexcli')!.getAttribute('data-s')).toBe('ok')
  })

  it('Codex CLI signed out: its ring and a quiet word; expired: tinted, one word', () => {
    withAccount('signed-out')
    renderWith(makeSession())
    let cli = part('session-pill-codexcli')!
    expect(cli.getAttribute('data-s')).toBe('off')
    expect(cli.hasAttribute('data-tone')).toBe(false)
    expect(cli.querySelector('.cap-word[data-on]')?.textContent).toBe('signed out')
    withAccount('expired')
    renderWith(makeSession())
    cli = part('session-pill-codexcli')!
    expect(cli.getAttribute('data-tone')).toBe('warn')
    expect(cli.querySelector('.cap-word[data-on]')?.textContent).toBe('expired')
  })

  // The review round (NIT 8): a sign-in that fails changed nothing and said
  // nothing. The store keeps main's reason per account; the part says it on
  // hover, with no sentence on the part.
  it('a chatgpt.com sign-in that failed says why on its hover, and only for its own account', () => {
    withAccount('signed-in')
    act(() => { web.useCodexWebStore.setState({ byAccount: { [ACCT]: { status: 'none' } as never }, errors: { [ACCT]: 'the browser window was closed' }, refresh: vi.fn(async () => {}) } as never) })
    renderWith(makeSession())
    const chat = part('session-pill-chatgpt')!
    expect(chat.getAttribute('title')).toBe("chatgpt.com web session for this session's account — could not sign in: the browser window was closed")
    expect(chat.textContent).toBe('chatgpt.comSign in')
    act(() => { web.useCodexWebStore.setState({ errors: { other: 'not this one' } } as never) })
    expect(part('session-pill-chatgpt')!.getAttribute('title')).toBe("chatgpt.com web session for this session's account")
  })
})
