// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#854, ADR-069): the view takes a copy key from xterm's own
 * `onKey`, which fires for a key the terminal gives the program. This file runs
 * the real xterm (no mock) and pins which keys those are, so a change of xterm
 * shows here.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Terminal } from '@xterm/xterm'

let term: Terminal
let host: HTMLDivElement
const given: string[] = []

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  term = new Terminal()
  term.open(host)
  term.onKey(({ domEvent }) => { given.push(domEvent.key) })
})

afterAll(() => {
  term.dispose()
  host.remove()
})

/** One key press on xterm's own text area; the names it gave the program. */
const press = (init: KeyboardEventInit & { keyCode: number }): string[] => {
  given.length = 0
  term.textarea!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  return [...given]
}

describe('the keys the terminal gives the program', () => {
  it('Ctrl+C and Ctrl+O', () => {
    expect(press({ key: 'c', keyCode: 67, ctrlKey: true })).toEqual(['c'])
    expect(press({ key: 'o', keyCode: 79, ctrlKey: true })).toEqual(['o'])
  })

  it('not Ctrl+Insert, and not Ctrl+Shift+C', () => {
    expect(press({ key: 'Insert', keyCode: 45, ctrlKey: true })).toEqual([])
    expect(press({ key: 'C', keyCode: 67, ctrlKey: true, shiftKey: true })).toEqual([])
  })
})
