// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings: { theme: 'dark' as const, accountAliases: {} as Record<string, string>, accountColourOverrides: {} as Record<string, import('../../../src/shared/identity-colors').IdentityColorKey> } }
  const useSettingsStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})

vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  // Default: no profiles. Tests that need profile-name resolution seed the
  // mock directly via the STATE reference.
  const PROFILES_STATE = { profiles: [] as Array<{ id: string; name: string; accountEmail: string }> }
  const useAccountProfilesStore: any = (sel: (s: typeof PROFILES_STATE) => unknown) => sel(PROFILES_STATE)
  useAccountProfilesStore.getState = () => PROFILES_STATE
  // Expose STATE so individual tests can seed profiles.
  useAccountProfilesStore.__state = PROFILES_STATE
  return { useAccountProfilesStore }
})

const { useAccountProfilesStore: profilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')

const base = {
  id: 's1', label: 'web-frontend', model: 'sonnet', identityColorKey: 'mauve' as const,
  color: '', status: 'working' as const, createdAt: 0, provider: 'claude' as const,
  sessionType: 'local' as const, contextPercent: 40,
}
const props = {
  isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
  renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
  onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
}

function render(root: Root, sessionOverrides: any, propOverrides: any = {}) {
  act(() => root.render(React.createElement(SessionRow, { ...(props as any), ...propOverrides, session: { ...base, ...sessionOverrides } })))
}

describe('SessionRow card', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  it('#454: renders the instance ordinal when given one, and omits it otherwise', () => {
    render(root, { label: 'App Dev' }, { ordinal: 2 })
    const o = container.querySelector('[data-testid="session-row-ordinal"]')
    expect(o?.textContent).toBe('#2')
    act(() => root.unmount()); root = createRoot(container)
    render(root, { label: 'App Dev' }) // no ordinal prop
    expect(container.querySelector('[data-testid="session-row-ordinal"]')).toBeNull()
  })

  // 2.1.3-beta.18 release smoke (crop-sidebar-attention-card.png): with
  // ATTENTION, SSH, the working mark, the type mark and XHIGH on one card the
  // badges took the whole row and "S18 Ubuntu A" read "S..". The approved
  // card (mockup v7) keeps the top row to the name and ONE
  // small pill (where it runs, its state); the type, the model and the effort
  // live in the harness pill on the bottom row. jsdom cannot lay out a row,
  // so this holds the structure that keeps the name its room.
  it('the top row holds the name and one pill; the type, the model and the effort sit in the harness pill below', () => {
    render(root, { label: 'S18 Ubuntu A', sessionType: 'ssh', effortLevel: 'xhigh', effortLive: true }, { needsAttention: true })
    const top = container.querySelector('.cd-top') as HTMLElement
    expect([...top.children].map((c) => c.className.split(' ')[0])).toEqual(['cd-nm', 'st-pill'])
    expect(top.querySelector('[data-testid="type-badge-claude"]')).toBeNull()
    expect(top.querySelector('[data-testid="effort-pill"]')).toBeNull()
    const pill = container.querySelector('[data-testid="harness-pill"]') as HTMLElement
    expect(pill.closest('.cd-model')).not.toBeNull()
    expect(pill.querySelector('[data-testid="type-badge-claude"]')).not.toBeNull()
    expect(pill.querySelector('[data-testid="effort-pill"]')?.textContent).toBe('xhigh')
  })

  it('does NOT render a Claude provider badge for the default (claude) provider', () => {
    render(root, { provider: 'claude' })
    expect(container.querySelector('[title="Claude is working"]')).toBeNull()
    expect(container.querySelector('[title="Waiting for input"]')).toBeNull()
  })

  it('renders a Codex glyph for codex provider', () => {
    // The type badge is a TYPE mark now, not an attention indicator: its title
    // is the plain type name and it no longer changes colour with state (the
    // status pill owns attention). Canvas review 2026-08-19.
    render(root, { provider: 'codex' })
    expect(container.querySelector('[data-testid="type-badge-codex"]')).toBeTruthy()
  })

  it('applies the quiet dashed focus ring class when focused', () => {
    render(root, {}, { isFocused: true })
    expect(container.querySelector('.card-focus')).toBeTruthy()
  })

  // The approved card (mockup v7): a card is on or off, and
  // the stylesheet draws both from two marks on it: aria-current (selected)
  // and --sc, the session's own colour as channels (styles.css .session-card).
  it('the selected card is marked aria-current and carries its own colour as channels', () => {
    render(root, {}, { isActive: true })
    const card = container.querySelector('.session-card') as HTMLElement
    expect(card.getAttribute('aria-current')).toBe('true')
    expect(card.style.getPropertyValue('--sc')).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/)
  })

  it('a card that is off is not current, keeps the same colour for its dimmer line, and sets no inline surface', () => {
    render(root, {}, { isActive: true })
    const on = (container.querySelector('.session-card') as HTMLElement).style.getPropertyValue('--sc')
    render(root, {}, { isActive: false, isSelected: false })
    const card = container.querySelector('.session-card') as HTMLElement
    expect(card.hasAttribute('aria-current')).toBe(false)
    expect(card.style.getPropertyValue('--sc')).toBe(on)
    expect(card.style.backgroundColor).toBe('')
    expect(card.style.boxShadow).toBe('')
  })

  it('a card picked with Ctrl or Shift is marked picked, and the selected one never is', () => {
    render(root, {}, { isSelected: true })
    expect((container.querySelector('.session-card') as HTMLElement).getAttribute('data-picked')).toBe('true')
    render(root, {}, { isSelected: true, isActive: true })
    expect((container.querySelector('.session-card') as HTMLElement).hasAttribute('data-picked')).toBe(false)
  })

  it('context meter turns danger above 85%', () => {
    render(root, { contextPercent: 90 })
    expect(container.querySelector('.meter-danger')).toBeTruthy()
    render(root, { contextPercent: 50 })
    expect(container.querySelector('.meter-neutral')).toBeTruthy()
  })

  it('rename input is NOT nested inside a <button> (a11y #398)', () => {
    render(root, {}, { isRenaming: true, renameValue: 'x' })
    const input = container.querySelector('input') as HTMLElement
    expect(input).toBeTruthy()
    expect(input.closest('button')).toBeNull()
  })

  it('renders a persistent account stamp (dot + name) when accountEmail is set', () => {
    render(root, { accountEmail: 'developer@example.com', accountColour: 'mauve' })
    expect(container.querySelector('[data-testid="account-dot"]')).toBeTruthy()
    const name = container.querySelector('[data-testid="account-name"]') as HTMLElement
    expect(name).toBeTruthy()
    // No profile/alias resolved here, so the visible name falls back to the email.
    expect(name.textContent).toBe('developer@example.com')
    expect(name.getAttribute('title')).toBe('developer@example.com')
    // The account is the bottom row's left end, beside the harness pill.
    const line3 = container.querySelector('[data-testid="card-line3"]') as HTMLElement
    expect(line3.className).toBe('cd-acct')
    expect(line3.contains(name)).toBe(true)
    expect(line3.nextElementSibling?.className).toBe('cd-model')
  })

  it('resolves account name by live email, not by launch profileId', () => {
    // Seed a profile whose email matches the session's live accountEmail.
    const state = (profilesStore as any).__state
    state.profiles = [{ id: 'profile-abc', name: 'iCloud', accountEmail: 'me@icloud.com' }]
    // Session was launched under a different profile but /login changed it.
    render(root, { accountEmail: 'me@icloud.com', profileId: 'profile-xyz', accountColour: 'mauve' })
    const name = container.querySelector('[data-testid="account-name"]') as HTMLElement
    expect(name).toBeTruthy()
    // Name follows the LIVE email -> profile match, not the stale launch profileId.
    expect(name.textContent).toBe('iCloud')
    // Restore
    state.profiles = []
  })

  it('falls back to email when accountEmail does not match any profile', () => {
    render(root, { accountEmail: 'unknown@example.com', accountColour: 'mauve' })
    const name = container.querySelector('[data-testid="account-name"]') as HTMLElement
    expect(name).toBeTruthy()
    expect(name.textContent).toBe('unknown@example.com')
  })

  it('renders no account stamp when accountEmail is absent', () => {
    render(root, { accountEmail: undefined })
    expect(container.querySelector('[data-testid="account-dot"]')).toBeNull()
    expect(container.querySelector('[data-testid="account-name"]')).toBeNull()
    // No line-3 row for accountless sessions (no layout shift).
    expect(container.querySelector('[data-testid="card-line3"]')).toBeNull()
  })

  it('the model is the harness pill\'s, beside its logo; the harness is never a word on the card', () => {
    render(root, { model: 'sonnet', provider: 'claude' })
    // Named as the status strip names it, not the alias as typed (2.1.3-beta.33
    // lane SB, review finding 23: sidebar-v8-rows.test.tsx).
    expect(container.querySelector('[data-testid="harness-model"]')?.textContent).toMatch(/^Sonnet\b/)
    const pill = container.querySelector('[data-testid="harness-pill"]') as HTMLElement
    expect(pill.getAttribute('data-harness')).toBe('claude')
    expect(container.querySelector('.session-card')!.textContent).not.toMatch(/claude/i)
  })

  it('context meter lives on its own row with its figure, independent of model-name length', () => {
    // Regression (owner report): the meter shared a row with the model as a
    // flex-basis-0 item, and a long model name ("Opus 5 (1M context)") left it
    // 0px wide. The bar is its own grid row (styles.css "bar bar"), with only
    // its figure beside it; the model is in the harness pill below.
    render(root, { modelName: 'Opus 5 (1M context)', contextPercent: 26 })
    const meterRow = container.querySelector('[data-testid="context-meter-row"]') as HTMLElement
    expect(meterRow).toBeTruthy()
    expect((meterRow.textContent ?? '').trim()).toBe('')
    const fill = meterRow.querySelector('.meter-fill') as HTMLElement
    expect(fill.style.width).toBe('26%')
    const line2 = container.querySelector('[data-testid="card-line2"]') as HTMLElement
    expect(line2.className).toBe('cd-bar')
    expect(line2.textContent).toBe('26%')
    expect(container.querySelector('[data-testid="harness-model"]')?.textContent).toBe('Opus 5 (1M context)')
  })

  it('the bar comes before the account row, and degrades gracefully with no usage data', () => {
    render(root, { accountEmail: 'developer@example.com', accountColour: 'mauve', contextPercent: undefined })
    const bar = container.querySelector('[data-testid="card-line2"]') as HTMLElement
    const acct = container.querySelector('[data-testid="card-line3"]') as HTMLElement
    expect(bar.compareDocumentPosition(acct) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Unknown usage: empty track (0% fill) and a blank figure.
    expect((bar.querySelector('.meter-fill') as HTMLElement).style.width).toBe('0%')
    expect(bar.textContent).not.toContain('%')
    // Accountless: the bar is still drawn, and the harness pill keeps its place.
    render(root, { accountEmail: undefined, contextPercent: 40 })
    expect(container.querySelector('[data-testid="card-line3"]')).toBeNull()
    expect(container.querySelector('[data-testid="context-meter-row"]')).not.toBeNull()
    expect(container.querySelector('.cd-model [data-testid="harness-pill"]')).not.toBeNull()
  })

  it('shell-only sessions render no meter row at all', () => {
    render(root, { shellOnly: true, contextPercent: 98 })
    expect(container.querySelector('[data-testid="context-meter-row"]')).toBeNull()
    expect(container.querySelector('.meter-fill')).toBeNull()
  })

  // Phase 3 (harmonise-remote): the card's account line resolves from
  // accountEmail (live /status tick) with sshRemoteAccount (setup sentinel)
  // as the SSH fallback, so remote cards carry the same account row as local.
  it('SSH card shows the account line from sshRemoteAccount when no live tick yet', () => {
    render(root, { sessionType: 'ssh', accountEmail: undefined, sshRemoteAccount: 'remote@x.com' })
    const name = container.querySelector('[data-testid="account-name"]')
    expect(name).not.toBeNull()
    expect(name!.textContent).toBeTruthy()
    expect((name as HTMLElement).title).toBe('remote@x.com')
  })

  it('SSH card prefers the live accountEmail over the setup-sentinel snapshot', () => {
    render(root, { sessionType: 'ssh', accountEmail: 'live@x.com', sshRemoteAccount: 'stale@x.com' })
    const name = container.querySelector('[data-testid="account-name"]')
    expect((name as HTMLElement).title).toBe('live@x.com')
  })

  // Container transport badge (phase 6; supersedes the composing DockerBadge of
  // harmonise-remote Phase 3). The container mark REPLACES the SSH chip — main
  // never tmux-wraps a container session, so the old pairing showed two chips
  // for one fact.
  it('renders the container badge for a container SSH session, REPLACING the SSH badge', () => {
    render(root, { sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', dockerContainer: 'ccc-test' } })
    const c = container.querySelector('[data-testid="ssh-container-badge"]')
    expect(c).not.toBeNull()
    const pill = c!.closest('[data-testid="card-state-pill"]') as HTMLElement
    expect(pill.getAttribute('data-conn')).toBe('box')
    expect(pill.getAttribute('aria-label')).toContain('Container over SSH')
    expect(pill.getAttribute('aria-label')).toContain('ccc-test')
    // Replaces: neither SSH mark is rendered alongside it, and no SSH word.
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
    expect(pill.textContent).not.toContain('SSH')
  })

  it('the container badge OUTRANKS a reported tmux wrap (container wins)', () => {
    render(root, { sessionType: 'ssh', sshTmuxPersistent: true, sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', dockerContainer: 'ccc-test' } })
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
  })

  it('a structured container runtime also wins (not just the legacy hint)', () => {
    render(root, { sessionType: 'ssh', sshTmuxPersistent: true, sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', runtime: { type: 'container', container: 'rocky-dev', engine: 'podman' } } })
    const c = container.querySelector('[data-testid="ssh-container-badge"]')
    expect(c).not.toBeNull()
    const label = (c!.closest('[data-testid="card-state-pill"]') as HTMLElement).getAttribute('aria-label') ?? ''
    expect(label).toContain('rocky-dev')
    // Never the engine's brand name anywhere the user can read it.
    expect(label.toLowerCase()).not.toContain('docker')
    expect(label.toLowerCase()).not.toContain('podman')
  })

  it('renders NO container badge when no container is configured', () => {
    render(root, { sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } })
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-badge"]')).not.toBeNull()
    act(() => root.unmount()); root = createRoot(container)
    render(root, { sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', dockerContainer: '' } })
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).toBeNull()
    act(() => root.unmount()); root = createRoot(container)
    // A runtime that explicitly runs on the HOST is not a container session.
    render(root, { sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', runtime: { type: 'host' } } })
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).toBeNull()
    act(() => root.unmount()); root = createRoot(container)
    // A local session never carries one — nor any transport chip.
    render(root, { sessionType: 'local' })
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeNull()
  })
})
