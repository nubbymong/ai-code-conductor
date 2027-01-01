// @vitest-environment jsdom
// Quick Start (Running tab, design pass 2026-08-24; owner revision the same
// day): every pinned config shows, running or not — a config is a template
// and Start spawns another instance. Running pins carry a count pill. Start
// launches; the header collapse persists via settings; absent entirely when
// nothing is pinned.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const updateSettings = vi.fn()
const SETTINGS: any = { settings: { codexEnabled: true, quickStartCollapsed: false }, updateSettings }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(SETTINGS)
  useSettingsStore.getState = () => SETTINGS
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
// Phase 4: the panel now asks the REAL blocking rule (isMultiSpawnLaunchBlocked
// and its copy helpers), so the module is only partially mocked — the hook is
// stubbed to keep the store out, the pure rule stays honest.
vi.mock('../../../src/renderer/hooks/useLaunchConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useLaunchConfig')>()),
  CODEX_OFF_LAUNCH_REASON: 'Codex is off',
  useLaunchConfig: () => () => '',
}))

const { default: QuickStartPanel } = await import('../../../src/renderer/components/sidebar/QuickStartPanel')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { PERSISTENT_TITLE } = await import('../../../src/renderer/components/sidebar/Badges')

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

const cfg = (id: string, over: Record<string, unknown> = {}) => ({
  id, label: id, workingDirectory: `/x/${id}`, color: '', sessionType: 'local', provider: 'claude', pinned: true, ...over,
})

describe('QuickStartPanel', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); updateSettings.mockClear(); SETTINGS.settings.quickStartCollapsed = false })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const render = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(QuickStartPanel, {
      onLaunch: () => {}, onContextMenu: () => {}, running: new Map(), ...props,
    } as any)))

  it('lists EVERY pin — a running one stays, with its count pill (owner revision)', () => {
    render({ configs: [cfg('a'), cfg('b'), cfg('c', { pinned: false })], running: new Map([['b', 2]]) })
    const items = container.querySelectorAll('[data-testid="quick-start-item"]')
    expect(items.length).toBe(2)
    const b = Array.from(items).find((el) => el.textContent!.includes('b'))!
    const pill = b.querySelector('[data-testid="quick-start-running-count"]')!
    expect(pill.textContent!.trim()).toBe('2')
    // Canvas note R1: number only — no dot glyph inside the pill.
    expect(pill.querySelector('span')).toBeNull()
    // The idle pin carries no pill.
    const a = Array.from(items).find((el) => el.textContent!.includes('a'))!
    expect(a.querySelector('[data-testid="quick-start-running-count"]')).toBeNull()
  })

  // Phase 4 narrows the 2026-08-24 revision: a running pin only relaunches when
  // it is a Multi Spawn config; the one-at-a-time refusal is covered in
  // multi-spawn-blocking.test.tsx.
  // 2.1.3-beta.33 lane SB (mockup v8): the same one-line session card as
  // Saved's (sidebar/EntryRow.tsx); the row is the button.
  it('a running MULTI SPAWN pin opens its session on a click (another is its menu\'s Start another)', () => {
    const onLaunchMany = vi.fn(); const onOpenSession = vi.fn()
    render({ configs: [cfg('b', { allowMultiSpawn: true })], running: new Map([['b', 1]]), onLaunchMany, onOpenSession })
    act(() => { (container.querySelector('[data-testid="quick-start-item"]') as HTMLElement).click() })
    expect(onOpenSession).toHaveBeenCalledTimes(1)
    expect(onLaunchMany).not.toHaveBeenCalled()
  })
  it('a click on the row starts the config', () => {
    const onLaunch = vi.fn()
    render({ configs: [cfg('a')], onLaunch })
    act(() => { (container.querySelector('[data-testid="quick-start-item"]') as HTMLElement).click() })
    expect(onLaunch).toHaveBeenCalledTimes(1)
    expect(onLaunch.mock.calls[0][0].id).toBe('a')
  })
  it('collapse persists via settings and hides the rows', () => {
    render({ configs: [cfg('a')] })
    act(() => { (container.querySelector('[data-testid="quick-start-header"]') as HTMLElement).click() })
    expect(updateSettings).toHaveBeenCalledWith({ quickStartCollapsed: true })
    SETTINGS.settings.quickStartCollapsed = true
    render({ configs: [cfg('a')] })
    expect(container.querySelectorAll('[data-testid="quick-start-item"]').length).toBe(0)
    expect(container.querySelector('[data-testid="quick-start-header"]')).toBeTruthy()
  })

  it('renders nothing at all when no config is pinned', () => {
    render({ configs: [cfg('a', { pinned: false })] })
    expect(container.querySelector('[data-testid="quick-start"]')).toBeNull()
  })

  it('every pin running: the strip shows them all, each with a pill — never empty rows', () => {
    render({ configs: [cfg('a')], running: new Map([['a', 1]]) })
    expect(container.querySelector('[data-testid="quick-start"]')).toBeTruthy()
    expect(container.querySelectorAll('[data-testid="quick-start-item"]').length).toBe(1)
    expect(container.querySelector('[data-testid="quick-start-running-count"]')!.textContent).toContain('1')
  })
})

