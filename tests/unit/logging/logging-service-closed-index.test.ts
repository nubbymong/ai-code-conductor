// LOGSDEL40: with the app started with Logging off there is no log service for the run, and main alone owns the one path of
// the index (the one the service would have opened). closedLogIndex() says that path ONLY for a start that took the Logging-off
// return: not while a service runs, not after a start that failed (a worker may already hold the file), not after quit, not
// before any start. A run that started dark stays dark: turning Logging on later (or a second initLogging) opens nothing, so
// nothing can start reading the files a Delete all is removing.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  built: 0,
  startThrows: false,
  shutdowns: 0,
}))

vi.mock('../../../src/main/logging/log-supervisor', () => ({
  LogSupervisor: class {
    constructor() { h.built++ }
    start() { if (h.startThrows) throw new Error('worker did not start') }
    persistSessionConversation() {}
    notIndexedWindows() {}
    shutdown() { h.shutdowns++ }
    setRetention() {}
  },
}))
vi.mock('../../../src/main/logging/fork-transcripts-worker', () => ({ forkTranscriptsWorker: () => { throw new Error('not forked in this test') } }))
vi.mock('../../../src/main/logging/transcript-binder', () => ({ makeTranscriptBinder: () => ({}) }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (name: string) => (name === 'settings' ? h.settings : {}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
vi.mock('../../../src/main/logging/session-name-sidecar', () => ({
  getRememberedName: () => undefined, forgetSessionName: () => {}, writeNameSidecar: () => {}, nodeNameSidecarDeps: {}, writeRealmNameSidecar: () => {}, nodeRealmNameFs: {},
}))
vi.mock('../../../src/main/logging/indexing-gaps', () => ({ notIndexedSnapshot: () => ({ conversations: {}, before: null }), setNotIndexedListener: () => {} }))

const { initLogging, closedLogIndex, getLogSupervisor, shutdownLogging, _resetLoggingForTest } = await import('../../../src/main/logging/logging-service')

const DB = 'C:\\data\\transcripts.db'
const start = () => initLogging({ emit: () => {}, dbPath: DB })

beforeEach(() => {
  _resetLoggingForTest()
  h.settings = {}
  h.built = 0
  h.startThrows = false
  h.shutdowns = 0
})

describe('closedLogIndex: the index path, only for a run that started with Logging off (LOGSDEL40)', () => {
  it('after a start with Logging off it is the path the service would have opened, and no log service was built', () => {
    h.settings = { loggingEnabled: false }
    start()
    expect(closedLogIndex()).toBe(DB)
    expect(getLogSupervisor()).toBeNull()
    expect(h.built).toBe(0)
  })

  it('it is null with Logging on, null before any start, and null when the settings say nothing (Logging is on unless turned off)', () => {
    expect(closedLogIndex()).toBeNull()
    start()
    expect(getLogSupervisor()).not.toBeNull()
    expect(closedLogIndex()).toBeNull()
  })

  it('it is null after a start that failed (the worker may already hold the file): never a route to delete under a live holder', () => {
    h.startThrows = true
    expect(start).toThrow(/did not start/)
    expect(getLogSupervisor()).toBeNull()
    expect(closedLogIndex()).toBeNull()
  })

  it('it is null after quit', () => {
    h.settings = { loggingEnabled: false }
    start()
    expect(closedLogIndex()).toBe(DB)
    shutdownLogging()
    expect(closedLogIndex()).toBeNull()
  })

  it('a run that started dark stays dark: Logging turned on afterwards, and a second start, build and fork nothing', () => {
    h.settings = { loggingEnabled: false }
    start()
    h.settings = { loggingEnabled: true }
    start()
    start()
    expect(h.built).toBe(0)
    expect(getLogSupervisor()).toBeNull()
    expect(closedLogIndex()).toBe(DB)
  })

  it('with a service running a second start builds no second one, and the path stays unsaid', () => {
    start()
    start()
    expect(h.built).toBe(1)
    expect(closedLogIndex()).toBeNull()
  })
})
