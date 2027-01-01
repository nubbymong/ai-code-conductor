// @vitest-environment jsdom
// tests/unit/renderer/logs/chat-transcript.test.tsx
//
// Render tests for the split transcript:
//   - ChatTranscriptView (PRESENTATIONAL): role headers (you/claude), a tool row
//     and dividers render from injected props — NO hook, NO IPC. A row of an
//     unknown kind (one an older build stored) draws nothing (LOG1).
// The container that wrapped the hook for the view is gone (nothing used it: the Logs page and a tab's
// pane each own their one useWindowedTurns). The windowing logic is covered by use-windowed-turns.test.tsx.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import ChatTranscriptView from '../../../../src/renderer/components/logs/ChatTranscriptView'
import type { Logs2Message } from '../../../../src/renderer/hooks/useWindowedTurns'
import '../../../helpers/window-providers'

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

const at = (h: number, m: number, day = 13): number => new Date(2026, 11, day, h, m, 0).getTime()
const keysOf = (): Array<string | null> => [...container.querySelectorAll('[data-msgkey]')].map((n) => n.getAttribute('data-msgkey'))
const press = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }) }
const fold = (n = 0) => container.querySelectorAll<HTMLElement>('[data-fold]')[n]
const foldButton = (n = 0) => fold(n)?.querySelector('button.lg-run') as HTMLElement

