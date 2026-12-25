// @vitest-environment jsdom
/**
 * The crash page, and the layers of a close beside it (2.1.3-beta.43, FLT43 PR 7).
 *
 * After a crash the page had no minimize, maximize or close and nothing to
 * drag, and with tabs open the first Alt+F4 seemed dead: App still heard the
 * close and opened its question, but the question sat inside the part the crash
 * page had replaced.
 *
 * The boundary JSX is cut out of App.tsx and compiled (Vite's Oxc transform:
 * esbuild does not run under jsdom), so what is run here is what App renders
 * (the technique of app-lifecycle-wiring.test.ts).
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { transformWithOxc } from 'vite'
import * as S from '../shared/claude-screens'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const ssh = vi.hoisted(() => ({
  pending: null as null | { sessionId: string; label: string; host?: string },
  clear: vi.fn(),
  endRemoteAndClose: vi.fn(async () => {}),
  leaveRunningAndClose: vi.fn(),
}))
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({
  useSshCloseStore: (sel: (s: { pending: typeof ssh.pending; clear: () => void }) => unknown) => sel({ pending: ssh.pending, clear: ssh.clear }),
  endRemoteAndClose: ssh.endRemoteAndClose,
  leaveRunningAndClose: ssh.leaveRunningAndClose,
}))

const h = React.createElement
const { default: ErrorBoundary } = await import('../../../src/renderer/components/ErrorBoundary')
const { default: KeepRunningDialog } = await import('../../../src/renderer/components/KeepRunningDialog')
const { default: SshCloseDialog } = await import('../../../src/renderer/components/SshCloseDialog')
const { default: SshEndNoticeDialog } = await import('../../../src/renderer/components/SshEndNoticeDialog')
const { DialogOverlay, DialogPanel, WINDOW_CLOSE_Z } = await import('../../../src/renderer/components/ui/Dialog')
const { ClosingCover } = await import('../../../src/renderer/components/ClosingCover')
const { WINDOW_DRAG_STRIP_CLEARANCE } = await import('../../../src/renderer/components/WindowControls')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSshEndNoticeStore, reportSshEndResult } = await import('../../../src/renderer/stores/sshEndNoticeStore')
const { usePaneOcclusionStore } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
composeRendererProviders()

const APP = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')

/** App's two boundaries, cut out of its source: the app's own, and the one the layers of a close stand in after it. */
function boundaries(): { app: string; layers: string } {
  const end = '</ErrorBoundary>'
  const first = APP.indexOf('<ErrorBoundary>')
  const firstEnd = APP.indexOf(end, first)
  const second = APP.indexOf('<ErrorBoundary>', firstEnd)
  expect(second, 'a second boundary after the app boundary').toBeGreaterThan(-1)
  return { app: APP.slice(first, firstEnd), layers: APP.slice(second, APP.indexOf(end, second) + end.length) }
}

interface LayerState {
  closeDialog: 'close' | 'update' | null
  setCloseDialog?: (v: null) => void
  dialog?: React.ComponentType<any>
}

/** The close layers as App renders them, run with the real components. */
async function closeLayers({ closeDialog, setCloseDialog = vi.fn(), dialog = KeepRunningDialog }: LayerState): Promise<React.ReactElement> {
  const { layers } = boundaries()
  const js = (await transformWithOxc(`const __el = (${layers})`, 'layers.tsx', { jsx: { runtime: 'classic' } })).code
  const scope: Record<string, unknown> = {
    React, ErrorBoundary, SshCloseDialog, KeepRunningDialog: dialog, SshEndNoticeDialog, DialogOverlay, WINDOW_CLOSE_Z, ClosingCover,
    useSessionStore, closeDialog, setCloseDialog, handleSaveAndClose: vi.fn(), handleCloseWithoutSaving: vi.fn(),
    isClosing: false, isUpdating: false, closeSaves: false,
  }
  return new Function(...Object.keys(scope), `${js}\nreturn __el`)(...Object.values(scope)) as React.ReactElement
}

function Boom(): never {
  throw new Error('a render failed')
}

