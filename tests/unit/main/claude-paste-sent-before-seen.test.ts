// 2.1.3-beta.31 lane L7f (planning #536; the owner's report of 2026-12-08 on
// beta.30, a Claude Code tab on this computer): a picture pasted with Ctrl+V
// showed "[Image #N]", the user pressed Enter, the picture reached the model,
// and between that Enter and the reply the tab said "The picture is on the
// clipboard, but the session did not show it. Press Alt+V in the session to
// paste it." The paste watch (providers/claude/run-screen.ts,
// pasteClaudeClipboard) counted the prompt's placeholders every 150 ms for
// 10 s and took only a count above its start as the picture: a prompt the
// user had already sent reads empty, so the count never rose.
//  - Sent before the next reading (the placeholder never read): the session's
//    UserPromptSubmit hook says its prompt held an image placeholder, so the
//    paste answers the placeholder at once and no hint shows, on the tab's
//    terminal view and on the holder's screen of a tab the session helper
//    holds. A press from outside the terminal types no sentence after it
//    (the sentence would go on its own).
//  - Sent before the wait ends, the start read late (the reading before the
//    key failed, so the first reading after it, which already held the new
//    placeholder, became the start): the count falls below the start. With
//    no word from the hook, the hint says the picture may already be at the
//    prompt or sent, and to check for [Image #N]; it never says the session
//    did not show it. So does a sent prompt whose text the hook feed cut.
//  - A prompt the app could not read for what was under it (a running
//    turn's footer) says the same, with why; a question up keeps "did not
//    show it" (the question took the key). The helper route's own line says
//    it for a tab through the session helper on another machine.
//  - Kept: no word from the hook and a prompt read the same all through is a
//    picture the session did not show; another session's prompt, an agent's,
//    or a prompt with no placeholder changes nothing.
// Red on 3ce896323: each case of the owner's answered { outcome:
// 'no-placeholder' } after the 10 s wait, with the "did not show it" line.
// Mutants this must catch: any UserPromptSubmit taken (an agent's or another
// session's); a fall below the start not counted; the "may" line given to a
// question up.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'

const h = vi.hoisted(() => ({
  infos: [] as string[],
  /** The renderer's 'read' of each tab: its counts, one per read, the last kept; -1 reads as no prompt. */
  counts: new Map<string, number[]>(),
  asks: [] as string[],
}))

vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: () => false, remoteTabScreen: () => undefined }))
vi.mock('../../../src/main/canvas/claude-marker-typing', () => ({
  queueClaudeMarkerLine: vi.fn(),
  askClaudePrompt: vi.fn(async (sessionId: string) => {
    h.asks.push(sessionId)
    const q = h.counts.get(sessionId) ?? []
    const images = q.length > 1 ? q.shift()! : q[0]
    return images === undefined ? null : images < 0 ? { requestId: 'r', ok: false } : { requestId: 'r', ok: true, images }
  }),
}))
vi.mock('../../../src/main/providers', async () => {
  const { CLAUDE_RUN_SCREEN } = await import('../../../src/main/providers/claude/run-screen')
  return { getProvider: (id: string) => { if (id === 'claude') return { runScreen: CLAUDE_RUN_SCREEN }; throw new Error('no such provider in this test') } }
})
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { h.infos.push(m) },
  logWarn: () => {}, logError: () => {}, logDebug: () => {}, logTrace: () => {},
  setVerboseMode: () => {}, isVerboseMode: () => false, setVerboseBaseline: () => {},
  setTraceMode: () => {}, isTraceMode: () => false, installGlobalErrorHandlers: () => {}, closeDebugLogger: () => {},
}))

const input = await import('../../../src/main/session-input')
const { fromDoor } = await import('../../../src/main/paste/door-result')
const { hookEvent } = await import('../../../src/main/session-signals/hooks')
const clip = await import('../../../src/shared/clipboard-paste')
const route = await import('../../../src/main/paste/helper-route')

/** The real timer, for waiting on the paste's own start (taken before any test fakes it). */
const realSetTimeout = globalThis.setTimeout
const H = String.fromCharCode(0x2500)
const POINTER = String.fromCharCode(0x276f)
const row = (text: string) => ({ text, typed: text, inverse: '', width: text.length, end: text.length })
const images = (n: number) => Array.from({ length: n }, (_, i) => `[Image #${i + 1}]`).join(' ')
/** Claude Code's ready prompt on a holder's screen, holding `n` pictures. */
const holder = (n: number) => ({
  cols: 100, rows: 6, cut: false, title: '',
  lines: [row('Claude Code'), row(H.repeat(100)), row(`${POINTER} ${images(n)}`.trimEnd()), row(H.repeat(100)), row('  ? for shortcuts'), row('')],
})
const NOT_SHOWN = 'The picture is on the clipboard, but the session did not show it. Press Alt+V in the session to paste it.'
const CTRL_V = String.fromCharCode(0x16)
const SENTENCE = 'I just pasted an image, please view it.'
/** The door's word for a prompt that may have been sent (shared/clipboard-paste.ts PASTE_MAY_BE_SENT_WHY). */
const MAY_BE_SENT = 'may-be-sent'