describe('ChatTranscriptView (presentational)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 17, 12, 0, 0)) })
  afterEach(() => { vi.useRealTimers() })

  it('your prompt is a raised block under You with its time; a reply is plain text under the harness\'s name from the shared harnessName map, with the mark the registry gives it; a tool call is not drawn until its fold opens; an unknown kind draws nothing (LOG1)', async () => {
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(WINDOW))) })
    await flush()
    const you = container.querySelector('[data-role="user"]') as HTMLElement
    expect(you.getAttribute('data-who')).toBe('you')
    expect(you.querySelector('.lg-who')?.textContent).toContain('You')
    expect(you.querySelector('.lg-text')?.textContent).toContain('hello claude')
    const reply = container.querySelector('[data-role="assistant"]') as HTMLElement
    expect(reply.querySelector('.lg-who')?.textContent).toContain('Claude')
    expect(reply.querySelector('[data-testid="provider-mark-claude"]')).toBeTruthy()
    expect(container.querySelector('strong')?.textContent).toBe('there') // Markdown, sanitised, as before
    // The old words and marks are gone: no lower-case "you", no "claude", no glyphs.
    expect(container.textContent).not.toContain(YOU)
    expect(container.textContent).not.toContain(CLAUDE)
    // The tool call is one fold, closed; the unknown row is not drawn, not even a wrapper.
    expect(container.querySelector('[data-testid="logs-conv-wait"]')).toBeNull()
    expect(fold().textContent).toContain('1 tool')
    expect(container.querySelector('[data-msgkey="1:2"]')).toBeNull()
    expect(container.querySelector('[data-msgkey="1:5"]')).toBeNull()
    expect(container.querySelector('[data-divider="clear"]')).toBeTruthy()
    expect(container.querySelector('[data-divider="relaunch"]')).toBeTruthy()
  })

  it('a reply of a run of the other harness reads that harness\'s name and mark', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'assistant', content: 'from one', provider: 'claude', ts: at(9, 25) }),
      msg({ idx: 1, kind: 'message', role: 'assistant', content: 'from the other', provider: 'codex', runId: 2, ts: at(9, 26) }),
    ]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    const replies = [...container.querySelectorAll('[data-role="assistant"]')]
    expect(replies.map((r) => r.querySelector('.lg-who')?.textContent)).toEqual(['Claude09:25', 'Codex09:26'])
    expect(replies[1].querySelector('[data-testid="provider-mark-codex"]')).toBeTruthy()
    expect(replies[0].querySelector('[data-testid="provider-mark-codex"]')).toBeNull()
  })

  it('a reply\'s mark is the one the list draws: the harness\'s own, in its dark circle, and the words next to it say the name once', async () => {
    const rows = [msg({ idx: 0, kind: 'message', role: 'assistant', content: 'a reply', provider: 'claude', ts: at(9, 25) })]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    const mark = container.querySelector('[data-role="assistant"] > .hpill--mark') as HTMLElement
    expect(mark).toBeTruthy()
    expect(mark.getAttribute('data-harness')).toBe('claude')
    expect(mark.getAttribute('aria-hidden')).toBe('true')
  })

  it('everything between two messages is one fold: its count and the tools by how often they ran; it opens to the calls, and a call opens to its input', async () => {
    const tools = ['Bash', 'Bash', 'Agent', 'Read', 'Bash', 'Read', 'Read'].map((name, i) =>
      msg({ idx: 1 + i, kind: 'tool_call', role: 'assistant', toolName: name, toolMeta: JSON.stringify({ command: `run ${i}` }), ts: at(9, 26) }))
    const rows = [msg({ idx: 0, kind: 'message', role: 'user', content: 'go', ts: at(9, 25) }), ...tools, msg({ idx: 8, kind: 'message', role: 'assistant', content: 'done', ts: at(9, 30) })]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    expect(container.querySelectorAll('[data-fold]')).toHaveLength(1)
    expect(foldButton().querySelector('.k')?.textContent).toBe('7 tools')
    expect(foldButton().querySelector('.v')?.textContent).toBe('Bash 3 \u00b7 Read 3 \u00b7 Agent 1')
    expect(foldButton().getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-fold] [data-msgkey]')).toHaveLength(0)
    await press(foldButton())
    expect(foldButton().getAttribute('aria-expanded')).toBe('true')
    const calls = [...fold().querySelectorAll('button[aria-expanded]')].filter((b) => b !== foldButton())
    expect(calls).toHaveLength(7)
    expect(fold().querySelector('[data-tool-detail]')).toBeNull()
    await press(calls[0])
    expect(fold().querySelector('[data-tool-detail]')?.textContent).toContain('run 0')
    await press(foldButton())
    expect(fold().querySelectorAll('button[aria-expanded]')).toHaveLength(1)
  })

  it('a background result is counted apart from the tools in its fold, and a quiet line opens to its words', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'assistant', content: 'working', ts: at(9, 25) }),
      msg({ idx: 1, kind: 'background', role: 'user', content: '<task-notification>found-word</task-notification>', ts: at(9, 26) }),
      ...Array.from({ length: 9 }, (_, i) => msg({ idx: 2 + i, kind: 'tool_call', role: 'assistant', toolName: 'Bash', ts: at(9, 27) })),
      msg({ idx: 11, kind: 'message', role: 'user', content: 'ok', ts: at(9, 30) }),
    ]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    expect(foldButton().querySelector('.k')?.textContent).toBe('1 background result \u00b7 9 tools')
    expect(foldButton().querySelector('.v')?.textContent).toBe('Bash 9')
    await press(foldButton())
    expect(container.querySelector('[data-quiet="background"]')).toBeTruthy()
    expect(container.textContent).not.toContain('found-word')
    await press(container.querySelector('[data-quiet="background"] button'))
    expect(container.querySelector('[data-testid="quiet-text"]')?.textContent).toContain('found-word')
  })

  it('a command, an interruption and a context row fold like a tool, each named by its kind; their words are not drawn', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'a real prompt', ts: at(9, 46) }),
      msg({ idx: 1, kind: 'command', role: 'user', content: '<command-name>/model</command-name> SECRET-A', ts: at(9, 46) }),
      msg({ idx: 2, kind: 'interrupt', role: 'user', content: '[Request interrupted by user] SECRET-C', ts: at(9, 46) }),
      msg({ idx: 3, kind: 'context', role: 'user', content: '<user-prompt-submit-hook>SECRET-E', ts: at(9, 46) }),
    ]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    expect(foldButton().querySelector('.k')?.textContent).toBe('1 command \u00b7 1 interruption \u00b7 1 context line')
    expect(container.textContent).not.toMatch(/SECRET/)
    await press(foldButton())
    expect([...container.querySelectorAll('[data-quiet]')].map((l) => l.textContent)).toEqual(['Command09:46', 'Interrupted09:46', 'Context09:46'])
    expect(container.textContent).not.toMatch(/SECRET/)
    // Only the typed prompt is "you".
    expect(container.querySelectorAll('[data-role="user"]')).toHaveLength(1)
  })

  it('a compaction is a boundary line with its time that opens to its words, not a fold', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'q', ts: at(9, 25) }),
      msg({ idx: 1, kind: 'compaction', role: 'user', content: 'This session is being continued SECRET-D', ts: at(9, 46) }),
      msg({ idx: 2, kind: 'message', role: 'assistant', content: 'a', ts: at(9, 47) }),
    ]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    expect(container.querySelectorAll('[data-fold]')).toHaveLength(0)
    expect(container.querySelector('[data-quiet="compaction"]')?.textContent).toBe('Compacted09:46')
    expect(container.textContent).not.toContain('SECRET-D')
  })

  it('a line with its time marks the first day, each new day, each resume, and each rotation; none is upper case', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'q', ts: at(23, 50, 13) }),
      msg({ idx: 1, kind: 'relaunch', role: 'system', content: '', ts: at(0, 5, 14) }),
      msg({ idx: 2, kind: 'message', role: 'assistant', content: 'a', ts: at(0, 6, 14) }),
      msg({ idx: 3, kind: 'clear', role: 'system', content: '', ts: at(0, 9, 14) }),
    ]
    // (a window that does not hold the end cannot tell that nothing follows the rotation, so it says Continued)
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows), atEnd: false, loadNewer: vi.fn(async () => {}) })) })
    const seps = [...container.querySelectorAll('[role="separator"]')].map((n) => n.textContent)
    expect(seps).toEqual(['Sun 13 Dec', 'Mon 14 Dec', 'Resumed 00:05', 'Continued 00:09'])
    const cls = [...container.querySelectorAll('[role="separator"]')].map((n) => n.className).join(' ')
    expect(cls).not.toMatch(/uppercase/)
    // a rotation that ends the conversation has nothing after it: no Continued
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    expect([...container.querySelectorAll('[role="separator"]')].map((n) => n.textContent)).toEqual(['Sun 13 Dec', 'Mon 14 Dec', 'Resumed 00:05'])
  })

  it('a boundary that falls inside a run of tool calls sits inside the fold, and the fold is still one', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'q', ts: at(9, 25) }),
      msg({ idx: 1, kind: 'tool_call', role: 'assistant', toolName: 'Bash', ts: at(9, 26) }),
      msg({ idx: 2, kind: 'relaunch', role: 'system', content: '', ts: at(9, 52) }),
      msg({ idx: 3, kind: 'tool_call', role: 'assistant', toolName: 'Read', ts: at(9, 53) }),
      msg({ idx: 4, kind: 'message', role: 'assistant', content: 'a', ts: at(9, 54) }),
    ]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    expect(container.querySelectorAll('[data-fold]')).toHaveLength(1)
    expect(container.querySelector('[data-divider="relaunch"]')).toBeNull()
    expect(foldButton().querySelector('.k')?.textContent).toBe('2 tools')
    await press(foldButton())
    expect(fold().querySelector('[data-divider="relaunch"]')?.textContent).toBe('Resumed 09:52')
  })

  it('a reply is clamped with More; More opens it; a prompt is not clamped at the reply\'s length', async () => {
    const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n\n')
    const rows = [msg({ idx: 0, kind: 'message', role: 'user', content: long, ts: at(9, 25) }), msg({ idx: 1, kind: 'message', role: 'assistant', content: long, ts: at(9, 26) })]
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(rows))) })
    const reply = container.querySelector('[data-role="assistant"]') as HTMLElement
    expect(reply.querySelector('[data-clamped]')?.getAttribute('data-clamped')).toBe('true')
    expect((container.querySelector('[data-role="user"]') as HTMLElement).querySelector('[data-clamped]')?.getAttribute('data-clamped')).toBe('false')
    const more = [...reply.querySelectorAll('button')].find((b) => b.textContent === 'More') as HTMLElement
    expect(more).toBeTruthy()
    await press(more)
    expect(reply.querySelector('[data-clamped]')?.getAttribute('data-clamped')).toBe('false')
    expect([...reply.querySelectorAll('button')].some((b) => b.textContent === 'Less')).toBe(true)
  })

  it('the scroller is a log region named Messages, in the tab order', async () => {
    await act(async () => { root.render(React.createElement(ChatTranscriptView, viewProps(WINDOW))) })
    const s = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
    expect(s.getAttribute('role')).toBe('log')
    expect(s.getAttribute('aria-label')).toBe('Messages')
    expect(s.getAttribute('tabindex')).toBe('0')
    expect(s.getAttribute('data-ux-id')).toBe('logs-messages')
  })

  describe('Older and Newer, the two ends of what is loaded', () => {
    it('Older is a button at the top, Newer one at the bottom; each loads its page; none where the conversation starts or ends', async () => {
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atStart: false, atEnd: false, loadOlder, loadNewer })) })
      const older = container.querySelector('[data-sentinel="top"] button') as HTMLElement
      const newer = container.querySelector('[data-sentinel="bottom"] button') as HTMLElement
      expect(older.textContent).toBe('Older')
      expect(newer.textContent).toBe('Newer')
      expect(older.getAttribute('data-ux-id')).toBe('logs-older')
      expect(newer.getAttribute('data-ux-id')).toBe('logs-newer')
      await press(older)
      expect(loadOlder).toHaveBeenCalledTimes(1)
      await press(newer)
      expect(loadNewer).toHaveBeenCalledTimes(1)
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atStart: true, atEnd: true, loadOlder, loadNewer })) })
      expect(container.querySelector('[data-sentinel="top"] button')).toBeNull()
      expect(container.querySelector('[data-sentinel="bottom"] button')).toBeNull()
    })

    it('the waiting line stands in the place of a page on its way, with no button and, in its first 300 ms, no words', async () => {
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atStart: false, atEnd: false, loadingOlder: true, loadingNewer: true, loadNewer: vi.fn(async () => {}) })) })
      expect(container.querySelector('[data-sentinel="top"] [data-testid="logs-older-wait"]')).toBeTruthy()
      expect(container.querySelector('[data-sentinel="bottom"] [data-testid="logs-newer-wait"]')).toBeTruthy()
      expect(container.querySelector('[data-testid="logs-older-wait"]')!.getAttribute('data-wait-form')).toBe('edge')
      expect(container.querySelector('[data-sentinel="top"] button')).toBeNull()
      expect(container.querySelector('[data-sentinel="bottom"] button')).toBeNull()
      expect(container.textContent).not.toMatch(/loading/i)
      // After 300 ms each says its word (this file freezes the date, so the clock is moved by hand as the timer runs).
      await act(async () => { vi.setSystemTime(Date.now() + 400); await new Promise((r) => setTimeout(r, 330)) })
      expect(container.querySelector('[data-testid="logs-older-wait"] output')!.textContent).toBe('Loading older')
      expect(container.querySelector('[data-testid="logs-newer-wait"] output')!.textContent).toBe('Loading newer')
    })

    it('a page that could not be read says Could not load with Retry in its own place, and Retry asks for it again', async () => {
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atStart: false, atEnd: false, pageError: 'older', loadOlder, loadNewer })) })
      expect(container.querySelector('[data-sentinel="top"]')?.textContent).toBe('Could not loadRetry')
      expect(container.querySelector('[data-sentinel="top"] button')?.textContent).toBe('Retry')
      await press(container.querySelector('[data-sentinel="top"] button'))
      expect(loadOlder).toHaveBeenCalledTimes(1)
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atStart: false, atEnd: false, pageError: 'newer', loadOlder, loadNewer })) })
      expect(container.querySelector('[data-sentinel="bottom"]')?.textContent).toBe('Could not loadRetry')
      await press(container.querySelector('[data-sentinel="bottom"] button'))
      expect(loadNewer).toHaveBeenCalledTimes(1)
    })

    it('scrolling to the bottom of what is loaded loads the newer page once, and does not make the reader follow', async () => {
      let resolveNewer: () => void = () => {}
      const loadNewer = vi.fn(() => new Promise<void>((res) => { resolveNewer = res }))
      const setFollow = vi.fn()
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atEnd: false, loadNewer, setFollow })) })
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      Object.defineProperty(scroller, 'scrollHeight', { value: 1000, configurable: true })
      Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true })
      scroller.scrollTop = 790 // at the bottom
      await act(async () => {
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
      })
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect(setFollow).not.toHaveBeenCalledWith(true)
      await act(async () => { resolveNewer(); await Promise.resolve() })
    })

    it('at the bottom of the end of the conversation the reader follows; one scrolled up does not', async () => {
      const setFollow = vi.fn()
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(WINDOW), atStart: true, atEnd: true, follow: false, setFollow })) })
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      Object.defineProperty(scroller, 'scrollHeight', { value: 1000, configurable: true })
      Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true })
      scroller.scrollTop = 790
      await act(async () => { scroller.dispatchEvent(new Event('scroll', { bubbles: true })) })
      expect(setFollow).toHaveBeenCalledWith(true)
    })
  })

  describe('Plain', () => {
    const rowsP = (): Logs2Message[] => [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'a **bold** prompt\nsecond line', ts: at(9, 25) }),
      msg({ idx: 1, kind: 'tool_call', role: 'assistant', toolName: 'Bash', toolMeta: JSON.stringify({ command: 'git status\nmore' }), ts: at(9, 26) }),
      msg({ idx: 2, kind: 'background', role: 'user', content: 'SECRET words', ts: at(9, 27) }),
      msg({ idx: 3, kind: 'message', role: 'assistant', content: Array.from({ length: 40 }, (_, i) => `reply ${i}`).join('\n\n') + ' **kept**', ts: at(9, 28) }),
    ]
    const plain = (extra: Record<string, unknown> = {}) => React.createElement(ChatTranscriptView, { ...viewProps(rowsP()), view: 'plain' as const, ...extra })

    it('draws text, not Markdown: the marks stay as typed, nothing is clamped, nothing folds', async () => {
      await act(async () => { root.render(plain()) })
      expect(container.querySelector('strong')).toBeNull()
      expect(container.querySelector('.logs-md')).toBeNull()
      expect(container.querySelector('[data-clamped]')).toBeNull()
      expect(container.querySelector('[data-fold]')).toBeNull()
      expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'More')).toBe(false)
      const lines = [...container.querySelectorAll('.lg-pr')]
      expect(lines[0].querySelector('.x')?.textContent).toBe('a **bold** prompt\nsecond line')
      expect(lines[3].querySelector('.x')?.textContent).toContain('reply 39 **kept**')
    })

    it('one line each: time, who, the words; a tool is time, the tool and the first line of its input; a background result is one quiet line named by its kind', async () => {
      await act(async () => { root.render(plain()) })
      const lines = [...container.querySelectorAll('.lg-pr')]
      expect(lines).toHaveLength(4)
      expect(lines.map((l) => l.getAttribute('data-k'))).toEqual(['you', 'tool', 'quiet', 'claude'])
      expect(lines[0].querySelector('time')?.textContent).toBe('09:25')
      expect(lines[0].querySelector('.w')?.textContent).toBe('You')
      expect(lines[1].querySelector('.n')?.textContent).toBe('Bash')
      expect(lines[1].querySelector('.x')?.textContent).toContain('git status')
      expect(lines[1].querySelector('.x')?.textContent).not.toContain('more')
      expect(lines[2].textContent).toContain('Background')
      expect(container.textContent).not.toContain('SECRET')
      expect(lines[3].querySelector('.w')?.textContent).toBe('Claude')
      // a tool line does not open
      expect(container.querySelectorAll('[data-tool-detail]')).toHaveLength(0)
      expect(lines[1].querySelector('button')).toBeNull()
    })

    it('a rule beside each prompt, the same boundaries as Chat, the picked line marked', async () => {
      const rows = [...rowsP(), msg({ idx: 4, kind: 'relaunch', role: 'system', content: '', ts: at(9, 52) }), msg({ idx: 5, kind: 'compaction', role: 'user', content: 'x', ts: at(9, 53) })]
      await act(async () => { root.render(plain({ messages: rows, picked: { runId: 1, idx: 3 } })) })
      expect(container.querySelector('.lg-pr[data-k="you"]')).toBeTruthy()
      expect([...container.querySelectorAll('.lg-pd')].map((n) => n.textContent)).toEqual(['Sun 13 Dec', 'Resumed 09:52', 'Compacted 09:53'])
      expect([...container.querySelectorAll('[data-picked]')].map((n) => n.getAttribute('data-msgkey'))).toEqual(['1:3'])
    })

    it('Older and Newer, the skeleton and Could not load are the same as in Chat', async () => {
      const loadOlder = vi.fn(async () => {})
      await act(async () => { root.render(plain({ atStart: false, loadOlder })) })
      await press(container.querySelector('[data-sentinel="top"] button'))
      expect(loadOlder).toHaveBeenCalledTimes(1)
      await act(async () => { root.render(plain({ atStart: false, loadingOlder: true })) })
      expect(container.querySelector('[data-sentinel="top"] [data-testid="logs-older-wait"]')).toBeTruthy()
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps([]), view: 'plain' as const, error: new Error('x'), retry: vi.fn() })) })
      expect(container.textContent).toContain('Could not load')
    })
  })

  describe('a switch between Chat and Plain keeps the line at the top at the top', () => {
    const proto = Element.prototype as any
    const orig = proto.getBoundingClientRect
    let top = 0
    // A row is 100 px tall in Chat and 20 px in Plain: read from the view that is drawn, as a browser's layout is.
    const rect = (t: number, h: number) => ({ top: t, bottom: t + h, height: h, left: 0, right: 100, width: 100, x: 0, y: t, toJSON: () => ({}) })
    beforeEach(() => {
      top = 0
      proto.getBoundingClientRect = function (this: HTMLElement) {
        if (this.getAttribute('data-testid') === 'chat-transcript') return rect(0, 300)
        const s = this.getAttribute('data-seq')
        const height = this.closest('.lg-plain') ? 20 : 100
        return s === null ? rect(0, 0) : rect(Number(s) * height - top, height)
      }
    })
    afterEach(() => { proto.getBoundingClientRect = orig })

    it('the first message in view is still the first in view, at the same height, after the other view is drawn', async () => {
      const rows = Array.from({ length: 12 }, (_, i) => msg({ idx: i, kind: 'message', role: i % 2 ? 'assistant' : 'user', content: `m${i}`, ts: at(9, i) }))
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows), view: 'chat' as const })) })
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => { top = v }, configurable: true })
      top = 450 // message 4 is the first one in view, 50 px of it above the view
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows), view: 'plain' as const })) })
      // message 4 sits at 4 * 20 = 80 in Plain; it was 50 px above the top, so the view's top is 80 + 50
      expect(top).toBe(130)
      expect(container.querySelector('[data-seq="4"]')).toBeTruthy()
    })

    it('a row that is inside a fold in Chat is found by the fold that holds it', async () => {
      const rows = [
        msg({ idx: 0, kind: 'message', role: 'user', content: 'q', ts: at(9, 0) }),
        ...Array.from({ length: 5 }, (_, i) => msg({ idx: 1 + i, kind: 'tool_call', role: 'assistant', toolName: 'Bash', ts: at(9, 1 + i) })),
        msg({ idx: 6, kind: 'message', role: 'assistant', content: 'a', ts: at(9, 9) }),
      ]
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows), view: 'plain' as const })) })
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => { top = v }, configurable: true })
      top = 3 * 20 + 5 // tool row 3 (seq 3) is the first in view
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows), view: 'chat' as const })) })
      // the fold holds seq 1..5 and is drawn at seq 1: the view goes to the fold's own top, not into the void
      const f = container.querySelector('[data-fold]') as HTMLElement
      expect(f.getAttribute('data-seq')).toBe('1')
      // the fold is the second line of the Chat view (message 'q' above it), 100 px down: the view's top is the fold's top, exactly
      expect(top).toBe(100)
    })
  })

  // a 'jump' into a fold: the fold with the row opens (the row is what the reader asked to see)
  // Added with the code, after it (not red first): the claim that a newer page that lets the oldest go keeps the line.
  describe('a newer page that lets the oldest page go keeps the line at the top at the top', () => {
    const proto = Element.prototype as any
    const orig = proto.getBoundingClientRect
    let top = 0
    const rect = (t: number, h: number) => ({ top: t, bottom: t + h, height: h, left: 0, right: 100, width: 100, x: 0, y: t, toJSON: () => ({}) })
    beforeEach(() => {
      top = 0
      proto.getBoundingClientRect = function (this: HTMLElement) {
        if (this.getAttribute('data-testid') === 'chat-transcript') return rect(0, 300)
        const s = this.getAttribute('data-seq')
        return s === null ? rect(0, 0) : rect(Number(s) * 100 - top, 100)
      }
    })
    afterEach(() => { proto.getBoundingClientRect = orig })

    const rowsOf = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => msg({ idx: from + i, kind: 'message', role: (from + i) % 2 ? 'assistant' : 'user', content: `m${from + i}`, ts: at(9, from + i) }))

    it('the message that was first in view is first in view, at the same height, once the window is drawn without the oldest rows', async () => {
      const loadNewer = vi.fn(async () => {})
      const props = { atStart: false, atEnd: false, loadNewer }
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rowsOf(0, 12)), ...props, trimToken: 0 })) })
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => { top = v }, configurable: true })
      top = 450 // message 4 is first in view, 50 px of it above the view
      await press(container.querySelector('[data-sentinel="bottom"] button'))
      expect(loadNewer).toHaveBeenCalledTimes(1)
      // the hook's answer: three rows gone from the top, three new at the bottom, and its token moved
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rowsOf(3, 15)), ...props, trimToken: 1 })) })
      expect(container.querySelector('[data-seq="1"]')!.getAttribute('data-msgkey')).toBe('1:4')
      // message 4 is now the second line (100 px down) and keeps its 50 px above the view
      expect(top).toBe(150)
    })

    it('without a new token the scroll is left alone', async () => {
      const loadNewer = vi.fn(async () => {})
      const props = { atStart: false, atEnd: false, loadNewer }
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rowsOf(0, 12)), ...props, trimToken: 0 })) })
      const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
      Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => { top = v }, configurable: true })
      top = 450
      await press(container.querySelector('[data-sentinel="bottom"] button'))
      await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rowsOf(0, 15)), ...props, trimToken: 0 })) })
      expect(top).toBe(450)
    })
  })

  it('a fold with the row that was jumped to or picked is open', async () => {
    const rows = [
      msg({ idx: 0, kind: 'message', role: 'user', content: 'q', ts: at(9, 25) }),
      msg({ idx: 1, kind: 'background', role: 'user', content: 'found-word', ts: at(9, 26) }),
      msg({ idx: 2, kind: 'tool_call', role: 'assistant', toolName: 'Bash', ts: at(9, 27) }),
      msg({ idx: 3, kind: 'message', role: 'assistant', content: 'a', ts: at(9, 28) }),
    ]
    ;(Element.prototype as any).scrollIntoView = vi.fn()
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps(rows), picked: { runId: 1, idx: 1 } })) })
    expect(foldButton().getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-msgkey="1:1"]')?.getAttribute('data-picked')).toBe('true')
    await press(foldButton()) // the reader's own press wins
    expect(foldButton().getAttribute('aria-expanded')).toBe('false')
  })

  it('a first page that is on its way is the waiting line: no spinner, no words in its first 300 ms; a failed one says "Could not load" and offers Retry', async () => {
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps([]), loading: true })) })
    expect(container.querySelector('[data-testid="logs-conv-wait"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="logs-conv-wait"]')!.getAttribute('data-wait-form')).toBe('column')
    expect(container.textContent).toBe('')
    expect(container.querySelector('.wt-light')).toBeNull()
    // After 300 ms the line is drawn with its light and says its word (this file freezes the date, so the clock is moved by hand as the timer runs).
    await act(async () => { vi.setSystemTime(Date.now() + 400); await new Promise((r) => setTimeout(r, 330)) })
    expect(container.querySelector('[data-testid="logs-conv-wait"] .wt-light')).not.toBeNull()
    expect(container.querySelector('[data-testid="logs-conv-wait"] output')!.textContent).toBe('Loading')
    const retry = vi.fn()
    await act(async () => { root.render(React.createElement(ChatTranscriptView, { ...viewProps([]), error: new Error('x'), retry })) })
    expect(container.textContent).toContain('Could not load')
    await press([...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry'))
    expect(retry).toHaveBeenCalledTimes(1)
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
    scroller.scrollTop = 500 // the reader is somewhere in the middle first (a scroll asks for a page only toward the edge they MOVED to)
    await act(async () => { scroller.dispatchEvent(new Event('scroll', { bubbles: true })) })
    expect(loadOlder).not.toHaveBeenCalled()
    scroller.scrollTop = 0 // and goes to the very top → under TOP_THRESHOLD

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

// ---- LOGS40 PR 2, the review round: the view's own states ------------------
describe('ChatTranscriptView — the review round', () => {
  const proto = Element.prototype as any
  const hproto = HTMLElement.prototype as any
  const origRect = proto.getBoundingClientRect
  const rect = (t: number, h: number) => ({ top: t, bottom: t + h, height: h, left: 0, right: 100, width: 100, x: 0, y: t, toJSON: () => ({}) })
  // a row is 100 px tall, in the order it is given; the scroller is 300 px tall and scrolled to `top`
  let top = 0
  beforeEach(() => {
    top = 0
    proto.getBoundingClientRect = function (this: HTMLElement) {
      if (this.getAttribute('data-testid') === 'chat-transcript') return rect(0, 300)
      const sq = this.getAttribute('data-seq')
      return sq === null ? rect(0, 0) : rect(Number(sq) * 100 - top, 100)
    }
  })
  afterEach(() => { proto.getBoundingClientRect = origRect })

  const rowsOf = (from: number, to: number): Logs2Message[] =>
    Array.from({ length: to - from }, (_, i) => msg({ idx: from + i, kind: 'message', role: (from + i) % 2 ? 'assistant' : 'user', content: `m${from + i}`, ts: at(9, from + i) }))
  const toolsOf = (from: number, to: number): Logs2Message[] =>
    Array.from({ length: to - from }, (_, i) => msg({ idx: from + i, kind: 'tool_call', role: 'assistant', toolName: 'Bash', ts: at(9, from + i) }))
  const scrollerOf = () => container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
  const track = (scroller: HTMLElement) => Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v: number) => { top = v }, configurable: true })
  const draw = (props: Record<string, unknown>) => act(async () => { root.render(React.createElement(ChatTranscriptView, props as any)) })

  it('an older page that lets the newest page go keeps the line at the top at the top (the place is not lost on the fourth page)', async () => {
    const loadOlder = vi.fn(async () => {})
    const base = { atStart: false, atEnd: false, loadOlder, loadNewer: vi.fn(async () => {}) }
    await draw({ ...viewProps(rowsOf(10, 22)), ...base, prependToken: 0 })
    track(scrollerOf())
    top = 450 // idx 14 is the first line in view, 50 px of it above the view
    await press(container.querySelector('[data-sentinel="top"] button'))
    expect(loadOlder).toHaveBeenCalledTimes(1)
    // the hook's answer: three older rows in, the three newest let go, its token moved
    await draw({ ...viewProps(rowsOf(7, 19)), ...base, prependToken: 1 })
    expect(container.querySelector('[data-seq="7"]')!.getAttribute('data-msgkey')).toBe('1:14')
    expect(top).toBe(750) // idx 14 keeps its 50 px above the view
  })

  it('the line kept is the one at the top when the page is drawn, not when it was asked for: a reader who scrolled meanwhile is not taken back', async () => {
    const base = { atStart: false, atEnd: false, loadOlder: vi.fn(async () => {}), loadNewer: vi.fn(async () => {}) }
    await draw({ ...viewProps(rowsOf(10, 22)), ...base, prependToken: 0 })
    track(scrollerOf())
    top = 450
    await press(container.querySelector('[data-sentinel="top"] button'))
    top = 650 // while the page was on its way the reader went on: idx 16 is first in view, 50 px above
    await draw({ ...viewProps(rowsOf(7, 19)), ...base, prependToken: 1 })
    expect(top).toBe(950) // idx 16 is now seq 9: 900 + its 50 px
  })

  it('pressing Plain while following the end pins the view to the bottom, and does not end the follow', async () => {
    const setFollow = vi.fn()
    const base = { atStart: true, atEnd: true, follow: true, setFollow }
    await draw({ ...viewProps(rowsOf(0, 12)), ...base, view: 'chat' })
    const scroller = scrollerOf()
    track(scroller)
    Object.defineProperty(scroller, 'scrollHeight', { value: 5000, configurable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 300, configurable: true })
    scroller.scrollTo = vi.fn() as any
    top = 4700 // at the bottom
    await draw({ ...viewProps(rowsOf(0, 12)), ...base, view: 'plain' })
    expect(top).toBe(5000)
    await act(async () => { scroller.dispatchEvent(new Event('scroll', { bubbles: true })) })
    expect(setFollow).not.toHaveBeenCalledWith(false)
  })

  describe('a fold at the edge of what is loaded', () => {
    const reply = () => msg({ idx: 20, kind: 'message', role: 'assistant', content: 'done', ts: at(9, 20) })

    it('says "at least" until the older rows are held, and is still open when older calls join it', async () => {
      await draw({ ...viewProps([...toolsOf(11, 16), reply()]), atStart: false, atEnd: true })
      expect(fold().textContent).toContain('5+ tools')
      await press(foldButton())
      expect(foldButton().getAttribute('aria-expanded')).toBe('true')
      // an older page puts three more calls in the same fold; its first row is another row now
      await draw({ ...viewProps([...toolsOf(8, 16), reply()]), atStart: false, atEnd: true })
      expect(fold().textContent).toContain('8+ tools')
      expect(foldButton().getAttribute('aria-expanded')).toBe('true') // a fold the reader opened stays open
      await draw({ ...viewProps([...toolsOf(8, 16), reply()]), atStart: true, atEnd: true })
      expect(fold().textContent).toContain('8 tools')
      expect(fold().textContent).not.toContain('+')
      await press(foldButton())
      expect(foldButton().getAttribute('aria-expanded')).toBe('false') // the latest press is the one that counts
    })

    it('a fold that the reader closed stays closed when the older rows join it', async () => {
      await draw({ ...viewProps([...toolsOf(11, 16), reply()]), atStart: false, atEnd: true, jumpTarget: { runId: 1, idx: 12, nonce: 1 } })
      expect(foldButton().getAttribute('aria-expanded')).toBe('true') // the jumped-to line opened it
      await press(foldButton())
      expect(foldButton().getAttribute('aria-expanded')).toBe('false')
      await draw({ ...viewProps([...toolsOf(8, 16), reply()]), atStart: false, atEnd: true, jumpTarget: { runId: 1, idx: 12, nonce: 1 } })
      expect(foldButton().getAttribute('aria-expanded')).toBe('false')
    })
  })

  describe('Older and Newer load themselves as they come into view', () => {
    let geo = { scrollHeight: 300, clientHeight: 300 }
    const origClient = Object.getOwnPropertyDescriptor(hproto, 'clientHeight')
    const origScroll = Object.getOwnPropertyDescriptor(hproto, 'scrollHeight')
    const origTop = Object.getOwnPropertyDescriptor(proto, 'scrollTop')
    beforeEach(() => {
      geo = { scrollHeight: 300, clientHeight: 300 }
      const ofScroller = function (this: HTMLElement) { return this.getAttribute('data-testid') === 'chat-transcript' }
      Object.defineProperty(hproto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return ofScroller.call(this) ? geo.clientHeight : 0 } })
      Object.defineProperty(hproto, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return ofScroller.call(this) ? geo.scrollHeight : 0 } })
      // a browser keeps a scroll position inside the scrollable range: a box that is not taller than its view stays at 0
      const held = new WeakMap<Element, number>()
      Object.defineProperty(proto, 'scrollTop', {
        configurable: true,
        get(this: HTMLElement) { return held.get(this) ?? 0 },
        set(this: HTMLElement, v: number) { held.set(this, ofScroller.call(this) ? Math.max(0, Math.min(v, geo.scrollHeight - geo.clientHeight)) : v) },
      })
    })
    afterEach(() => {
      if (origClient) Object.defineProperty(hproto, 'clientHeight', origClient); else delete hproto.clientHeight
      if (origScroll) Object.defineProperty(hproto, 'scrollHeight', origScroll); else delete hproto.scrollHeight
      if (origTop) Object.defineProperty(proto, 'scrollTop', origTop); else delete proto.scrollTop
    })

    it('what is loaded does not fill the view: the Older page is read without a scroll', async () => {
      const loadOlder = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: false, atEnd: true, loadOlder })
      expect(loadOlder).toHaveBeenCalledTimes(1)
    })

    it('what is loaded does not fill the view and stops short of the end: the Newer page is read too, and a reader at the bottom is asked for as one', async () => {
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: true, atEnd: false, loadNewer })
      expect(loadNewer).toHaveBeenCalledTimes(1)
      const arg = (loadNewer.mock.calls[0] as unknown[])[0] as { stillAtBottom: () => boolean }
      expect(arg.stillAtBottom()).toBe(true)
    })

    it('nothing is read at the start or the end of the conversation, for a page that failed, or in a box with no size (hidden)', async () => {
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: true, atEnd: true, loadOlder, loadNewer })
      expect(loadOlder).not.toHaveBeenCalled()
      expect(loadNewer).not.toHaveBeenCalled()
      // an Older page that failed is asked for again by Retry only; a Newer page too
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: false, atEnd: true, pageError: 'older', loadOlder, loadNewer })
      expect(loadOlder).not.toHaveBeenCalled()
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: true, atEnd: false, pageError: 'newer', loadOlder, loadNewer })
      expect(loadNewer).not.toHaveBeenCalled()
      // a jump that failed: neither
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: false, atEnd: false, pageError: 'jump', loadOlder, loadNewer })
      expect(loadOlder).not.toHaveBeenCalled()
      expect(loadNewer).not.toHaveBeenCalled()
      geo = { scrollHeight: 0, clientHeight: 0 }
      await draw({ ...viewProps(rowsOf(10, 14)), atStart: false, atEnd: false, loadOlder, loadNewer })
      expect(loadOlder).not.toHaveBeenCalled()
      expect(loadNewer).not.toHaveBeenCalled()
    })

    it('a view that is filled is left to the reader\'s scroll (control)', async () => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      const loadOlder = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: false, loadOlder, loadNewer: vi.fn(async () => {}) })
      // the first draw lands at the bottom, far from the top
      expect(loadOlder).not.toHaveBeenCalled()
    })
  })

  describe('a live line is announced, and nothing else is', () => {
    const status = () => container.querySelector('[data-testid="logs-announce"]') as HTMLElement
    const origScrollTo = proto.scrollTo
    beforeEach(() => { proto.scrollTo = vi.fn() })
    afterEach(() => { if (origScrollTo) proto.scrollTo = origScrollTo; else delete proto.scrollTo })
    const live = (rows: Logs2Message[], extra: Record<string, unknown> = {}) => ({ ...viewProps(rows), atStart: true, atEnd: true, follow: true, ...extra })

    it('the log region does not read whole windows out; a status line says the newest line while following', async () => {
      await draw(live(rowsOf(0, 5)))
      expect(scrollerOf().getAttribute('aria-live')).toBe('off')
      expect(status().getAttribute('role')).toBe('status')
      expect(status().getAttribute('aria-live')).toBe('polite')
      expect(status().className).toContain('sr-only')
      expect(status().textContent).toBe('') // opening a conversation announces nothing
      await draw(live([...rowsOf(0, 5), msg({ idx: 5, kind: 'message', role: 'assistant', content: 'the tests pass now', ts: at(9, 5) })]))
      expect(status().textContent).toBe('Claude: the tests pass now')
    })

    it('a switch of view, an older page and a line that arrives to a reader who scrolled up announce nothing', async () => {
      await draw(live(rowsOf(2, 7)))
      await draw(live(rowsOf(2, 7), { view: 'plain' }))
      expect(status().textContent).toBe('')
      await draw(live(rowsOf(0, 7), { view: 'plain', prependToken: 1 }))
      expect(status().textContent).toBe('')
      await draw(live(rowsOf(0, 8), { view: 'plain', prependToken: 1, follow: false }))
      expect(status().textContent).toBe('')
    })
  })

  describe('the focus stays where the reader pressed', () => {
    const base = (extra: Record<string, unknown> = {}) => ({ ...viewProps(rowsOf(10, 14)), atStart: false, atEnd: true, loadOlder: vi.fn(async () => {}), ...extra })

    it('Older, pressed from the keyboard, is still where the focus is when its page has landed', async () => {
      await draw(base())
      const older = container.querySelector('[data-sentinel="top"] button') as HTMLElement
      older.focus()
      expect(document.activeElement).toBe(older)
      await press(older)
      await draw(base({ loadingOlder: true }))
      expect(container.querySelector('[data-sentinel="top"] button')).toBeNull() // the waiting line: the button is not there
      await draw(base({ loadingOlder: false, messages: rowsOf(6, 14), prependToken: 1 }))
      const again = container.querySelector('[data-sentinel="top"] button') as HTMLElement
      expect(again).toBeTruthy()
      expect(document.activeElement).toBe(again)
    })

    it('when that page was the first there is no Older to focus, and the log region takes the focus', async () => {
      await draw(base())
      const older = container.querySelector('[data-sentinel="top"] button') as HTMLElement
      older.focus()
      await press(older)
      await draw(base({ loadingOlder: true }))
      await draw(base({ loadingOlder: false, atStart: true, messages: rowsOf(6, 14), prependToken: 1 }))
      expect(container.querySelector('[data-sentinel="top"] button')).toBeNull()
      expect(document.activeElement).toBe(scrollerOf())
    })

    it('a reader who has put the focus elsewhere in the meantime keeps it there', async () => {
      await draw(base())
      const older = container.querySelector('[data-sentinel="top"] button') as HTMLElement
      older.focus()
      await press(older)
      const other = document.createElement('input')
      document.body.appendChild(other)
      await draw(base({ loadingOlder: true }))
      other.focus()
      await draw(base({ loadingOlder: false, messages: rowsOf(6, 14), prependToken: 1 }))
      expect(document.activeElement).toBe(other)
      other.remove()
    })
  })

  it('a jump that could not be read says so in place, with Retry, over the rows held', async () => {
    const retry = vi.fn()
    await draw({ ...viewProps(rowsOf(10, 14)), atStart: true, atEnd: true, pageError: 'jump', retry })
    const state = container.querySelector('[data-testid="logs-state"]') as HTMLElement
    expect(state.textContent).toBe('Could not loadRetry')
    expect(container.querySelector('[data-seq="0"]')).toBeTruthy() // the rows are still there
    await press(state.querySelector('button'))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('a Newer page asked for from the bottom tells the hook whether the reader is still there', async () => {
    const loadNewer = vi.fn(async () => {})
    await draw({ ...viewProps(rowsOf(10, 13)), atStart: true, atEnd: false, loadNewer })
    const scroller = scrollerOf()
    track(scroller)
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000, configurable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true })
    top = 790
    await act(async () => { scroller.dispatchEvent(new Event('scroll', { bubbles: true })) })
    expect(loadNewer).toHaveBeenCalledTimes(1)
    const arg = (loadNewer.mock.calls[0] as unknown[])[0] as { stillAtBottom: () => boolean }
    expect(arg.stillAtBottom()).toBe(true)
    top = 100 // the reader has gone up since
    expect(arg.stillAtBottom()).toBe(false)
  })
})