const win = { isMaximized: vi.fn(async () => false), onMaximizedChanged: vi.fn(() => () => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn(), cancelClose: vi.fn() }
let container: HTMLDivElement
let root: Root
let logged: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  Object.values(win).forEach((f) => f.mockClear())
  ;(window as any).electronAPI = { window: win }
  ;(window as any).electronPlatform = 'win32'
  ssh.pending = null
  useSshEndNoticeStore.setState({ notices: [] } as never)
  usePaneOcclusionStore.setState({ overlays: 0 })
  useSessionStore.setState({ sessions: [{ id: 'a', sessionType: 'local', label: 'App Dev' }, { id: 'b', sessionType: 'local', label: 'Docs' }] } as never)
  // The crash is meant: its report is not printed.
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.innerHTML = ''
  logged.mockRestore()
  delete (window as any).electronAPI
  delete (window as any).electronPlatform
})

const byTest = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const crashPages = () => Array.from(document.querySelectorAll('h1')).filter((e) => e.textContent === 'Something went wrong').map((e) => e.parentElement!)
const names = () => Array.from(document.querySelectorAll('[data-testid="window-controls"] button')).map((b) => b.getAttribute('aria-label'))
const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const render = async (el: React.ReactElement) => { await act(async () => { root.render(el) }) }
const escape = async () => { await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) }) }
const tab = async (shiftKey = false) => {
  const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })
  await act(async () => { window.dispatchEvent(e) })
  return e
}
const recoverButton = () => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Try to recover') as HTMLButtonElement
const focused = () => document.activeElement as HTMLElement

describe('the crash page', () => {
  it('has the window\'s three buttons and a strip to drag it by, on a layer that fills the window', async () => {
    await render(h(ErrorBoundary, null, h(Boom)))
    const page = crashPages()[0]
    expect(page.className.split(' ')).toEqual(expect.arrayContaining(['fixed', 'inset-0']))
    expect(page.style.paddingTop).toBe(`${WINDOW_DRAG_STRIP_CLEARANCE}px`)
    expect(byTest('window-drag-strip')).not.toBeNull()
    expect(page.contains(byTest('window-drag-strip'))).toBe(true)
    expect(names()).toEqual(['Minimize window', 'Maximize window', 'Close window'])
    // The native panes are painted by main above all HTML: they step aside for the page.
    expect(usePaneOcclusionStore.getState().overlays).toBe(1)
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Close window"]')!.click() })
    expect(win.close).toHaveBeenCalledTimes(1)
  })

  it('on a Mac draws no buttons of its own: the system\'s are there', async () => {
    ;(window as any).electronPlatform = 'darwin'
    await render(h(ErrorBoundary, null, h(Boom)))
    expect(byTest('window-drag-strip')).not.toBeNull()
    expect(names()).toEqual([])
  })
})

describe('the crash page prints what went wrong once', () => {
  const printed = async (error: Error): Promise<string> => {
    function Throws(): never { throw error }
    await render(h(ErrorBoundary, null, h(Throws)))
    return crashPages()[0].querySelector('pre')!.textContent ?? ''
  }
  const times = (text: string, part: string): number => text.split(part).length - 1

  it('the stack alone when it holds the message, which it begins with', async () => {
    const error = new Error('a render failed')
    error.stack = 'Error: a render failed\n    at Somewhere (page.js:1:1)'
    const text = await printed(error)
    expect(text).toBe(error.stack)
    expect(times(text, 'a render failed')).toBe(1)
  })

  it('both when the stack does not hold the message', async () => {
    const error = new Error('the words of the failure')
    error.stack = 'at Somewhere (page.js:1:1)'
    expect(await printed(error)).toBe('the words of the failure\n\nat Somewhere (page.js:1:1)')
  })

  it('the message alone when there is no stack', async () => {
    const error = new Error('no stack here')
    error.stack = undefined
    expect(await printed(error)).toBe('no stack here')
  })
})

