// sendExitKeys and a key that waits for the run's screen (issue 803), against
// fake ports, a fake clock and a fake holder screen read. The keys' own list
// and the whole quit are in pty-quit-exit-keys-local.test.ts; this holds what
// only sendExitKeys decides:
//  - a key with a screen check is typed only after the run's own held screen
//    (the holder's read of a tab the session helper holds on this computer)
//    passed it, at its time and again at each retry time, at most once;
//  - a tab through the session helper on ANOTHER machine is never read or
//    given such a key (the quit's Enter goes only to a CLI this computer
//    started: no SSH path is touched);
//  - a check that throws, a read that fails and a run that is no longer the
//    session's type nothing;
//  - the one line it logs when it types names the session and the choice and
//    carries no text of the screen.
//  - when the 5 s cap ends a tab that was not answered, noteQuitCapped logs ONE
//    line of counts: the tries made, the reads that failed, and whether any read
//    held the question's title row (a yes or no), never a row of the screen, and
//    none for a tab that was answered, one that ended by itself or one with no key
//    that reads a screen.
// Red on 05fa7f578: sendExitKeys typed every key blind (`onScreen` was never
// read), so Enter went in at 800 ms whatever the screen showed.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({
  helperTabs: new Set<string>(),
  remoteReads: 0,
  logs: [] as string[],
  keys: [] as Array<Record<string, unknown>>,
}))

vi.mock('../../../src/main/remote-helper', () => ({
  isRemoteHelperTab: (sessionId: string) => h.helperTabs.has(sessionId),
  remoteTabScreen: () => async () => { h.remoteReads++; return QUESTION_ROWS },
}))
vi.mock('../../../src/main/providers', () => ({ getProvider: () => ({ exitKeys: h.keys }) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.logs.push(m) }, logWarn: (m: string) => { h.logs.push(m) }, logError: () => {}, logDebug: () => {} }))

const { sendExitKeys, noteQuitCapped, setSessionInputPorts } = await import('../../../src/main/session-input')
const { readClaudeExitQuestion, claudeExitQuestionTitleShown } = await import('../../../src/shared/claude-screen')

type Run = Parameters<typeof sendExitKeys>[1]
const DOT = String.fromCharCode(0xb7)
const rows = (text: string[]): { cols: number; rows: number; cut: boolean; title: string | null; lines: Array<{ text: string; typed: string }> } => ({
  cols: 120, rows: 20, cut: false, title: '', lines: Array.from({ length: 20 }, (_, i) => ({ text: text[i] ?? '', typed: text[i] ?? '' })),
})
const QUESTION_ROWS = rows([
  '  Background work is running', '  The following will stop when you exit:', `  shell ${DOT} qx background`,
  '  > 1. Exit and stop tasks', '    2. Move to background and exit', '    3. Stay', `  enter to confirm ${DOT} esc to cancel`,
])
const PROMPT_ROWS = rows(['  Ran 1 shell command', '', 'x'.repeat(60), '>', 'x'.repeat(60)])
/** The same question with "Stay" marked: its title is on screen and the reader reads false. */
const STAY_ROWS = rows([
  '  Background work is running', '  The following will stop when you exit:', `  shell ${DOT} qx background`,
  '    1. Exit and stop tasks', '    2. Move to background and exit', '  > 3. Stay', `  enter to confirm ${DOT} esc to cancel`,
])

const SID = 'quit-1'
let current: unknown
const portsRun = (id: string): Run | undefined => (id === SID ? (current as Run) : undefined)
setSessionInputPorts({
  write: () => {},
  run: (id) => portsRun(id),
  tmuxWrapped: () => false,
  providerOf: () => 'claude',
  isAskSession: () => false,
})

/** The keys as the Claude Code package names them, but for the screen check, which is the real reader. */
const LIST = [
  { data: '\x1b', atMs: 0 },
  { data: '\x03', atMs: 100 },
  { data: '/exit\r', atMs: 300 },
  { data: '\r', atMs: 800, retryAtMs: [1600, 2400, 3200, 4000], onScreen: (lines: never) => readClaudeExitQuestion(lines), titleOnScreen: (lines: never) => claudeExitQuestionTitleShown(lines), typedBecause: 'asked about its background work at the quit: Exit and stop tasks' },
]

