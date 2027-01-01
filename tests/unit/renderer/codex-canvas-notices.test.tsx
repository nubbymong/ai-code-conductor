// @vitest-environment jsdom
//
// [host] WP2 PR 4, P4.1 (row 51): the Agent Canvas page's one-line notices for
// a Codex session (src/renderer/components/CodexCanvasNotices.tsx):
//  - a canvas skill that could not be put in the account's own skills folder,
//    which, and why (section 10 question 5, answered C), from main's launch
//    record; nothing while every skill is in place;
//  - no turn events yet (its hooks not trusted), so a filed review goes in
//    only if Codex's prompt is ready within two minutes (2.1.3-beta.37:
//    nothing writes it again after that), read from the hook stream;
//  - a filed review or verdict the agent did not get, with the line and why,
//    on the canvas it was filed on, kept while the page is closed (review
//    A-1: src/renderer/stores/codexMarkerNoticeStore.ts) until dismissed.
// For a Claude session only the last of these, in the same words, which name
// no provider (main reports a Claude marker it dropped untyped the same way).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import CodexCanvasNotices from '../../../src/renderer/components/CodexCanvasNotices'
import { useCodexMarkerNoticeStore, setupCodexMarkerNoticeListener, parseMarkerUndelivered, _resetCodexMarkerNoticesForTest, MARKER_NOTICES_PER_CANVAS, MARKER_NOTICE_CANVASES } from '../../../src/renderer/stores/codexMarkerNoticeStore'
import type { CanvasMarkerUndelivered, CanvasSessionGuidance } from '../../../src/shared/types'
import type { HookEventSignal } from '../../../src/shared/hook-types'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const SID = 'ntc11111ntc11111ntc11111'
let host: HTMLDivElement
let root: Root
let guidance: CanvasSessionGuidance | null
/** What main answers to hooks.heard: has the session sent any event in its run. */
let heardNow: boolean
let hookListeners: Array<(e: HookEventSignal) => void>
let undeliveredListeners: Array<(u: CanvasMarkerUndelivered) => void>

function setProvider(provider: 'claude' | 'codex'): void {
  useSessionStore.setState({ sessions: [{ id: SID, provider, createdAt: 1, ptyExited: false } as never] } as never)
}

async function mount(canvasId: string | null = 'c'): Promise<void> {
  await act(async () => { root.render(<CodexCanvasNotices sessionId={SID} canvasId={canvasId} />) })
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
}
const push = async (u: unknown): Promise<void> => {
  await act(async () => { undeliveredListeners.forEach((cb) => cb(u as CanvasMarkerUndelivered)) })
}

