// @vitest-environment jsdom
// #875: Settings, General, Terminal. Under each switch that does not reach every
// assistant in use, one line says which it reaches and what the others do instead,
// from each assistant's package; the page names none itself. The stored keys, the
// order of the switches and their defaults are unchanged.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})

// The real rule, watched: the line's names are joined by it and by nothing of its own.
vi.mock('../../../src/shared/host-accounts', async (original) => {
  const real = await original<typeof import('../../../src/shared/host-accounts')>()
  return { ...real, joinNames: vi.fn(real.joinNames) }
})

const save = vi.fn(async (_key: string, _data: unknown) => true)
;(window as any).electronAPI = {
  accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
  debug: { openFolder: vi.fn(async () => 'logs') },
  config: { save },
  logs2: { storage: vi.fn(async () => ({ bytes: 0, conversations: 0, ready: true, older: { 365: 0, 90: 0, 30: 0 } })), onNewMessages: vi.fn(() => () => {}) },
}
;(window as any).electronPlatform = 'win32'
;(Element.prototype as any).scrollIntoView = () => {}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { registerRendererProvider, _resetRendererProviderRegistryForTest, terminalSettingReach } = await import('../../../src/renderer/providers/core')
const { claudeDescriptor } = await import('../../../src/renderer/providers/claude')
const { joinNames } = await import('../../../src/shared/host-accounts')

const SWITCHES = ['classicTerminalCopyPaste', 'clickableQuestions', 'disableBackgroundTasks', 'startClaudeInPowerShell']
const LINES: Record<string, string> = {
  classicTerminalCopyPaste: 'Claude Code only. Codex takes the mouse itself, unless its own /tui is set to Scrollback.',
  clickableQuestions: 'Claude Code only. Codex has no clickable answers.',
  disableBackgroundTasks: 'Claude Code only. Codex does not move a session into the background; background commands run as before.',
  startClaudeInPowerShell: 'Claude Code only. Codex starts directly.',
}

let container: HTMLDivElement
let root: Root
/** The settings as a user with these assistants on has them: a Codex choice
 *  counts only once it was answered (the store drops it otherwise). */
const inUse = (claudeEnabled: boolean, codexEnabled: boolean) =>
  useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, claudeEnabled, codexEnabled, codexAnswered: true })

