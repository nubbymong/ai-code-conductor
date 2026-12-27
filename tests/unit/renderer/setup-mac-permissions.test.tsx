// @vitest-environment jsdom
/** 2.1.3-beta.45, the Mac's permissions page of the short setup: Screen Recording through main's one permission module,
 *  and a restart that comes back to this page. */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { MAC_FILE_NAME } from '../../../src/shared/app-name'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.electronPlatform = 'darwin'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

const calls: string[] = []
let answer: { state: string; older: boolean }
const firstSetup = {
  screen: vi.fn(async () => answer),
  askScreen: vi.fn(async () => { calls.push('askScreen'); return { ...answer, state: 'asked' } }),
  openScreenSettings: vi.fn(async () => { calls.push('openScreenSettings') }),
  reopen: vi.fn(async () => { calls.push('reopen') }),
}
;(globalThis as any).window.electronAPI = { firstSetup, window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { MacPage } = await import('../../../src/renderer/setup/MacPage')

let container: HTMLDivElement
let root: Root
const onNext = vi.fn()
const savePage = vi.fn(async () => { calls.push('savePage'); return true })
beforeEach(() => {
  calls.length = 0
  answer = { state: 'none', older: false }
  onNext.mockClear()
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
const open = async () => {
  await act(async () => { root.render(<MacPage step={6} steps={8} onNext={onNext} savePage={savePage} />) })
  await flush()
}
const get = <T extends Element = HTMLElement>(id: string) => container.querySelector<T>(`[data-testid="${id}"]`) as T
const act_ = async () => { await act(async () => { get<HTMLButtonElement>('setup-perm-act').click() }); await flush() }
// The name the list in System Settings shows is the app's file name.
const HOW = 'Switch on ' + MAC_FILE_NAME + ' under Screen & System Audio Recording, then quit and reopen the app. Setup comes back to this page.'

describe('the permissions page', () => {
  it('says what can be allowed now, with the other two only told', async () => {
    await open()
    expect(container.querySelector('h1')!.textContent).toBe('Permissions on this Mac')
    expect(get('setup-line').textContent).toBe('macOS asks before an app may do these.Only Screen recording can be allowed now. You can skip it: only Snap needs it.')
    expect(Array.from(container.querySelectorAll('.setup-nm')).map((e) => e.textContent)).toEqual(['Screen recording', 'Local network', 'Desktop, Documents and Downloads'])
    expect(get('setup-perm-state').textContent).toBe('Not allowed yet')
    expect(get('setup-perm-act').textContent).toBe('Allow')
    expect(container.textContent).toContain('Asked at your first connection')
    expect(container.textContent).toContain('Asked at your first session there')
    expect(container.textContent).not.toContain(HOW)
  })

  it('Allow asks macOS, then offers System Settings, then quit and reopen, which saves the page first', async () => {
    await open()
    await act_()
    expect(calls).toEqual(['askScreen'])
    expect(get('setup-perm-act').textContent).toBe('Open System Settings')
    expect(container.textContent).toContain(HOW)
    await act_()
    expect(calls).toEqual(['askScreen', 'openScreenSettings'])
    expect(get('setup-perm-act').textContent).toBe('Quit and reopen')
    await act_()
    expect(calls).toEqual(['askScreen', 'openScreenSettings', 'savePage', 'reopen'])
  })

  it('after the restart with the switch still off, offers System Settings again', async () => {
    answer = { state: 'asked', older: false }
    await open()
    expect(get('setup-perm-act').textContent).toBe('Open System Settings')
    expect(calls).toEqual([])
  })

  it('allowed shows a tick and no button, and the line about it goes', async () => {
    answer = { state: 'allowed', older: false }
    await open()
    expect(get('setup-perm-allowed').getAttribute('aria-label')).toBe('Allowed')
    expect(get('setup-perm-act')).toBeNull()
    expect(get('setup-perm-state')).toBeNull()
    expect(get<HTMLElement>('setup-perm-lead').style.visibility).toBe('hidden')
  })

  it('a policy leaves nothing to press and says who can', async () => {
    answer = { state: 'blocked', older: false }
    await open()
    expect(get('setup-perm-state').textContent).toBe('Blocked')
    expect(get('setup-perm-act')).toBeNull()
    expect(container.textContent).toContain('A policy on this Mac blocks it. Whoever manages this Mac can allow it.')
    expect(get('setup-perm-lead').textContent).toBe('You can go on: only Snap needs Screen recording.')
  })

  it('macOS 13 names its own pane and has no local network row', async () => {
    answer = { state: 'asked', older: true }
    await open()
    expect(get('setup-perm-network')).toBeNull()
    expect(container.textContent).toContain('under Screen Recording, then quit and reopen')
  })

  it('never holds Next: it can all be left for later', async () => {
    await open()
    expect(get('setup-next').getAttribute('aria-disabled')).toBeNull()
    await act(async () => { get<HTMLButtonElement>('setup-next').click() })
    expect(onNext).toHaveBeenCalledTimes(1)
  })
})
