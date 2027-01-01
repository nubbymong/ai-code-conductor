// @vitest-environment jsdom
/**
 * WP2: while Claude Code is off, main does not run `claude auth status`; the
 * account status answers `cli.notChecked` with the reason. That answer is
 * not a sign-in result, and nothing may read it as "signed out":
 *
 *  - the store keeps the reason, caches no `cliAuthed` and stamps no
 *    `fetchedAt`, so the next refresh asks again (a normal answer is still
 *    cached for its 30 s);
 *  - the session header's Claude Code pill says "off" (or "not checked"),
 *    never "signed out", and switching Claude Code back on re-fetches;
 *  - the sidebar session menu offers no "Sign in to Claude Code" then, and
 *    says why instead.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), retryFailedConfigSaves: vi.fn() }))

const OFF = 'Claude Code is off. Turn it on in Settings, Accounts.'
const UNKNOWN = 'This app could not read whether Claude Code is on. Check Settings, Accounts.'
const answer = vi.hoisted(() => ({ cli: {} as Record<string, unknown> }))
const status = vi.fn(async (_profileId: string) => ({ ok: true, cli: answer.cli, web: { status: 'active' } }))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  accountWeb: { status, webStatus: vi.fn(async () => ({ ok: true, web: { status: 'active' } })) },
}

const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { useAccountAuthStore, _resetAccountAuthForTest, claudeCodeNotChecked } = await import('../../../src/renderer/stores/accountAuthStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { default: SIDEBAR_SOURCE } = await import('../../../src/renderer/components/Sidebar.tsx?raw')
const { launchBlockedTag } = await import('../../../src/renderer/hooks/useLaunchConfig')

const PROFILE = 'profile-work'
let container: HTMLDivElement
let root: Root
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const pill = () => container.querySelector('[data-testid="session-pill-claudecode"]') as HTMLElement
const claude = (claudeEnabled: boolean | undefined) => act(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled } }) })
const session = { id: 's1', label: 'web', workingDirectory: 'C:/w', model: '', color: '#f00', status: 'idle', createdAt: 0, sessionType: 'local', provider: 'claude', profileId: PROFILE } as any

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  _resetAccountAuthForTest()
  status.mockClear()
  answer.cli = { authenticated: false, notChecked: OFF }
  useAccountProfilesStore.setState({ profiles: [{ id: PROFILE, name: 'Work', accountEmail: 'me@work.example', isPrimary: true } as any] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
})

describe('the account status store', () => {
  it('keeps the reason, caches no sign-in result, and asks again next time', async () => {
    await useAccountAuthStore.getState().refresh(PROFILE)
    const s = useAccountAuthStore.getState().byProfile[PROFILE]
    expect(s).toMatchObject({ cliNotChecked: OFF, web: 'active', loading: false })
    expect(s.cliAuthed).toBeUndefined()
    expect(s.fetchedAt).toBeUndefined()
    await useAccountAuthStore.getState().refresh(PROFILE)
    expect(status).toHaveBeenCalledTimes(2)
  })

  it('a real answer clears the reason and is cached for its window (the control)', async () => {
    await useAccountAuthStore.getState().refresh(PROFILE)
    answer.cli = { authenticated: true }
    await useAccountAuthStore.getState().refresh(PROFILE)
    const s = useAccountAuthStore.getState().byProfile[PROFILE]
    expect(s.cliNotChecked).toBeUndefined()
    expect(s.cliAuthed).toBe(true)
    await useAccountAuthStore.getState().refresh(PROFILE)
    expect(status).toHaveBeenCalledTimes(2)
  })
})

describe("the session header's Claude Code pill", () => {
  it('Claude Code off: says "off", never "signed out"; the claude.ai pill still reads its own answer', async () => {
    claude(false)
    act(() => { root.render(<SessionHeader session={session} />) })
    await flush()
    expect(pill().textContent).toContain('off')
    expect(pill().textContent).not.toContain('signed out')
    expect(pill().getAttribute('title')).toContain(OFF)
    const ai = container.querySelector('[data-testid="session-pill-claudeai"]') as HTMLElement
    expect(ai.textContent).not.toContain('not connected')
    // Its answer is known (active: no word), not pending.
    expect(ai.textContent).not.toContain(String.fromCharCode(0x2026))
    expect(ai.textContent).toBe('claude.ai')
  })

  it('not checked for another reason: says "not checked", never "signed out"', async () => {
    answer.cli = { authenticated: false, notChecked: UNKNOWN }
    act(() => { root.render(<SessionHeader session={session} />) })
    await flush()
    expect(pill().textContent).toContain('not checked')
    expect(pill().textContent).not.toContain('signed out')
  })

  it('switching Claude Code back on asks again, and the real answer shows', async () => {
    claude(false)
    act(() => { root.render(<SessionHeader session={session} />) })
    await flush()
    const before = status.mock.calls.length
    answer.cli = { authenticated: true }
    claude(true)
    await flush()
    expect(status.mock.calls.length).toBe(before + 1)
    expect(pill().textContent).not.toContain('off')
    expect(pill().textContent).not.toContain('signed out')
  })
})

describe('the sidebar session menu', () => {
  const renderMenu = (over: Record<string, unknown>) =>
    act(() => root.render(React.createElement(SessionContextMenu, {
      x: 0, y: 0, session, hasGroup: false, onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {}, onDismiss: () => {},
      onSignInCode: vi.fn(), codeSignedIn: false, ...over,
    } as any)))

  // 2.1.3-beta.38 lane MENU38 (the one menu part): the sign-in is refused,
  // and the line that said why is its why; the reason is its hover.
  const item = () => document.querySelector('[data-testid="session-ctx-code"]') as HTMLElement
  const why = () => document.querySelector('[data-testid="session-ctx-code-why"]')

  it('refuses the Claude Code sign-in while it is off, and says why', () => {
    const onSignInCode = vi.fn()
    renderMenu({ codeNotChecked: claudeCodeNotChecked(undefined, true), onSignInCode })
    expect(item().getAttribute('aria-disabled')).toBe('true')
    expect(why()?.textContent).toBe('Claude Code off')
    expect(item().getAttribute('title')).toBe(OFF)
    act(() => { item().click() })
    expect(onSignInCode).not.toHaveBeenCalled()
  })

  it("says it in the config row's words: one reason for both sidebar menus (a config's Start, a session's sign-in)", () => {
    renderMenu({ codeNotChecked: claudeCodeNotChecked(undefined, true) })
    expect(why()?.textContent).toBe(launchBlockedTag({ provider: 'claude' } as never, { claudeEnabled: false } as never))
  })

  it('offers it as before when Claude Code is on (the control)', () => {
    renderMenu({ codeNotChecked: claudeCodeNotChecked({}, false) ?? undefined })
    expect(item().textContent).toBe('Sign in to Claude Code')
    expect(item().getAttribute('aria-disabled')).toBeNull()
    expect(why()).toBeNull()
  })

  it("the sidebar hands the menu the account's not-checked state and the Claude-off rule", () => {
    // 2.1.3-beta.42 (PARI42 PR 5, D7): the menu's state is claudeCodeMenuState's (cliSignInOf's rule: this computer's setting is asked
    // for a session here only), handed the acting profile's status or null with none, and the Claude-off rule.
    expect(SIDEBAR_SOURCE).toContain('claudeCodeMenuState(s, actionProfileId ? authByProfile[actionProfileId] : null, claudeOffForMenu, cliMachines)')
    expect(SIDEBAR_SOURCE).toContain('codeNotChecked={claudeMenu.codeNotChecked}')
    expect(SIDEBAR_SOURCE).toContain('const claudeOffForMenu = useClaudeOff()')
  })
})
