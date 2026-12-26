// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, page four of the short setup: what is kept, the data folder changed in place, and what can wait. The
 * page the setup is on is written to disk before another folder is taken, and a folder that cannot be used is said.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

const DIR = 'C:\\Users\\jane\\AppData\\Local\\AI Dev Conductor'
const NEW = 'D:\\Data\\Conductor'
const UNUSABLE = 'The app cannot write to this folder. Choose another one.'

const calls: string[] = []
let folderAnswer: Record<string, unknown>
const firstSetup = {
  folder: vi.fn(async () => folderAnswer),
  chooseFolder: vi.fn(async (): Promise<string | null> => NEW),
  useFolder: vi.fn(async (dir: string): Promise<any> => { calls.push(`useFolder ${dir}`); return { ok: true, restart: true } }),
}
;(globalThis as any).window.electronAPI = { firstSetup, window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { KeepsPage } = await import('../../../src/renderer/setup/KeepsPage')

let container: HTMLDivElement
let root: Root
const onNext = vi.fn()
const onBack = vi.fn()
const savePage = vi.fn(async () => { calls.push('savePage'); return true })

beforeEach(() => {
  calls.length = 0
  folderAnswer = { dir: DIR, isDefault: true, canChange: true }
  for (const f of [onNext, onBack, savePage, firstSetup.folder, firstSetup.chooseFolder, firstSetup.useFolder]) f.mockClear()
  savePage.mockImplementation(async () => { calls.push('savePage'); return true })
  firstSetup.useFolder.mockImplementation(async (dir: string) => { calls.push(`useFolder ${dir}`); return { ok: true, restart: true } })
  firstSetup.chooseFolder.mockImplementation(async () => NEW)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() }) }