describe('the #462 restyle — session-card language, no loud fill', () => {
  const start = () =>
    container.querySelector('[data-testid="quick-start-item"] button') as HTMLButtonElement
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); SETTINGS.settings.quickStartCollapsed = false; SETTINGS.settings.codexEnabled = true })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const render = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(QuickStartPanel, {
      onLaunch: () => {}, onContextMenu: () => {}, running: new Map(), ...props,
    } as any)))

  it('no start control of its own: under the pointer the logo gives way to a quiet mark of what a click does', () => {
    render({ configs: [cfg('a')] })
    const row = container.querySelector('[data-testid="quick-start-item"]') as HTMLElement
    expect(row.querySelector('.q2-start')).toBeNull()
    const mark = row.querySelector('.q2-act') as HTMLElement
    expect(mark.getAttribute('aria-hidden')).toBe('true')
    expect(mark.className).not.toContain('brand')
  })
  it('each row carries ITS OWN identity colour: its dot and its left line, not a wash', () => {
    // Two valid palette keys (see identity-colors.ts): an invalid key would
    // silently fall back to mauve and make this a false pass.
    render({ configs: [cfg('a', { identityColorKey: 'pink' }), cfg('b', { identityColorKey: 'indigo' })] })
    const rows = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]')) as HTMLElement[]
    expect(rows).toHaveLength(2)
    const own = (el: HTMLElement) => el.style.getPropertyValue('--own')
    for (const row of rows) {
      expect(own(row)).not.toBe('')
      const styleAttr = row.getAttribute('style') ?? ''
      expect(styleAttr).not.toContain('--brand')
      expect(styleAttr.toLowerCase()).not.toContain('background')
    }
    expect(own(rows[0])).not.toBe(own(rows[1]))
    expect(CSS).toContain('--edge: color-mix(in srgb, var(--own) 34%, transparent);')
    expect(CSS).toContain('background-image: linear-gradient(90deg, var(--edge) 0, var(--edge) 2.5px, transparent 3.5px);')
  })
  it('a blocked Codex pin still reads as disabled in the new language', () => {
    SETTINGS.settings.codexEnabled = false
    render({ configs: [cfg('a', { provider: 'codex' })] })
    const row = container.querySelector('[data-testid="quick-start-item"]') as HTMLElement
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.hasAttribute('data-off')).toBe(true)
  })
  // Phase 6: Quick Start reads the SAME transport truth table as the Saved
  // rows — it used to make its own two-way call and so could never show a
  // container pin as anything but "SSH".
  const sshPin = (id: string, ssh: Record<string, unknown>) =>
    cfg(id, { sessionType: 'ssh', sshConfig: { host: 'h', username: 'u', remotePath: '~', ...ssh } })

  it('shows the container badge (replacing the SSH one) for a container pin', () => {
    render({ configs: [sshPin('a', { runtime: { type: 'container', container: 'rocky-dev' } })] })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    const badge = item.querySelector('[data-testid="ssh-container-badge"]') as HTMLElement
    expect(badge).toBeTruthy()
    expect(badge.title).toContain('Container session over SSH')
    expect(item.querySelector('[data-testid="ssh-badge"]')).toBeNull()
    expect(item.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
  })

  it('still shows SSH-Persistent / SSH for the other two kinds', () => {
    render({ configs: [sshPin('a', {}), sshPin('b', { detachable: false })] })
    const items = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]'))
    const a = items.find((el) => el.textContent!.includes('a'))!
    const b = items.find((el) => el.textContent!.includes('b'))!
    expect(a.querySelector('[data-testid="ssh-persistent-badge"]')).toBeTruthy()
    expect(b.querySelector('[data-testid="ssh-badge"]')).toBeTruthy()
    expect(b.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
  })

  it('a pin\'s SSH-Persistent chip names what keeps its sessions, as its Saved row does (2.1.3-beta.19 section 1.2)', () => {
    const chip = () => container.querySelector('[data-testid="ssh-persistent-badge"]')!.getAttribute('title')
    render({ configs: [sshPin('a', {})] })
    // 2.1.3-beta.38 (the remote cutover, ADR-046): with no remote sessions
    // switch (its off branch named tmux here), a pin with no session open or
    // left running has nothing deciding it yet: its next start's route does.
    expect(chip()).toBe(PERSISTENT_TITLE.either)
    useDetachedRemotesStore.setState({ entries: [{ sessionId: 'left', configId: 'a', host: 'h', username: 'u', remotePath: '~', port: 22, mux: 'helper', did: '0123456789abcdef0123456789abcdef', label: 'a', detachedAt: 1 } as any] })
    render({ configs: [sshPin('a', {})] })
    expect(chip()).toBe(PERSISTENT_TITLE.helper)
    useDetachedRemotesStore.setState({ entries: [] })
  })

  // Phase 6 row anatomy: identity dot FAR LEFT, then the type badge.
  it('leads with its colour dot, then its harness logo alone, in the harness colour', () => {
    render({ configs: [cfg('a')] })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    const dot = item.firstElementChild as HTMLElement
    expect(dot.getAttribute('data-testid')).toBe('quick-start-identity-dot')
    const lead = dot.nextElementSibling as HTMLElement
    expect(lead.className).toBe('q2-lead')
    const logo = lead.querySelector('[data-testid="type-badge-claude"]') as HTMLElement
    expect(logo.className).toBe('q2-face q2-logo')
    expect(logo.getAttribute('aria-label')).toBe('Claude')
    expect(item.getAttribute('data-harness')).toBe('claude')
  })
  it('in select mode the tick box takes the logo\'s place', () => {
    render({ configs: [cfg('a')], selectMode: true, onToggleSelected: () => {} })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    const box = item.querySelector('[data-testid="quick-start-select-checkbox"]')!
    const logo = item.querySelector('[data-testid="type-badge-claude"]')!
    expect(box.parentElement).toBe(logo.parentElement)
    expect(item.hasAttribute('data-ticking')).toBe(true)
  })
  it('has no hover strip: its other actions are behind More, and its lit layer takes no pointer', () => {
    render({ configs: [cfg('a')] })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    expect(item.querySelector('.absolute')).toBeNull()
    expect(item.querySelector('[data-testid="quick-start-more"]')!.parentElement!.className).toBe('q2-end')
    const at = CSS.indexOf('\n.q2-row::before {')
    expect(CSS.slice(at, CSS.indexOf('}', at))).toContain('pointer-events: none')
  })
})

