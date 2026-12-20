// @vitest-environment jsdom
// tests/unit/renderer/logs/laid-out-view.test.tsx
//
// The window (useWindowedTurns) and the view (ChatTranscriptView) TOGETHER, on a LAID-OUT scroller (LOGS40 PR 2,
// the third review round). This is the guard of a class: a read nobody asked for. Three rounds found it one case at
// a time, each from a scroll event the VIEW (or the browser) made, which the scroll handler took for the reader
// reaching an edge. Every case here needs real positions, and jsdom lays nothing out, so the scroller is stood in for:
//   - the lines (every leaf that carries a place) are stacked from the top edge row down, each at a height the test says
//     (a fold is one 32 px line; a message is what the profile gives it); the edge rows are as tall as what they hold;
//   - the scroll position is kept in range, as a browser keeps it, so rows that go (a window that gets shorter) clamp it;
//   - a position that changes, by the view's write or by that clamp, owes ONE scroll event, sent the next frame;
//   - getBoundingClientRect, scrollIntoView and scrollTo read and write that layout (scrollTo is smooth: it arrives a frame later).
// Every read is answered from a synthetic conversation. Nothing here reads a real transcript.
//
// What these assert is what the page promises the reader: with NO input from them, the view reads at most a few pages
// after any landing (the fills that complete three pages) and the window then stands still; and the end of a live
// conversation, or the line a jump landed them on, is never traded away by anything the view does to itself.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useWindowedTurns, PAGE_SIZE, MAX_PAGES, type Logs2Message, type WindowedTurns } from '../../../../src/renderer/hooks/useWindowedTurns'
import ChatTranscriptView from '../../../../src/renderer/components/logs/ChatTranscriptView'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const RUN = 1
const VIEW = 700
/** Past this many reads a read never answers: a runaway chain ends the test (red) instead of the run. */
const CAP = 24

const call = (idx: number): Logs2Message => ({ runId: RUN, idx, ts: 1000 + idx, role: 'assistant', kind: 'tool_call', content: '', toolName: 'Bash', toolMeta: null })
const message = (idx: number): Logs2Message => ({ runId: RUN, idx, ts: 1000 + idx, role: idx % 2 ? 'assistant' : 'user', kind: 'message', content: `m${idx}`, toolName: null, toolMeta: null })
/** A message opens each page of 200 rows, then 199 tool calls (Chat folds them into one line). */
const messageFirst = (n: number): Logs2Message[] => Array.from({ length: n }, (_, i) => (i % PAGE_SIZE === 0 ? message(i) : call(i)))
/** The calls first, a message closes each page. */
const messageLast = (n: number): Logs2Message[] => Array.from({ length: n }, (_, i) => (i % PAGE_SIZE === PAGE_SIZE - 1 ? message(i) : call(i)))

let DATA: Logs2Message[] = []
/** How tall the message at this idx is drawn, in px. */
let high: (idx: number) => number = () => 100
let viewH = VIEW

function serve(a: { anchor?: 'tail' | { runId: number; idx: number }; dir?: 'older' | 'newer'; limit?: number }): Logs2Message[] {
  const limit = a.limit ?? PAGE_SIZE
  if (!a.anchor || a.anchor === 'tail') return DATA.slice(Math.max(0, DATA.length - limit))
  const { idx } = a.anchor
  if (a.dir === 'newer') { const s = Math.max(0, idx + 1); return DATA.slice(s, s + limit) }
  return DATA.slice(Math.max(0, idx - limit), Math.max(0, idx))
}

