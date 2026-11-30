// aicc_planning#466: the app's transcript binder tells main when an exact bind
// moved a session to another conversation, so main saves the session state at
// once (session-durability.ts persistOnMove; index.ts passes it to
// initLogging). Before #466 the binder's onExactBind wrote only the name file,
// and a /clear reached session-state.json only at the next save of any kind.
// The binder fires onExactBind only for a changed bind (its dedupe is
// transcript-binder.test.ts's and session-crash-resume-newest.test.ts's).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  binderDeps: null as null | { onExactBind?: (sessionId: string, path: string) => void },
  sidecarThrows: false,
  sidecarWrites: [] as Array<{ path: string; name: string }>,
  logs: [] as string[],
}))

vi.mock('../../../src/main/logging/log-supervisor', () => ({
  LogSupervisor: class {
    start() {}
    persistSessionConversation() {}
    notIndexedWindows() {}
    shutdown() {}
  },
}))
vi.mock('../../../src/main/logging/fork-transcripts-worker', () => ({ forkTranscriptsWorker: () => { throw new Error('not forked in this test') } }))
vi.mock('../../../src/main/logging/transcript-binder', () => ({
  makeTranscriptBinder: (deps: { onExactBind?: (sessionId: string, path: string) => void }) => { h.binderDeps = deps; return {} },
}))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.logs.push(m) } }))
vi.mock('../../../src/main/logging/session-name-sidecar', () => ({
  getRememberedName: () => 'my tab',
  forgetSessionName: () => {},
  writeNameSidecar: (path: string, name: string) => {
    if (h.sidecarThrows) throw new Error('sidecar folder is read-only')
    h.sidecarWrites.push({ path, name })
  },
  nodeNameSidecarDeps: {},
  writeRealmNameSidecar: () => {},
  nodeRealmNameFs: {},
}))
vi.mock('../../../src/main/logging/codex-log-binder', () => ({ makeCodexLogBinder: () => ({}), setCodexLogBinder: () => {} }))
vi.mock('../../../src/main/logging/indexing-gaps', () => ({ notIndexedSnapshot: () => ({ conversations: {}, before: null }), setNotIndexedListener: () => {} }))

const { initLogging, _resetLoggingForTest } = await import('../../../src/main/logging/logging-service')

const PATH = 'P:/home/.claude/projects/P--repo/22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jsonl'

beforeEach(() => {
  _resetLoggingForTest()
  h.binderDeps = null
  h.sidecarThrows = false
  h.sidecarWrites = []
  h.logs = []
})

describe("the app's binder saves the session state on a conversation move (aicc_planning#466)", () => {
  it('a committed exact bind tells main which session moved, and the name file is still written', () => {
    const moved = vi.fn()
    initLogging({ emit: () => {}, dbPath: ':memory:', onConversationMoved: moved })
    h.binderDeps!.onExactBind!('T', PATH)
    expect(moved).toHaveBeenCalledWith('T')
    expect(moved).toHaveBeenCalledOnce()
    expect(h.sidecarWrites).toEqual([{ path: PATH, name: 'my tab' }])
  })

  it('a name file that cannot be written does not stop the save', () => {
    const moved = vi.fn()
    initLogging({ emit: () => {}, dbPath: ':memory:', onConversationMoved: moved })
    h.sidecarThrows = true
    expect(() => h.binderDeps!.onExactBind!('T', PATH)).toThrow(/read-only/)
    expect(moved).toHaveBeenCalledWith('T')
  })

  it('a save that throws never reaches the binder, and is logged', () => {
    initLogging({ emit: () => {}, dbPath: ':memory:', onConversationMoved: () => { throw new Error('disk full') } })
    expect(() => h.binderDeps!.onExactBind!('T', PATH)).not.toThrow()
    expect(h.logs.join('\n')).toMatch(/conversation move of T failed: disk full/)
  })

  it('without the option, a bind writes only the name file, as before', () => {
    initLogging({ emit: () => {}, dbPath: ':memory:' })
    expect(() => h.binderDeps!.onExactBind!('T', PATH)).not.toThrow()
    expect(h.sidecarWrites).toHaveLength(1)
  })
})
