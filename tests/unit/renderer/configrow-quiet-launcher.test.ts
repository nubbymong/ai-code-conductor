// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings: { theme: 'dark' as const } }
  const useSettingsStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})
const { default: ConfigRow } = await import('../../../src/renderer/components/sidebar/ConfigRow')

const baseConfig = { id: 'c1', provider: 'claude' as const, label: 'My Config', workingDirectory: '.', sessionType: 'local' as const, identityColorKey: 'mauve' as const, color: '' }
const rowProps = { onLaunch: () => {}, onEdit: () => {}, onDelete: () => {}, onContextMenu: () => {} }

describe('ConfigRow quiet launcher', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  it('does NOT render a Claude badge for the default provider', () => {
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), config: baseConfig })))
    expect(container.querySelector('[title="Claude is working"]')).toBeNull()
  })

  // 2.1.3-beta.33 lane SB (mockup v8): the row is the button. What a click
  // will do comes up in the logo's place under the pointer: a neutral mark,
  // never status green.
  it('the row is the start: a neutral mark in the logo\'s place, never status-green', () => {
    const onLaunch = vi.fn()
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), onLaunch, config: baseConfig })))
    const row = container.querySelector('[data-testid="config-row"]') as HTMLElement
    expect(row.getAttribute('role')).toBe('button')
    expect(row.getAttribute('title')).toBe('Start My Config')
    const act2 = row.querySelector('.q2-act') as HTMLElement
    expect(act2).toBeTruthy()
    expect(act2.className).not.toContain('green')
    act(() => row.click())
    expect(onLaunch).toHaveBeenCalledTimes(1)
  })

  it('shows the SSH-Persistent pill for a default (detachable) ssh config', () => {
    // The SSH default is persistent (detachable undefined/true), so the config
    // row reads SSH-Persistent — matching the running-session badge — instead of
    // the generic SSH pill.
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), config: { ...baseConfig, sessionType: 'ssh' } })))
    expect(container.querySelector('[data-testid="ssh-persistent-badge"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeNull()
  })

  it('shows the plain SSH pill for a non-persistent ssh config (detachable:false)', () => {
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), config: { ...baseConfig, sessionType: 'ssh', sshConfig: { host: 'h', username: 'u', remotePath: '~', detachable: false } } })))
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
  })

  // Phase 6: three-way transport. A container config REPLACES both SSH chips.
  const render = (config: Record<string, unknown>) =>
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), config })))
  const sshCfg = (ssh: Record<string, unknown>) => ({ ...baseConfig, sessionType: 'ssh', sshConfig: { host: 'h', username: 'u', remotePath: '~', ...ssh } })

  it('shows the CONTAINER badge — not an SSH one — for a structured container runtime', () => {
    render(sshCfg({ runtime: { type: 'container', container: 'rocky-dev', engine: 'podman' } }))
    const badge = container.querySelector('[data-testid="ssh-container-badge"]') as HTMLElement
    expect(badge).toBeTruthy()
    expect(badge.title).toContain('Container session over SSH')
    expect(badge.title).toContain('rocky-dev')
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
  })

  it('the container badge wins even for a NON-detachable container config', () => {
    render(sshCfg({ detachable: false, runtime: { type: 'container', container: 'c' } }))
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeNull()
  })

  it('the badge is LOGO ONLY and never names the container engine', () => {
    render(sshCfg({ runtime: { type: 'container', container: 'c', engine: 'docker' } }))
    const badge = container.querySelector('[data-testid="ssh-container-badge"]') as HTMLElement
    expect(badge.textContent).toBe('')                       // no word inside the chip
    expect(badge.querySelector('svg')).toBeTruthy()
    expect(badge.title.toLowerCase()).not.toContain('docker')
    expect(badge.title.toLowerCase()).not.toContain('podman')
  })

  it('a local config carries no transport chip at all', () => {
    render(baseConfig)
    expect(container.querySelector('[data-testid="ssh-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
    expect(container.querySelector('[data-testid="ssh-container-badge"]')).toBeNull()
  })

  // Phase 6 row anatomy (signed-off replica): identity dot FAR LEFT, then the
  // type badge, then the name. The dot used to sit behind the type mark.
  it('renders the identity dot BEFORE the type badge', () => {
    render(baseConfig)
    const row = container.querySelector('[data-testid="config-row"]')!
    const dot = container.querySelector('[data-testid="config-row-identity-dot"]')!
    const type = container.querySelector('[data-testid="type-badge-claude"]')!
    expect(row.firstElementChild).toBe(dot)
    expect(dot.compareDocumentPosition(type) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // 2.1.3-beta.33 lane SB (mockup v8): in select mode the tick box takes
  // the harness logo's place; the dot stays first, so the colour still leads.
  it('in select mode the tick box takes the logo\'s place, after the dot', () => {
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), config: baseConfig, selectMode: true })))
    const row = container.querySelector('[data-testid="config-row"]')!
    const box = container.querySelector('[data-testid="config-row-select-checkbox"]')!
    const dot = container.querySelector('[data-testid="config-row-identity-dot"]')!
    expect(row.firstElementChild).toBe(dot)
    expect(box.closest('.q2-lead')).toBe(container.querySelector('[data-testid="type-badge-claude"]')!.closest('.q2-lead'))
    expect(row.hasAttribute('data-ticking')).toBe(true)
  })

  // No hover strip (mockup v8): the row's other actions are behind More and
  // on right-click; the running count is part of the one pill.
  it('no hover strip: More opens the row\'s menu, and the running count sits in the one pill', () => {
    const onMore = vi.fn()
    act(() => root.render(React.createElement(ConfigRow, { ...(rowProps as any), onMore, config: baseConfig, runningCount: 1 })))
    expect(container.querySelector('[data-testid="config-row-hover-actions"]')).toBeNull()
    const more = container.querySelector('[data-testid="config-row-more"]') as HTMLButtonElement
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    act(() => more.click())
    expect(onMore).toHaveBeenCalledTimes(1)
    expect(onMore).toHaveBeenCalledWith(more)
    const pill = container.querySelector('[data-testid="config-row-running-count"]') as HTMLElement
    expect(pill.closest('.cap')).not.toBeNull()
    expect(pill.textContent).toBe('1')
  })
})
