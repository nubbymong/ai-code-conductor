// @vitest-environment jsdom
/**
 * 2.1.3-beta.33's VM review of the candidate, finding 3: with a terminal
 * focused (the normal state), Ctrl+3 to Ctrl+8 and Ctrl+Tab did not switch
 * tab. xterm's own keydown handling (the helper textarea, the target phase)
 * turns Ctrl+3..7 into ESC, FS, GS, RS, US and Ctrl+8 into DEL, and Ctrl+Tab
 * into a Tab, and cancels the event (preventDefault + stopPropagation), so the
 * window's bubble-phase shortcut listener never heard them; Ctrl+3 reached the
 * CLI as Escape. Ctrl+1, Ctrl+2 and Ctrl+9 worked only because xterm maps
 * nothing to them and lets them bubble (@xterm/xterm Keyboard.ts).
 *
 * The terminal here is that behaviour and nothing more: a textarea inside an
 * .xterm element whose keydown listener records what it hears and cancels
 * the keys xterm maps. The tab chords must switch tab from inside it, and the
 * terminal must never hear them; every other key must still reach it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/onboarding/gate', () => ({ deriveOnboarding: () => ({ due: false, steps: [] }) }))
vi.mock('../../../src/renderer/utils/imageTransfer', () => ({ sendFetchRequestFor: vi.fn() }))

const { useKeyboardShortcuts } = await import('../../../src/renderer/hooks/useKeyboardShortcuts')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { DEFAULT_SHORTCUTS } = await import('../../../src/renderer/utils/shortcuts')
import type { Session } from '../../../src/renderer/stores/sessionStore'

const IDS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']
const makeSession = (id: string): Session =>
  ({ id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local' }) as Session

function Host() {
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  useKeyboardShortcuts(activeSessionId, () => {}, () => {}, 'sessions', [], () => {})
  return null
}

/** What the terminal heard, as xterm's keydown listener would have. */
let heard: string[] = []
/** The keys xterm maps and so cancels (Keyboard.ts, off a Mac): Ctrl+3..8,
 *  Tab, Alt with a digit (ESC and the digit), a letter, a function key. */
const xtermTakes = (e: KeyboardEvent): boolean =>
  e.key === 'Tab'
  || (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.key >= '3' && e.key <= '8' && e.key.length === 1)
  || (e.altKey && !e.metaKey && /^[0-9]$/.test(e.key))
  || /^[a-z]$/i.test(e.key)
  || /^F\d+$/.test(e.key)
const chord = (e: KeyboardEvent) => `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}`

let container: HTMLDivElement
let root: Root
let textarea: HTMLTextAreaElement

beforeEach(() => {
  heard = []
  useSessionStore.setState({ sessions: IDS.map(makeSession), activeSessionId: 's1', renamingSessionId: null })
  useSettingsStore.setState({ settings: { keyboardShortcuts: DEFAULT_SHORTCUTS } as any })
  container = document.createElement('div')
  document.body.appendChild(container)
  // The focused terminal: xterm's helper textarea inside its .xterm element.
  const term = document.createElement('div')
  term.className = 'xterm'
  textarea = document.createElement('textarea')
  textarea.className = 'xterm-helper-textarea'
  textarea.addEventListener('keydown', (e) => {
    heard.push(chord(e))
    if (xtermTakes(e)) { e.preventDefault(); e.stopPropagation() }
  })
  term.appendChild(textarea)
  container.appendChild(term)
  textarea.focus()
  root = createRoot(document.createElement('div'))
  act(() => { root.render(<Host />) })
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function press(target: Element, key: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: mods.ctrl ?? true, shiftKey: mods.shift ?? false, altKey: mods.alt ?? false, bubbles: true, cancelable: true }))
  })
}
const active = () => useSessionStore.getState().activeSessionId

describe('the tab chords switch tab from inside a focused terminal (VM review, finding 3)', () => {
  it('Ctrl+1 to Ctrl+9 each open that tab, and the terminal hears none of them', () => {
    for (const n of [3, 4, 5, 6, 7, 8, 1, 2, 9]) {
      press(textarea, String(n))
      expect(active(), `Ctrl+${n}`).toBe(`s${n}`)
    }
    expect(heard).toEqual([])
  })

  it('Ctrl+Tab and Ctrl+Shift+Tab walk the tabs, and the terminal hears neither', () => {
    press(textarea, 'Tab')
    expect(active()).toBe('s2')
    press(textarea, 'Tab')
    expect(active()).toBe('s3')
    press(textarea, 'Tab', { ctrl: true, shift: true })
    expect(active()).toBe('s2')
    expect(heard).toEqual([])
  })

  it('every other key still reaches the terminal, and no tab changes', () => {
    press(textarea, 'c')
    press(textarea, 'a', { ctrl: false })
    press(textarea, 'Tab', { ctrl: false })
    press(textarea, '0')
    press(textarea, '3', { alt: true })
    press(textarea, 'Escape', { ctrl: false })
    expect(heard).toEqual(['Ctrl+c', 'a', 'Tab', 'Ctrl+0', 'Ctrl+Alt+3', 'Escape'])
    expect(active()).toBe('s1')
  })

  it('the Settings shortcut recorder still gets the chord, and no tab changes', () => {
    const box = document.createElement('div')
    box.setAttribute('data-shortcut-capture', '')
    box.tabIndex = 0
    let recorded = ''
    box.addEventListener('keydown', (e) => { recorded = chord(e); e.preventDefault(); e.stopPropagation() })
    container.appendChild(box)
    press(box, '3')
    expect(recorded).toBe('Ctrl+3')
    expect(active()).toBe('s1')
  })
})

// The review of that fix: a rebind of Next or Previous session to a key with
// no Ctrl in it (the recorder takes any key) was claimed from every terminal
// and text field too, where before only the chords with Ctrl needed it. The
// Ctrl chords are claimed in the capture phase; the others are heard on the
// bubble phase, as they were, so the terminal and a field keep their key.
describe('a rebound tab key with no Ctrl in it is left to the terminal and the field (review of the fix)', () => {
  const bind = (map: Record<string, string>) => useSettingsStore.setState({ settings: { keyboardShortcuts: { ...DEFAULT_SHORTCUTS, ...map } } as any })

  it('Next session on F6: a focused terminal keeps F6 and no tab changes; outside a terminal it still switches', () => {
    bind({ nextSession: 'F6' })
    press(textarea, 'F6', { ctrl: false })
    expect(heard).toEqual(['F6'])
    expect(active()).toBe('s1')
    const field = document.createElement('input')
    container.appendChild(field)
    field.focus()
    press(field, 'F6', { ctrl: false })
    expect(active()).toBe('s2')
  })

  it('a rebind with Ctrl in it is still taken from the terminal', () => {
    bind({ nextSession: 'Ctrl+J', prevSession: 'Ctrl+K' })
    press(textarea, 'j')
    expect(active()).toBe('s2')
    press(textarea, 'k')
    expect(active()).toBe('s1')
    expect(heard).toEqual([])
  })
})
