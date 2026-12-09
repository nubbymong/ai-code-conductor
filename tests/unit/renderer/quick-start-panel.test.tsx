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
  it('a running MULTI SPAWN pin can still start another instance (phase 4)', () => {
    const onLaunchMany = vi.fn()
    render({ configs: [cfg('b', { allowMultiSpawn: true })], running: new Map([['b', 1]]), onLaunchMany })
    const spawn = container.querySelector('[data-testid="quick-start-multi-spawn-launch"]') as HTMLButtonElement
    expect(spawn.disabled).toBe(false)
    act(() => { spawn.click() })
    expect(onLaunchMany).toHaveBeenCalledTimes(1)
  })

  it('Start launches the config', () => {
    const onLaunch = vi.fn()
    render({ configs: [cfg('a')], onLaunch })
    const start = container.querySelector('[data-testid="quick-start-item"] button') as HTMLButtonElement
    act(() => { start.click() })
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

  it('Start is a quiet outline that is always there, never a solid fill (planning #567, mockup v7)', () => {
    render({ configs: [cfg('a')] })
    const cls = start().className
    expect(cls.split(' ')).toContain('q2-start')
    expect(cls).not.toContain('bg-blue')
    expect(cls).not.toContain('text-crust')
    expect(cls).not.toContain('var(--brand)')
    const rule = CSS.slice(CSS.indexOf('\n.q2-start {'), CSS.indexOf('}', CSS.indexOf('\n.q2-start {')))
    expect(rule).toContain('width: 26px; height: 22px;')
    expect(rule).toContain('background: none;')
    expect(rule).toMatch(/border: 1px solid /)
  })

  it('each row carries ITS OWN identity colour — its short left line, not a wash of any kind', () => {
    // Two valid palette keys (see identity-colors.ts) — an invalid key would
    // silently fall back to mauve and make this a false pass.
    render({ configs: [cfg('a', { identityColorKey: 'pink' }), cfg('b', { identityColorKey: 'indigo' })] })
    const rows = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]')) as HTMLElement[]
    expect(rows).toHaveLength(2)
    // planning #567 (mockup v7): the row's colour is --sc, which the
    // stylesheet draws as the 2px line at its left edge (.q2-row::after).
    const channelsOf = (el: HTMLElement) => el.style.getPropertyValue('--sc')
    for (const row of rows) {
      const styleAttr = row.getAttribute('style') ?? ''
      expect(channelsOf(row)).toMatch(/^\d+ \d+ \d+$/)
      expect(styleAttr).not.toContain('--brand')
      expect(styleAttr.toLowerCase()).not.toContain('background')
      expect(styleAttr.toLowerCase()).not.toContain('border')
    }
    // ...and the two rows genuinely differ.
    expect(channelsOf(rows[0])).not.toBe(channelsOf(rows[1]))
    expect(CSS).toMatch(/\.q2-row::after \{[^}]*linear-gradient\(rgb\(var\(--sc\) \/ var\(--l\)\), rgb\(var\(--sc\) \/ var\(--l\)\)\) 4px 50% \/ 2px 14px no-repeat;/)
  })

  it('a blocked Codex pin still reads as disabled in the new language', () => {
    SETTINGS.settings.codexEnabled = false
    render({ configs: [cfg('a', { provider: 'codex' })] })
    expect(start().disabled).toBe(true)
    expect(start().className).toContain('cursor-not-allowed')
    expect(start().className).not.toContain('bg-blue')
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
    expect(chip()).toBe(PERSISTENT_TITLE.tmux)
    useDetachedRemotesStore.setState({ entries: [{ sessionId: 'left', configId: 'a', host: 'h', username: 'u', remotePath: '~', port: 22, mux: 'helper', did: '0123456789abcdef0123456789abcdef', label: 'a', detachedAt: 1 } as any] })
    render({ configs: [sshPin('a', {})] })
    expect(chip()).toBe(PERSISTENT_TITLE.helper)
    useDetachedRemotesStore.setState({ entries: [] })
  })

  // Phase 6 row anatomy: identity dot FAR LEFT, then the type badge.
  it('leads with its harness logo alone, in the harness colour; no identity dot and no machine logo', () => {
    render({ configs: [cfg('a')] })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    expect(item.querySelector('[data-testid="quick-start-identity-dot"]')).toBeNull()
    const lead = item.firstElementChild as HTMLElement
    expect(lead.className).toBe('q2-lead')
    const logo = lead.querySelector('[data-testid="type-badge-claude"]') as HTMLElement
    expect(logo.className).toBe('q2-logo')
    expect(logo.getAttribute('aria-label')).toBe('Claude')
    expect(logo.textContent).toBe('')
    expect(item.getAttribute('data-harness')).toBe('claude')
    expect(item.querySelectorAll('svg')).toHaveLength(2)
  })

  it('in select mode the tick box stays ahead of the logo', () => {
    render({ configs: [cfg('a')], selectMode: true, onToggleSelected: () => {} })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    const box = item.querySelector('[data-testid="quick-start-select-checkbox"]')!
    const logo = item.querySelector('[data-testid="type-badge-claude"]')!
    expect(item.firstElementChild).toBe(box)
    expect(box.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has no absolutely-positioned hover strip to ghost through (its start button is inline)', () => {
    // The ConfigRow defect this phase fixes cannot exist here: Quick Start's
    // affordances are real flex children, not an overlay. Pinned so a future
    // "make it match the Saved row" does not silently import the bug. Its
    // raised surface and its line are the row's own pseudo-layers, which take
    // no pointer (planning #567).
    render({ configs: [cfg('a')] })
    const item = container.querySelector('[data-testid="quick-start-item"]')!
    expect(item.querySelector('.absolute')).toBeNull()
    expect(start().parentElement!.className).toBe('q2-end')
    for (const layer of ['.q2-row::before {', '.q2-row::after {']) {
      const at = CSS.indexOf(`\n${layer}`)
      expect(CSS.slice(at, CSS.indexOf('}', at))).toContain('pointer-events: none')
    }
  })
})