class FakeRun { readonly writes: string[] = []; write(data: string): void { this.writes.push(data) } }
/** A run the session helper holds on this computer: its read of the holder's
 *  screen, the next entry per read (an Error is a read that fails). */
class FakeHeldRun extends FakeRun {
  constructor(private readonly screens: unknown[]) { super() }
  get screenRead(): () => Promise<unknown> {
    const q = this.screens
    return async () => {
      const next = q.length > 1 ? q.shift() : q[0]
      if (next instanceof Error) throw next
      return next
    }
  }
}
const runs = new Map<string, FakeRun>()
const ports = {
  write: (sessionId: string, data: string): void => { runs.get(sessionId)?.write(data) },
  run: (sessionId: string) => runs.get(sessionId) as never,
  tmuxWrapped: () => false,
  providerOf: () => 'claude' as const,
  isAskSession: () => false,
}
let n = 0
const tab = <R extends FakeRun>(run: R): { id: string; run: R } => { const id = `sb${++n}`; runs.set(id, run); return { id, run } }

/** The session's prompt sent, as its UserPromptSubmit hook reaches main
 *  (session-signals/hooks.ts hookEvent: what the gateway and a holder hand). */
function promptSent(sessionId: string, prompt: unknown, extra: { agentId?: string; cut?: boolean } = {}): void {
  hookEvent({
    sessionId, event: 'UserPromptSubmit', ts: Date.now(),
    ...(extra.agentId ? { agentId: extra.agentId } : {}),
    payload: { hook_event_name: 'UserPromptSubmit', prompt, ...(extra.cut ? { cut: true } : {}) },
  }, 'gateway')
}

/** The paste asked, once its key is written (the paste's own start may wait
 *  on the app's hook feed, a module load, before its key). */
async function started<T>(run: FakeRun, paste: Promise<T>): Promise<{ paste: Promise<T> }> {
  for (let i = 0; i < 400 && run.writes.length === 0; i++) {
    await vi.advanceTimersByTimeAsync(0)
    if (run.writes.length === 0) await new Promise((resolve) => { realSetTimeout(resolve, 5) })
  }
  expect(run.writes, 'the key was written').toEqual([CTRL_V])
  // In an object: an async function returning the promise itself would wait for it.
  return { paste }
}

async function settle(result: Promise<unknown>): Promise<unknown> {
  let done = false
  let value: unknown
  void result.then((v) => { done = true; value = v })
  for (let i = 0; i < 400 && !done; i++) await vi.advanceTimersByTimeAsync(50)
  expect(done, 'the paste settled').toBe(true)
  return value
}

// The paste watch reads the app's hook events only in the app's own process
// (Electron's main process): stand in for it here.
let hadElectron: PropertyDescriptor | undefined
beforeAll(() => {
  input.setSessionInputPorts(ports)
  hadElectron = Object.getOwnPropertyDescriptor(process.versions, 'electron')
  Object.defineProperty(process.versions, 'electron', { value: '43.0.0', configurable: true, enumerable: true })
})
afterAll(() => {
  if (hadElectron) Object.defineProperty(process.versions, 'electron', hadElectron)
  else delete (process.versions as Record<string, unknown>).electron
})
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  h.infos = []; h.counts.clear(); h.asks = []
})
afterEach(() => { vi.useRealTimers() })