// ---- the stand-in layout ------------------------------------------------------------------------------------------
const isScroller = (el: Element): boolean => el.getAttribute('data-testid') === 'chat-transcript'
const linesOf = (el: Element): HTMLElement[] => Array.from(el.querySelectorAll<HTMLElement>('[data-seq]')).filter((n) => !n.querySelector('[data-seq]'))
function heightOf(n: HTMLElement): number {
  if (n.hasAttribute('data-fold')) return 32
  if (n.closest('.lg-calls')) return 24 // a call inside a fold that is open
  const k = n.getAttribute('data-msgkey')
  return k ? high(Number(k.split(':')[1])) : 0
}
function edgeHeight(el: Element, which: 'top' | 'bottom'): number {
  const e = el.querySelector(`[data-sentinel="${which}"]`)
  if (!e) return 0
  if (e.querySelector('[data-testid="logs-older-wait"], [data-testid="logs-newer-wait"]')) return 64
  if (e.querySelector('[data-testid="logs-state"]')) return 40
  if (e.querySelector('button')) return 32
  return 8
}
function layout(el: Element): { pos: Map<Element, { y: number; h: number }>; height: number } {
  const pos = new Map<Element, { y: number; h: number }>()
  let y = edgeHeight(el, 'top')
  for (const n of linesOf(el)) { const h = heightOf(n); pos.set(n, { y, h }); y += h }
  return { pos, height: y + edgeHeight(el, 'bottom') }
}
let stored = 0
let reported = 0
let smoothTarget: number | null = null
const clampTop = (el: Element): number => {
  const max = Math.max(0, layout(el).height - viewH)
  stored = Math.max(0, Math.min(stored, max))
  return stored
}
const rect = (top: number, h: number) => ({ top, bottom: top + h, height: h, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) })

const proto = Element.prototype as any
const hproto = HTMLElement.prototype as any
const orig = {
  client: Object.getOwnPropertyDescriptor(hproto, 'clientHeight'),
  scroll: Object.getOwnPropertyDescriptor(hproto, 'scrollHeight'),
  top: Object.getOwnPropertyDescriptor(proto, 'scrollTop'),
  rect: proto.getBoundingClientRect,
  scrollTo: proto.scrollTo,
  intoView: proto.scrollIntoView,
}

let reads: string[] = []
let onNewCb: ((e: { sessionId: string; configId: string | null; count: number; conversationId?: number }) => void) | null = null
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
  viewH = VIEW
  stored = 0
  reported = 0
  smoothTarget = null
  reads = []
  onNewCb = null
  ;(globalThis as any).window.electronAPI = {
    logs2: {
      readMessages: (a: any) => {
        reads.push(a.anchor === 'tail' ? 'tail' : `${a.dir}@${a.anchor.idx}`)
        if (reads.length > CAP) return new Promise(() => undefined)
        return Promise.resolve(serve(a))
      },
      onNewMessages: (fn: any) => { onNewCb = fn; return () => undefined },
    },
  }
  Object.defineProperty(hproto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return isScroller(this) ? viewH : 0 } })
  Object.defineProperty(hproto, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return isScroller(this) ? Math.max(viewH, layout(this).height) : 0 } })
  Object.defineProperty(proto, 'scrollTop', {
    configurable: true,
    get(this: HTMLElement) { return isScroller(this) ? clampTop(this) : 0 },
    set(this: HTMLElement, v: number) { if (isScroller(this)) { stored = v; clampTop(this) } },
  })
  proto.getBoundingClientRect = function (this: HTMLElement) {
    if (isScroller(this)) return rect(0, viewH)
    const sc = this.closest('[data-testid="chat-transcript"]')
    const p = sc ? layout(sc).pos.get(this) : undefined
    return p ? rect(p.y - clampTop(sc as Element), p.h) : rect(0, 0)
  }
  proto.scrollTo = function (this: HTMLElement, o: { top: number } | number) { if (isScroller(this)) smoothTarget = typeof o === 'object' ? o.top : o }
  proto.scrollIntoView = function (this: HTMLElement) {
    const sc = this.closest('[data-testid="chat-transcript"]') as HTMLElement | null
    const p = sc ? layout(sc).pos.get(this) : undefined
    if (sc && p) sc.scrollTop = p.y + p.h / 2 - viewH / 2
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (orig.client) Object.defineProperty(hproto, 'clientHeight', orig.client); else delete hproto.clientHeight
  if (orig.scroll) Object.defineProperty(hproto, 'scrollHeight', orig.scroll); else delete hproto.scrollHeight
  if (orig.top) Object.defineProperty(proto, 'scrollTop', orig.top); else delete proto.scrollTop
  proto.getBoundingClientRect = orig.rect
  if (orig.scrollTo) proto.scrollTo = orig.scrollTo; else delete proto.scrollTo
  if (orig.intoView) proto.scrollIntoView = orig.intoView; else delete proto.scrollIntoView
})

