// @vitest-environment jsdom
// tests/unit/renderer/logs/window-and-view.test.tsx
//
// The window (useWindowedTurns) and the view (ChatTranscriptView) TOGETHER, as the page and a tab's pane
// wire them (LOGS40 PR 2, the second review round). Each of these needs both: a page the view asks for by
// itself, which the hook answers, which changes what the view asks for next; and a page the reader reads
// forward into, whose landing must leave the reader where they are.
//
// jsdom lays nothing out, so the scroller's size and position are stood in for (a box as tall as `scrollHeight`
// that keeps its scroll position inside its range, as a browser does) and every read is answered from a
// synthetic conversation. Nothing here reads a real transcript.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useWindowedTurns, PAGE_SIZE, MAX_PAGES, type Logs2Message, type WindowedTurns } from '../../../../src/renderer/hooks/useWindowedTurns'
import ChatTranscriptView from '../../../../src/renderer/components/logs/ChatTranscriptView'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const RUN = 1
const call = (idx: number): Logs2Message => ({ runId: RUN, idx, ts: 1000 + idx, role: 'assistant', kind: 'tool_call', content: '', toolName: 'Bash', toolMeta: null })
const message = (idx: number): Logs2Message => ({ runId: RUN, idx, ts: 1000 + idx, role: idx % 2 ? 'assistant' : 'user', kind: 'message', content: `m${idx}`, toolName: null, toolMeta: null })

let DATA: Logs2Message[] = []
/** The same strict-exclusive tuple reads the worker answers (see use-windowed-turns.test.tsx). */
function serve(args: { anchor?: 'tail' | { runId: number; idx: number }; dir?: 'older' | 'newer'; limit?: number }): Logs2Message[] {
  const limit = args.limit ?? PAGE_SIZE
  if (!args.anchor || args.anchor === 'tail') return DATA.slice(Math.max(0, DATA.length - limit))
  const { idx } = args.anchor
  if (args.dir === 'newer') { const s = Math.max(0, idx + 1); return DATA.slice(s, s + limit) }
  return DATA.slice(Math.max(0, idx - limit), Math.max(0, idx))
}

const proto = Element.prototype as any
const hproto = HTMLElement.prototype as any
const origClient = Object.getOwnPropertyDescriptor(hproto, 'clientHeight')
const origScroll = Object.getOwnPropertyDescriptor(hproto, 'scrollHeight')
const origTop = Object.getOwnPropertyDescriptor(proto, 'scrollTop')
const origScrollTo = proto.scrollTo
const origIntoView = proto.scrollIntoView
let geo = { scrollHeight: 300, clientHeight: 300 }
let scrollToSpy: ReturnType<typeof vi.fn>

let readMessages: ReturnType<typeof vi.fn>
let reads: string[]
let onNewCb: ((e: { sessionId: string; configId: string | null; count: number; conversationId?: number }) => void) | null
/** Past this many reads a read never answers: a runaway chain ends the test (red) instead of the run. */
const CAP = 24

let container: HTMLDivElement
let root: Root
const probe: { current: WindowedTurns | null } = { current: null }

function Harness() {
  const win = useWindowedTurns({ conversationId: 1 })
  probe.current = win
  return (
    <ChatTranscriptView
      messages={win.messages}
      follow={win.follow}
      setFollow={win.setFollow}
      loading={win.loading}
      loadingOlder={win.loadingOlder}
      error={win.error}
      loadOlder={win.loadOlder}
      retry={win.retry}
      prependToken={win.prependToken}
      atStart={win.atStart}
      atEnd={win.atEnd}
      loadNewer={win.loadNewer}
      loadingNewer={win.loadingNewer}
      pageError={win.pageError}
      trimToken={win.trimToken}
      jumpTarget={win.jumpTarget}
    />
  )
}

beforeEach(() => {
  geo = { scrollHeight: 300, clientHeight: 300 }
  reads = []
  onNewCb = null
  readMessages = vi.fn((a: any) => {
    reads.push(a.anchor === 'tail' ? 'tail' : `${a.dir}@${a.anchor.idx}`)
    if (reads.length > CAP) return new Promise(() => undefined)
    return Promise.resolve(serve(a))
  })
  ;(globalThis as any).window.electronAPI = {
    logs2: { readMessages, onNewMessages: (fn: any) => { onNewCb = fn; return () => undefined } },
  }
  scrollToSpy = vi.fn()
  proto.scrollTo = scrollToSpy
  proto.scrollIntoView = vi.fn()
  const ofScroller = function (this: HTMLElement) { return this.getAttribute('data-testid') === 'chat-transcript' }
  Object.defineProperty(hproto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return ofScroller.call(this) ? geo.clientHeight : 0 } })
  Object.defineProperty(hproto, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return ofScroller.call(this) ? geo.scrollHeight : 0 } })
  const held = new WeakMap<Element, number>()
  Object.defineProperty(proto, 'scrollTop', {
    configurable: true,
    get(this: HTMLElement) { return held.get(this) ?? 0 },
    set(this: HTMLElement, v: number) { held.set(this, ofScroller.call(this) ? Math.max(0, Math.min(v, geo.scrollHeight - geo.clientHeight)) : v) },
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (origClient) Object.defineProperty(hproto, 'clientHeight', origClient); else delete hproto.clientHeight
  if (origScroll) Object.defineProperty(hproto, 'scrollHeight', origScroll); else delete hproto.scrollHeight
  if (origTop) Object.defineProperty(proto, 'scrollTop', origTop); else delete proto.scrollTop
  if (origScrollTo) proto.scrollTo = origScrollTo; else delete proto.scrollTo
  if (origIntoView) proto.scrollIntoView = origIntoView; else delete proto.scrollIntoView
})

