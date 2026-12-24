// @vitest-environment jsdom
/**
 * The paste e2e (tests/e2e/paste-unix.spec.ts, the Linux case without xclip)
 * reads the toast the app draws for Claude Code's missing clipboard program,
 * and expects its words, not the paste module's sentence
 * (2.1.3-beta.32: a note is drawn as a state and a hint, the sentence only on
 * the toast's title). That spec runs only on a dispatch of the paste-e2e job,
 * so what it expects is run here against the REAL toast
 * (components/TabToast.tsx), through the same two functions the spec uses
 * (tests/e2e/helpers/paste-toast-words.ts), with the locator the spec finds
 * the toast by (role="status" holding "xclip").
 *
 * Red with the spec's old expectation (the sentence in the toast's text), and
 * red with either function not reading the toast's words.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const S = vi.hoisted(() => ({ sessions: [] as Array<Record<string, unknown>> }))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))
vi.mock('../../../src/renderer/stores/sessionStore', async () => {
  const { create: make } = await import('zustand')
  const useSessionStore = make(() => ({ sessions: S.sessions }))
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/paneOcclusionStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/stores/paneOcclusionStore')>()),
  useMenuOccludesNativePanes: () => {},
}))

const { TabToast } = await import('../../../src/renderer/components/TabToast')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { notPasted } = await import('../../../src/shared/clipboard-paste')
const { PICTURE_ROWS } = await import('../../../src/shared/picture-words')
const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { pasteToastShown, readToast } = await import('../../e2e/helpers/paste-toast-words')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  ;(window as any).matchMedia = (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })
  S.sessions = [{ id: 's1', createdAt: 1 }]
  useSessionStore.setState({ sessions: S.sessions } as never)
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {} })
  delete (window as any).electronAPI
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

/** The toast the spec finds: `page.locator('[role="status"]', { hasText: 'xclip' })`
 *  (hasText is a case-insensitive substring of the element's text). */
const toastsHolding = (word: string): HTMLElement[] =>
  Array.from(document.body.querySelectorAll<HTMLElement>('[role="status"]')).filter((el) => (el.textContent ?? '').toLowerCase().includes(word.toLowerCase()))

/** main's note, as the renderer is handed it, then the toast drawn. */
function raise(reason: Parameters<typeof pasteToastShown>[0]): void {
  act(() => { root.render(React.createElement(TabToast, { key: 's1', sessionId: 's1' })) })
  act(() => { applyPasteResult('s1', notPasted(reason), { focused: false, textChord: false }) })
}

describe('what the paste e2e expects of the missing clipboard program\'s toast (the Linux case without xclip)', () => {
  it('the spec\'s locator finds the one toast, and its reading is the expected words with the sentence as its title', () => {
    raise('no-clipboard-tool')
    const found = toastsHolding('xclip')
    expect(found).toHaveLength(1)
    const shown = pasteToastShown('no-clipboard-tool')
    expect(readToast(found[0])).toMatchObject({ text: shown.text, hint: shown.hint, title: shown.note })
  })

  it('the expected words are the toast\'s words, not the sentence, and the hint names the program', () => {
    const shown = pasteToastShown('no-clipboard-tool')
    expect(shown.note).toBe(PICTURE_ROWS['no-clipboard-tool'].note)
    expect(shown.text).not.toBe(shown.note)
    expect(shown.text.length).toBeGreaterThan(0)
    expect(shown.hint).toContain('xclip')
  })

  // The spec's pin before beta.32: the toast's text holds the sentence. The
  // real toast does not, which is what turned the Linux run red; this proves
  // that pin can fail.
  it('the old expectation, the sentence in the toast\'s text, is not met by the real toast', () => {
    raise('no-clipboard-tool')
    const read = readToast(toastsHolding('xclip')[0])
    expect(read.all).not.toContain(PICTURE_ROWS['no-clipboard-tool'].note)
    expect(read.title).toBe(PICTURE_ROWS['no-clipboard-tool'].note)
  })

  it('a reading with no toast words is not the expected reading', () => {
    const shown = pasteToastShown('no-clipboard-tool')
    const bare = document.createElement('div')
    bare.setAttribute('role', 'status')
    bare.textContent = PICTURE_ROWS['no-clipboard-tool'].note
    expect(readToast(bare)).toEqual({ all: PICTURE_ROWS['no-clipboard-tool'].note, text: null, hint: null, title: null })
    expect(readToast(bare)).not.toMatchObject({ text: shown.text, hint: shown.hint })
  })
})
