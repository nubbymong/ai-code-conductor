// @vitest-environment jsdom
/**
 * One home per switch (2.1.3-beta.39, Agent tools page v2): Settings, General
 * had a Built-in Tools section that held the master, Vision and the review
 * switches, every one of them also a row of the Agent tools page. The section
 * is gone; the page is the one place. Onboarding keeps its step, the first-run
 * choice that writes the same keys, and its off note says where they went.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = resolve(__dirname, '..', '..', '..')

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, saved: [] as Array<Record<string, unknown>> }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})
vi.mock('../../../src/renderer/stores/settingsStore', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/stores/settingsStore')>()
  const state = () => ({ settings: { ...real.DEFAULT_SETTINGS, ...store.settings }, updateSettings: async (u: Record<string, unknown>) => { store.saved.push(u) } })
  const hook: any = (selector: any) => selector(state())
  hook.getState = state
  hook.setState = () => {}
  hook.subscribe = () => () => {}
  return { ...real, useSettingsStore: hook }
})

if (typeof window !== 'undefined') {
  (window as any).electronAPI = {
    debug: { isEnabled: vi.fn().mockResolvedValue(false) },
    accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
    // General now holds the Logs group, which reads the index's size when it is shown.
    logs2: { storage: vi.fn().mockResolvedValue({ bytes: 0, conversations: 0, older: { 365: 0, 90: 0, 30: 0 } }), onNewMessages: vi.fn().mockReturnValue(() => {}) },
  }
}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { BuiltinToolsStep } = await import('../../../src/renderer/onboarding/BuiltinToolsStep')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  store.saved = []
  store.settings = {}
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

describe('Settings, General has no Built-in Tools', () => {
  const renderGeneral = () => act(() => { root.render(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'general' })) })

  it('draws no Built-in Tools section: no master, no Vision checkbox, no Code review group', () => {
    renderGeneral()
    expect(container.textContent).not.toMatch(/Built-in Tools/)
    for (const id of ['builtin-tools-master', 'builtin-tools-list', 'code-review-tools', 'code-review-note', 'code-review-explainer']) {
      expect(container.querySelector(`[data-testid="${id}"]`), id).toBeNull()
    }
    expect(container.textContent).not.toMatch(/Give sessions the built-in tools|Vision: see|How a review runs/)
    expect(container.querySelectorAll('[role="switch"][aria-label$=" review"]')).toHaveLength(0)
  })

  it('writes no tool switch key from anything it draws', () => {
    renderGeneral()
    const boxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter((b) => !b.disabled)
    act(() => { for (const b of boxes) b.click() })
    for (const saved of store.saved) {
      expect(Object.keys(saved), JSON.stringify(saved)).not.toContain('conductorTools')
      expect(Object.keys(saved), JSON.stringify(saved)).not.toContain('conductorToolsEnabled')
    }
  })

  it('the source of the page names no tool switch key, mounts no such section and imports no review rule', () => {
    const src = read('src/renderer/components/SettingsPage.tsx')
    expect(src).not.toMatch(/conductorTools|writeConductorToolSwitch|DEFAULT_CONDUCTOR_TOOLS|BuiltinToolsSection|CodeReviewTools/)
  })
})

describe('one home per switch', () => {
  it('the renderer files that write a tool switch are the page, its one writer and onboarding\'s first-run choice', () => {
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p, out)
        else if (/\.(tsx?)$/.test(name)) out.push(p)
      }
      return out
    }
    const writers = walk(resolve(ROOT, 'src/renderer'))
      .filter((p) => /writeConductorToolSwitch\(|conductorToolsEnabled:\s*!?[a-z]|conductorTools:\s*\{/.test(readFileSync(p, 'utf8').replace(/\/\/.*$/gm, '')))
      .map((p) => p.slice(ROOT.length + 1).replace(/\\/g, '/'))
      .sort()
    expect(writers).toEqual([
      'src/renderer/components/AgentToolsPage.tsx',
      'src/renderer/onboarding/BuiltinToolsStep.tsx',
      'src/renderer/stores/settingsStore.ts',
    ])
  })
})

describe('onboarding keeps the step, and says where the tools went', () => {
  const renderStep = () => act(() => { root.render(React.createElement(BuiltinToolsStep, { onNext: () => {}, onBack: () => {} })) })

  it('three cards (Vision and the two review tools), the master\'s On and Off, and no Agent Canvas card', () => {
    renderStep()
    const titles = [...container.querySelectorAll('.tool-card .tc-t')].map((el) => el.firstChild?.textContent)
    const cards = titles.filter((t) => t !== 'How it works')
    expect(cards).toHaveLength(3)
    expect(cards[0]).toMatch(/^Vision/)
    expect(cards.slice(1).every((t) => /review$/.test(t ?? ''))).toBe(true)
    expect(titles).not.toContain('Agent Canvas')
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.feat-onoff .oo-btn')]
    expect(buttons.map((b) => b.textContent)).toEqual(['On', 'Off'])
    act(() => { buttons[1].click() })
    expect(store.saved.at(-1)).toEqual({ conductorToolsEnabled: false })
    act(() => { buttons[0].click() })
    expect(store.saved.at(-1)).toEqual({ conductorToolsEnabled: true })
  })

  it('the footer names the switch Agent tools, the page\'s name', () => {
    renderStep()
    expect(container.querySelector('.feat-onoff .oo-lbl')!.textContent).toBe('Agent tools')
    expect(container.textContent).not.toMatch(/Built-in Tools/)
  })

  it('with the master off its note names the Agent tools page, not Settings', () => {
    store.settings = { conductorToolsEnabled: false }
    renderStep()
    const note = container.querySelector('.sl-offnote')!
    expect(note.textContent).toContain('Agent tools are off.')
    expect(note.textContent).toContain('Agent tools page')
    expect(note.textContent).not.toMatch(/Settings|General/)
  })
})