// Lane L16: Quick Start as the approved sidebar mockup v7
// draws it. Its label: Services v3 a3 dropped the big section labels ("I
// dont thik we need the 'ACTIVE SESIONS' header ot the 'QUICK START' HEADER
// labels - get more room back"); then, at Accounts and Machines R2, the owner
// asked for this one back, smaller ("ok add quick header back in but
// smaller"), and every approved file since draws it at 10px (v7's R2b, the
// Accounts and Machines v3 the owner sized the group names to, the Accounts
// page v1). Review finding 2.
describe('Quick Start, as mockup v7 and the Accounts page v1 draw it', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); SETTINGS.settings.quickStartCollapsed = false; SETTINGS.settings.codexEnabled = true })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const render = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(QuickStartPanel, {
      onLaunch: () => {}, onContextMenu: () => {}, running: new Map(), ...props,
    } as any)))

  it('its fold: the bolt, the "Quick Start" label at 10px and its count; the bolt is the text colour, not amber', () => {
    render({ configs: [cfg('a'), cfg('b')] })
    const fold = container.querySelector('[data-testid="quick-start-header"]') as HTMLElement
    expect(fold.textContent).toBe('Quick Start2')
    // 2.1.3-beta.33 lane SB (mockup v8): the label is the one group header's
    // name (.grp-name: 10px on 16px, as typed; sidebar-v8-headers.test.tsx).
    expect(fold.querySelector('[data-testid="quick-start-label"]')!.className).toBe('grp-name')
    expect(fold.querySelector('[data-testid="quick-start-count"]')!.textContent).toBe('2')
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    expect(rule('.grp-name')).toContain('font-size: 10px')
    expect(rule('.grp-name')).toContain('line-height: 16px')
    expect(rule('.grp-name')).toContain('text-transform: none')
    // Amber is needs you's colour (mockup v7); the bolt is the text's (.qs-bolt).
    expect(rule('.q2-bolt')).toContain('color: var(--text-secondary)')
  })

  it('the logo alone on the flat dark pill, as the card\'s harness pill (Services R1; v7 .q2-logo)', () => {
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    expect(rule('.q2-logo')).toContain('background-color: var(--pill-dark)')
    expect(rule('.q2-logo')).toContain('color: var(--h)')
  })

  it('a Multi Spawn pin: a quiet "×N" chip steps how many; the row starts that many', () => {
    const onLaunchMany = vi.fn(); const onSpawnCountChange = vi.fn()
    render({ configs: [cfg('a', { allowMultiSpawn: true, multiSpawnCount: 3 })], onLaunchMany, onSpawnCountChange })
    const step = container.querySelector('[data-testid="quick-start-multi-spawn"]') as HTMLButtonElement
    expect(step.className).toBe('q2-mult')
    expect(step.textContent).toBe('×3')
    expect(step.outerHTML).not.toContain('--brand')
    act(() => { step.click() })
    expect(onSpawnCountChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 4)
    expect(onLaunchMany).not.toHaveBeenCalled()
    act(() => { (container.querySelector('[data-testid="quick-start-item"]') as HTMLElement).click() })
    expect(onLaunchMany).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 3)
  })
  it('a ready row and a running one: the running one has its count in the pill, and neither has a start control', () => {
    render({ configs: [cfg('a'), cfg('b')], running: new Map([['b', 2]]) })
    const [a, b] = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]')) as HTMLElement[]
    expect(a.getAttribute('data-state')).toBe('ready')
    expect(b.getAttribute('data-state')).toBe('running')
    expect(b.querySelector('.q2-pill .q2-n')!.textContent).toBe('2')
    expect(a.querySelector('.q2-pill')).toBeNull()
    expect(container.querySelector('.q2-start, [data-testid="quick-start-start-blocked"]')).toBeNull()
  })
  it('a pin that cannot start says why in a word or two, and steps back', () => {
    SETTINGS.settings.codexEnabled = false
    render({ configs: [cfg('a', { provider: 'codex' })] })
    const row = container.querySelector('[data-testid="quick-start-item"]') as HTMLElement
    expect(row.hasAttribute('data-off')).toBe(true)
    const why = row.querySelector('[data-testid="quick-start-why"]') as HTMLElement
    expect(why.className).toBe('q2-why')
    expect(why.textContent!.split(' ').length).toBeLessThanOrEqual(4)
  })
  // The Accounts page v1 (approved 2026-12-08, no notes) is the latest approved
  // surface that draws the sidebar: Quick Start in a tray, 28px rows.
  it('a one-line card: 32px high with a 9px radius, its name at 13px, 600 (mockup v8)', () => {
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    expect(rule('.q2-row')).toContain('height: 32px')
    expect(rule('.q2-row')).toContain('border-radius: 9px')
    expect(rule('.q2-name')).toContain('font-size: 13px')
    expect(rule('.q2-name')).toContain('font-weight: 600')
  })
  it('the rows are cards of their own, 4px apart, on no tray', () => {
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    render({ configs: [cfg('a'), cfg('b')] })
    const list = container.querySelector('.q2-list') as HTMLElement
    expect(list.querySelectorAll('[data-testid="quick-start-item"]')).toHaveLength(2)
    expect(rule('.q2-list')).not.toContain('background')
    expect(rule('.q2-list')).not.toContain('border')
    expect(rule('.q2-row')).toContain('margin-bottom: 4px')
    expect(rule('.q2-row')).toContain('border: 1px solid var(--off-line)')
  })
  it('folded, the list is empty', () => {
    SETTINGS.settings.quickStartCollapsed = true
    render({ configs: [cfg('a')] })
    const list = container.querySelector('.q2-list') as HTMLElement
    expect(list.matches(':empty')).toBe(true)
  })
  it('a running row opens its session; under the pointer its mark says so (open), a ready row\'s says start', () => {
    render({ configs: [cfg('a'), cfg('b')], running: new Map([['b', 1]]) })
    const [a, b] = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]')) as HTMLElement[]
    expect(a.querySelector('.q2-act .q2-g-play')).not.toBeNull()
    expect(b.querySelector('.q2-act .q2-g-open')).not.toBeNull()
    expect(a.title).toBe('Start a')
    expect(b.title).toBe('Open b')
  })
})
