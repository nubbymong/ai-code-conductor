// @vitest-environment jsdom
//
// P3.4 (rows 45 and 14): the title bar shows each provider's status pills
// only while that provider is on. Claude Code's are the two it always had
// (Code and Claude.ai, with API only when it is not operational); Codex gets
// one pill from OpenAI's status page, with Codex API only when it is not
// operational, the same way. A provider that is off has no pill, even from a
// reading taken before it was turned off. The bar itself is never tinted
// (2.1.3-beta.33 lane V3; the approved mockup v8): a part says it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let settings: Record<string, unknown> = {}
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (selector: (s: any) => any) => selector({ settings: { updateChannel: 'stable', statusPins: { '*': true }, ...settings } }),
}))
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))
vi.mock('../../../src/renderer/components/ConductorHealthPill', () => ({ default: () => createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelDot', () => ({ default: () => createElement('div'), useSentinelInUse: () => [] }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')

const now = new Date().toISOString()
const comp = (id: string, label: string, status: string) => ({ id, label, status })
function payload(opts: { claude?: boolean; codex?: boolean; claudeStatus?: string; codexStatus?: string; codexApiStatus?: string } = {}) {
  const claude = opts.claude !== false
  const codex = opts.codex === true
  return {
    fetchedAt: now,
    claudeCode: claude ? comp('yyzkbfz2thpt', 'Claude Code', opts.claudeStatus ?? 'operational') : null,
    claudeAi: claude ? comp('rwppv331jlwc', 'Claude.ai', 'operational') : null,
    api: claude ? comp('k8w3r06qmzrp', 'API', 'operational') : null,
    codexCli: codex ? comp('01KMKFAMWKNQ84Z1766MV08ZDE', 'Codex CLI', opts.codexStatus ?? 'operational') : null,
    codexApi: codex ? comp('01KMP3KP5MGE23B80K1EK4S8PV', 'Codex API', opts.codexApiStatus ?? 'operational') : null,
    claudeReadAt: claude ? now : null,
    codexReadAt: codex ? now : null,
    worst: 'operational',
  }
}

let container: HTMLDivElement
let root: Root

async function render(p: unknown): Promise<void> {
  ;(globalThis as any).window.electronAPI.serviceStatus.get = vi.fn().mockResolvedValue(p)
  await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
}

// The parts shown: an API part that is operational is shut in its place
// (data-gone; 2.1.3-beta.33 lane V3, the approved mockup v8's API part).
const pills = (): string[] => [...container.querySelectorAll('[data-testid^="status-pill-"]:not([data-gone])')].map((e) => e.getAttribute('data-testid')!.slice('status-pill-'.length))
const bg = (): string => (container.firstChild as HTMLElement).style.background

beforeEach(() => {
  settings = {}
  ;(globalThis as any).window.electronAPI = {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: { get: vi.fn().mockResolvedValue(null), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}) },
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('title-bar provider status pills', () => {
  it('Claude Code only (Codex not set up): the Code and Claude.ai pills, as before, and no Codex pill', async () => {
    await render(payload())
    expect(pills()).toEqual(['Code', 'Claude.ai'])
  })

  it('Codex only (Claude Code off): the Codex pill, and no Anthropic pill even from an earlier reading', async () => {
    settings = { claudeEnabled: false, codexEnabled: true }
    await render(payload({ claude: true, codex: true, claudeStatus: 'major_outage' }))
    expect(pills()).toEqual(['Codex'])
    expect(container.textContent).not.toContain('Claude')
    // Claude's outage, read before it was switched off, does not tint the bar.
    expect(bg()).not.toContain('color-mix')
    const group = container.querySelector('[data-testid="status-group-codex"]') as HTMLElement
    expect(group.title).toContain('Codex CLI: Operational')
    expect(group.title).toContain('Codex API: Operational')
  })

  it('both on: both providers\' pills, Claude\'s first', async () => {
    settings = { codexEnabled: true }
    await render(payload({ codex: true }))
    expect(pills()).toEqual(['Code', 'Claude.ai', 'Codex'])
  })

  it('Codex on but its page not read yet: no Codex pill (Claude Code keeps its own)', async () => {
    settings = { codexEnabled: true }
    await render(payload({ codex: false }))
    expect(pills()).toEqual(['Code', 'Claude.ai'])
  })

  it('Codex off: a Codex reading taken before it was turned off shows nothing', async () => {
    settings = { codexEnabled: false }
    await render(payload({ codex: true, codexStatus: 'major_outage' }))
    expect(pills()).toEqual(['Code', 'Claude.ai'])
    expect(bg()).not.toContain('color-mix')
  })

  it('Codex API not operational: its own pill appears, as Claude\'s API pill does; the bar stays one surface', async () => {
    settings = { claudeEnabled: false, codexEnabled: true }
    await render(payload({ claude: false, codex: true, codexApiStatus: 'partial_outage' }))
    expect(pills()).toEqual(['Codex', 'Codex API'])
    expect(bg()).toBe('var(--surface-panel)')
  })

  it('a Codex outage is shown on its pill', async () => {
    settings = { claudeEnabled: false, codexEnabled: true }
    await render(payload({ claude: false, codex: true, codexStatus: 'major_outage' }))
    const pill = container.querySelector('[data-testid="status-pill-Codex"]') as HTMLElement
    expect(pill.textContent).toContain('Outage')
    expect(pill.title).toBe('Codex: Major Outage')
  })
})

// 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): an unpinned provider's cap is folded away
// (data-gone, in its place) while it is well, and slides out when one of its parts is not operational; pinned, it stays.
// A provider that is off has no group at all (the fly-out's rows are covered in statuses-flyout.test.tsx).
describe('title-bar fold: the provider groups', () => {
  const cap = (id: string) => container.querySelector(`[data-testid="status-group-${id}"]`) as HTMLElement | null

  it('unpinned and well: each provider group is folded away; pinned: on the bar', async () => {
    settings = { codexEnabled: true, statusPins: { '*': false } }
    await render(payload({ codex: true }))
    expect(cap('claude')!.hasAttribute('data-gone')).toBe(true)
    expect(cap('codex')!.hasAttribute('data-gone')).toBe(true)
    act(() => { root.unmount() })
    root = createRoot(container)
    settings = { codexEnabled: true, statusPins: { '*': false, codex: true } }
    await render(payload({ codex: true }))
    expect(cap('claude')!.hasAttribute('data-gone')).toBe(true)
    expect(cap('codex')!.hasAttribute('data-gone')).toBe(false)
  })

  it('a provider that is not operational slides its group out, and only that one; well again, it goes back', async () => {
    settings = { codexEnabled: true, statusPins: { '*': false } }
    await render(payload({ codex: true, codexStatus: 'major_outage' }))
    expect(cap('codex')!.hasAttribute('data-gone')).toBe(false)
    expect(cap('claude')!.hasAttribute('data-gone')).toBe(true)
    const push = (window.electronAPI.serviceStatus.onUpdate as any).mock.calls[0][0] as (p: unknown) => void
    act(() => { push(payload({ codex: true })) })
    expect(cap('codex')!.hasAttribute('data-gone')).toBe(true)
  })

  it('a provider that is off has no group, even with a reading taken before it was turned off', async () => {
    settings = { codexEnabled: false, statusPins: { '*': true } }
    await render(payload({ codex: true, codexStatus: 'major_outage' }))
    expect(cap('codex')).toBeNull()
  })
})

// 2.1.3-beta.40 (lane STAT40, PR 3): the setup page and the Settings row read the pins over the groups the bar has
// (lib/titleStatus.ts statusGroupIdsOn), so that list must be the bar's own for every pair of assistants that are on.
describe('the groups the pins are read over are the groups the bar draws', () => {
  const barGroups = () => [...container.querySelectorAll('[data-testid^="status-group-"]')].map((e) => e.getAttribute('data-testid')!.slice('status-group-'.length)).filter((id) => !id.endsWith('-logo'))

  const cases: Array<[string, Record<string, unknown>]> = [
    ['Claude Code only (the default)', {}],
    ['both on', { codexEnabled: true }],
    ['Codex only', { claudeEnabled: false, codexEnabled: true }],
    ['Claude Code off, Codex not set up', { claudeEnabled: false }],
    ['Codex turned off', { codexEnabled: false }],
  ]
  for (const [name, on] of cases) {
    it(`${name}: statusGroupIdsOn names exactly the groups the pinned bar draws, in its order`, async () => {
      const { statusGroupIdsOn } = await import('../../../src/renderer/lib/titleStatus')
      settings = { ...on, statusPins: { '*': true } }
      await render(payload({ claude: on.claudeEnabled !== false, codex: on.codexEnabled === true }))
      expect(barGroups()).toEqual(statusGroupIdsOn(settings as any))
    })
  }
})

// The approved sidebar mockup v7's title bar: each
// provider's status is one cap, its logo in the harness colour and then its
// parts, each a dot and a word; a part that is not well is tinted in its tone
// and says how.
describe('title-bar caps', () => {
  const cap = (id: string) => container.querySelector(`[data-testid="status-group-${id}"]`) as HTMLElement

  it('Claude Code\'s cap: its logo, then Code and Claude.ai, each a dot and its word', async () => {
    await render(payload())
    const c = cap('claude')
    expect(c.className).toBe('cap')
    const [logo, ...parts] = [...c.children] as HTMLElement[]
    expect(logo.className).toBe('cap-logo')
    expect(logo.getAttribute('data-harness')).toBe('claude')
    // 2.1.3-beta.36: the picture is the logo's glyph, beside Sentinel's mark
    // (a button, never inside an image).
    expect(logo.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Claude Code')
    expect(logo.querySelector('[role="img"] svg')).not.toBeNull()
    expect(logo.querySelector('[role="img"] button')).toBeNull()
    expect(logo.querySelector('[data-sen-mark="claude"]')).not.toBeNull()
    expect(parts.map((p) => p.className)).toEqual(['cap-part', 'cap-part', 'cap-part'])
    expect(parts.map((p) => p.textContent)).toEqual(['Code', 'Claude.ai', 'API'])
    expect(parts.every((p) => !p.hasAttribute('data-tone') && p.querySelector('.cap-dot'))).toBe(true)
    // The API is operational: its part is shut in its place, hidden from
    // assistive technology, so it eases open when it is not (mockup v8).
    const api = parts[2]
    expect(api.getAttribute('data-testid')).toBe('status-pill-API')
    expect(api.hasAttribute('data-gone')).toBe(true)
    expect(api.getAttribute('aria-hidden')).toBe('true')
    expect(parts.slice(0, 2).every((p) => !p.hasAttribute('data-gone'))).toBe(true)
  })

  it('the API part eases open in its place when the API is not operational, and shut again (v8, data-gone)', async () => {
    await render(payload({ claudeStatus: 'operational' }))
    const api = () => container.querySelector('[data-testid="status-pill-API"]') as HTMLElement
    const first = api()
    expect(first.hasAttribute('data-gone')).toBe(true)
    // The next reading arrives as main pushes it.
    const push = (window.electronAPI.serviceStatus.onUpdate as any).mock.calls[0][0] as (p: unknown) => void
    act(() => { push({ ...payload(), api: comp('k8w3r06qmzrp', 'API', 'major_outage') }) })
    // The same element, opened in its place (so it eases, never pops in).
    expect(api()).toBe(first)
    expect(api().hasAttribute('data-gone')).toBe(false)
    expect(api().hasAttribute('aria-hidden')).toBe(false)
    expect(api().getAttribute('data-tone')).toBe('down')
    expect(api().querySelector('.cap-word[data-on]')?.textContent).toBe('Outage')
    // Operational again: shut, keeping its last word while it shuts.
    act(() => { push(payload()) })
    expect(api().hasAttribute('data-gone')).toBe(true)
    expect(api().querySelector('.cap-word')?.textContent).toBe('Outage')
    expect(api().querySelector('.cap-word[data-on]')).toBeNull()
    expect(api().querySelector('.cap-word')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('the Codex cap: its logo, and its CLI part says "CLI" (the logo says whose)', async () => {
    settings = { claudeEnabled: false, codexEnabled: true }
    await render(payload({ claude: false, codex: true }))
    const c = cap('codex')
    const logo = c.querySelector('.cap-logo') as HTMLElement
    expect(logo.getAttribute('data-harness')).toBe('codex')
    expect(logo.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Codex')
    expect(logo.querySelector('[data-sen-mark="codex"]')).not.toBeNull()
    const part = container.querySelector('[data-testid="status-pill-Codex"]') as HTMLElement
    expect(part.textContent).toBe('CLI')
    expect(part.title).toBe('Codex: Operational')
  })

  it('a part that is not well is tinted in its tone and says how; the others stay as they are', async () => {
    await render(payload({ claudeStatus: 'degraded_performance' }))
    const code = container.querySelector('[data-testid="status-pill-Code"]') as HTMLElement
    expect(code.getAttribute('data-tone')).toBe('warn')
    expect(code.querySelector('.cap-word[data-on]')?.textContent).toBe('Degraded')
    const ai = container.querySelector('[data-testid="status-pill-Claude.ai"]') as HTMLElement
    expect(ai.hasAttribute('data-tone')).toBe(false)
    expect(ai.querySelector('.cap-word[data-on]')).toBeNull()
  })

  it('each tone is its status: a partial outage, and an outage on a part of its own', async () => {
    settings = { claudeEnabled: false, codexEnabled: true }
    await render(payload({ claude: false, codex: true, codexStatus: 'partial_outage', codexApiStatus: 'major_outage' }))
    expect((container.querySelector('[data-testid="status-pill-Codex"]') as HTMLElement).getAttribute('data-tone')).toBe('partial')
    const api = container.querySelector('[data-testid="status-pill-Codex API"]') as HTMLElement
    expect(api.getAttribute('data-tone')).toBe('down')
    expect(api.textContent).toBe('APIOutage')
  })
})
