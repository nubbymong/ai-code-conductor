// @vitest-environment jsdom
// tests/unit/renderer/logs/chat-transcript.test.tsx
//
// Render tests for the split transcript:
//   - ChatTranscriptView (PRESENTATIONAL): role headers (you/claude), a tool row
//     and dividers render from injected props — NO hook, NO IPC. A row of an
//     unknown kind (one an older build stored) draws nothing (LOG1).
//   - ChatTranscript (CONTAINER): wires ONE useWindowedTurns to the view (we
//     assert exactly one readMessages('tail') + one onNewMessages subscription,
//     i.e. the hook is single-instanced, not double-mounted).
// The heavy windowing logic is covered by use-windowed-turns.test.tsx.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import ChatTranscript from '../../../../src/renderer/components/logs/ChatTranscript'
import ChatTranscriptView from '../../../../src/renderer/components/logs/ChatTranscriptView'
import type { Logs2Message } from '../../../../src/renderer/hooks/useWindowedTurns'

const YOU = String.fromCodePoint(0x276f)
const CLAUDE = String.fromCodePoint(0x2733)

function msg(partial: Partial<Logs2Message> & { idx: number; kind: string }): Logs2Message {
  return {
    runId: 1,
    ts: 1000 + partial.idx,
    role: 'system',
    content: '',
    toolName: null,
    toolMeta: null,
    ...partial,
  } as Logs2Message
}

const WINDOW: Logs2Message[] = [
  msg({ idx: 0, kind: 'message', role: 'user', content: 'hello claude' }),
  msg({ idx: 1, kind: 'message', role: 'assistant', content: 'hi **there**' }),
  msg({ idx: 2, kind: 'tool_call', role: 'assistant', toolName: 'Edit', toolMeta: 'src/x.ts' }),
  msg({ idx: 3, kind: 'clear', role: 'system', content: 'new conversation' }),
  msg({ idx: 4, kind: 'relaunch', role: 'system', content: 'session relaunched' }),
  msg({ idx: 5, kind: 'unknown', role: 'system', content: '{"weird":true}' }),
]