/** A terminal run that records what is written to it, with a holder screen read of its own, or none. */
function run(screen?: () => Promise<unknown>): { proc: Run; writes: string[] } {
  const writes: string[] = []
  const proc = { write: (d: string) => { writes.push(d) }, ...(screen ? { screenRead: screen } : {}) }
  return { proc: proc as unknown as Run, writes }
}

beforeEach(() => {
  vi.useFakeTimers()
  h.helperTabs.clear()
  h.remoteReads = 0
  h.logs.length = 0
  h.keys = LIST
  current = undefined
})

describe('sendExitKeys: a key that waits for the run\'s screen', () => {
  it('types it at 800 ms when the held screen shows the question, once, and logs one line with no screen text in it', async () => {
    let reads = 0
    const r = run(async () => { reads++; return QUESTION_ROWS })
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(799)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r'])
    expect(reads).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r', '\r'])
    await vi.advanceTimersByTimeAsync(4000)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r', '\r'])
    expect(reads).toBe(1)
    const said = h.logs.filter((l) => /background work/.test(l))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(SID)
    expect(said[0]).toContain('Exit and stop tasks')
    expect(said[0]).not.toContain('qx background')
    expect(said[0]).not.toContain('enter to confirm')
  })

  it('types nothing at a prompt, and says nothing in the log', async () => {
    const r = run(async () => PROMPT_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(5000)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r'])
    expect(h.logs.filter((l) => /background work/.test(l))).toEqual([])
  })

  it('never reads or types into a tab through the session helper on another machine, whatever its screen shows', async () => {
    // Its run hands a screen read of its own (a helper tab's run reads the other machine's holder), and the question is on it.
    h.helperTabs.add(SID)
    let reads = 0
    const r = run(async () => { reads++; return QUESTION_ROWS })
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(5000)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r'])
    expect(reads).toBe(0)
    expect(h.remoteReads).toBe(0)
  })

  it('does not read a screen the run is not the session\'s any more, and types nothing into a replaced run', async () => {
    let reads = 0
    const r = run(async () => { reads++; return QUESTION_ROWS })
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(500)
    current = undefined
    await vi.advanceTimersByTimeAsync(4500)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r'])
    expect(reads).toBe(0)
  })

  it('a check that throws types nothing and throws nothing out of its timer', async () => {
    h.keys = [{ data: '\r', atMs: 100, retryAtMs: [200], onScreen: () => { throw new Error('a reader that fails') } }]
    const r = run(async () => QUESTION_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await expect(vi.advanceTimersByTimeAsync(1000)).resolves.not.toThrow()
    expect(r.writes).toEqual([])
  })

  it('a read that throws before it returns a promise types nothing and throws nothing', async () => {
    const r = run(() => { throw new Error('no connection') })
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await expect(vi.advanceTimersByTimeAsync(5000)).resolves.not.toThrow()
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r'])
  })

  it('a read answering after a second try is in flight types Enter once, not twice', async () => {
    const answers: Array<(rows: unknown) => void> = []
    const r = run(() => new Promise((resolve) => { answers.push(resolve) }))
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(1600)
    expect(answers).toHaveLength(2)
    answers[1](QUESTION_ROWS)
    answers[0](QUESTION_ROWS)
    await vi.advanceTimersByTimeAsync(10)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r', '\r'])
  })
})

describe('noteQuitCapped: the one line a capped, unanswered tab leaves', () => {
  const said = (): string[] => h.logs.filter((l) => l.startsWith('[quit-keys]') && l.includes('the cap ended'))

  it('a tab at its prompt: 5 tries, none failed, the title not seen; one line, no row of any screen in it', async () => {
    const r = run(async () => PROMPT_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toContain(SID)
    expect(said()[0]).toMatch(/5 tries, 0 reads failed, the question's title was not on a screen read/)
    expect(said()[0]).not.toContain('Ran 1 shell command')
  })

  it('a tab whose question shows another choice marked: the title was seen, which is what a reader that reads false looks like', async () => {
    const r = run(async () => STAY_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    expect(r.writes).toEqual(['\x1b', '\x03', '/exit\r'])
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toMatch(/5 tries, 0 reads failed, the question's title was on a screen read/)
    expect(said()[0]).not.toContain('qx background')
    expect(said()[0]).not.toContain('Stay')
  })

  it('a tab whose reads fail, throw or do not exist counts each try as a failed read', async () => {
    for (const screen of [() => Promise.reject(new Error('no connection')), () => { throw new Error('no connection') }, undefined]) {
      h.logs.length = 0
      const r = run(screen as never)
      current = r.proc
      sendExitKeys(SID, r.proc, 'claude')
      await vi.advanceTimersByTimeAsync(4999)
      noteQuitCapped(SID, r.proc)
      expect(said(), String(screen)).toHaveLength(1)
      expect(said()[0], String(screen)).toMatch(/5 tries, 5 reads failed, the question's title was not on a screen read/)
    }
  })

  it('a check that throws counts as a failed read', async () => {
    h.keys = [{ data: '\r', atMs: 100, retryAtMs: [200], onScreen: () => { throw new Error('a reader that fails') } }]
    const r = run(async () => QUESTION_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(1000)
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toMatch(/2 tries, 2 reads failed/)
  })

  // The check of the beta.40 quit merge (NIT): `tries` counts a read when it is started, so a slow holder, whose reads had
  // no answer by the cap, looked like "a screen that never showed the question". The line counts the reads that answered.
  it('a tab whose reads all answered says so: 5 tries, 5 reads answered', async () => {
    const r = run(async () => PROMPT_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toMatch(/5 tries, 0 reads failed, the question's title was not on a screen read, 5 reads answered$/)
  })

  it('a tab whose holder answers none by the cap says 0 reads answered, which is not a screen that never showed the question', async () => {
    const r = run(() => new Promise(() => { /* a holder that never answers */ }))
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toMatch(/5 tries, 0 reads failed, the question's title was not on a screen read, 0 reads answered$/)
  })

  it('a tab whose holder answers the first two reads and no other counts 2 reads answered of 5 tries', async () => {
    let n = 0
    const r = run(() => (++n <= 2 ? Promise.resolve(PROMPT_ROWS) : new Promise(() => { /* the holder is slow now */ })))
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toMatch(/5 tries, 0 reads failed, the question's title was not on a screen read, 2 reads answered$/)
  })

  it('a read that failed or threw is no answer, and a check that threw on an answered read is', async () => {
    const r = run(() => Promise.reject(new Error('no connection')))
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    expect(said()[0]).toMatch(/5 tries, 5 reads failed, the question's title was not on a screen read, 0 reads answered$/)
    h.logs.length = 0
    h.keys = [{ data: '\r', atMs: 100, retryAtMs: [200], onScreen: () => { throw new Error('a reader that fails') } }]
    const c = run(async () => QUESTION_ROWS)
    current = c.proc
    sendExitKeys(SID, c.proc, 'claude')
    await vi.advanceTimersByTimeAsync(1000)
    noteQuitCapped(SID, c.proc)
    expect(said()[0]).toMatch(/2 tries, 2 reads failed, the question's title was not on a screen read, 2 reads answered$/)
  })

  it('a tab that was answered leaves no line, and a tab asked twice leaves one', async () => {
    const answered = run(async () => QUESTION_ROWS)
    current = answered.proc
    sendExitKeys(SID, answered.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    expect(answered.writes).toEqual(['\x1b', '\x03', '/exit\r', '\r'])
    noteQuitCapped(SID, answered.proc)
    expect(said()).toEqual([])
    const r = run(async () => PROMPT_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    noteQuitCapped(SID, r.proc)
    expect(said()).toHaveLength(1)
  })

  it('a run with no key that reads a screen, and a run sendExitKeys never saw, leave no line', async () => {
    h.keys = [{ data: '\x1b', atMs: 0 }, { data: '\x03', atMs: 100 }]
    const r = run(async () => PROMPT_ROWS)
    current = r.proc
    sendExitKeys(SID, r.proc, 'claude')
    await vi.advanceTimersByTimeAsync(4999)
    noteQuitCapped(SID, r.proc)
    noteQuitCapped(SID, run().proc)
    expect(said()).toEqual([])
  })
})