async function flush(n = 1) {
  for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); await Promise.resolve() })
}
const scroller = () => container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
const win = () => probe.current as WindowedTurns
const firstIdx = () => win().messages[0]?.idx
const lastIdx = () => win().messages[win().messages.length - 1]?.idx
const owed = () => smoothTarget !== null || scroller().scrollTop !== reported
/** One frame: a smooth scroll the view started arrives, then the one scroll event that is owed is sent. */
async function frame() {
  const el = scroller()
  if (smoothTarget !== null) { el.scrollTop = smoothTarget; smoothTarget = null }
  const now = el.scrollTop
  if (now !== reported) { reported = now; await act(async () => { el.dispatchEvent(new Event('scroll', { bubbles: true })) }) }
  await flush(3)
}
/** Frames until nothing is owed (and, past CAP reads, until the runaway is cut). Returns how many it took. */
async function settle(max = 60): Promise<number> {
  await flush(4)
  let n = 0
  while (owed() && n++ < max && reads.length <= CAP) await frame()
  await flush(3)
  return n
}
/** The reader moves the scroller; the browser tells the view with the scroll event it owes. */
async function reader(to: number) {
  scroller().scrollTop = to
  return settle()
}
const mount = async () => { await act(async () => { root.render(<Harness />) }); await settle() }
/** (not awaited inside act: a read that never answers, in a runaway, must end the test and not hang it) */
const jump = async (idx: number) => { await act(async () => { void win().jumpTo({ runId: RUN, idx }) }); await settle() }
const newerButton = () => container.querySelector('[data-ux-id="logs-newer"]') as HTMLElement | null
const live = (idx: number) => {
  DATA = [...DATA, message(idx)]
  act(() => { onNewCb!({ sessionId: 's', configId: null, count: 1, conversationId: 1 }) })
}