/** Default props for the presentational view (a settled, non-following window). */
function viewProps(messages: Logs2Message[]) {
  return {
    messages,
    follow: false,
    setFollow: vi.fn(),
    loading: false,
    loadingOlder: false,
    error: null,
    loadOlder: vi.fn(async () => {}),
    prependToken: 0,
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('ChatTranscriptView (presentational)', () => {
  it('renders you/claude role headers, a tool row and dividers; a row of an unknown kind draws nothing, not even a wrapper (LOG1)', async () => {
    await act(async () => {
      root.render(React.createElement(ChatTranscriptView, viewProps(WINDOW)))
    })
    await flush()

    const text = container.textContent || ''
    // Layout C role headers.
    expect(text).toContain(`${YOU}`)
    expect(text).toContain('you')
    expect(text).toContain(`${CLAUDE}`)
    expect(text).toContain('claude')
    // Markdown message body rendered through the sanitizer.
    expect(container.querySelector('strong')?.textContent).toBe('there')
    // Tool row.
    expect(text).toContain('Edit')
    // Dividers.
    expect(container.querySelector('[data-divider="clear"]')).toBeTruthy()
    expect(container.querySelector('[data-divider="relaunch"]')).toBeTruthy()
    // The unknown row (idx 5) is not drawn: no muted row, no words, no empty wrapper.
    expect(container.querySelector('[data-unknown="true"]')).toBeNull()
    expect(text).not.toContain('unsupported entry')
    expect(container.querySelector('[data-msgkey="1:5"]')).toBeNull()
    // The other five rows of the window still draw.
    expect([...container.querySelectorAll('[data-msgkey]')].map((n) => n.getAttribute('data-msgkey'))).toEqual(['1:0', '1:1', '1:2', '1:3', '1:4'])
  })

  // LOGS40: the rows the user did not type are no longer drawn as "you": a slash
  // command, a background result, an interruption, a compaction summary and the
  // harness's own context are each one quiet line, named for its kind, with the
  // time. Their text is not drawn.
  it('a command, a background result, an interruption, a compaction and a context row are one quiet line each, by name and time, and their text is not drawn', async () => {
    const T = new Date(2026, 11, 14, 9, 46, 0).getTime()
    const quiet: Logs2Message[] = [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'a real prompt', ts: T }),
      msg({ idx: 1, kind: 'command', role: 'user', content: '<command-name>/model</command-name> SECRET-A', ts: T }),
      msg({ idx: 2, kind: 'background', role: 'user', content: '<task-notification>SECRET-B</task-notification>', ts: T }),
      msg({ idx: 3, kind: 'interrupt', role: 'user', content: '[Request interrupted by user] SECRET-C', ts: T }),
      msg({ idx: 4, kind: 'compaction', role: 'user', content: 'This session is being continued SECRET-D', ts: T }),
      msg({ idx: 5, kind: 'context', role: 'user', content: '<user-prompt-submit-hook>SECRET-E', ts: T }),
    ]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(quiet))) })
    await flush()
    const lines = [...container.querySelectorAll('[data-quiet]')]
    expect(lines.map((l) => l.getAttribute('data-quiet'))).toEqual(['command', 'background', 'interrupt', 'compaction', 'context'])
    expect(lines.map((l) => l.textContent)).toEqual(['Command09:46', 'Background09:46', 'Interrupted09:46', 'Compacted09:46', 'Context09:46'])
    expect(container.textContent).not.toMatch(/SECRET/)
    // Only the typed prompt is "you".
    expect(container.querySelectorAll('[data-role="user"]')).toHaveLength(1)
    expect([...container.querySelectorAll('[data-msgkey]')].map((n) => n.getAttribute('data-msgkey'))).toEqual(['1:0', '1:1', '1:2', '1:3', '1:4', '1:5'])
  })

  // A search can find words in a quiet line, so it opens to its text on a press (as a tool call does),
  // and opens by itself when it is the match the reader picked.
  describe('a quiet line opens to its text', () => {
    const T = new Date(2026, 11, 14, 9, 46, 0).getTime()
    const rows = (): Logs2Message[] => [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'a real prompt', ts: T }),
      msg({ idx: 1, kind: 'command', role: 'user', content: '<command-name>/model</command-name> found-word', ts: T }),
      msg({ idx: 2, kind: 'context', role: 'user', content: 'harness found-word text', ts: T }),
      msg({ idx: 3, kind: 'interrupt', role: 'user', content: '', ts: T }),
    ]
    const line = (kind: string) => container.querySelector(`[data-quiet="${kind}"]`) as HTMLElement
    const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click() }) }

    it('pressed, it shows its text; pressed again, it hides it; the text is not there until then', async () => {
      await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows()))) })
      expect(container.textContent).not.toContain('found-word')
      const btn = line('command').querySelector('button') as HTMLElement
      expect(btn.getAttribute('aria-expanded')).toBe('false')
      await press(btn)
      expect(btn.getAttribute('aria-expanded')).toBe('true')
      expect(line('command').querySelector('[data-testid="quiet-text"]')?.textContent).toContain('found-word')
      expect(container.querySelectorAll('[data-testid="quiet-text"]')).toHaveLength(1)
      await press(btn)
      expect(container.textContent).not.toContain('found-word')
    })

    it('a line with no text has nothing to open: it is not a button that does anything', async () => {
      await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows()))) })
      const btn = line('interrupt').querySelector('button') as HTMLButtonElement
      expect(btn.disabled).toBe(true)
      expect(btn.getAttribute('aria-expanded')).toBeNull()
    })

    it('the line that is the picked match is open, with a still mark; the reader can close it', async () => {
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows()), picked: { runId: 1, idx: 2 } })) })
      expect(line('context').querySelector('[data-testid="quiet-text"]')?.textContent).toContain('found-word')
      expect(line('command').querySelector('[data-testid="quiet-text"]')).toBeNull()
      expect(container.querySelector('[data-msgkey="1:2"]')?.getAttribute('data-picked')).toBe('true')
      expect([...container.querySelectorAll('[data-picked]')]).toHaveLength(1)
      await press(line('context').querySelector('button')!)
      expect(line('context').querySelector('[data-testid="quiet-text"]')).toBeNull()
      expect(container.querySelector('[data-msgkey="1:2"]')?.getAttribute('data-picked')).toBe('true') // the mark stays
    })

    it('another match picked: the one that was open by itself closes, and the new one opens', async () => {
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows()), picked: { runId: 1, idx: 1 } })) })
      expect(line('command').querySelector('[data-testid="quiet-text"]')).toBeTruthy()
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows()), picked: { runId: 1, idx: 2 } })) })
      expect(line('command').querySelector('[data-testid="quiet-text"]')).toBeNull()
      expect(line('context').querySelector('[data-testid="quiet-text"]')).toBeTruthy()
      expect(container.querySelector('[data-msgkey="1:1"]')?.getAttribute('data-picked')).toBeNull()
    })

    it('a picked message keeps the still mark too, and none is marked without a pick', async () => {
      await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows()))) })
      expect(container.querySelectorAll('[data-picked]')).toHaveLength(0)
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows()), picked: { runId: 1, idx: 0 } })) })
      expect(container.querySelector('[data-msgkey="1:0"]')?.getAttribute('data-picked')).toBe('true')
    })
  })

  // The part on screen, told to the outline: the time of the first and the last message in view.
  describe('the part on screen is told to the outline', () => {
    const T = 1_700_000_000_000
    const win = (): Logs2Message[] => Array.from({ length: 6 }, (_, i) => msg({ idx: i, kind: 'message', role: i % 2 ? 'assistant' : 'user', content: `m${i}`, ts: T + i * 1000 }))
    let frames: FrameRequestCallback[] = []
    beforeEach(() => {
      frames = []
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length })
      vi.stubGlobal('cancelAnimationFrame', () => {})
    })
    afterEach(() => { vi.unstubAllGlobals() })
    /** Each message is 100 px tall in a 250 px view that starts at the top of the page. */
    const layout = (scrollTop: number) => {
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      scroller.getBoundingClientRect = () => ({ top: 0, bottom: 250, height: 250, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) })
      container.querySelectorAll<HTMLElement>('[data-ts]').forEach((n, i) => {
        n.getBoundingClientRect = () => ({ top: i * 100 - scrollTop, bottom: i * 100 + 100 - scrollTop, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) })
      })
      return scroller
    }
    const run = async () => { await act(async () => { const f = frames.splice(0); f.forEach((cb) => cb(0)) }) }

    it('the first and the last message that are on screen, once the window is in, and again as it scrolls', async () => {
      const seen: unknown[] = []
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(win()), onViewport: (v: unknown) => seen.push(v) })) })
      const scroller = layout(0)
      await run()
      expect(seen.at(-1)).toEqual({ startTs: T, endTs: T + 2000 }) // 0 to 250 px: messages 0, 1 and 2 (the third is cut)
      layout(250)
      await act(async () => { scroller.dispatchEvent(new Event('scroll', { bubbles: true })) })
      await run()
      expect(seen.at(-1)).toEqual({ startTs: T + 2000, endTs: T + 4000 })
    })

    it('says nothing twice for one view, and nothing when no one asked', async () => {
      const seen: unknown[] = []
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(win()), onViewport: (v: unknown) => seen.push(v) })) })
      const scroller = layout(0)
      await run()
      await act(async () => { scroller.dispatchEvent(new Event('scroll', { bubbles: true })) })
      await run()
      expect(seen).toHaveLength(1)
      frames = []
      await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(win()))) })
      await act(async () => { container.querySelector('[data-testid="chat-transcript"]')!.dispatchEvent(new Event('scroll', { bubbles: true })) })
      expect(frames).toHaveLength(0)
    })

    it('a window with nothing on screen says so (null), once', async () => {
      const seen: unknown[] = []
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(win()), onViewport: (v: unknown) => seen.push(v) })) })
      layout(0)
      await run()
      layout(10_000) // scrolled far past everything
      await act(async () => { container.querySelector('[data-testid="chat-transcript"]')!.dispatchEvent(new Event('scroll', { bubbles: true })) })
      await run()
      expect(seen.at(-1)).toBeNull()
    })
  })

  it('a first page that is on its way is grey bars: no spinner, no words; an older page on its way is grey bars at the top', async () => {
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps([]), loading: true })) })
    await flush()
    expect(container.querySelector('.lg-skel')).toBeTruthy()
    expect(container.textContent).toBe('')
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), loadingOlder: true })) })
    await flush()
    expect(container.querySelector('[data-sentinel="top"] .lg-skel')).toBeTruthy()
    expect(container.textContent).not.toMatch(/loading/i)
  })

  it('a first page that failed says "Could not load" and offers Retry; with no way to retry given, it says only that', async () => {
    const retry = vi.fn()
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps([]), error: new Error('x'), retry })) })
    await flush()
    expect(container.textContent).toContain('Could not load')
    const btn = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry') as HTMLElement
    await act(async () => { btn.click() })
    expect(retry).toHaveBeenCalledTimes(1)
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps([]), error: new Error('x') })) })
    await flush()
    expect(container.textContent).toContain('Could not load')
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Retry')).toBe(false)
  })

  it('P3.12: an assistant turn of a Codex run reads codex with the Codex mark; a Claude run\'s still reads claude', async () => {
    const mixed: Logs2Message[] = [
      msg({ idx: 0, kind: 'message', role: 'assistant', content: 'from claude', provider: 'claude' }),
      msg({ idx: 1, kind: 'message', role: 'assistant', content: 'from codex', provider: 'codex', runId: 2 }),
    ]
    await act(async () => {
      root.render(React.createElement(ChatTranscriptView, viewProps(mixed)))
    })
    await flush()
    const rows = [...container.querySelectorAll('[data-role="assistant"]')]
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain(CLAUDE)
    expect(rows[0].textContent).toContain('claude')
    expect(rows[1].textContent).not.toContain(CLAUDE)
    expect(rows[1].textContent).not.toContain('claude')
    expect(rows[1].textContent).toContain('codex')
    expect(rows[1].querySelector('[data-testid="agent-glyph-codex"]')).toBeTruthy()
  })

  it('blue tone for user header, mauve tone for claude header', async () => {
    await act(async () => {
      root.render(React.createElement(ChatTranscriptView, viewProps(WINDOW)))
    })
    await flush()
    const userRow = container.querySelector('[data-role="user"]')
    const asstRow = container.querySelector('[data-role="assistant"]')
    expect(userRow?.querySelector('.text-\\[var\\(--color-blue\\)\\]')).toBeTruthy()
    expect(asstRow?.querySelector('.text-\\[var\\(--color-mauve\\)\\]')).toBeTruthy()
  })

  it('does NOT call useWindowedTurns — renders with no electronAPI present', async () => {
    // Remove the IPC entirely: a presentational component must not touch it.
    const saved = (globalThis as any).window.electronAPI
    delete (globalThis as any).window.electronAPI
    try {
      await act(async () => {
        root.render(React.createElement(ChatTranscriptView, viewProps(WINDOW)))
      })
      await flush()
      expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    } finally {
      ;(globalThis as any).window.electronAPI = saved
    }
  })
})