describe('the owner\'s case: the user sent the picture before the app read it (lane L7f)', () => {
  it('on this computer, sent before the next reading: the hook says the prompt held a placeholder, so the placeholder is answered at once and no hint shows', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0])
    const t0 = Date.now()
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, null))
    await vi.advanceTimersByTimeAsync(1_000)
    promptSent(id, '[Image #3] what does this screen say?')
    expect(await settle(paste)).toEqual({ outcome: 'placeholder' })
    expect(Date.now() - t0).toBeLessThan(input.CLIPBOARD_PLACEHOLDER_WAIT_MS)
    expect(run.writes).toEqual([CTRL_V])
    expect(fromDoor({ outcome: 'placeholder' })).toEqual({ outcome: 'pasted' })
    const line = h.infos.find((m) => m.includes('UserPromptSubmit'))
    expect(line).toBe(`[clipboard-paste] ${id}: the session's prompt went with an image placeholder after the key (its UserPromptSubmit hook), so the picture is not reported as not shown`)
    expect(line).not.toContain('what does this screen say')
  })

  it('on a tab the session helper holds, sent before the next reading: the same, read on its holder\'s screen', async () => {
    const { id, run } = tab(new FakeHeldRun([holder(0)]))
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, null))
    await vi.advanceTimersByTimeAsync(600)
    promptSent(id, 'look [Image #1]')
    expect(await settle(paste)).toEqual({ outcome: 'placeholder' })
    expect(run.writes).toEqual([CTRL_V])
    expect(h.asks).toEqual([])
  })

  it('a press from outside the terminal whose picture the user sent first: nothing more typed, so no sentence goes on its own', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0])
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, SENTENCE))
    await vi.advanceTimersByTimeAsync(450)
    promptSent(id, '[Image #2]')
    expect(await settle(paste)).toEqual({ outcome: 'placeholder' })
    expect(run.writes).toEqual([CTRL_V])
  })

  it('on this computer, the start read late and the prompt sent before the wait ends: the count falls, and the hint says it may already be there or sent, never that the session did not show it', async () => {
    const { id, run } = tab(new FakeRun())
    // The reading before the key fails; the first after it already holds the
    // new placeholder (the start); then the user sends and the prompt is empty.
    h.counts.set(id, [-1, 1, 1, 0])
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, null))
    const result = await settle(paste)
    expect(result).toEqual({ outcome: 'no-placeholder', why: MAY_BE_SENT })
    expect(run.writes).toEqual([CTRL_V])
    const hint = fromDoor(result as never)
    expect(hint).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: clip.PASTE_MAY_BE_SENT_NOTE })
    expect(clip.PASTE_MAY_BE_SENT_NOTE).toContain('check the prompt or the conversation for [Image #N]')
    expect(clip.PASTE_MAY_BE_SENT_NOTE).not.toMatch(/did not show/)
    expect(h.infos).toContain(`[clipboard-paste] ${id}: no new placeholder seen on its terminal view, and the prompt may have been sent after the key: its pictures went from 1 to 0`)
  })

  it('on a tab the session helper holds, the same: the holder\'s first read fails, then the new placeholder, then the prompt sent', async () => {
    const { id, run } = tab(new FakeHeldRun([new Error('read failed'), holder(1), holder(1), holder(0)]))
    const result = await settle((await started(run, input.pasteFromClipboard(id, CTRL_V, null))).paste)
    expect(result).toEqual({ outcome: 'no-placeholder', why: MAY_BE_SENT })
    expect(h.infos).toContain(`[clipboard-paste] ${id}: no new placeholder seen on its holder's screen, and the prompt may have been sent after the key: its pictures went from 1 to 0`)
  })

  it('an earlier picture at the prompt, read before the key, and the prompt sent: the fall says the same', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [1, 1, 1, 0])
    expect(await settle((await started(run, input.pasteFromClipboard(id, CTRL_V, null))).paste)).toEqual({ outcome: 'no-placeholder', why: MAY_BE_SENT })
  })

  it('a sent prompt whose text the hook feed cut (or a holder\'s hook mode cut), with no placeholder in what is left: it may have gone with the picture', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0])
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, null))
    await vi.advanceTimersByTimeAsync(300)
    promptSent(id, `${'x'.repeat(2048)}${String.fromCharCode(0x2026)}[truncated]`)
    expect(await settle(paste)).toEqual({ outcome: 'no-placeholder', why: MAY_BE_SENT })
    expect(h.infos).toContain(`[clipboard-paste] ${id}: no new placeholder seen on its terminal view, and the prompt may have been sent after the key: a prompt went whose text the hook feed did not carry whole`)
    const b = tab(new FakeRun())
    h.counts.set(b.id, [0])
    const { paste: pasteB } = await started(b.run, input.pasteFromClipboard(b.id, CTRL_V, null))
    await vi.advanceTimersByTimeAsync(300)
    promptSent(b.id, 'short', { cut: true })
    expect(await settle(pasteB)).toEqual({ outcome: 'no-placeholder', why: MAY_BE_SENT })
  })
})

