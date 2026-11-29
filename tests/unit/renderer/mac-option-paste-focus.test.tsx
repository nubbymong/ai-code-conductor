// @vitest-environment jsdom
/**
 * The outside image paste (useKeyboardShortcuts.ts) leaves a press that
 * belongs to where it was pressed (2.1.3-beta.21 final read, F-2).
 *
 * The paste branch is a bubbling window listener. On a Mac, with
 * macOptionIsMeta off, xterm 6.0.0 leaves Option+letter to the browser
 * (CoreBrowserTerminal.ts _isThirdLevelShift: it returns true, no
 * stopPropagation), so Option+V pressed in a terminal reaches the window; and
 * since phase 3 the paste matcher takes Option+V by its physical key there.
 * The branch then pasted as if the focus were outside:
 *  - in a focused tab on the old SSH path it saved the picture and typed the
 *    fetch request and Enter (against Q9 and the Feature Guide: with the
 *    focus in the terminal Alt+V is the terminal's own key);
 *  - in a focused plain terminal it sent ESC v, where beta.20 typed the
 *    character;
 *  - in any text field it swallowed the character and pasted into the active
 *    session.
 * Now:
 *  - a press inside a terminal (.xterm) is never the outside paste, on any OS
 *    (on Windows and Linux xterm consumes Alt+V, so it never got here; a
 *    terminal whose CLI takes the paste has its own capture handler,
 *    terminalKeybindings.ts, pinned in mac-option-paste-key.test.ts);
 *  - on a Mac, a press in a text field stays the field's own;
 *  - with the focus outside the terminal and the fields, Option+V still
 *    pastes on a Mac, and on Windows and Linux Alt+V in a field still pastes,
 *    as in beta.20.
 * Red on 444847cc: every Option+V above pasted (paste:imageKey called, ESC v
 * written). Mutants this must catch: the terminal check dropped; the field
 * check dropped; the field check made to apply on every OS.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({
  writes: [] as Array<[string, string]>,
  sendFetchRequestFor: vi.fn(),
  pasteImageByPathRoute: vi.fn(async (..._a: unknown[]) => {}),
}))
vi.mock('../../../src/renderer/onboarding/gate', () => ({ deriveOnboarding: () => ({ due: false, steps: [] }) }))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: (id: string, data: string) => { h.writes.push([id, data]) } }))
vi.mock('../../../src/renderer/utils/imageTransfer', () => ({
  sendImageToSession: vi.fn(),
  sendImageToCodexSession: vi.fn(),
  sendFetchRequestFor: h.sendFetchRequestFor,
  pasteImageByPathRoute: h.pasteImageByPathRoute,
}))

const { useKeyboardShortcuts } = await import('../../../src/renderer/hooks/useKeyboardShortcuts')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { DEFAULT_SHORTCUTS } = await import('../../../src/renderer/utils/shortcuts')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { PasteKeyResult } from '../../../src/shared/clipboard-paste'

/** Option+V on a Mac, US layout: the square root sign, the V key, Option. */
const OPTION_V: KeyboardEventInit = { key: '√', code: 'KeyV', altKey: true }
/** Alt+V on Windows and Linux. */
const ALT_V: KeyboardEventInit = { key: 'v', code: 'KeyV', altKey: true }