describe('ChatTranscriptView — top-sentinel load-older dedup (race guard)', () => {
  it('two rapid top-sentinel scroll events issue only ONE loadOlder call', async () => {
    // A loadOlder that stays in-flight (never resolves during the test) so the
    // lagging `loadingOlder` prop can't flip between the two scroll events — this
    // is exactly the window the synchronous in-flight ref must close.
    let resolveOlder: () => void = () => {}
    const loadOlder = vi.fn(() => new Promise<void>((res) => { resolveOlder = res }))

    const props = { ...viewProps(WINDOW), loadOlder, loadingOlder: false }
    await act(async () => {
      root.render(React.createElement(ChatTranscriptView, props))
    })
    await flush()

    const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
    // jsdom has no layout: force the geometry so onScroll's top-sentinel branch fires.
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000, configurable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true })
    scroller.scrollTop = 0 // at the very top → under TOP_THRESHOLD

    // Fire two scroll events back-to-back (coalesced before the prop can flip).
    await act(async () => {
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    })

    // The synchronous in-flight latch must gate the 2nd event out entirely.
    expect(loadOlder).toHaveBeenCalledTimes(1)

    // Cleanup: resolve the pending promise so React doesn't warn on unmount.
    await act(async () => { resolveOlder(); await Promise.resolve() })
  })
})