const open = async () => {
  await act(async () => { root.render(<KeepsPage step={4} steps={7} onNext={onNext} onBack={onBack} savePage={savePage} />) })
  await flush()
}
const get = <T extends Element = HTMLElement>(id: string) => container.querySelector<T>(`[data-testid="${id}"]`) as T
const press = async (id: string) => { await act(async () => { get<HTMLButtonElement>(id).click() }); await flush() }
const type = async (value: string) => {
  const input = get<HTMLInputElement>('setup-folder-input')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const key = async (k: string) => {
  await act(async () => { get('setup-folder-input').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
  await flush()
}
const next = () => get<HTMLButtonElement>('setup-next')

describe('what the app keeps', () => {
  it('says what stays here, shows the data folder, and only tells of GitHub and other machines', async () => {
    await open()
    expect(container.querySelector('h1')!.textContent).toBe('What the app keeps')
    expect(container.querySelector('.setup-yo-main h2')!.textContent).toBe('Kept on this computer')
    expect(Array.from(container.querySelectorAll('.setup-yo-chip')).map((c) => c.textContent)).toEqual(['Configs', 'Transcripts', 'Usage figures'])
    expect(container.querySelector('.setup-yo-none')!.textContent).toBe('The app sends none of it to us.')
    expect(get('setup-folder-value').textContent).toBe(DIR)
    expect(Array.from(container.querySelectorAll('.setup-yo-l h2')).map((c) => c.textContent)).toEqual(['GitHub', 'Other machines'])
    expect(Array.from(container.querySelectorAll('.setup-yo-tag')).map((c) => c.textContent)).toEqual(['Later', 'Later'])
    expect(container.querySelectorAll('.setup-yo-later button, .setup-yo-later input')).toHaveLength(0)
  })

  it('has no Change where the folder cannot be moved', async () => {
    folderAnswer = { dir: DIR, isDefault: true, canChange: false }
    await open()
    expect(get('setup-folder-change')).toBeNull()
  })

  it('Change opens the folder in place, and Done with it unchanged asks nothing of main', async () => {
    await open()
    await press('setup-folder-change')
    expect(get<HTMLInputElement>('setup-folder-input').value).toBe(DIR)
    expect(get('setup-folder-change').textContent).toBe('Done')
    await press('setup-folder-change')
    expect(get('setup-folder-input')).toBeNull()
    expect(calls).toEqual([])
  })

  it('writes the page to disk, and only when that is done takes the other folder', async () => {
    let written!: () => void
    savePage.mockImplementation(() => new Promise<boolean>((resolve) => { written = () => { calls.push('savePage done'); resolve(true) } }))
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-folder-change')
    expect(firstSetup.useFolder).not.toHaveBeenCalled()
    await act(async () => { written() })
    await flush()
    expect(calls).toEqual(['savePage done', `useFolder ${NEW}`])
  })

  it('takes no folder when the page could not be written', async () => {
    savePage.mockImplementation(async () => false)
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-folder-change')
    expect(firstSetup.useFolder).not.toHaveBeenCalled()
    expect(get('setup-folder-error').textContent).toBe('The choice could not be saved. Try again.')
  })

  it('stays on the page, holding Next, for a folder main refuses', async () => {
    firstSetup.useFolder.mockImplementation(async () => ({ ok: false, why: 'not-usable' }))
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-next')
    expect(onNext).not.toHaveBeenCalled()
    expect(get('setup-folder-error').textContent).toBe(UNUSABLE)
    expect(next().getAttribute('aria-disabled')).toBe('true')
    // Typing again takes the words away and frees Next.
    await type(`${NEW}2`)
    expect(get('setup-folder-error')).toBeNull()
    expect(next().getAttribute('aria-disabled')).toBeNull()
  })

  it.each([
    ['not-full-path', UNUSABLE],
    ['not-empty', 'That folder has files in it. Choose an empty one.'],
    ['not-saved', 'The choice could not be saved. Try again.'],
    ['not-in-setup', 'The choice could not be saved. Try again.'],
  ])('says why main answered %s', async (why, words) => {
    firstSetup.useFolder.mockImplementation(async () => ({ ok: false, why }))
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-folder-change')
    expect(get('setup-folder-error').textContent).toBe(words)
  })

  it('an empty field asks for a folder', async () => {
    await open()
    await press('setup-folder-change')
    await type('  ')
    await press('setup-folder-change')
    expect(get('setup-folder-error').textContent).toBe('Choose a folder.')
    expect(firstSetup.useFolder).not.toHaveBeenCalled()
  })

  it('shows, after the restart, that the chosen folder was not moved to, and goes on from there', async () => {
    folderAnswer = { dir: DIR, isDefault: true, canChange: true, notMoved: 'copy-failed' }
    await open()
    expect(get('setup-folder-error').textContent).toBe(UNUSABLE)
    expect(next().getAttribute('aria-disabled')).toBeNull()
    await press('setup-next')
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('Browse puts the chosen folder in the field; Escape puts the old one back; Enter is Done', async () => {
    await open()
    await press('setup-folder-change')
    await press('setup-folder-browse')
    expect(get<HTMLInputElement>('setup-folder-input').value).toBe(NEW)
    await key('Escape')
    expect(get('setup-folder-input')).toBeNull()
    expect(get('setup-folder-value').textContent).toBe(DIR)
    expect(calls).toEqual([])
    await press('setup-folder-change')
    await type(NEW)
    await key('Enter')
    expect(calls).toEqual(['savePage', `useFolder ${NEW}`])
  })

  it('Back with a new folder typed takes it first, as Next does', async () => {
    firstSetup.useFolder.mockImplementation(async (dir: string) => { calls.push(`useFolder ${dir}`); return { ok: true, restart: false } })
    onBack.mockImplementationOnce(() => { calls.push('back') })
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-back')
    expect(calls).toEqual(['savePage', `useFolder ${NEW}`, 'back'])
  })

  it('Back stays on the page for a folder main refuses, and says why', async () => {
    firstSetup.useFolder.mockImplementation(async () => ({ ok: false, why: 'not-usable' }))
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-back')
    expect(onBack).not.toHaveBeenCalled()
    expect(get('setup-folder-error').textContent).toBe(UNUSABLE)
  })

  it('Back with the folder as it was goes back at once', async () => {
    await open()
    await press('setup-folder-change')
    await press('setup-back')
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(calls).toEqual([])
  })

  it('Back waits while the folder is being saved', async () => {
    firstSetup.useFolder.mockImplementation(() => new Promise<never>(() => {}))
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-folder-change')
    await press('setup-back')
    expect(onBack).not.toHaveBeenCalled()
  })

  it('takes nothing more while the app is restarting', async () => {
    await open()
    await press('setup-folder-change')
    await type(NEW)
    await press('setup-folder-change')
    expect(get<HTMLInputElement>('setup-folder-input').disabled).toBe(true)
    await press('setup-next')
    expect(onNext).not.toHaveBeenCalled()
    expect(firstSetup.useFolder).toHaveBeenCalledTimes(1)
  })
})
