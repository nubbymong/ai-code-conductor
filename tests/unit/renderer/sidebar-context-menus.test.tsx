// @vitest-environment jsdom
// The Quick Start / running-lock contract on BOTH context menus (design pass
// 2026-08-24): the pin verb flips with the pinned flag; Delete is refused,
// with its reason, while the config runs; the session menu's pin item
// vanishes for config-less sessions (Ask, adopted shells). Both menus are
// the one menu part's (2.1.3-beta.38 lane MENU38), with no hint sentence
// under a pin or the watchdog checks.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import '../../helpers/window-providers'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { configMenu } = await import('../../../src/renderer/components/sidebar/sidebarMenus')
const { ItemMenu } = await import('../../../src/renderer/components/ui/ItemMenu')
const { DELETE_WHILE_RUNNING_REASON } = await import('../../../src/renderer/components/sidebar/sessionsPanelState')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { WATCHDOG_UNAVAILABLE_HINT } = await import('../../../src/renderer/components/sidebar/sessionsPanelState')
const { default: SIDEBAR_SOURCE } = await import('../../../src/renderer/components/Sidebar.tsx?raw')

describe('sidebar context menus — Quick Start + running lock', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const renderConfigMenu = (over: Record<string, unknown>) =>
    act(() => root.render(React.createElement(ItemMenu, {
      label: 'Config',
      items: configMenu({
        running: false, groups: [],
        onStart: () => {}, onOpen: () => {}, onStartAnother: () => {}, onSelect: () => {}, onPin: () => {}, onEdit: () => {}, onDuplicate: () => {}, onDelete: () => {},
        onMoveToGroup: () => {}, onNameGroup: () => {}, onCreateGroup: () => {}, onStopNaming: () => {},
        ...over,
      } as any),
      at: { x: 0, y: 0, from: container },
      onClose: () => {},
    })))
  const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement

  it('config menu: running keeps Edit live (edits shape future launches) and refuses only Delete', () => {
    // Owner revision 2026-08-24: a config is a template — it may relaunch and
    // be edited while running; deleting it under live sessions stays refused.
    renderConfigMenu({ running: true })
    expect(q('ctx-edit').getAttribute('aria-disabled')).toBeNull()
    expect(q('ctx-edit').title).toMatch(/launched from now on/i)
    expect(q('ctx-delete').getAttribute('aria-disabled')).toBe('true')
    expect(q('ctx-delete-why').textContent).toBe('Running')
    expect(q('ctx-delete').title).toBe(DELETE_WHILE_RUNNING_REASON)
  })

  it('config menu: not running keeps Edit/Delete live and shows no hint', () => {
    renderConfigMenu({ running: false })
    expect(q('ctx-edit').getAttribute('aria-disabled')).toBeNull()
    expect(q('ctx-delete').getAttribute('aria-disabled')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Quick Start can spawn another/)
  })

  it('config menu: pin verb flips with the pinned flag; no hint sentence under it, running or not', () => {
    renderConfigMenu({ running: true, pinned: false })
    expect(q('ctx-pin').textContent).toMatch(/pin to quick start/i)
    expect(document.body.textContent).not.toMatch(/Quick Start can spawn another/)

    renderConfigMenu({ running: true, pinned: true })
    expect(q('ctx-pin').textContent).toMatch(/unpin from quick start/i)
    expect(document.body.textContent).not.toMatch(/Quick Start can spawn another/)
  })

  const session: any = { id: 's1', label: 'App Dev', sessionType: 'local', provider: 'claude' }
  // A fresh menu each time (a key), as the sidebar mounts one per right-click.
  let opened = 0
  const renderSessionMenu = (over: Record<string, unknown>) =>
    act(() => root.render(React.createElement(SessionContextMenu, {
      key: ++opened, x: 0, y: 0, session, hasGroup: false,
      onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {}, onDismiss: () => {},
      ...over,
    } as any)))
  const menu = () => document.querySelector('[data-testid="session-ctx-menu"]') as HTMLElement

  it('session menu: Switch account needs an account to list, not only the rule', () => {
    renderSessionMenu({ canSwitchAccount: true, switchItems: [] })
    expect(q('session-ctx-close')).not.toBeNull()
    expect(q('session-ctx-switch')).toBeNull()
    renderSessionMenu({ canSwitchAccount: true, switchItems: [{ value: 'p2', label: 'Home' }] })
    expect(q('session-ctx-switch')).not.toBeNull()
  })

  it('session menu: pin item pins the config, with no hint under it', () => {
    const onPinConfig = vi.fn()
    renderSessionMenu({ onPinConfig, configPinned: false })
    const pin = q('session-ctx-pin')
    expect(pin).toBeTruthy()
    expect(pin.textContent).toMatch(/pin to quick start/i)
    expect(menu().textContent).not.toMatch(/Quick Start can spawn another/)
    act(() => { pin.click() })
    expect(onPinConfig).toHaveBeenCalledTimes(1)
  })

  it('session menu: already-pinned config offers Unpin', () => {
    renderSessionMenu({ onPinConfig: () => {}, configPinned: true })
    expect(q('session-ctx-pin').textContent).toMatch(/unpin from quick start/i)
  })

  it('session menu: hidden entirely for a config-less session', () => {
    renderSessionMenu({ onPinConfig: undefined })
    expect(q('session-ctx-pin')).toBeNull()
  })

  // #605: the watchdog block is offered only where a watcher is actually armed,
  // and each check is an independent live switch.
  const allOn = { rateLimit: true, overload: true, safeguard: true }

  it('session menu: no watchdog block when no watcher is armed for the session', () => {
    renderSessionMenu({ watchdogChecks: undefined, onToggleWatchdogCheck: () => {} })
    expect(q('session-ctx-watchdog')).toBeNull()
  })

  it('session menu: the three checks are switches with their live state, under their label, with no hint sentence', () => {
    renderSessionMenu({ watchdogChecks: { ...allOn, overload: false }, onToggleWatchdogCheck: () => {} })
    expect(q('session-ctx-watchdog').textContent).toBe('Watchdog auto-retry')
    const at = (k: string) => q(`session-ctx-watchdog-${k}`)
    for (const k of ['rateLimit', 'overload', 'safeguard']) expect(at(k).getAttribute('role')).toBe('menuitemcheckbox')
    expect(at('rateLimit').getAttribute('aria-checked')).toBe('true')
    expect(at('overload').getAttribute('aria-checked')).toBe('false')
    expect(at('safeguard').getAttribute('aria-checked')).toBe('true')
    expect(menu().textContent).not.toMatch(/Relaunching restores/)
  })

  it('session menu: clicking a check reports that one key, leaving the others alone, and the menu stays open', () => {
    const onToggleWatchdogCheck = vi.fn(); const onDismiss = vi.fn()
    renderSessionMenu({ watchdogChecks: allOn, onToggleWatchdogCheck, onDismiss })
    act(() => { q('session-ctx-watchdog-safeguard').click() })
    expect(onToggleWatchdogCheck).toHaveBeenCalledTimes(1)
    expect(onToggleWatchdogCheck).toHaveBeenCalledWith('safeguard')
    // Users flip more than one: the menu stays.
    expect(onDismiss).not.toHaveBeenCalled()
    act(() => { q('session-ctx-watchdog-overload').click() })
    expect(onToggleWatchdogCheck).toHaveBeenCalledTimes(2)
  })

  // P3.10 (row 43): a Codex session's Watchdog has no safeguard check (Codex
  // has no such message): shown off, not switchable, and says why.
  it("session menu: a check the session's CLI has no patterns for is shown off, refused, with its why and the reason as its hover", () => {
    const onToggleWatchdogCheck = vi.fn()
    renderSessionMenu({ watchdogChecks: { ...allOn, safeguard: false }, onToggleWatchdogCheck, watchdogUnavailable: ['safeguard'] })
    const btn = q('session-ctx-watchdog-safeguard')
    expect(btn.getAttribute('aria-disabled')).toBe('true')
    expect(btn.getAttribute('aria-checked')).toBe('false')
    expect(btn.getAttribute('title')).toBe(WATCHDOG_UNAVAILABLE_HINT)
    expect(btn.textContent).toBe('Safeguard')
    expect(q('session-ctx-watchdog-safeguard-why').textContent).toBe('Not available')
    act(() => { btn.click() })
    expect(onToggleWatchdogCheck).not.toHaveBeenCalled()
    const rate = q('session-ctx-watchdog-rateLimit')
    expect(rate.getAttribute('aria-disabled')).toBeNull()
    act(() => { rate.click() })
    expect(onToggleWatchdogCheck).toHaveBeenCalledWith('rateLimit')
  })

  // [host] WP2 PR 4 P4.6 (row 58): Claude's account items (Open artifacts,
  // Sign in to claude.ai, Sign in to Claude Code) act on a Claude account's
  // claude.ai session and CLI. On a Codex tab they acted on ANOTHER account,
  // the primary Claude profile (the #216 fallback; P3.6 V5), so a Codex row
  // never gets them, whatever its caller passes. Whether a Codex item takes
  // Open artifacts' place is the signed artifacts record's to decide.
  const claudeItems = {
    onOpenArtifacts: vi.fn(), onAuthenticateWeb: vi.fn(), onSignInCode: vi.fn(), hasWebSession: true, codeSignedIn: false,
  }
  const accountItemTexts = () => Array.from(menu().querySelectorAll('[role^="menuitem"], .svc-mi-why'))
    .map((b) => b.textContent ?? '')
    .filter((t) => /artifacts|claude\.ai|Claude Code/i.test(t))
  const rules = () => menu().querySelectorAll('[role="separator"]')

  it("session menu: a Codex row never gets Claude's account items, even when every callback is passed", () => {
    renderSessionMenu({ session: { ...session, provider: 'codex' }, ...claudeItems })
    expect(accountItemTexts()).toEqual([])
    renderSessionMenu({ session: { ...session, provider: 'codex' }, ...claudeItems, hasWebSession: false, codeSignedIn: true })
    expect(accountItemTexts()).toEqual([])
    renderSessionMenu({ session: { ...session, provider: 'codex' }, ...claudeItems, codeNotChecked: { label: 'Claude Code is off', reason: 'off' } })
    expect(accountItemTexts()).toEqual([])
    // Nor a line left behind for an empty block: only the one above Close session.
    expect(rules()).toHaveLength(1)
  })

  it("session menu: a Claude row keeps Claude's account items (the control)", () => {
    renderSessionMenu({ ...claudeItems })
    expect(accountItemTexts()).toEqual(['Open artifacts', 'Sign in to claude.ai again\u2026', 'Sign in to Claude Code'])
    expect(rules()).toHaveLength(2)
    // A session with no provider recorded is Claude.
    renderSessionMenu({ session: { ...session, provider: undefined }, ...claudeItems })
    expect(accountItemTexts()).toHaveLength(3)
  })

  it('session menu: each account item runs its own handler once, behind a closing menu; a refused one runs nothing', () => {
    const items = { onOpenArtifacts: vi.fn(), onAuthenticateWeb: vi.fn(), onSignInCode: vi.fn() }
    for (const [id, fn] of [['session-ctx-artifacts', items.onOpenArtifacts], ['session-ctx-web', items.onAuthenticateWeb], ['session-ctx-code', items.onSignInCode]] as const) {
      const onDismiss = vi.fn()
      renderSessionMenu({ ...items, hasWebSession: true, codeSignedIn: false, onDismiss })
      act(() => { q(id).click() })
      expect(fn).toHaveBeenCalledTimes(1)
      expect(onDismiss).toHaveBeenCalledTimes(1)
    }
    renderSessionMenu({ ...items, hasWebSession: false, codeSignedIn: true })
    expect(q('session-ctx-artifacts-why').textContent).toBe('Not signed in')
    expect(q('session-ctx-artifacts').getAttribute('aria-disabled')).toBe('true')
    expect(q('session-ctx-artifacts').title).toBe('Sign in to claude.ai first')
    expect(q('session-ctx-web').textContent).toBe('Sign in to claude.ai\u2026')
    act(() => { q('session-ctx-artifacts').click(); q('session-ctx-code').click() })
    expect(items.onOpenArtifacts).toHaveBeenCalledTimes(1)
    expect(items.onSignInCode).toHaveBeenCalledTimes(1)
    expect(q('session-ctx-code-why').textContent).toBe('Signed in')
  })

  it('the sidebar resolves the acting account with the provider check, and a Codex row prefetches no Claude status', () => {
    // The acting profile comes from the one helper (claudeWebActionProfileId,
    // tests/unit/renderer/claude-web-targets.test.ts), not the old local
    // fallback to the primary profile.
    expect(SIDEBAR_SOURCE).toContain('const actionProfileId = claudeWebActionProfileId(s, primaryProfileId, accountProfiles)')
    expect(SIDEBAR_SOURCE).not.toMatch(/\(s\.profileId \?\? primaryProfileId\)\s*:\s*sshProfileId/)
    // The right-click prefetch reads the same helper, so it refreshes only the
    // account the menu acts on: none for a Codex row (the full read runs
    // `claude auth status`), nor for a row whose menu has no account items.
    // Both refresh helpers do nothing for an undefined id.
    expect(SIDEBAR_SOURCE).toContain('const prefetchId = claudeWebActionProfileId(session, primaryProfileId, accountProfiles); refreshWebOnly(prefetchId); void refreshWebSessions(prefetchId)')
    expect(SIDEBAR_SOURCE).not.toContain('?? (session.profileId ?? primaryProfileId)')
  })

  // [host] WP2 PR 4, P4.6 second half (row 58): a Codex row's own web-session
  // item: the account is the one the session runs under (the sidebar resolves
  // it with codexWebActionAccountId), and the item names no sign-in method.
  const codexItem = () => document.querySelector('[data-testid="session-ctx-codex-web"]') as HTMLButtonElement | null

  it('session menu: a Codex row gets its own chatgpt.com sign-in item; clicking it runs and dismisses', () => {
    const onCodexWebSignIn = vi.fn(); const onDismiss = vi.fn()
    renderSessionMenu({ session: { ...session, provider: 'codex' }, onCodexWebSignIn, onDismiss })
    expect(codexItem()!.textContent).toBe('Sign in to chatgpt.com\u2026')
    act(() => { codexItem()!.click() })
    expect(onCodexWebSignIn).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    renderSessionMenu({ session: { ...session, provider: 'codex' }, onCodexWebSignIn, codexWebSignedIn: true })
    expect(codexItem()!.textContent).toBe('Sign in to chatgpt.com again\u2026')
    // Signing in again on a live session keeps that session: the tooltip says
    // how to use a different one instead of promising a replacement.
    expect(codexItem()!.title).toMatch(/sign out of chatgpt\.com first/)
    expect(codexItem()!.title).not.toMatch(/replace/i)
    // Never Claude's items beside it.
    expect(accountItemTexts()).toEqual([])
    // While the account's records were written by a newer version of the app,
    // the sign-in is refused: its why in a word or three, the reason its hover.
    renderSessionMenu({ session: { ...session, provider: 'codex' }, onCodexWebSignIn, codexWebUnavailable: "This account's chatgpt.com records were written by a newer version of the app." })
    expect(codexItem()!.getAttribute('aria-disabled')).toBe('true')
    expect(q('session-ctx-codex-web-why').textContent).toBe('Needs newer app')
    expect(codexItem()!.title).toBe("chatgpt.com: This account's chatgpt.com records were written by a newer version of the app.")
    act(() => { codexItem()!.click() })
    expect(onCodexWebSignIn).toHaveBeenCalledTimes(1)
  })

  it('session menu: a Claude row never gets the Codex item, even when the callback is passed', () => {
    renderSessionMenu({ ...claudeItems, onCodexWebSignIn: vi.fn() })
    expect(codexItem()).toBeNull()
    renderSessionMenu({ session: { ...session, provider: undefined }, onCodexWebSignIn: vi.fn() })
    expect(codexItem()).toBeNull()
  })

  it("the sidebar wires the Codex item from the session's own registry account", () => {
    expect(SIDEBAR_SOURCE).toContain('const codexWebId = codexWebActionAccountId(s, accountsSnapshot)')
    expect(SIDEBAR_SOURCE).toContain('onCodexWebSignIn={codexWebId ? () => { void authenticateCodexWebForSession(codexWebId, s.id) } : undefined}')
  })
})