describe('ChatTranscriptView — jump-to-result scroll + highlight', () => {
  it('scrolls the jump target into view (centered) and flashes a highlight on it', async () => {
    const scrollSpy = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scrollSpy

    const props = { ...viewProps(WINDOW), jumpTarget: { runId: 1, idx: 2, nonce: 1 } }
    await act(async () => {
      root.render(React.createElement(ChatTranscriptView, props))
    })
    await flush()

    // Each row carries a stable data-msgkey so the view can find the target node.
    const target = container.querySelector('[data-msgkey="1:2"]') as HTMLElement
    expect(target).toBeTruthy()
    // The clicked message flashes (the brief highlight class is applied to it).
    expect(target.className).toContain('cct-jump-flash')
    // Non-target rows do NOT get the highlight.
    expect((container.querySelector('[data-msgkey="1:0"]') as HTMLElement).className).not.toContain('cct-jump-flash')
    // scrollIntoView was invoked on the target node, centered.
    expect(scrollSpy).toHaveBeenCalled()
    expect(scrollSpy.mock.instances[0]).toBe(target)
    expect(scrollSpy.mock.calls[0][0]).toMatchObject({ block: 'center' })
  })

  it('does NOT scroll or highlight when no jumpTarget is supplied', async () => {
    const scrollSpy = vi.fn()
    ;(Element.prototype as any).scrollIntoView = scrollSpy
    await act(async () => {
      root.render(React.createElement(ChatTranscriptView, viewProps(WINDOW)))
    })
    await flush()
    expect(scrollSpy).not.toHaveBeenCalled()
    expect(container.querySelector('.cct-jump-flash')).toBeNull()
  })

  it('removes the highlight after the flash window elapses', async () => {
    vi.useFakeTimers()
    ;(Element.prototype as any).scrollIntoView = vi.fn()
    try {
      const props = { ...viewProps(WINDOW), jumpTarget: { runId: 1, idx: 1, nonce: 7 } }
      await act(async () => {
        root.render(React.createElement(ChatTranscriptView, props))
      })
      // Flush the layout effect's microtasks under fake timers.
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(container.querySelector('[data-msgkey="1:1"]')?.className).toContain('cct-jump-flash')
      // After the flash duration, the highlight is gone (UI not stuck on it).
      await act(async () => { vi.advanceTimersByTime(2200) })
      expect(container.querySelector('[data-msgkey="1:1"]')?.className ?? '').not.toContain('cct-jump-flash')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ChatTranscript (container)', () => {
  it('instantiates EXACTLY ONE windowing hook (one tail read, one subscription)', async () => {
    const readMessages = vi.fn(async () => WINDOW)
    const onNewMessages = vi.fn(() => () => {})
    ;(globalThis as any).window.electronAPI = { logs2: { readMessages, onNewMessages } }

    await act(async () => {
      root.render(React.createElement(ChatTranscript, { scope: { sessionId: 's1' } }))
    })
    await flush()

    // Single instance: exactly one initial tail read and one new-messages sub.
    const tailReads = readMessages.mock.calls.filter((c: any[]) => c[0]?.anchor === 'tail')
    expect(tailReads.length).toBe(1)
    expect(onNewMessages).toHaveBeenCalledTimes(1)

    // And it renders the view content from that one window.
    const text = container.textContent || ''
    expect(text).toContain('claude')
    expect(container.querySelector('[data-divider="clear"]')).toBeTruthy()
  })
})
