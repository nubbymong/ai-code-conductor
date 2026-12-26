// @vitest-environment jsdom
/** 2.1.3-beta.45, the last page of the short setup: a project folder and one ready assistant; Start waits for a folder
 *  that is there. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

const folderThere = vi.fn(async (dir: string) => dir === '/there')
const openFolder = vi.fn(async (): Promise<string | null> => '/there')
;(globalThis as any).window.electronAPI = { firstSetup: { folderThere }, dialog: { openFolder }, window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { FirstSessionPage, FOLDER_WANTED, FOLDER_ABSENT } = await import('../../../src/renderer/setup/FirstSessionPage')

const TWO = [{ id: 'claude', name: 'Claude Code', account: 'jane@example.com' }, { id: 'codex', name: 'Codex', account: 'jane@example.com' }]
let container: HTMLDivElement
let root: Root
const onStart = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  onStart.mockClear()
  folderThere.mockClear()
  openFolder.mockClear()
  openFolder.mockImplementation(async () => '/there')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const open = async (assistants = TWO) => { await act(async () => { root.render(<FirstSessionPage assistants={assistants} step={7} steps={7} onStart={onStart} />) }); await flush() }
const get = <T extends Element = HTMLElement>(id: string) => container.querySelector<T>(`[data-testid="${id}"]`) as T
const press = async (id: string) => { await act(async () => { get<HTMLButtonElement>(id).click() }); await flush() }
const start = () => get<HTMLButtonElement>('setup-next')
const why = () => get<HTMLElement>('setup-first-why')
const said = () => (why().style.visibility === 'hidden' ? null : why().textContent)
const type = async (value: string) => {
  const input = get<HTMLInputElement>('setup-project-folder')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await flush()
}
const later = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }) }
const radios = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="radio"]'))

describe('the first session', () => {
  it('opens on Browse, with the first ready assistant chosen and Start waiting', async () => {
    await open()
    expect(container.querySelector('h1')!.textContent).toBe('Your first session')
    expect(start().textContent).toBe('Start')
    expect(document.activeElement).toBe(get('setup-project-browse'))
    expect(radios().map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([['Claude Codejane@example.com', 'true'], ['Codexjane@example.com', 'false']])
    expect(said()).toBe(FOLDER_WANTED)
    expect(start().getAttribute('aria-disabled')).toBe('true')
    await press('setup-next')
    expect(onStart).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(get('setup-project-folder'))
  })

  it('shows only the assistants that are ready', async () => {
    await open([TWO[1]])
    expect(radios().map((r) => r.getAttribute('data-pick'))).toEqual(['codex'])
    expect(radios()[0].getAttribute('aria-checked')).toBe('true')
  })

  it('with a folder that is there and no assistant ready, Start says nothing untrue of the folder', async () => {
    await open([])
    await type('/there')
    await later(1000)
    expect(start().getAttribute('aria-disabled')).toBe('true')
    await press('setup-next')
    expect(onStart).not.toHaveBeenCalled()
    expect(said()).toBeNull()
  })

  it('pressed while the folder is still being checked, says nothing of it yet', async () => {
    folderThere.mockImplementationOnce(() => new Promise<boolean>(() => {}))
    await open()
    await type('/there')
    await press('setup-next')
    expect(onStart).not.toHaveBeenCalled()
    expect(said()).toBeNull()
  })

  it('Browse fills the folder and puts the cursor on Start, which makes the session with the chosen assistant', async () => {
    await open()
    await press('setup-project-browse')
    await later(1)
    expect(get<HTMLInputElement>('setup-project-folder').value).toBe('/there')
    expect(said()).toBeNull()
    expect(start().getAttribute('aria-disabled')).toBeNull()
    expect(document.activeElement).toBe(start())
    await press('setup-pick-codex')
    await press('setup-next')
    expect(onStart).toHaveBeenCalledWith({ folder: '/there', providerId: 'codex' })
  })

  it('says a folder that is not there once the typing rests, or at once on Start', async () => {
    await open()
    await type('/gone')
    expect(said()).toBeNull()
    await later(499)
    expect(said()).toBeNull()
    await later(1)
    expect(said()).toBe(FOLDER_ABSENT)
    await type('/gone2')
    expect(said()).toBeNull()
    await press('setup-next')
    expect(said()).toBe(FOLDER_ABSENT)
  })

  it('drops an answer that is for an earlier text', async () => {
    const answers: Array<(ok: boolean) => void> = []
    folderThere.mockImplementation(() => new Promise<boolean>((resolve) => { answers.push(resolve) }))
    await open()
    await type('/the')
    await type('/there')
    await act(async () => { answers[1](true) })
    await act(async () => { answers[0](false) })
    await later(600)
    expect(said()).toBeNull()
    expect(start().getAttribute('aria-disabled')).toBeNull()
    folderThere.mockImplementation(async (dir: string) => dir === '/there')
  })

  it('turns the line to a warning once Start is pressed while held, until the folder is changed', async () => {
    const warned = () => why().classList.contains('why-on')
    await open()
    expect(warned()).toBe(false)
    await press('setup-next')
    expect(said()).toBe(FOLDER_WANTED)
    expect(warned()).toBe(true)
    await type('/gone')
    expect(warned()).toBe(false)
    await press('setup-next')
    expect(warned()).toBe(true)
    await press('setup-project-browse')
    expect(warned()).toBe(false)
    const css = readFileSync(path.resolve(__dirname, '../../../src/renderer/setup/setup.css'), 'utf8')
    expect(css).toContain('.setup-root .setup-fs-why.why-on { color: var(--status-warning); }')
  })

  it('moves between assistants with the arrows', async () => {
    await open()
    radios()[0].focus()
    await act(async () => { radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })) })
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true'])
    expect(document.activeElement).toBe(radios()[1])
    expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0])
    await act(async () => { radios()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })) })
    expect(radios()[0].getAttribute('aria-checked')).toBe('true')
  })
})

describe('a chosen assistant that is no longer ready', () => {
  const checked = () => radios().filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.dataset.pick)

  it('is not changed for another without a press: nothing is chosen, Start is held and the page says to choose', async () => {
    await open()
    await press('setup-project-browse')
    await press('setup-pick-codex')
    await open([TWO[0]])
    expect(checked()).toEqual([])
    expect(start().getAttribute('aria-disabled')).toBe('true')
    expect(said()).toBe('Choose an assistant to start.')
    await press('setup-next')
    expect(onStart).not.toHaveBeenCalled()
    // The one left can still be reached with the keyboard, and pressing it chooses it.
    expect(radios().map((r) => r.tabIndex)).toEqual([0])
    await press('setup-pick-claude')
    expect(said()).toBeNull()
    await press('setup-next')
    expect(onStart).toHaveBeenCalledWith({ folder: '/there', providerId: 'claude' })
  })

  it('is chosen again when it comes back', async () => {
    await open()
    await press('setup-pick-codex')
    await open([TWO[0]])
    await open()
    expect(checked()).toEqual(['codex'])
  })

  it('with no press yet, the first ready one is chosen', async () => {
    await open()
    await open([TWO[1]])
    expect(checked()).toEqual(['codex'])
  })
})