describe('the view and the window on a laid-out scroller (LOGS40 PR 2, third review round)', () => {
  it('T1 pages that draw at half the view, opened at the end: the reader scrolls to the top once, and the window does not turn back by itself', async () => {
    DATA = messageFirst(PAGE_SIZE * 12) // a page is a message and one fold: 340 px, so two pages fit the view and three do not
    high = () => 308
    await mount()
    expect(reads).toEqual(['tail', `older@${PAGE_SIZE * 11}`, `older@${PAGE_SIZE * 10}`])
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    const opened = reads.length
    // the reader goes to the top: ONE older page, and the view's own restore of the place asks for nothing
    await reader(0)
    expect(reads.slice(opened)).toEqual([`older@${PAGE_SIZE * 9}`])
    expect(firstIdx()).toBe(PAGE_SIZE * 8)
    expect(win().pageCount).toBe(MAX_PAGES)
    // the reader goes to the bottom: ONE newer page
    await reader(1e9)
    expect(reads.slice(opened + 1)).toEqual([`newer@${PAGE_SIZE * 11 - 1}`])
    expect(firstIdx()).toBe(PAGE_SIZE * 9)
    // and going on down a few px at a time reads nothing more
    const n = reads.length
    for (let i = 0; i < 3; i++) await reader(scroller().scrollTop + 30)
    expect(reads.length).toBe(n)
  })

  it('T3 a match near the end of a conversation that ends in a long tool run: the jump reads its four pages and stops, and one press of Newer reaches the end and follows', async () => {
    DATA = messageFirst(2050)
    high = (idx) => (idx <= 1600 ? 1968 : 68) // the pages before the end are tall; the last ones draw short, so the window gets shorter
    await mount()
    const opened = reads.length
    await jump(1800)
    expect(reads.slice(opened)).toEqual(['newer@1799', 'older@1800', 'older@1700', 'newer@1900'])
    expect(win().atEnd).toBe(false)
    await flush(20)
    expect(reads.slice(opened).length).toBe(4)
    // the reader presses Newer: the last page, the end, and they follow it
    const btn = newerButton()
    expect(btn).toBeTruthy()
    const n = reads.length
    await act(async () => { btn!.click() })
    await settle()
    expect(reads.slice(n)).toEqual(['newer@1900'])
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    expect(lastIdx()).toBe(2049)
  })

  it('T4 the last three pages overflow the view by 50 px: opened at the end it reads three pages, holds the end and follows; a live row is read once and still followed', async () => {
    DATA = messageLast(PAGE_SIZE * 12)
    high = (idx) => (idx < 1800 ? 1968 : idx === 1999 ? 204 : 205)
    await mount()
    expect(reads).toEqual(['tail', `older@${PAGE_SIZE * 11}`, `older@${PAGE_SIZE * 10}`])
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    const n = reads.length
    high = (idx) => (idx < 1800 ? 1968 : idx === 1999 ? 204 : idx === 2400 ? 40 : 205)
    live(2400)
    await settle()
    expect(reads.slice(n)).toEqual(['tail'])
    expect(lastIdx()).toBe(2400)
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
  })

  it('T6 following a window that overflows by 50 px: a pane made 100 px taller, and then a reader who goes up 50 px, read nothing', async () => {
    DATA = messageLast(PAGE_SIZE * 12)
    high = (idx) => (idx < 1800 ? 1968 : idx === 1999 ? 204 : 205)
    await mount()
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    let n = reads.length
    viewH = 800
    await settle()
    expect(reads.length).toBe(n)
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    viewH = VIEW
    await settle()
    await reader(1e9)
    n = reads.length
    await reader(0) // 50 px up: the top of the window, with the bottom within reach too
    expect(reads.length).toBe(n)
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
  })

  it('T7 every page short (nothing to scroll), a match mid-conversation, Newer pressed to the end: the reader follows, and a live row is drawn at once', async () => {
    DATA = messageFirst(2050)
    high = () => 68 // a page is 100 px: whatever is held fits the view
    await mount()
    await jump(1000)
    expect(win().atEnd).toBe(false)
    let presses = 0
    for (; presses < 10 && !win().atEnd; presses++) {
      const btn = newerButton()
      if (!btn) break
      await act(async () => { btn.click() })
      await settle()
    }
    expect(win().atEnd).toBe(true)
    expect(lastIdx()).toBe(2049)
    expect(win().follow).toBe(true) // nothing can scroll, so no scroll event will ever say so: the view does
    const n = reads.length
    live(2050)
    await settle()
    expect(reads.slice(n)).toEqual(['tail'])
    expect(lastIdx()).toBe(2050)
    expect(newerButton()).toBeNull()
  })

  it('a jump into a window that holds the whole conversation, all of it in view, follows: a live row must show', async () => {
    DATA = Array.from({ length: 8 }, (_, i) => message(i)) // eight messages of 68 px: 560 px with the edges, in a 700 px view
    high = () => 68
    await mount()
    await jump(3)
    expect(win().atStart).toBe(true)
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(true)
    const n = reads.length
    live(8)
    await settle()
    expect(reads.slice(n)).toEqual(['tail'])
    expect(lastIdx()).toBe(8)
  })

  it('a jump into a window that holds the end but does not fit the view does not follow: the reader stays on the line (control)', async () => {
    DATA = messageFirst(300)
    high = () => 1968
    await mount()
    await jump(200) // the 100 rows before it and the 99 after it: the window holds the end, and it is far taller than the view
    expect(win().atEnd).toBe(true)
    expect(win().follow).toBe(false)
  })

  it('control: tall pages, to the top and to the bottom, one page each way', async () => {
    DATA = messageFirst(PAGE_SIZE * 12)
    high = () => 1968
    await mount()
    expect(reads).toEqual(['tail'])
    await reader(0)
    expect(reads).toEqual(['tail', `older@${PAGE_SIZE * 11}`])
    expect(win().atEnd).toBe(true)
    const n = reads.length
    await reader(1e9)
    expect(reads.length).toBe(n)
    expect(win().follow).toBe(true)
  })

  it('control: a reader who scrolls to an edge of a window away from the end still pages both ways', async () => {
    DATA = messageFirst(PAGE_SIZE * 12)
    high = () => 1968
    await mount()
    await jump(1200)
    await flush(10)
    const n = reads.length
    await reader(0)
    expect(reads.slice(n).some((r) => r.startsWith('older@'))).toBe(true)
    const m = reads.length
    await reader(1e9)
    expect(reads.slice(m).some((r) => r.startsWith('newer@'))).toBe(true)
  })
})