describe('the layers of a close stand beside the app, in a boundary of their own', () => {
  it('App: the four layers, in today\'s order, in a boundary after the app\'s; what covers the window in the app stays in the app\'s', () => {
    const { app, layers } = boundaries()
    const at = ['<SshCloseDialog />', '<KeepRunningDialog', '<SshEndNoticeDialog />', '{isClosing && ('].map((s) => layers.indexOf(s))
    for (const i of at) expect(i).toBeGreaterThan(-1)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    // Those layers and the app's own covering surfaces share one layer (WINDOW_CLOSE_Z), where the later one paints above: a close's stand after.
    for (const s of ['<ResumeWindow', '<RestoringCover', '<OnboardingRun', '<HelloCodexHost']) {
      expect(app, `${s} is in the app's boundary`).toContain(s)
      expect(layers).not.toContain(s)
    }
    for (const s of ['<SshCloseDialog />', '<KeepRunningDialog', '<SshEndNoticeDialog />', '{isClosing && (']) expect(app).not.toContain(s)
  })

  it('Close with tabs open asks the same question over the crash page', async () => {
    const setCloseDialog = vi.fn()
    await render(h(React.Fragment, null, h(ErrorBoundary, null, h(Boom)), await closeLayers({ closeDialog: 'close', setCloseDialog })))
    const page = crashPages()[0]
    const dialog = byTest('close-dialog')!
    expect(dialog).not.toBeNull()
    expect(page.contains(dialog)).toBe(false)
    // The same layer as the crash page, after it: it paints above.
    expect(page.className).toContain(WINDOW_CLOSE_Z)
    expect(dialog.className).toContain(WINDOW_CLOSE_Z)
    expect(follows(page, dialog)).toBe(true)
    expect(dialog.textContent).toContain('Close the app')
    // Both mounted at once: the question has the keyboard, not the page under it.
    expect(focused().textContent).toBe('Keep running')
    await escape()
    expect(setCloseDialog).toHaveBeenCalledWith(null)
    expect(win.cancelClose).toHaveBeenCalledTimes(1)
  })

  it('the end notice still paints above both close dialogs and takes Escape first, over a listener the app added as it mounted', async () => {
    const heard = vi.fn()
    function AppListener(): null {
      React.useEffect(() => {
        const on = (e: KeyboardEvent) => { if (e.key === 'Escape') heard() }
        window.addEventListener('keydown', on, true)
        return () => window.removeEventListener('keydown', on, true)
      }, [])
      return null
    }
    ssh.pending = { sessionId: 's1', label: 'prod box', host: 'u@prod' }
    reportSshEndResult('s1', { outcome: 'container-needs-sudo', container: { engine: 'docker', name: 'web', host: 'h.example' } })
    const setCloseDialog = vi.fn()
    await render(h(React.Fragment, null, h(ErrorBoundary, null, h(AppListener)), await closeLayers({ closeDialog: 'close', setCloseDialog })))
    const notice = byTest('ssh-end-notice')!
    expect(follows(byTest('ssh-close-dialog')!, byTest('close-dialog')!)).toBe(true)
    expect(follows(byTest('close-dialog')!, notice)).toBe(true)
    await escape()
    expect(heard).not.toHaveBeenCalled()
    expect(setCloseDialog).not.toHaveBeenCalled()
  })

  it('a layer of a close that fails shows its own crash page over the app, which stays', async () => {
    await render(h(React.Fragment, null, h(ErrorBoundary, null, h('div', { 'data-testid': 'the-app' })), await closeLayers({ closeDialog: 'close', dialog: Boom })))
    expect(byTest('the-app')).not.toBeNull()
    const page = crashPages()[0]
    expect(follows(byTest('the-app')!, page)).toBe(true)
    expect(page.className).toContain(WINDOW_CLOSE_Z)
    expect(names()).toEqual(['Minimize window', 'Maximize window', 'Close window'])
  })
})

