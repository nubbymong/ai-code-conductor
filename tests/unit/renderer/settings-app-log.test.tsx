// @vitest-environment jsdom
// Settings, General, App log: one button that opens the folder app.log is in, and no switch.
// A debugMode an earlier build saved is not read, and the next save writes none.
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

const openFolder = vi.fn(async () => 'logs')
const save = vi.fn(async (_key: string, _data: unknown) => true)
;(window as any).electronAPI = {
  accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
  debug: { openFolder },
  config: { save },
  logs2: { storage: vi.fn(async () => ({ bytes: 0, conversations: 0, ready: true, older: { 365: 0, 90: 0, 30: 0 } })), onNewMessages: vi.fn(() => () => {}) },
}
;(Element.prototype as any).scrollIntoView = () => {}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  openFolder.mockClear()
  save.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

async function card(title: string): Promise<HTMLElement> {
  await act(async () => { root.render(<SettingsPage initialTab="general" />) })
  const found = Array.from(container.querySelectorAll<HTMLElement>('.settings-card')).find((c) => c.firstElementChild?.textContent === title)
  if (!found) throw new Error('no card ' + title)
  return found
}

describe('Settings, General, App log', () => {
  it('is one button, Open logs folder, which asks main to open it, and no switch', async () => {
    const section = await card('App log')
    const buttons = Array.from(section.querySelectorAll('button'))
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(['Open logs folder'])
    expect(section.querySelectorAll('input, select, [role="switch"]')).toHaveLength(0)
    await act(async () => { buttons[0].click() })
    expect(openFolder).toHaveBeenCalledTimes(1)
    expect(container.textContent).not.toMatch(/Verbose|Debug Logging/)
  })

  it('a saved debugMode is not read, and the next save writes none', async () => {
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, debugMode: true } as never)
    expect('debugMode' in useSettingsStore.getState().settings).toBe(false)
    await useSettingsStore.getState().updateSettings({ terminalFontSize: 15 })
    const written = save.mock.calls.filter(([key]) => key === 'settings').map(([, data]) => data as object)
    expect(written.length).toBeGreaterThan(0)
    for (const data of written) expect('debugMode' in data).toBe(false)
  })
})