// ---- the sweep: no input from the reader ---------------------------------------------------------------------------
interface Profile { name: string; data: (n: number) => Logs2Message[]; high: (idx: number) => number }
const PROFILES: Profile[] = [
  { name: 'short pages (100 px)', data: messageFirst, high: () => 68 },
  { name: 'pages at half the view (340 px)', data: messageFirst, high: () => 308 },
  { name: 'pages longer than the view (2,000 px)', data: messageFirst, high: () => 1968 },
  { name: 'mixed pages: long, short and half in turn', data: messageFirst, high: (idx) => [1968, 68, 308, 68, 1968, 308][Math.floor(idx / PAGE_SIZE) % 6] },
  { name: 'long pages, then short ones to the end', data: messageFirst, high: (idx) => (idx <= 1600 ? 1968 : 68) },
  { name: 'the last three pages overflow the view by 50 px', data: messageLast, high: (idx) => (idx < 1800 ? 1968 : idx === 1999 ? 204 : 205) },
]
/** How long the conversation is: it ends on a full page (the end is not known until a page comes back short), or part-way into one. */
const LENGTHS = [
  { name: 'ends on a full page', n: PAGE_SIZE * 12 },
  { name: 'ends part-way into a page', n: PAGE_SIZE * 10 + 50 },
]
/** Which of the conversation's messages a jump lands on, by place among them: a search hit and an outline tick are on a message. */
const AT = [0, 2, 6, 8, 9, 10, Number.POSITIVE_INFINITY]

describe('with NO input from the reader, whatever the pages and wherever it opens (the class guard)', () => {
  for (const len of LENGTHS) {
    for (const p of PROFILES) {
      const messagesOf = p.data(len.n).filter((m) => m.kind === 'message')
      const targets = [...new Set(AT.map((k) => messagesOf[Math.min(k, messagesOf.length - 1)].idx))]
      const openings: Array<{ name: string; jumpTo: number | null }> = [
        { name: 'opened at the end', jumpTo: null },
        ...targets.map((idx) => ({ name: `a jump to row ${idx}`, jumpTo: idx })),
      ]
      for (const o of openings) {
        it(`${len.name}, ${p.name}, ${o.name}: at most 4 reads after the landing, three pages at most, the end or the line kept, and then it stands still`, async () => {
          DATA = p.data(len.n)
          high = p.high
          await mount()
          let landed = 1 // the first read: the tail
          if (o.jumpTo !== null) {
            landed = reads.length + 2 // the jump's own two reads
            await jump(o.jumpTo)
          }
          const after = reads.length - landed
          expect(after, `reads after the landing: ${reads.slice(landed).join(' ')}`).toBeLessThanOrEqual(4)
          expect(win().pageCount).toBeLessThanOrEqual(MAX_PAGES)
          if (o.jumpTo === null) {
            // the end of a live conversation is never traded away by anything the view does to itself
            expect(win().atEnd).toBe(true)
            expect(win().follow).toBe(true)
            expect(lastIdx()).toBe(len.n - 1)
          } else {
            // the line a jump landed them on is still held
            expect(win().messages.some((m) => m.idx === o.jumpTo)).toBe(true)
          }
          // and the window stands still: nothing more is read, no scroll event is owed
          const n = reads.length
          await flush(20)
          expect(reads.length).toBe(n)
          expect(owed()).toBe(false)
        })
      }
    }
  }
})