describe('the crash page has the keyboard, as every surface that covers the window does', () => {
  it('over a live app, after a layer of a close fails: the focus is on Try to recover, Tab stays on the page, and nothing behind takes the keys', async () => {
    // The live app holds an open dialog too: the page is on the layer above it, so it keeps Tab all the same.
    const left = h(DialogOverlay, null, h(DialogPanel, { ariaLabel: 'Left open', children: h('input', { 'data-testid': 'a-dialog-field' }) }))
    const app = h(ErrorBoundary, null, h('textarea', { 'data-testid': 'a-field' }), left)
    await render(h(React.Fragment, null, app, await closeLayers({ closeDialog: null })))
    byTest('a-field')!.focus()
    expect(focused()).toBe(byTest('a-field'))
    await render(h(React.Fragment, null, app, await closeLayers({ closeDialog: 'close', dialog: Boom })))
    const page = crashPages()[0]
    expect(focused()).toBe(recoverButton())
    // What the terminals, the paste chord and the browser pane's Escape handlers ask before they take a key or the focus.
    expect(Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]'))).toContain(page)
    expect(byTest('a-dialog-field'), 'the dialog the app left open is still there').not.toBeNull()
    // From the last stop round to the first, and back: never out into the app.
    const on = await tab()
    expect(on.defaultPrevented).toBe(true)
    expect(focused().getAttribute('aria-label')).toBe('Minimize window')
    await tab(true)
    expect(focused()).toBe(recoverButton())
  })

  it('a close question over the crash page takes Tab and Escape first, whether it opens before the crash or after it', async () => {
    const setCloseDialog = vi.fn()
    const layers = await closeLayers({ closeDialog: 'close', setCloseDialog })
    const shown = async (appChild: React.ReactElement, l: React.ReactElement) => { await render(h(React.Fragment, null, h(ErrorBoundary, null, appChild), l)) }
    const holdsTheKeys = async () => {
      const dialog = byTest('close-dialog')!
      expect(dialog.contains(focused())).toBe(true)
      expect(focused().textContent).toBe('Keep running')
      const on = await tab()
      expect(on.defaultPrevented).toBe(true)
      expect(dialog.contains(focused())).toBe(true)
      expect(focused().textContent).toBe('Close all')
      await tab(true)
      expect(focused().textContent).toBe('Keep running')
    }
    // Already standing when the app fails: the page does not take the keyboard from it.
    await shown(h('div'), layers)
    await shown(h(Boom), layers)
    expect(crashPages()).toHaveLength(1)
    await holdsTheKeys()
    await escape()
    expect(setCloseDialog).toHaveBeenCalledTimes(1)
    // Asked after the crash: it opens over the page with the keyboard.
    act(() => { root.unmount() })
    root = createRoot(container)
    await shown(h(Boom), await closeLayers({ closeDialog: null }))
    expect(focused()).toBe(recoverButton())
    await shown(h(Boom), layers)
    await holdsTheKeys()
    await escape()
    expect(setCloseDialog).toHaveBeenCalledTimes(2)
  })
})

describe('Go to tab, from a close question over the crash page', () => {
  it('closes the question and the page tries to recover, so the tab is seen; if the app fails again its page stands again', async () => {
    // A tab that holds background tasks is a row of the question, with Go to tab.
    const rule = S.plain(String.fromCharCode(0x2500).repeat(100))
    const prompt = String.fromCharCode(0x276f)
    const screen = [S.plain(prompt + ' add a script'), S.plain(''), rule, S.plain(prompt), rule, S.plain('  ? for shortcuts   2 background tasks'), S.plain('')]
    const unregister = registerScreenReader('a', () => screen as never)
    useSessionStore.setState({ sessions: [{ id: 'a', sessionType: 'local', provider: 'claude', label: 'App Dev' }] } as never)
    let broken = true
    function App(): React.ReactElement {
      if (broken) throw new Error('a render failed')
      return h('div', { 'data-testid': 'the-app' })
    }
    try {
      const setCloseDialog = vi.fn()
      await render(h(React.Fragment, null, h(ErrorBoundary, null, h(App)), await closeLayers({ closeDialog: 'close', setCloseDialog })))
      const goTo = () => act(async () => { byTest('keep-running-row-goto')!.click() })
      await goTo()
      expect(setCloseDialog).toHaveBeenLastCalledWith(null)
      expect(win.cancelClose).toHaveBeenCalledTimes(1)
      expect(crashPages()).toHaveLength(1)
      broken = false
      await goTo()
      expect(crashPages()).toHaveLength(0)
      expect(byTest('the-app')).not.toBeNull()
    } finally {
      unregister()
    }
  })
})