beforeEach(() => {
  guidance = null
  heardNow = false
  hookListeners = []
  undeliveredListeners = []
  ;(window as any).electronAPI = {
    canvas: {
      sessionGuidance: async () => guidance,
      onAgentMarkerUndelivered: (cb: (u: CanvasMarkerUndelivered) => void) => { undeliveredListeners.push(cb); return () => {} },
    },
    hooks: {
      heard: async () => heardNow,
      onEvent: (cb: (e: HookEventSignal) => void) => { hookListeners.push(cb); return () => {} },
    },
  }
  _resetCodexMarkerNoticesForTest()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const text = (id: string): string | null => host.querySelector(`[data-testid="${id}"]`)?.textContent ?? null

describe('a Codex session\'s canvas notices', () => {
  it.each([
    ['one skill of the user\'s own', 'own-skill', ['agent-canvas'], 'This Codex session has the canvas tools without the app\'s agent-canvas skill: a skill or link of that name in this account\'s Codex skills folder is not the app\'s, and the app never replaces it.'],
    ['two skills of the user\'s own', 'own-skill', ['agent-canvas', 'conductor-vision'], 'This Codex session has the canvas tools without the app\'s agent-canvas and conductor-vision skills: skills or links of those names in this account\'s Codex skills folder are not the app\'s, and the app never replaces them.'],
    ['one that could not be put in place', 'skills-not-staged', ['canvas-plan'], 'This Codex session has the canvas tools without the app\'s canvas-plan skill: the app could not put it in this account\'s Codex skills folder.'],
    ['none could be put in place', 'skills-not-staged', ['agent-canvas', 'canvas-plan', 'conductor-vision'], 'This Codex session has the canvas tools without the app\'s agent-canvas, canvas-plan and conductor-vision skills: the app could not put them in this account\'s Codex skills folder.'],
  ] as const)('[host] says which skill is missing and why (%s), question 5 answered C', async (_name, reason, skills, line) => {
    setProvider('codex')
    guidance = { guidance: 'tools-only', reason, skills: [...skills] }
    heardNow = true
    await mount()
    expect(text('codex-canvas-guidance')).toBe(line)
  })

  it('[host] a skill name that is not a plain name is never shown (the record is main\'s, still read as data)', async () => {
    setProvider('codex')
    guidance = { guidance: 'tools-only', reason: 'own-skill', skills: ['agent-canvas', '<b>x</b>', 'a'.repeat(200)] }
    heardNow = true
    await mount()
    expect(text('codex-canvas-guidance')).toBe('This Codex session has the canvas tools without the app\'s agent-canvas skill: a skill or link of that name in this account\'s Codex skills folder is not the app\'s, and the app never replaces it.')
  })

  it('[host] a copy of the app\'s that could not be removed or rebuilt is never said to be the user\'s: the line says the app could not put it in (review B-Q1)', async () => {
    setProvider('codex')
    guidance = { guidance: 'tools-only', reason: 'skills-not-staged', skills: ['agent-canvas'] }
    heardNow = true
    await mount()
    expect(text('codex-canvas-guidance')).toMatch(/the app could not put it in/)
    expect(text('codex-canvas-guidance')).not.toMatch(/not the app's|never replaces/)
  })

  it('[host] no line while every skill is in place, however the session was started (the picker included): the skills reach every conversation of the account', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    await mount()
    expect(text('codex-canvas-guidance')).toBeNull()
    expect(host.innerHTML).not.toMatch(/resume picker|developer instructions/)
  })

  it('[host] a marker not confirmed in the prompt: may still be there, unsent, never said to be taken back (review R-1)', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    await mount()
    await push({ sessionId: SID, canvasId: 'c', line: 'Approved v2 on the canvas', reason: 'not-drawn' })
    expect(text('codex-canvas-undelivered')).toBe('The agent did not get "Approved v2 on the canvas": the app could not confirm it in the agent\'s prompt. If it is still there, send it or clear it in the session.')
    expect(text('codex-canvas-undelivered')).not.toMatch(/taken back/)
  })

  it('nothing when the guidance came with the tools and turn events arrive', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    await mount()
    expect(host.querySelector('[data-testid="codex-canvas-notices"]')).toBeNull()
  })

  it('no turn event yet: says a filed review goes in only if its prompt is ready within two minutes, until the first event arrives', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    await mount()
    // 2.1.3-beta.37 (recheck MAJOR): no turn's end comes to write it again, so
    // the strip promises no delivery after the wait.
    expect(text('codex-canvas-no-turn-events')).toMatch(/no turn events yet .* goes in only if its prompt is ready on screen within two minutes\.$/)
    expect(text('codex-canvas-no-turn-events')).not.toMatch(/reaches it once/)
    await act(async () => { hookListeners.forEach((cb) => cb({ sessionId: 'another', event: 'Stop', ts: 2 })) })
    expect(text('codex-canvas-no-turn-events')).not.toBeNull()
    await act(async () => { hookListeners.forEach((cb) => cb({ sessionId: SID, event: 'Stop', ts: 3 })) })
    expect(text('codex-canvas-no-turn-events')).toBeNull()
  })

  it('a marker Codex did not get: the line and why, until dismissed', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    await mount()
    const line = `Review #3 ${String.fromCharCode(0x2014)} 5 notes ${String.fromCharCode(0xb7)} canvas_review R3`
    await push({ sessionId: 'another', canvasId: 'c', line: 'x', reason: 'busy-timeout' })
    expect(text('codex-canvas-undelivered')).toBeNull()
    await push({ sessionId: SID, canvasId: 'c', line, reason: 'busy-timeout' })
    expect(text('codex-canvas-undelivered')).toContain(line)
    expect(text('codex-canvas-undelivered')).toMatch(/stayed busy/)
    await act(async () => { (host.querySelector('[data-testid="codex-canvas-undelivered-dismiss"]') as HTMLButtonElement).click() })
    expect(text('codex-canvas-undelivered')).toBeNull()
  })

  it('[host] one that fails while the page is closed is kept, and shown when the canvas is open again', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    setupCodexMarkerNoticeListener()
    await push({ sessionId: SID, canvasId: 'c', line: 'Approved v4 on the canvas', reason: 'busy-timeout' })
    expect(host.innerHTML).toBe('')
    await mount('c')
    expect(text('codex-canvas-undelivered')).toContain('Approved v4 on the canvas')
    // Closing the page and opening it again keeps it.
    await act(async () => { root.render(<></>) })
    expect(text('codex-canvas-undelivered')).toBeNull()
    await mount('c')
    expect(text('codex-canvas-undelivered')).toContain('Approved v4 on the canvas')
  })

  it('[host] shown on the canvas it was filed on, not on another one the page has open', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    await mount('other-canvas')
    await push({ sessionId: SID, canvasId: 'c', line: 'Review #2 filed', reason: 'prompt-on-screen' })
    expect(text('codex-canvas-undelivered')).toBeNull()
    await mount(null)
    expect(text('codex-canvas-undelivered')).toBeNull()
    await mount('c')
    expect(text('codex-canvas-undelivered')).toContain('Review #2 filed')
  })

  it('[host] dismissed stays dismissed when the page is opened again', async () => {
    setProvider('codex')
    guidance = { guidance: 'full' }
    heardNow = true
    await mount('c')
    await push({ sessionId: SID, canvasId: 'c', line: 'Approved v5 on the canvas', reason: 'not-drawn' })
    await act(async () => { (host.querySelector('[data-testid="codex-canvas-undelivered-dismiss"]') as HTMLButtonElement).click() })
    await act(async () => { root.render(<></>) })
    await mount('c')
    expect(text('codex-canvas-undelivered')).toBeNull()
    expect(useCodexMarkerNoticeStore.getState().byCanvasId).toEqual({})
  })

  it('a Claude session: no skills line and no turn-event line, whatever main or the hook stream says', async () => {
    setProvider('claude')
    guidance = { guidance: 'tools-only', reason: 'own-skill', skills: ['agent-canvas'] }
    await mount()
    expect(host.innerHTML).toBe('')
  })

  it('[host] a Claude session: a line it did not get is shown on its canvas, in the same words, until dismissed', async () => {
    setProvider('claude')
    guidance = { guidance: 'tools-only', reason: 'own-skill', skills: ['agent-canvas'] }
    await mount('c')
    await push({ sessionId: SID, canvasId: 'c', line: 'Approved v2 on the canvas', reason: 'busy-timeout' })
    expect(text('codex-canvas-undelivered')).toBe('The agent did not get "Approved v2 on the canvas": it stayed busy, or its prompt was not ready, for two minutes. You can type it into the session yourself.')
    expect(text('codex-canvas-guidance')).toBeNull()
    expect(text('codex-canvas-no-turn-events')).toBeNull()
    await act(async () => { (host.querySelector('[data-testid="codex-canvas-undelivered-dismiss"]') as HTMLButtonElement).click() })
    expect(host.innerHTML).toBe('')
    await push({ sessionId: SID, canvasId: 'c', line: 'Review #3 filed', reason: 'session-gone' })
    expect(text('codex-canvas-undelivered')).toBe('The agent did not get "Review #3 filed": the session ended or restarted first, or the line could not be typed into it. You can type it into the session yourself.')
  })

  it('[host] the not-sent words name no provider, for every reason', async () => {
    setProvider('claude')
    await mount('c')
    const reasons = ['busy-timeout', 'prompt-on-screen', 'too-tall', 'not-drawn', 'refused-text', 'session-gone'] as const
    for (const reason of reasons) {
      await push({ sessionId: SID, canvasId: 'c', line: `line for ${reason}`, reason })
      const shown = Array.from(host.querySelectorAll('[data-testid="codex-canvas-undelivered"]'))
        .map((el) => el.textContent ?? '')
        .find((t) => t.includes(`"line for ${reason}"`))
      expect(shown, reason).toMatch(/^The agent did not get "/)
      expect(shown, reason).not.toMatch(/codex|claude/i)
    }
  })
})