// planning #567 (lane L16): Quick Start as the approved sidebar mockup v7
// draws it. Its label: Services v3 a3 dropped the big section labels ("I
// dont thik we need the 'ACTIVE SESIONS' header ot the 'QUICK START' HEADER
// labels - get more room back"); then, at Accounts and Machines R2, the owner
// asked for this one back, smaller ("ok add quick header back in but
// smaller"), and every approved file since draws it at 10px (v7's R2b, the
// Accounts and Machines v3 the owner sized the group names to, the Accounts
// page v1). Review finding 2.
describe('Quick Start, as mockup v7 and the Accounts page v1 draw it (planning #567)', () => {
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

  it('a Multi Spawn pin: a quiet "×N" joined to the start outline (v7 .q2-mult), not the brand-blue control', () => {
    const onLaunchMany = vi.fn(); const onSpawnCountChange = vi.fn()
    render({ configs: [cfg('a', { allowMultiSpawn: true, multiSpawnCount: 3 })], onLaunchMany, onSpawnCountChange })
    const spawn = container.querySelector('[data-testid="quick-start-multi-spawn"]') as HTMLElement
    expect(spawn.className).toBe('q2-spawn')
    const step = spawn.querySelector('[data-testid="quick-start-multi-spawn-step"]') as HTMLButtonElement
    const go = spawn.querySelector('[data-testid="quick-start-multi-spawn-launch"]') as HTMLButtonElement
    expect(step.className.split(' ')).toContain('q2-mult')
    expect(step.textContent).toBe('×3')
    expect(go.className.split(' ')).toContain('q2-start')
    expect(spawn.innerHTML).not.toContain('--brand')
    act(() => { step.click() })
    expect(onSpawnCountChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 4)
    act(() => { go.click() })
    expect(onLaunchMany).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 3)
    expect(CSS).toContain('.q2-spawn .q2-start { border-radius: 0 7px 7px 0; }')
  })

  it('a ready row and a running one: the running one has its count, and both keep the start control', () => {
    render({ configs: [cfg('a'), cfg('b')], running: new Map([['b', 2]]) })
    const [a, b] = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]')) as HTMLElement[]
    expect(a.getAttribute('data-state')).toBe('ready')
    expect(b.getAttribute('data-state')).toBe('running')
    expect(b.querySelector('.q2-n')!.textContent).toBe('2')
    expect(a.querySelector('.q2-start')).not.toBeNull()
    expect(b.querySelector('.q2-start, [data-testid="quick-start-start-blocked"]')).not.toBeNull()
  })

  it('a pin that cannot start says why in a word or two, and steps back', () => {
    SETTINGS.settings.codexEnabled = false
    render({ configs: [cfg('a', { provider: 'codex' })] })
    const row = container.querySelector('[data-testid="quick-start-item"]') as HTMLElement
    expect(row.getAttribute('data-off')).toBe('true')
    const why = row.querySelector('[data-testid="quick-start-why"]') as HTMLElement
    expect(why.className).toBe('q2-why')
    expect(why.textContent!.split(' ').length).toBeLessThanOrEqual(4)
  })

  // The Accounts page v1 (approved 2026-12-08, no notes) is the latest approved
  // surface that draws the sidebar: Quick Start in a tray, 28px rows.
  it('its name at 12px, 600, and the row 28px with a 6px radius, as the Accounts page v1 draws it', () => {
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    expect(rule('.q2-row')).toContain('height: 28px')
    expect(rule('.q2-row')).toContain('border-radius: 6px')
    expect(rule('.q2-row')).not.toContain('height: 30px')
    expect(rule('.q2-name')).toContain('font-size: 12px')
    expect(rule('.q2-name')).toContain('font-weight: 600')
  })

  it('the rows sit in a tray: 3px padding, a 9px radius, the card surface and its line, the rows 1px apart; lit under the pointer by --row-lit', () => {
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    render({ configs: [cfg('a'), cfg('b')] })
    const list = container.querySelector('.q2-list') as HTMLElement
    expect(list.querySelectorAll('[data-testid="quick-start-item"]')).toHaveLength(2)
    for (const d of ['gap: 1px', 'padding: 3px', 'border-radius: 9px', 'border: 1px solid var(--card-line)', 'background-color: var(--card-surface)']) expect(rule('.q2-list')).toContain(d)
    expect(rule('.q2-row::before')).toContain('background: var(--row-lit)')
    expect(rule('.q2-row::before')).not.toContain('box-shadow')
    expect(CSS).toContain('--row-lit: color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised));')
  })

  it('folded, the list is empty and draws no tray', () => {
    SETTINGS.settings.quickStartCollapsed = true
    render({ configs: [cfg('a')] })
    const list = container.querySelector('.q2-list') as HTMLElement
    expect(list.matches(':empty')).toBe(true)
    expect(CSS).toContain('\n.q2-list:empty { display: none; }')
  })

  it('a running row draws its count and its start out of sight, shown over the count under the pointer or the keys; a ready row keeps its start in view', () => {
    const rule = (sel: string) => CSS.slice(CSS.indexOf(`\n${sel} {`), CSS.indexOf('}', CSS.indexOf(`\n${sel} {`)))
    render({ configs: [cfg('a'), cfg('b'), cfg('c', { allowMultiSpawn: true })], running: new Map([['b', 1], ['c', 1]]) })
    const [a, b, c] = Array.from(container.querySelectorAll('[data-testid="quick-start-item"]')) as HTMLElement[]
    // The start is a direct child of the row's end, where the stylesheet finds it.
    expect(a.querySelector('.q2-end > .q2-start')).not.toBeNull()
    expect(b.querySelector('.q2-end > .q2-start')).not.toBeNull()
    expect(c.querySelector('.q2-end > .q2-spawn')).not.toBeNull()
    const away = rule('.q2-row[data-state="running"] .q2-end > :is(.q2-start, .q2-spawn)')
    for (const d of ['position: absolute', 'right: 0', 'opacity: 0', 'pointer-events: none']) expect(away).toContain(d)
    const shown = rule('.q2-row[data-state="running"]:is(:hover, :focus-within) .q2-end > :is(.q2-start, .q2-spawn)')
    expect(shown).toContain('opacity: 1')
    expect(shown).toContain('pointer-events: auto')
    // Only a running row: no rule hides the start of a ready one.
    expect(CSS).not.toMatch(/\.q2-row:not\(\[data-state="running"\]\)[^{]*\.q2-start/)
  })
})
