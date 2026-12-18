// LOGS40 PR 4: the age Keep for saved in Settings reaches the log worker at the app's start (through the supervisor, which sends it
// again at every worker start) and every time the settings are saved. A value that is none of the three ages is Forever, so a hand-edited
// file never deletes anything.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  words: [] as Array<number | null>,
}))

vi.mock('../../../src/main/logging/log-supervisor', () => ({
  LogSupervisor: class {
    start() {}
    persistSessionConversation() {}
    notIndexedWindows() {}
    shutdown() {}
    setRetention(days: number | null) { h.words.push(days) }
  },
}))
vi.mock('../../../src/main/logging/fork-transcripts-worker', () => ({ forkTranscriptsWorker: () => { throw new Error('not forked in this test') } }))
vi.mock('../../../src/main/logging/transcript-binder', () => ({ makeTranscriptBinder: () => ({}) }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (name: string) => (name === 'settings' ? h.settings : {}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
vi.mock('../../../src/main/logging/session-name-sidecar', () => ({
  getRememberedName: () => undefined, forgetSessionName: () => {}, writeNameSidecar: () => {}, nodeNameSidecarDeps: {}, writeRealmNameSidecar: () => {}, nodeRealmNameFs: {},
}))
vi.mock('../../../src/main/logging/codex-log-binder', () => ({ makeCodexLogBinder: () => ({}), setCodexLogBinder: () => {} }))
vi.mock('../../../src/main/logging/indexing-gaps', () => ({ notIndexedSnapshot: () => ({ conversations: {}, before: null }), setNotIndexedListener: () => {} }))

const { initLogging, applyLogRetention, _resetLoggingForTest } = await import('../../../src/main/logging/logging-service')

beforeEach(() => {
  _resetLoggingForTest()
  h.settings = {}
  h.words = []
})

describe('Keep for reaches the log worker (LOGS40 PR 4)', () => {
  it('at the start, the saved age is given to the supervisor (which sends it again at every worker start)', () => {
    h.settings = { loggingKeepDays: 90 }
    initLogging({ emit: () => {}, dbPath: ':memory:' })
    expect(h.words).toEqual([90])
  })

  it('no saved age (a user from before the choice) is Forever, and a start with it deletes nothing', () => {
    initLogging({ emit: () => {}, dbPath: ':memory:' })
    expect(h.words).toEqual([null])
  })

  it('every save of the settings gives the age as saved now, and a changed age is the supervisor\'s next word', () => {
    initLogging({ emit: () => {}, dbPath: ':memory:' })
    h.words = []
    h.settings = { loggingKeepDays: 30 }
    applyLogRetention()
    h.settings = { loggingKeepDays: null }
    applyLogRetention()
    expect(h.words).toEqual([30, null])
  })

  it('a value that is none of the three ages is read as Forever, never as an age', () => {
    initLogging({ emit: () => {}, dbPath: ':memory:' })
    h.words = []
    for (const v of [0, 7, 45, -90, '90', 1e9, true]) { h.settings = { loggingKeepDays: v }; applyLogRetention() }
    expect(h.words).toEqual([null, null, null, null, null, null, null])
  })

  it('with logging off (no supervisor) a save does nothing and does not throw', () => {
    h.settings = { loggingEnabled: false }
    initLogging({ emit: () => {}, dbPath: ':memory:' })
    expect(() => applyLogRetention()).not.toThrow()
    expect(h.words).toEqual([])
  })
})