beforeEach(() => {
  save.mockClear()
  _resetRendererProviderRegistryForTest()
  composeRendererProviders()
  inUse(true, true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

async function terminalCard(): Promise<HTMLElement> {
  await act(async () => { root.render(<SettingsPage initialTab="general" />) })
  const found = Array.from(container.querySelectorAll<HTMLElement>('.settings-card')).find((c) => c.firstElementChild?.textContent === 'Terminal')
  if (!found) throw new Error('no Terminal card')
  return found
}

const lines = (card: HTMLElement) => Array.from(card.querySelectorAll<HTMLElement>('[data-testid^="terminal-reach-"]'))
const rowOf = (card: HTMLElement, setting: string) => card.querySelector<HTMLElement>(`[data-testid="terminal-reach-${setting}"]`)!.closest('label')!

describe('Settings, Terminal: which assistants a switch reaches', () => {
  it('says it under each of the four switches, in their order, with one look, and under no other', async () => {
    const found = lines(await terminalCard())
    expect(found.map((l) => l.dataset.testid)).toEqual(SWITCHES.map((s) => `terminal-reach-${s}`))
    for (const [i, line] of found.entries()) expect(line.textContent).toBe(LINES[SWITCHES[i]])
    expect(new Set(found.map((l) => l.className)).size).toBe(1)
    expect(found[0].className).not.toMatch(/text-(blue|green|red|yellow|peach|mauve)|bg-/)
  })

  it('the four switches keep their defaults, and the page names no assistant in them but in that line', async () => {
    const card = await terminalCard()
    expect(SWITCHES.map((s) => rowOf(card, s).querySelector('input')!.checked)).toEqual([true, false, true, false])
    for (const setting of SWITCHES) {
      const row = rowOf(card, setting)
      const own = row.textContent!.replace(LINES[setting], '')
      expect(own).not.toMatch(/Claude|Codex|\d+\.\d+\.\d+/)
    }
  })

  it('each of the four switches has one help sentence at most, besides the line on who it reaches', async () => {
    const card = await terminalCard()
    for (const setting of SWITCHES) {
      const help = Array.from(rowOf(card, setting).querySelectorAll<HTMLElement>('span.block:not([data-testid])'))
      const sentences = help.flatMap((s) => s.textContent!.split(/\.(?:\s|$)/).filter(Boolean))
      expect({ setting, one: help.length <= 1 && sentences.length <= 1 }).toEqual({ setting, one: true })
    }
  })

  it('the copy and paste switch says what it does, and saves the same key', async () => {
    const card = await terminalCard()
    const row = rowOf(card, 'classicTerminalCopyPaste')
    expect(row.textContent).toContain('Select and right-click to copy, instead of the assistant taking the mouse')
    expect(card.textContent).not.toMatch(/Classic terminal/i)
    await act(async () => { row.querySelector('input')!.click() })
    expect(save.mock.calls.filter(([key]) => key === 'settings').at(-1)![1]).toMatchObject({ classicTerminalCopyPaste: false })
  })

  it('says nothing under a switch that reaches every assistant the app has', async () => {
    _resetRendererProviderRegistryForTest()
    registerRendererProvider(claudeDescriptor)
    expect(lines(await terminalCard())).toEqual([])
  })
})

describe('Settings, Terminal: only an assistant in use that is not reached brings the line', () => {
  it('Claude Code only: all four reach it, so nothing is said', async () => {
    inUse(true, false)
    expect(lines(await terminalCard())).toEqual([])
  })

  it('Codex only: each switch that does not reach it still says so', async () => {
    inUse(false, true)
    expect(lines(await terminalCard()).map((l) => l.textContent)).toEqual(SWITCHES.map((s) => LINES[s]))
  })

  it('both: each of the four says which it reaches', async () => {
    expect(lines(await terminalCard()).map((l) => l.textContent)).toEqual(SWITCHES.map((s) => LINES[s]))
  })

  it('the lines come and go with the choice, the page left open', async () => {
    inUse(true, false)
    const card = await terminalCard()
    expect(lines(card)).toHaveLength(0)
    await act(async () => { inUse(true, true) })
    expect(lines(card)).toHaveLength(SWITCHES.length)
    await act(async () => { inUse(true, false) })
    expect(lines(card)).toHaveLength(0)
  })
})

describe('terminalSettingReach', () => {
  const no = { instead: 'starts directly' }
  it('is empty where every assistant is reached', () => {
    expect(terminalSettingReach([{ name: 'Claude Code', answer: true }, { name: 'Kite', answer: true }])).toBe('')
    expect(terminalSettingReach([])).toBe('')
  })

  it('names those reached, then each other one and what it does instead', () => {
    expect(terminalSettingReach([{ name: 'Claude Code', answer: true }, { name: 'Codex', answer: no }, { name: 'Kite', answer: true }]))
      .toBe('Claude Code and Kite only. Codex starts directly.')
    expect(terminalSettingReach([{ name: 'A', answer: true }, { name: 'B', answer: true }, { name: 'C', answer: true }, { name: 'D', answer: no }]))
      .toBe('A, B and C only. D starts directly.')
  })

  it('joins the names by the one rule every list of the app is joined by', () => {
    vi.mocked(joinNames).mockClear()
    terminalSettingReach([{ name: 'A', answer: true }, { name: 'B', answer: true }, { name: 'C', answer: no }])
    expect(joinNames).toHaveBeenCalledWith(['A', 'B'])
  })

  it('says only what each does where none is reached', () => {
    expect(terminalSettingReach([{ name: 'Codex', answer: no }])).toBe('Codex starts directly.')
  })
})
