// @vitest-environment jsdom
/** 2.1.3-beta.45, the name of this computer in the short setup: filled in, must not be empty, saved in Settings. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
const computerName = vi.fn(async () => 'STUDIO-PC')
const save = vi.fn(async () => true)
;(globalThis as any).window.electronAPI = { firstSetup: { computerName }, config: { save }, window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { NamePage } = await import('../../../src/renderer/setup/NamePage')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')

let container: HTMLDivElement
let root: Root
const onNext = vi.fn()
beforeEach(() => {
  onNext.mockClear()
  computerName.mockClear()
  save.mockClear()
  computerName.mockImplementation(async () => 'STUDIO-PC')
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const open = async () => { await act(async () => { root.render(<NamePage step={6} steps={7} onNext={onNext} />) }); await flush() }
const field = () => container.querySelector<HTMLInputElement>('[data-testid="setup-computer-name"]')!
const next = () => container.querySelector<HTMLButtonElement>('[data-testid="setup-next"]')!
const type = async (value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const shown = () => Array.from(container.querySelectorAll('.setup-nw-name')).map((e) => e.textContent)

describe('name this computer', () => {
  it('is filled in with the computer\'s own name, focused and selected, and shown where the app shows it', async () => {
    await open()
    expect(container.querySelector('h1')!.textContent).toBe('Name this computer')
    expect(field().value).toBe('STUDIO-PC')
    expect(document.activeElement).toBe(field())
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 9])
    expect(shown()).toEqual(['STUDIO-PC', 'STUDIO-PC'])
    expect(Array.from(container.querySelectorAll('figcaption')).map((e) => e.textContent)).toEqual(['In each session\'s header', 'On the Machines page'])
  })

  it('is in the blue of words on a wash, as drawn, in both previews and both themes', () => {
    const css = readFileSync(path.resolve(__dirname, '../../../src/renderer/setup/setup.css'), 'utf8')
    expect(css).toContain('.setup-root .setup-nw .setup-nw-name { color: var(--text-on-brand-wash);')
    // The token is defined for both themes.
    const tokens = readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(tokens.match(/^\s*--text-on-brand-wash:/gm)!.length).toBeGreaterThanOrEqual(2)
  })

  it('cannot be left empty', async () => {
    await open()
    await type('   ')
    expect(next().getAttribute('aria-disabled')).toBe('true')
    expect((container.querySelector('#setup-name-why') as HTMLElement).style.visibility).toBe('')
    await act(async () => { next().click() })
    await flush()
    expect(onNext).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(shown()).toEqual([' ', ' '])
  })

  it('saves what is typed, without the spaces around it, and goes on; Enter does the same', async () => {
    await open()
    await type('  Jane PC ')
    await act(async () => { next().click() })
    await flush()
    expect(useSettingsStore.getState().settings.localMachineName).toBe('Jane PC')
    expect(save).toHaveBeenCalledWith('settings', expect.objectContaining({ localMachineName: 'Jane PC' }))
    expect(onNext).toHaveBeenCalledTimes(1)
    await act(async () => { field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    await flush()
    expect(onNext).toHaveBeenCalledTimes(2)
  })

  it('keeps a name already saved, and asks the computer for none', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, localMachineName: 'Laptop' } })
    await open()
    expect(field().value).toBe('Laptop')
    expect(computerName).not.toHaveBeenCalled()
  })

  it('does not put the computer\'s name over what the person typed before it arrived', async () => {
    let answer!: (name: string) => void
    computerName.mockImplementation(() => new Promise<string>((resolve) => { answer = resolve }))
    await open()
    await type('Mine')
    await act(async () => { answer('STUDIO-PC') })
    expect(field().value).toBe('Mine')
  })
})