describe('the undelivered-marker store (review A-1)', () => {
  it('[host] listens once for the renderer\'s life', () => {
    setupCodexMarkerNoticeListener()
    setupCodexMarkerNoticeListener()
    expect(undeliveredListeners).toHaveLength(1)
  })

  it.each([
    ['nothing', undefined],
    ['no canvas', { sessionId: SID, line: 'x', reason: 'busy-timeout' }],
    ['an empty line', { sessionId: SID, canvasId: 'c', line: '', reason: 'busy-timeout' }],
    ['a reason main never sends', { sessionId: SID, canvasId: 'c', line: 'x', reason: 'made-up' }],
    ['a field of the wrong type', { sessionId: SID, canvasId: 7, line: 'x', reason: 'busy-timeout' }],
  ])('[host] keeps no push with %s', async (_name, raw) => {
    expect(parseMarkerUndelivered(raw)).toBeNull()
    setupCodexMarkerNoticeListener()
    await push(raw)
    expect(useCodexMarkerNoticeStore.getState().byCanvasId).toEqual({})
  })

  it('[host] bounded per canvas and in canvases, the oldest let go first', () => {
    const add = useCodexMarkerNoticeStore.getState().add
    for (let i = 0; i < MARKER_NOTICES_PER_CANVAS + 3; i++) add({ sessionId: SID, canvasId: 'c', line: `line ${i}`, reason: 'busy-timeout' })
    const lines = useCodexMarkerNoticeStore.getState().byCanvasId.c.map((u) => u.line)
    expect(lines).toHaveLength(MARKER_NOTICES_PER_CANVAS)
    expect(lines[lines.length - 1]).toBe(`line ${MARKER_NOTICES_PER_CANVAS + 2}`)
    for (let i = 0; i < MARKER_NOTICE_CANVASES + 2; i++) add({ sessionId: SID, canvasId: `k${i}`, line: 'x', reason: 'busy-timeout' })
    const ids = Object.keys(useCodexMarkerNoticeStore.getState().byCanvasId)
    expect(ids).toHaveLength(MARKER_NOTICE_CANVASES)
    expect(ids).not.toContain('c')
    expect(ids).toContain(`k${MARKER_NOTICE_CANVASES + 1}`)
  })
})

