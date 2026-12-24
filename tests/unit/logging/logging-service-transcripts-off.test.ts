// A run that started with Transcripts (Logging) off still has a transcript
// binder, the app's one sink of "this tab is on that conversation": it tells
// main when a tab moves, so session-state.json follows a /clear or /resume as it
// does with Transcripts on. It does nothing else: no log service, no worker, no
// index, no durable record, no name file and no line of its own.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'

const h = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  built: 0,
  forked: 0,
  persisted: 0,
  bound: 0,
  sidecarWrites: [] as string[],
  logs: [] as string[],
}))

vi.mock('../../../src/main/logging/log-supervisor', () => ({
  LogSupervisor: class {
    constructor() { h.built++ }
    start() {}
    bindTranscript() { h.bound++ }
    persistSessionConversation() { h.persisted++ }
    notIndexedWindows() {}
    setRetention() {}
    shutdown() {}
  },
}))
vi.mock('../../../src/main/logging/fork-transcripts-worker', () => ({ forkTranscriptsWorker: () => { h.forked++; throw new Error('not forked in this test') } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (name: string) => (name === 'settings' ? h.settings : {}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.logs.push(m) } }))
vi.mock('../../../src/main/logging/session-name-sidecar', () => ({
  getRememberedName: () => 'my tab',
  forgetSessionName: () => {},
  writeNameSidecar: (p: string) => { h.sidecarWrites.push(p) },
  nodeNameSidecarDeps: {},
  writeRealmNameSidecar: () => { h.sidecarWrites.push('realm') },
  nodeRealmNameFs: {},
}))
vi.mock('../../../src/main/logging/codex-log-binder', () => ({ makeCodexLogBinder: () => ({}), setCodexLogBinder: () => {} }))
vi.mock('../../../src/main/logging/indexing-gaps', () => ({ notIndexedSnapshot: () => ({ conversations: {}, before: null }), setNotIndexedListener: () => {} }))

const { initLogging, getTranscriptBinder, getLogSupervisor, closedLogIndex, shutdownLogging, _resetLoggingForTest } = await import('../../../src/main/logging/logging-service')

const DB = 'C:\\data\\transcripts.db'
const A = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const transcript = (uuid: string): string => path.join(os.homedir(), '.claude', 'projects', 'P--repo', `${uuid}.jsonl`)

beforeEach(() => {
  vi.useFakeTimers()
  _resetLoggingForTest()
  h.settings = { loggingEnabled: false }
  h.built = 0
  h.forked = 0
  h.persisted = 0
  h.bound = 0
  h.sidecarWrites = []
  h.logs = []
})
afterEach(() => { vi.useRealTimers() })

describe('a start with Transcripts off', () => {
  it('has a binder that tells main which conversation a tab moved to', () => {
    const moved = vi.fn()
    initLogging({ emit: () => {}, dbPath: DB, onConversationMoved: moved })
    const binder = getTranscriptBinder()!
    expect(binder).not.toBeNull()
    binder.notifyTranscriptPath('T', transcript(A))
    vi.advanceTimersByTime(250)
    expect(moved.mock.calls).toEqual([['T']])
    expect(binder.getExactResumeTarget('T')).toBe(transcript(A))
    binder.notifyTranscriptPath('T', transcript(B))
    vi.advanceTimersByTime(250)
    expect(moved.mock.calls).toEqual([['T'], ['T']])
    expect(binder.getExactResumeTarget('T')).toBe(transcript(B))
  })

  it('builds no log service, forks no worker, stores nothing, writes no name file and no line of its own', () => {
    initLogging({ emit: () => {}, dbPath: DB, onConversationMoved: () => {} })
    const binder = getTranscriptBinder()!
    binder.notifyTranscriptPath('T', transcript(A))
    binder.notifyTranscriptPath('U', 'not a transcript')
    vi.advanceTimersByTime(250)
    expect(getLogSupervisor()).toBeNull()
    expect(closedLogIndex()).toBe(DB)
    expect({ built: h.built, forked: h.forked, persisted: h.persisted, bound: h.bound }).toEqual({ built: 0, forked: 0, persisted: 0, bound: 0 })
    expect(h.sidecarWrites).toEqual([])
    expect(h.logs).toEqual([])
  })

  it('stays dark at a second start, with the same binder', () => {
    initLogging({ emit: () => {}, dbPath: DB })
    const first = getTranscriptBinder()
    h.settings = {}
    initLogging({ emit: () => {}, dbPath: DB })
    expect(getTranscriptBinder()).toBe(first)
    expect(h.built).toBe(0)
  })

  it('has no binder before it starts, and none after quit', () => {
    expect(getTranscriptBinder()).toBeNull()
    initLogging({ emit: () => {}, dbPath: DB })
    shutdownLogging()
    expect(getTranscriptBinder()).toBeNull()
  })
})

describe('a start with Transcripts on', () => {
  it('the same binder binds into the log service and keeps the durable record and the name file', () => {
    h.settings = {}
    const moved = vi.fn()
    initLogging({ emit: () => {}, dbPath: DB, onConversationMoved: moved })
    getTranscriptBinder()!.notifyTranscriptPath('T', transcript(A))
    vi.advanceTimersByTime(250)
    expect({ built: h.built, bound: h.bound, persisted: h.persisted }).toEqual({ built: 1, bound: 1, persisted: 1 })
    expect(h.sidecarWrites).toEqual([transcript(A)])
    expect(moved.mock.calls).toEqual([['T']])
  })
})