async function flush(n = 1) {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
  }
}
const scroller = () => container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
const win = () => probe.current as WindowedTurns
const lastIdx = () => win().messages[win().messages.length - 1]?.idx
const firstIdx = () => win().messages[0]?.idx
const mount = async () => { await act(async () => { root.render(<Harness />) }) }

describe('the window and the view together (LOGS40 PR 2, second review round)', () => {
  it('a long run of tool calls (one line in Chat) that does not fill the view settles at three pages with the end held and followed, in a few reads', async () => {
    DATA = Array.from({ length: PAGE_SIZE * 6 }, (_, i) => call(i)) // 1,200 calls: Chat draws them as one fold
    geo = { scrollHeight: 300, clientHeight: 300 } // nothing to scroll: both edges are always in view
    await mount()
    await flush(40)
    expect(container.querySelectorAll('[data-fold]').length).toBe(1)
    expect(reads.length).toBeLessThanOrEqual(MAX_PAGES) // the tail, then at most the older pages that fill the three
    expect(reads.slice(0, 3)).toEqual(['tail', `older@${PAGE_SIZE * 5}`, `older@${PAGE_SIZE * 4}`])
    expect(win().pageCount).toBe(MAX_PAGES)
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    expect(lastIdx()).toBe(PAGE_SIZE * 6 - 1)
  })

  it('the same, opened away from both ends (a jump): it fills to three pages and no further, and stays where the jump put it', async () => {
    DATA = Array.from({ length: PAGE_SIZE * 8 }, (_, i) => call(i))
    geo = { scrollHeight: 5000, clientHeight: 300 } // a tall view at first: nothing asks by itself
    await mount()
    await flush(2)
    geo = { scrollHeight: 300, clientHeight: 300 } // then what the jump draws does not fill it
    scroller().scrollTop = 0
    // (not awaited inside act: a read that never answers, in the runaway this guards against, must end the test and not hang it)
    await act(async () => { void win().jumpTo({ runId: RUN, idx: 800 }) })
    await flush(40)
    expect(reads.length).toBeLessThanOrEqual(1 + 2 + 1 + MAX_PAGES) // the tail, the jump's two reads, the fills
    expect(win().pageCount).toBeLessThanOrEqual(MAX_PAGES)
    expect(win().atEnd).toBe(false)
    expect(win().atStart).toBe(false)
    const settled = reads.length
    await flush(20)
    expect(reads.length).toBe(settled) // nothing more asks by itself
  })

  it('reading forward into the last page of a conversation leaves the reader where they are: no follow, no scroll to the bottom', async () => {
    DATA = Array.from({ length: PAGE_SIZE * 2 + 100 }, (_, i) => message(i)) // 500 messages
    geo = { scrollHeight: 5000, clientHeight: 300 }
    await mount()
    await flush(2)
    const el = scroller()
    el.scrollTop = 2000 // reading mid-window: neither edge is in reach
    await act(async () => { await win().jumpTo({ runId: RUN, idx: 350 }) }) // a match: 100 before, 100 after; the end is beyond
    await flush(2)
    expect(win().atEnd).toBe(false)
    expect(reads.length).toBe(3) // the tail and the jump's two reads: nothing asked for by itself
    // the reader goes down to the bottom of what is held: the Newer page, the last one, is asked for and lands
    scrollToSpy.mockClear()
    el.scrollTop = 4700
    await act(async () => { el.dispatchEvent(new Event('scroll', { bubbles: true })) })
    await flush(2)
    expect(win().atEnd).toBe(true)
    expect(lastIdx()).toBe(DATA.length - 1)
    expect(win().follow).toBe(false)
    expect(scrollToSpy).not.toHaveBeenCalled()
    expect(el.scrollTop).toBe(4700) // on the row they were reading, with the new rows below
  })

  it('a reader who came back to the bottom of a window that only missed live rows follows them (control)', async () => {
    DATA = Array.from({ length: 300 }, (_, i) => message(i))
    geo = { scrollHeight: 5000, clientHeight: 300 }
    await mount()
    await flush(2)
    const el = scroller()
    el.scrollTop = 1000 // scrolled up: the follow ends
    await act(async () => { el.dispatchEvent(new Event('scroll', { bubbles: true })) })
    expect(win().follow).toBe(false)
    DATA = [...DATA, message(300), message(301)]
    act(() => { onNewCb!({ sessionId: 's', configId: null, count: 2, conversationId: 1 }) }) // a push while away: more below
    await flush(2)
    expect(win().atEnd).toBe(false)
    scrollToSpy.mockClear()
    el.scrollTop = 4700 // back at the bottom: the missed rows are read, the end is held, and they follow it
    await act(async () => { el.dispatchEvent(new Event('scroll', { bubbles: true })) })
    await flush(3)
    expect(win().atEnd).toBe(true)
    expect(lastIdx()).toBe(301)
    expect(win().follow).toBe(true)
    expect(scrollToSpy).toHaveBeenCalled()
  })

  it('the first page is where a conversation opens, and a short conversation reads exactly once', async () => {
    DATA = Array.from({ length: 12 }, (_, i) => message(i))
    await mount()
    await flush(20)
    expect(reads).toEqual(['tail'])
    expect(firstIdx()).toBe(0)
    expect(win().atStart).toBe(true)
  })
})