// #880: main tells that a tab's canvas note waits for its turn to end, though it answered the filing "sent": the tab
// sends no turn events, and the door that types the note found the turn on screen.
describe('a canvas note main holds for a turn says so in its tab', () => {
  it.each([['codex', 'Waiting for Codex'], ['claude', 'Waiting for Claude Code']] as const)('[host] a %s tab', async (provider, words) => {
    const waits: Array<(sessionId: unknown) => void> = []
    ;(window as any).electronAPI.canvas.onAgentMarkerWaiting = (cb: (sessionId: unknown) => void) => { waits.push(cb); return () => {} }
    useSessionStore.setState({ sessions: [{ id: SID, label: 'a', provider, sessionType: 'local', createdAt: 1 } as never] } as never)
    usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
    setupCodexMarkerNoticeListener()
    await act(async () => { waits.forEach((cb) => { cb({ sessionId: 7 }); cb({ sessionId: 'no-such-session' }); cb({ sessionId: SID, over: false }) }) })
    expect(Object.keys(usePasteHintStore.getState().notices)).toEqual([SID])
    expect(usePasteHintStore.getState().notices[SID]).toMatchObject({ text: words, tone: 'info', untilSeen: true })
  })

  it('[host] the notice goes once the note is typed, or is dropped', async () => {
    const waits: Array<(w: unknown) => void> = []
    ;(window as any).electronAPI.canvas.onAgentMarkerWaiting = (cb: (w: unknown) => void) => { waits.push(cb); return () => {} }
    useSessionStore.setState({ sessions: [{ id: SID, label: 'a', provider: 'codex', sessionType: 'local', createdAt: 1 } as never] } as never)
    usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
    setupCodexMarkerNoticeListener()
    const tell = (over: boolean) => act(async () => { waits.forEach((cb) => cb({ sessionId: SID, line: 'a line', canvasId: 'c', over })) })
    await tell(false)
    expect(usePasteHintStore.getState().notices[SID]).toBeDefined()
    await tell(true)
    expect(usePasteHintStore.getState().notices[SID]).toBeUndefined()
    await tell(false)
    expect(usePasteHintStore.getState().notices[SID]).toBeDefined()
    await push({ sessionId: SID, canvasId: 'c', line: 'a line', reason: 'session-gone' })
    expect(usePasteHintStore.getState().notices[SID]).toBeUndefined()
  })

  it('[host] two notes that wait: the end of one leaves the word for the other', async () => {
    const waits: Array<(w: unknown) => void> = []
    ;(window as any).electronAPI.canvas.onAgentMarkerWaiting = (cb: (w: unknown) => void) => { waits.push(cb); return () => {} }
    useSessionStore.setState({ sessions: [{ id: SID, label: 'a', provider: 'codex', sessionType: 'local', createdAt: 1 } as never] } as never)
    usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
    setupCodexMarkerNoticeListener()
    const tell = (line: string, over: boolean) => act(async () => { waits.forEach((cb) => cb({ sessionId: SID, line, canvasId: 'c', over })) })
    await tell('one', false)
    await tell('two', false)
    await tell('two', true)
    expect(usePasteHintStore.getState().notices[SID]).toBeDefined()
    // A note that ends and never said it waits takes no other's word.
    await push({ sessionId: SID, canvasId: 'c', line: 'three', reason: 'too-tall' })
    expect(usePasteHintStore.getState().notices[SID]).toBeDefined()
    await tell('one', true)
    expect(usePasteHintStore.getState().notices[SID]).toBeUndefined()
  })
})