// ---- LOGS40 PR 2, the second review round: what the view asks for, and in what words -------------------
describe('ChatTranscriptView — the second review round', () => {
  const proto = Element.prototype as any
  const hproto = HTMLElement.prototype as any
  let geo = { scrollHeight: 300, clientHeight: 300 }
  const origClient = Object.getOwnPropertyDescriptor(hproto, 'clientHeight')
  const origScroll = Object.getOwnPropertyDescriptor(hproto, 'scrollHeight')
  const origTop = Object.getOwnPropertyDescriptor(proto, 'scrollTop')
  const origScrollTo = proto.scrollTo
  beforeEach(() => {
    geo = { scrollHeight: 300, clientHeight: 300 }
    proto.scrollTo = vi.fn()
    const ofScroller = function (this: HTMLElement) { return this.getAttribute('data-testid') === 'chat-transcript' }
    Object.defineProperty(hproto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return ofScroller.call(this) ? geo.clientHeight : 0 } })
    Object.defineProperty(hproto, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return ofScroller.call(this) ? geo.scrollHeight : 0 } })
    const held = new WeakMap<Element, number>()
    Object.defineProperty(proto, 'scrollTop', {
      configurable: true,
      get(this: HTMLElement) { return held.get(this) ?? 0 },
      set(this: HTMLElement, v: number) { held.set(this, ofScroller.call(this) ? Math.max(0, Math.min(v, geo.scrollHeight - geo.clientHeight)) : v) },
    })
  })
  afterEach(() => {
    if (origClient) Object.defineProperty(hproto, 'clientHeight', origClient); else delete hproto.clientHeight
    if (origScroll) Object.defineProperty(hproto, 'scrollHeight', origScroll); else delete hproto.scrollHeight
    if (origTop) Object.defineProperty(proto, 'scrollTop', origTop); else delete proto.scrollTop
    if (origScrollTo) proto.scrollTo = origScrollTo; else delete proto.scrollTo
  })

  const rowsOf = (from: number, to: number): Logs2Message[] =>
    Array.from({ length: to - from }, (_, i) => msg({ idx: from + i, kind: 'message', role: (from + i) % 2 ? 'assistant' : 'user', content: `m${from + i}`, ts: at(9, from + i) }))
  const scrollerOf = () => container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
  const draw = (props: Record<string, unknown>) => act(async () => { root.render(React.createElement(ChatTranscriptView, props as any)) })
  const scrollTo = async (px: number) => {
    const el = scrollerOf()
    el.scrollTop = px
    await act(async () => { el.dispatchEvent(new Event('scroll', { bubbles: true })) })
  }

  describe('what asks for a page says whether it is a fill', () => {
    it('what is drawn does not fill the view: the self-load asks for a fill, for either end', async () => {
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: false, atEnd: false, loadOlder, loadNewer })
      expect(loadOlder).toHaveBeenCalledTimes(1)
      expect(loadOlder.mock.calls[0]).toEqual([{ fill: true }])
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect((loadNewer.mock.calls[0] as unknown[])[0]).toMatchObject({ fill: true })
    })

    it('a press on Older or Newer is the reader\'s: no fill (the click event is not what is passed)', async () => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: false, loadOlder, loadNewer })
      await flush()
      await scrollTo(2000) // away from both edges
      loadOlder.mockClear()
      loadNewer.mockClear()
      await press(container.querySelector('[data-sentinel="top"] button'))
      expect(loadOlder.mock.calls).toEqual([[{ fill: false }]])
      await press(container.querySelector('[data-sentinel="bottom"] button'))
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect((loadNewer.mock.calls[0] as unknown[])[0]).toMatchObject({ fill: false })
    })

    it('Retry, in the place of a page that could not be read, asks as the reader does: no fill', async () => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: false, pageError: 'older', loadOlder, loadNewer })
      await flush()
      loadOlder.mockClear()
      await press(container.querySelector('[data-sentinel="top"] [data-testid="logs-state"] button'))
      expect(loadOlder.mock.calls).toEqual([[{ fill: false }]])
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: false, pageError: 'newer', loadOlder, loadNewer })
      await flush()
      loadNewer.mockClear()
      await press(container.querySelector('[data-sentinel="bottom"] [data-testid="logs-state"] button'))
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect((loadNewer.mock.calls[0] as unknown[])[0]).toMatchObject({ fill: false })
    })

    it('a scroll that reaches one edge is the reader\'s: no fill', async () => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: false, loadOlder, loadNewer })
      await flush()
      loadOlder.mockClear()
      loadNewer.mockClear()
      await scrollTo(0)
      expect(loadOlder.mock.calls).toEqual([[{ fill: false }]])
      expect(loadNewer).not.toHaveBeenCalled()
      loadOlder.mockClear()
      await scrollTo(4700)
      expect(loadOlder).not.toHaveBeenCalled()
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect((loadNewer.mock.calls[0] as unknown[])[0]).toMatchObject({ fill: false })
    })

    it('a scroll with both edges within reach is not a reader reaching one: what is drawn does not fill the view, so both asks are fills', async () => {
      geo = { scrollHeight: 340, clientHeight: 300 } // a little taller than the view: every position is near both edges
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: false, atEnd: false, loadOlder, loadNewer })
      await flush()
      loadOlder.mockClear()
      loadNewer.mockClear()
      await scrollTo(20) // toward the top: Older only, and as a fill
      expect(loadOlder.mock.calls).toEqual([[{ fill: true }]])
      expect(loadNewer).not.toHaveBeenCalled()
      loadOlder.mockClear()
      await scrollTo(40) // toward the bottom: Newer only, and as a fill
      expect(loadOlder).not.toHaveBeenCalled()
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect((loadNewer.mock.calls[0] as unknown[])[0]).toMatchObject({ fill: true })
    })

    it('a window that holds the end, with both ends of what is drawn within reach, asks Older as a fill (there is no Newer row to make it so)', async () => {
      geo = { scrollHeight: 340, clientHeight: 300 }
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: false, atEnd: true, loadOlder, loadNewer })
      await flush()
      loadOlder.mockClear()
      loadNewer.mockClear()
      await scrollTo(20)
      expect(loadOlder.mock.calls).toEqual([[{ fill: true }]])
      expect(loadNewer).not.toHaveBeenCalled()
    })
  })

  // A scroll event is the reader's only when it MOVED them toward an edge. The view moves the scroller itself (the place kept as a
  // page lands, the bottom anchor, a jump, the follow, a pane made taller) and so does the browser (it clamps the position where
  // rows went): each sends a scroll event too, and an ask made for it traded one end of the window for the other, for ever.
  describe('a scroll event asks for a page only when the reader moved toward that edge', () => {
    const asked = async (atStart: boolean, atEnd: boolean) => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      const loadOlder = vi.fn(async () => {})
      const loadNewer = vi.fn(async () => {})
      const props = { ...viewProps(rowsOf(10, 22)), atStart, atEnd, loadOlder, loadNewer }
      await draw(props)
      await flush()
      loadOlder.mockClear()
      loadNewer.mockClear()
      return { loadOlder, loadNewer, props }
    }

    it('an event that moved nothing asks for nothing, wherever the scroller stands: the view put the reader there', async () => {
      // (the same props drawn again: only a commit follows, and the self-load, which keys on the rows, has nothing new to say)
      const { loadOlder, loadNewer, props } = await asked(false, false)
      // the view moves the reader to the top of what is drawn (a place kept), as the next commit sees it...
      scrollerOf().scrollTop = 20
      await draw(props)
      // ...and the scroll event that move owes arrives with the scroller still where it was put
      await act(async () => { scrollerOf().dispatchEvent(new Event('scroll', { bubbles: true })) })
      expect(loadOlder).not.toHaveBeenCalled()
      scrollerOf().scrollTop = 4690
      await draw(props)
      await act(async () => { scrollerOf().dispatchEvent(new Event('scroll', { bubbles: true })) })
      expect(loadNewer).not.toHaveBeenCalled()
    })

    it('near the top but moving down asks for nothing; moving up asks for Older, as the reader\'s own ask', async () => {
      const { loadOlder } = await asked(false, false)
      await scrollTo(1000) // up from the bottom anchor, and away from both edges: nothing
      await scrollTo(60) // up, near the top
      expect(loadOlder.mock.calls).toEqual([[{ fill: false }]])
      loadOlder.mockClear()
      await scrollTo(90) // still near the top, but moving down
      expect(loadOlder).not.toHaveBeenCalled()
    })

    it('near the bottom but moving up asks for nothing; moving down asks for Newer, as the reader\'s own ask', async () => {
      const { loadNewer } = await asked(false, false)
      await scrollTo(1000)
      await scrollTo(4700) // down, to the bottom
      expect(loadNewer).toHaveBeenCalledTimes(1)
      expect((loadNewer.mock.calls[0] as unknown[])[0]).toMatchObject({ fill: false })
      loadNewer.mockClear()
      await scrollTo(4690) // still at the bottom, but moving up
      expect(loadNewer).not.toHaveBeenCalled()
    })

    it('at the end of the conversation the Older ask stays the reader\'s when only the top is in reach, and a window that holds the end never asks Newer', async () => {
      const { loadOlder, loadNewer } = await asked(false, true)
      await scrollTo(1000)
      await scrollTo(0)
      expect(loadOlder.mock.calls).toEqual([[{ fill: false }]])
      await scrollTo(4700)
      expect(loadNewer).not.toHaveBeenCalled()
    })
  })

  // Where the end is held and everything drawn fits the view, nothing can scroll: no scroll event will ever say the reader is at
  // the bottom, so the view says it, and a live row is then drawn instead of a Newer row.
  describe('following comes back at an end that does not overflow the view', () => {
    const fits = async (extra: Record<string, unknown> = {}) => {
      const setFollow = vi.fn()
      await draw({ ...viewProps(rowsOf(10, 13)), atStart: true, atEnd: true, follow: false, setFollow, ...extra })
      await flush()
      return setFollow
    }

    it('the end is held, follow is off and everything fits: the view follows', async () => {
      geo = { scrollHeight: 300, clientHeight: 300 }
      const setFollow = await fits()
      expect(setFollow).toHaveBeenCalledWith(true)
    })

    it('not when it overflows, when the end is not held, when it already follows, or in a box with no size (controls)', async () => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      expect(await fits()).not.toHaveBeenCalledWith(true)
      geo = { scrollHeight: 300, clientHeight: 300 }
      expect(await fits({ atEnd: false, loadNewer: vi.fn(async () => {}) })).not.toHaveBeenCalledWith(true)
      expect(await fits({ follow: true })).not.toHaveBeenCalled()
      geo = { scrollHeight: 0, clientHeight: 0 }
      expect(await fits()).not.toHaveBeenCalledWith(true)
    })
  })

  describe('a jump that could not be read is said where the reader is', () => {
    it('the notice is the one that stays at the top of the scroller\'s view, whatever the reader has scrolled to, and Retry repeats the jump', async () => {
      geo = { scrollHeight: 5000, clientHeight: 300 }
      const retry = vi.fn()
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: true, atEnd: true, pageError: 'jump', retry })
      await scrollTo(1500) // clicked an outline tick from far down the transcript
      expect(scrollerOf().scrollTop).toBe(1500)
      const notice = container.querySelector('.lg-jumpfail') as HTMLElement
      expect(notice).toBeTruthy()
      expect(notice.parentElement).toBe(scrollerOf())
      expect(notice.querySelector('[data-testid="logs-state"]')?.textContent).toBe('Could not loadRetry')
      await press(notice.querySelector('button'))
      expect(retry).toHaveBeenCalledTimes(1)
    })

    it('it is drawn only for a jump, not for a page that failed at an edge', async () => {
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: true, pageError: 'older' })
      expect(container.querySelector('.lg-jumpfail')).toBeNull()
      await draw({ ...viewProps(rowsOf(10, 22)), atStart: false, atEnd: true, pageError: null })
      expect(container.querySelector('.lg-jumpfail')).toBeNull()
    })
  })
})
