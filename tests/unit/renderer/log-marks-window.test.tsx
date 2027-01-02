// @vitest-environment jsdom
//
// What only the window knows for the minute line's marks (#849): a text paste
// with its size, a page of the app opened and the canvas button, each sent on
// the one channel log:mark.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import AgentCanvasButton from '../../../src/renderer/components/AgentCanvasButton'
import { useExcalidrawStore } from '../../../src/renderer/stores/excalidrawStore'
import { openAltPane } from '../../../src/renderer/stores/altPane'
import { sanitizePasteIntoTerminal } from '../../../src/renderer/utils/terminalInput'
import { logPageOpened, markTextPaste } from '../../../src/renderer/utils/logMarks'
import { PAGE_ORDER } from '../../../src/renderer/page-tabs'
import { APP_PAGES } from '../../../src/shared/log-marks'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const mark = vi.fn()
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  log: { mark },
  canvas: { onChanged: () => () => {}, getState: vi.fn().mockResolvedValue(null), reviewGetState: vi.fn().mockResolvedValue(null), totals: vi.fn().mockResolvedValue({ bySessionId: {} }) },
}
const SRC = resolve(__dirname, '..', '..', '..', 'src', 'renderer')

beforeEach(() => { mark.mockClear() })

describe('a text paste', () => {
  it('the terminal\'s one paste sink marks it with its size in KB; an empty one marks nothing', () => {
    const term = { paste: vi.fn() }
    const event = (text: string) => ({ preventDefault: () => {}, stopPropagation: () => {}, clipboardData: { getData: () => text } })
    sanitizePasteIntoTerminal(event('x'.repeat(3_000)), term)
    sanitizePasteIntoTerminal(event(''), term)
    expect(mark.mock.calls).toEqual([['paste', 3]])
  })

  it('the other routes mark it too: the key, the right click and the menu', () => {
    const view = readFileSync(resolve(SRC, 'components', 'TerminalView.tsx'), 'utf8')
    expect(view.match(/markTextPaste\(text\)/g)).toHaveLength(3)
    markTextPaste('hi')
    expect(mark.mock.calls).toEqual([['paste', 1]])
  })
})

describe('a page opened', () => {
  it('a page of the app is marked; the sessions view is not; the pages are the one list the page pane draws', () => {
    logPageOpened('machines')
    logPageOpened('sessions')
    expect(mark.mock.calls).toEqual([['page', 'machines']])
    expect(PAGE_ORDER).toBe(APP_PAGES)
    expect(readFileSync(resolve(SRC, 'App.tsx'), 'utf8')).toContain('logPageOpened(v)')
  })
})

describe('the canvas pane opened and closed', () => {
  const SID = 'session-mark'
  const pane = () => useExcalidrawStore.getState()

  it('the button opens it (one mark) and closes it (one mark)', () => {
    pane().setOpen(SID, false)
    mark.mockClear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => { root.render(<AgentCanvasButton sessionId={SID} />) })
    const press = () => act(() => { host.querySelector('button')!.click() })
    press()
    press()
    expect(mark.mock.calls).toEqual([['canvas', 1], ['canvas closed', 1]])
    act(() => root.unmount())
    host.remove()
  })

  it('every other way it closes is one mark too: its own Close, another surface opening over it, the hand-back after a submit', () => {
    vi.useFakeTimers()
    try {
      pane().setOpen(SID, true)
      mark.mockClear()
      pane().setOpen(SID, false)
      pane().setOpen(SID, false)
      expect(mark.mock.calls).toEqual([['canvas closed', 1]])

      pane().setOpen(SID, true)
      mark.mockClear()
      openAltPane(SID, 'logs')
      expect(mark.mock.calls).toEqual([['canvas closed', 1]])

      pane().setOpen(SID, true)
      mark.mockClear()
      pane().beginSubmitReturn(SID, 10)
      vi.advanceTimersByTime(20)
      expect(mark.mock.calls).toEqual([['canvas closed', 1]])

      pane().togglePane(SID)
      mark.mockClear()
      pane().togglePane(SID)
      expect(mark.mock.calls).toEqual([['canvas closed', 1]])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a tab that went away with its pane open is not a close, and a saved drawing read in is not an opening', async () => {
    pane().setOpen(SID, true)
    mark.mockClear()
    pane().reconcile([])
    expect(mark).not.toHaveBeenCalled()

    const drawing = { id: 'd1', name: 'One', scene: null, createdAt: 1, updatedAt: 1 }
    const api = (window as any).electronAPI
    api.config = { load: vi.fn().mockResolvedValue({ failed: false, value: { bySessionId: { saved: { drawings: [drawing], activeDrawingId: 'd1', isOpen: true } } } }), save: vi.fn().mockResolvedValue(true) }
    pane().forgetDrawings()
    await pane().readDrawings()
    expect(pane().bySessionId.saved.drawings).toHaveLength(1)
    expect(mark).not.toHaveBeenCalled()
  })
})