function session(id: string, extra: Partial<Session> = {}): Session {
  return { id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...extra } as Session
}
const CLAUDE = session('cl1')
const OLD_SSH = session('ss1', { sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u' } } as Partial<Session>)
const PLAIN = session('sh1', { shellOnly: true } as Partial<Session>)

function Host() {
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  useKeyboardShortcuts(activeSessionId, () => {}, () => {}, 'sessions', [], () => {})
  return null
}

let container: HTMLDivElement
let root: Root
let imageKey: ReturnType<typeof vi.fn>
let answer: PasteKeyResult
let placed: HTMLElement[] = []

beforeEach(() => {
  h.writes = []
  h.sendFetchRequestFor.mockReset()
  h.pasteImageByPathRoute.mockClear()
  answer = { outcome: 'sent' }
  imageKey = vi.fn(async () => answer)
  ;(window as any).electronAPI = { clipboard: { saveImage: vi.fn(async () => ({ path: 'x' })) }, paste: { imageKey } }
  ;(window as any).electronPlatform = 'darwin'
  useSettingsStore.setState({ settings: { keyboardShortcuts: DEFAULT_SHORTCUTS } as any })
  usePasteHintStore.setState({ hints: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  for (const el of placed) el.remove()
  placed = []
  ;(window as any).electronPlatform = undefined
})

const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() }) }

/** An element to press in: a terminal's helper textarea inside .xterm, a
 *  text field, or a plain button outside both. */
function place(kind: 'terminal' | 'input' | 'textarea' | 'select' | 'editable' | 'button'): HTMLElement {
  let outer: HTMLElement
  let target: HTMLElement
  if (kind === 'terminal') {
    outer = document.createElement('div')
    outer.className = 'xterm'
    target = document.createElement('textarea')
    target.className = 'xterm-helper-textarea'
    outer.appendChild(target)
  } else if (kind === 'editable') {
    outer = document.createElement('div')
    outer.setAttribute('contenteditable', 'true')
    target = document.createElement('span')
    outer.appendChild(target)
  } else {
    outer = target = document.createElement(kind)
  }
  document.body.appendChild(outer)
  placed.push(outer)
  return target
}

async function press(sessions: Session[], active: string, target: HTMLElement, init: KeyboardEventInit): Promise<KeyboardEvent> {
  useSessionStore.setState({ sessions, activeSessionId: active, renamingSessionId: null })
  act(() => { root.render(<Host />) })
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  act(() => { target.dispatchEvent(e) })
  await flush()
  return e
}

function expectNoPaste(what: string, e: KeyboardEvent): void {
  expect(imageKey, what).not.toHaveBeenCalled()
  expect(h.writes, what).toEqual([])
  expect(h.sendFetchRequestFor, what).not.toHaveBeenCalled()
  expect(h.pasteImageByPathRoute, what).not.toHaveBeenCalled()
  expect(e.defaultPrevented, `${what}: the key stays the focused element's own`).toBe(false)
}

describe('macOS: Option+V pressed in a terminal is the terminal\'s own key', () => {
  it('a focused tab on the old SSH path: no picture saved, no fetch request typed (Q9)', async () => {
    answer = { outcome: 'fetch', filename: 'clipboard-1.jpg' }
    const e = await press([OLD_SSH], 'ss1', place('terminal'), OPTION_V)
    expectNoPaste('old SSH path', e)
  })

  it('a focused plain terminal: no ESC v written (the character is typed, as in beta.20)', async () => {
    const e = await press([PLAIN], 'sh1', place('terminal'), OPTION_V)
    expectNoPaste('plain terminal', e)
  })

  it('a focused Claude Code terminal the capture handler left (it claims the press where the CLI takes it): no outside paste either', async () => {
    const e = await press([CLAUDE], 'cl1', place('terminal'), OPTION_V)
    expectNoPaste('agent terminal', e)
  })
})

describe('macOS: Option+V pressed in a text field stays the field\'s own', () => {
  it('an input, a textarea, a select and a contenteditable: no paste into the active session, the character not swallowed', async () => {
    for (const kind of ['input', 'textarea', 'select', 'editable'] as const) {
      imageKey.mockClear()
      h.writes = []
      const e = await press([CLAUDE], 'cl1', place(kind), OPTION_V)
      expectNoPaste(kind, e)
    }
  })
})

describe('the outside paste still works where it should', () => {
  it('macOS: Option+V with the focus outside the terminal and the fields pastes into the active session', async () => {
    for (const target of [place('button'), document.body]) {
      imageKey.mockClear()
      const e = await press([CLAUDE], 'cl1', target, OPTION_V)
      expect(imageKey, target.tagName).toHaveBeenCalledTimes(1)
      expect(imageKey, target.tagName).toHaveBeenCalledWith({ sessionId: 'cl1', chord: 'image', focused: false })
      expect(e.defaultPrevented, target.tagName).toBe(true)
    }
  })

  it('macOS: from outside, a plain terminal still gets ESC v', async () => {
    await press([PLAIN], 'sh1', place('button'), OPTION_V)
    expect(h.writes).toEqual([['sh1', '\u001bv']])
  })

  it('Windows and Linux: Alt+V in a text field still pastes into the active session, as in beta.20', async () => {
    for (const os of ['win32', 'linux']) {
      ;(window as any).electronPlatform = os
      for (const kind of ['input', 'textarea'] as const) {
        imageKey.mockClear()
        const e = await press([CLAUDE], 'cl1', place(kind), ALT_V)
        expect(imageKey, `${os} ${kind}`).toHaveBeenCalledWith({ sessionId: 'cl1', chord: 'image', focused: false })
        expect(e.defaultPrevented, `${os} ${kind}`).toBe(true)
      }
    }
  })

  it('Windows and Linux: a press from inside a terminal that xterm left is not the outside paste either', async () => {
    for (const os of ['win32', 'linux']) {
      ;(window as any).electronPlatform = os
      answer = { outcome: 'fetch', filename: 'clipboard-1.jpg' }
      const e = await press([OLD_SSH], 'ss1', place('terminal'), ALT_V)
      expectNoPaste(os, e)
    }
  })
})