describe('what stays as it was', () => {
  it('no word from the hook and a prompt read the same all through: the session did not show it, today\'s line', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0])
    const result = await settle((await started(run, input.pasteFromClipboard(id, CTRL_V, null))).paste)
    expect(result).toEqual({ outcome: 'no-placeholder' })
    expect(fromDoor(result as never)).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: NOT_SHOWN })
  })

  it('another session\'s prompt, an agent\'s, and a prompt with no placeholder change nothing', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0])
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, null))
    await vi.advanceTimersByTimeAsync(300)
    promptSent('someone-else', '[Image #1]')
    promptSent(id, '[Image #1] from an agent', { agentId: 'agent-7' })
    promptSent(id, 'a prompt with no picture in it')
    expect(await settle(paste)).toEqual({ outcome: 'no-placeholder' })
  })

  it('the picture seen at the prompt is the placeholder, as before, whatever the hook says after', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0, 0, 1])
    expect(await settle((await started(run, input.pasteFromClipboard(id, CTRL_V, null))).paste)).toEqual({ outcome: 'placeholder' })
  })

  it('a session gone in the wait is gone, as before', async () => {
    const { id, run } = tab(new FakeRun())
    h.counts.set(id, [0])
    const { paste } = await started(run, input.pasteFromClipboard(id, CTRL_V, null))
    await vi.advanceTimersByTimeAsync(300)
    runs.set(id, new FakeRun())
    promptSent(id, '[Image #1]')
    expect(await settle(paste)).toEqual({ outcome: 'session-gone' })
  })
})

describe('the hint\'s words for a prompt the app could not read', () => {
  it('what was under the prompt (a running turn\'s footer): the picture may be there, with why; a question up keeps "did not show it", with why', () => {
    const footer = fromDoor({ outcome: 'no-placeholder', why: 'not-footer-row' }) as { reason: string; note: string }
    expect(footer.reason).toBe('no-placeholder')
    expect(footer.note).toBe(`${clip.PASTE_MAY_BE_SENT_NOTE} The app could not see it because other output was under the session's prompt.`)
    for (const why of ['footer-too-tall', 'no-prompt-box', 'scrolled-back', 'no-rows', 'busy']) {
      expect((fromDoor({ outcome: 'no-placeholder', why }) as { note: string }).note, why).toMatch(/^The picture is on the clipboard, and it may already be at the session's prompt or sent with it: .* The app could not see it because .+\.$/)
    }
    for (const why of ['blocking-words', 'blocking-row']) {
      expect((fromDoor({ outcome: 'no-placeholder', why }) as { note: string }).note, why).toBe(`${NOT_SHOWN} The app could not see it because the session was asking a question.`)
    }
  })

  it('the door\'s word is the one the hint\'s words know; the Mac names the key Option+V in the new line too', () => {
    expect(clip.PASTE_MAY_BE_SENT_WHY).toBe(MAY_BE_SENT)
    expect(clip.noteForPlatform(clip.PASTE_MAY_BE_SENT_NOTE, 'darwin')).toMatch(/press Option\+V in the session/)
  })

  it('a tab through the session helper on another machine: the route\'s own line, naming the session\'s machine, never this computer\'s clipboard', async () => {
    const ESC_V = '\u001bv'
    const picture = { isEmpty: () => false, toPNG: () => Buffer.from([1, 2, 3]), toJPEG: () => Buffer.from([1]) }
    let answer: unknown = { outcome: 'no-placeholder', why: MAY_BE_SENT }
    const r = route.helperPasteRoute({
      tab: () => ({ standIn: true, key: { bytes: ESC_V, chord: 'alt+v', from: 'default' }, put: async () => ({ name: 'p.png', sha256: 'x' }) }),
      readPicture: async () => picture,
      readCopiedImage: async () => ({ error: 'no-image' }),
      write: async () => 'written',
      door: async () => answer as never,
    })
    const press = { sessionId: 'rt1', chord: 'image' as const, focused: true }
    expect(await r.paste('rt1', { press })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: route.HELPER_MAY_BE_SENT_NOTE })
    answer = { outcome: 'no-placeholder', why: 'not-footer-row' }
    expect(await r.paste('rt1', { press })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: `${route.HELPER_MAY_BE_SENT_NOTE} The app could not see it because other output was under the session's prompt.` })
    answer = { outcome: 'no-placeholder', why: 'blocking-words' }
    expect(await r.paste('rt1', { press })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: `${route.HELPER_NO_PLACEHOLDER_NOTE} The app could not see it because the session was asking a question.` })
    answer = { outcome: 'no-placeholder' }
    expect(await r.paste('rt1', { press })).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: route.HELPER_NO_PLACEHOLDER_NOTE })
    expect(route.HELPER_MAY_BE_SENT_NOTE).toMatch(/session's machine/)
    expect(route.HELPER_MAY_BE_SENT_NOTE).not.toMatch(/on the clipboard/)
    expect(route.HELPER_MAY_BE_SENT_NOTE).toContain('check the prompt or the conversation for [Image #N]')
    expect(route.HELPER_MAY_BE_SENT_NOTE).not.toMatch(/\u2014/)
    expect(clip.PASTE_MAY_BE_SENT_NOTE).not.toMatch(/\u2014/)
  })
})
