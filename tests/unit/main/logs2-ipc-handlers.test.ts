import { describe, it, expect, beforeEach, vi } from 'vitest'
import { IPC } from '../../../src/shared/ipc-channels'

// Capture ipcMain.handle registrations so we can invoke handlers directly.
const handlers = new Map<string, (...a: any[]) => any>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => handlers.set(ch, fn) },
}))

// Mock the supervisor accessor; the spy records the (kind,args) pairs and the
// new-messages subscription so we can drive the push forwarder.
const querySpy = vi.fn()
let newMessagesCb: ((e: { sessionId: string; configId: string | null; count: number }) => void) | null = null
const onNewMessagesSpy = vi.fn((cb: (e: { sessionId: string; configId: string | null; count: number }) => void) => {
  newMessagesCb = cb
  return () => { newMessagesCb = null }
})
let supervisorPresent = true
// LOGSDEL40: the index path main keeps for a run that started with Logging off (null: a service runs, or the start failed).
let closedPath: string | null = null
let exactPathForRename: string | null = null
let conversationUnknownForRename = false
const renameRunSpy = vi.fn()
const setFollowSpy = vi.fn()
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => (supervisorPresent ? { query: querySpy, onNewMessages: onNewMessagesSpy, renameRun: renameRunSpy, setFollow: setFollowSpy } : null),
  // As the binder answers: no path while the conversation is unknown, except for the tab's name.
  getTranscriptBinder: () => ({ getExactResumeTarget: (_sid: string, use?: 'name') => (conversationUnknownForRename && use !== 'name' ? null : exactPathForRename) }),
  closedLogIndex: () => closedPath,
}))

// LOGSDEL40: what main writes to app.log about Size and Delete all with no log service (a partial mock: the rest of the logger stays real).
const appLog = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))
vi.mock('../../../src/main/debug-logger', async (orig) => ({ ...(await orig<typeof import('../../../src/main/debug-logger')>()), logInfo: appLog.info, logError: appLog.error }))

// LOGSDEL40: the file work of Size and Delete all with no log service: never the real one.
const closedIndex = vi.hoisted(() => ({
  closedIndexBytes: vi.fn(async (_p: string) => 0),
  deleteClosedIndex: vi.fn(async (_p: string) => ({ removed: [] as string[] })),
}))
vi.mock('../../../src/main/logging/closed-index', () => closedIndex)

// Spy on the sidecar module so the rename handler's write/remember/forget calls
// are observable (#536).
const sidecar = vi.hoisted(() => ({
  rememberSessionName: vi.fn(),
  forgetSessionName: vi.fn(),
  writeNameSidecar: vi.fn(),
  nodeNameSidecarDeps: {},
  writeRealmNameSidecar: vi.fn(),
  nodeRealmNameFs: {},
}))
vi.mock('../../../src/main/logging/session-name-sidecar', () => sidecar)

// P3.12 (row 32): the Codex log binder a Codex session's rename is routed to.
const codex = vi.hoisted(() => ({ binder: null as null | { knows: (sid: string) => boolean; exactRollout: (sid: string) => { path: string; sessionsDir: string } | null } }))
vi.mock('../../../src/main/logging/codex-log-binder', () => ({ getCodexLogBinder: () => codex.binder }))

// P3.12 round 1: the first-run wipe's own work, never the real one.
const wipe = vi.hoisted(() => ({
  detectOldLogArtifacts: vi.fn(() => ({ present: false, totalBytes: 0, paths: [], settingsKeys: [] })),
  executeWipe: vi.fn(() => ({ deletedPaths: [], freedBytes: 0, clearedKeys: [] })),
}))
vi.mock('../../../src/main/logging/logs-wipe', () => wipe)

// A harness of the test's own, for the one test that needs one; none otherwise, as here nothing composes the providers.
const harness = vi.hoisted(() => ({ provider: null as null | object }))
vi.mock('../../../src/main/providers/core', async (orig) => {
  const core = await orig<typeof import('../../../src/main/providers/core')>()
  return { ...core, tryGetProvider: (id: Parameters<typeof core.tryGetProvider>[0]) => (harness.provider as ReturnType<typeof core.tryGetProvider>) ?? core.tryGetProvider(id) }
})

import { registerLogs2Handlers, registerLogsWipeHandlers } from '../../../src/main/ipc/logs2-handlers'
import { setAppMachineConversations } from '../../../src/main/logging/machine-conversations'

// P3.12 round 1: the app's own window and its main frame, as the handlers
// check; `invoke` sends from there.
let trustedEvent: any = {}
let runsAsCodex: (sid: string) => boolean = () => false
const invoke = (ch: string, ...args: any[]) => handlers.get(ch)!(trustedEvent, ...args)

describe('logs2 IPC handlers', () => {
  let sent: Array<{ channel: string; payload: unknown }>
  let getWindow: () => any

  beforeEach(() => {
    handlers.clear()
    querySpy.mockReset()
    onNewMessagesSpy.mockClear()
    newMessagesCb = null
    supervisorPresent = true
    closedPath = null
    closedIndex.closedIndexBytes.mockReset().mockResolvedValue(0)
    appLog.info.mockReset()
    appLog.error.mockReset()
    closedIndex.deleteClosedIndex.mockReset().mockResolvedValue({ removed: [] })
    exactPathForRename = null
    conversationUnknownForRename = false
    renameRunSpy.mockReset()
    sidecar.rememberSessionName.mockReset()
    sidecar.forgetSessionName.mockReset()
    sidecar.writeNameSidecar.mockReset()
    sidecar.writeRealmNameSidecar.mockReset()
    codex.binder = null
    sent = []
    const win = {
      isDestroyed: () => false,
      webContents: { send: (channel: string, payload: unknown) => sent.push({ channel, payload }), mainFrame: { name: 'main' } },
    }
    getWindow = () => win
    trustedEvent = { sender: win.webContents, senderFrame: win.webContents.mainFrame }
    // Round 1 (Q1): the sessions the pty manager runs as Codex.
    runsAsCodex = (sid) => sid.startsWith('cx')
    registerLogs2Handlers(getWindow, (sid) => runsAsCodex(sid))
  })

  // -------------------------------------------------------------------------
  // Happy paths — route to the correct worker query kind with mapped args
  // -------------------------------------------------------------------------

  it('the resume target of a press says what the conversation\'s own harness reads of it', async () => {
    const read: string[] = []
    harness.provider = { localLaunch: { conversationMayHaveFullAccess: async (file: string) => { read.push(file); return true } } }
    querySpy.mockResolvedValue([{ conversationId: 7, provider: 'codex', projectCwd: null, machineId: null, configId: null, files: [{ key: '019dd000-0001-7000-8000-0000000000f7', path: __filename }] }])
    try {
      expect(await invoke(IPC.LOGS2_RESUME_TARGET, { conversationId: 7, text: true })).toMatchObject({ fileThere: true, fullAccess: true })
      expect(read).toEqual([__filename])
    } finally {
      harness.provider = null
    }
  })

  it('conversationGroups routes to query(conversation-groups) and unwraps the single row', async () => {
    querySpy.mockResolvedValue([{ building: false, groups: [{ key: 'live', name: null, count: 1, live: 1, lastTs: 5 }] }])
    const out = await invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'recent' })
    expect(querySpy).toHaveBeenCalledWith('conversation-groups', { by: 'recent' })
    expect(out).toEqual({ building: false, groups: [{ key: 'live', name: null, count: 1, live: 1, lastTs: 5 }] })
  })

  it('conversationGroups passes Retry on to the worker, and only when it is asked for', async () => {
    querySpy.mockResolvedValue([{ building: true, failed: true, groups: [] }])
    expect(await invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'recent', retry: true })).toEqual({ building: true, failed: true, groups: [] })
    expect(querySpy).toHaveBeenCalledWith('conversation-groups', { by: 'recent', retry: true })
    await invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'recent' })
    expect(querySpy).toHaveBeenLastCalledWith('conversation-groups', { by: 'recent' })
    await expect(invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'recent', retry: 'yes' })).rejects.toThrow()
  })

  it('conversationGroups answers the build is not done when the worker answers nothing', async () => {
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'projects' })).toEqual({ building: true, groups: [] })
  })

  it('conversations routes to query(conversations) with the group, the page before and the limit', async () => {
    querySpy.mockResolvedValue([{ conversationId: 4 }])
    const out = await invoke(IPC.LOGS2_CONVERSATIONS, { by: 'projects', key: 'folder:abc', before: { lastTs: 900, conversationId: 12 }, limit: 50 })
    expect(querySpy).toHaveBeenCalledWith('conversations', { by: 'projects', key: 'folder:abc', before: { lastTs: 900, conversationId: 12 }, limit: 50 })
    expect(out).toEqual([{ conversationId: 4 }])
  })

  it('conversations accepts the empty key (this computer, no account) and no page before', async () => {
    querySpy.mockResolvedValue([])
    await invoke(IPC.LOGS2_CONVERSATIONS, { by: 'machines', key: '', limit: 5 })
    expect(querySpy).toHaveBeenCalledWith('conversations', { by: 'machines', key: '', limit: 5 })
  })

  it('outline routes to query(outline) and answers its prompts and its resumes', async () => {
    querySpy.mockResolvedValue([{ prompts: [{ runId: 1, idx: 0, ts: 10 }], resumes: [{ runId: 2, idx: 4, ts: 90 }] }])
    expect(await invoke(IPC.LOGS2_OUTLINE, { conversationId: 7 })).toEqual({ prompts: [{ runId: 1, idx: 0, ts: 10 }], resumes: [{ runId: 2, idx: 4, ts: 90 }] })
    expect(querySpy).toHaveBeenCalledWith('outline', { conversationId: 7 })
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_OUTLINE, { conversationId: 7 })).toEqual({ prompts: [], resumes: [] })
  })

  it('conversation routes to query(conversation-detail) and answers its facts and lists, or null when there is no such conversation', async () => {
    const detail = { facts: { conversationId: 7, nPrompt: 2 }, tools: [{ name: 'Bash', count: 3 }], files: [{ path: '/work/a.ts', count: 1 }] }
    querySpy.mockResolvedValue([detail])
    expect(await invoke(IPC.LOGS2_CONVERSATION, { conversationId: 7 })).toEqual(detail)
    expect(querySpy).toHaveBeenCalledWith('conversation-detail', { conversationId: 7 })
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_CONVERSATION, { conversationId: 7 })).toBeNull()
  })

  it('conversationForSession answers the conversation with its title and whether it is live, or null when the session has none', async () => {
    querySpy.mockResolvedValue([{ conversationId: 7, title: 'Add a login form', live: true }])
    expect(await invoke(IPC.LOGS2_CONVERSATION_FOR_SESSION, { sessionId: 'sess' })).toEqual({ conversationId: 7, title: 'Add a login form', live: true })
    expect(querySpy).toHaveBeenCalledWith('conversation-for-session', { sessionId: 'sess' })
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_CONVERSATION_FOR_SESSION, { sessionId: 'sess' })).toBeNull()
  })

  it('readMessages (conversationId scope, tail) routes to query(read-messages)', async () => {
    querySpy.mockResolvedValue([])
    await invoke(IPC.LOGS2_READ_MESSAGES, { scope: { conversationId: 7 }, anchor: 'tail', dir: 'older', limit: 200 })
    expect(querySpy).toHaveBeenCalledWith('read-messages', { conversationId: 7, anchor: 'tail', dir: 'older', limit: 200 })
  })

  it('readMessages (conversationId scope, pair anchor, newer) routes correctly', async () => {
    querySpy.mockResolvedValue([])
    await invoke(IPC.LOGS2_READ_MESSAGES, {
      scope: { conversationId: 7 },
      anchor: { runId: 3, idx: 12 },
      dir: 'newer',
      limit: 50,
    })
    expect(querySpy).toHaveBeenCalledWith('read-messages', {
      conversationId: 7,
      anchor: { runId: 3, idx: 12 },
      dir: 'newer',
      limit: 50,
    })
  })

  it('readMessages defaults anchor/dir/limit when omitted', async () => {
    querySpy.mockResolvedValue([])
    await invoke(IPC.LOGS2_READ_MESSAGES, { scope: { conversationId: 7 } })
    expect(querySpy).toHaveBeenCalledWith('read-messages', { conversationId: 7, anchor: 'tail', dir: 'older', limit: 200 })
  })

  it('search routes to query(search) with query/limit', async () => {
    querySpy.mockResolvedValue([])
    await invoke(IPC.LOGS2_SEARCH, { query: 'needle', limit: 25 })
    expect(querySpy).toHaveBeenCalledWith('search', { query: 'needle', limit: 25 })
  })

  it('search defaults limit when omitted', async () => {
    querySpy.mockResolvedValue([])
    await invoke(IPC.LOGS2_SEARCH, { query: 'needle' })
    expect(querySpy).toHaveBeenCalledWith('search', { query: 'needle', limit: 50 })
  })

  it('deleteConversation routes to query(delete-conversation) and unwraps the single row', async () => {
    querySpy.mockResolvedValue([{ deleted: true, deletedRuns: 2, deletedMessages: 9 }])
    const out = await invoke(IPC.LOGS2_DELETE_CONVERSATION, { conversationId: 7 })
    expect(querySpy).toHaveBeenCalledWith('delete-conversation', { conversationId: 7 })
    expect(out).toEqual({ deleted: true, deletedRuns: 2, deletedMessages: 9 })
  })

  it('deleteConversation answers not deleted when the worker answers nothing, and says so when the conversation is live', async () => {
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_DELETE_CONVERSATION, { conversationId: 7 })).toEqual({ deleted: false })
    querySpy.mockResolvedValue([{ deleted: false, live: true }])
    expect(await invoke(IPC.LOGS2_DELETE_CONVERSATION, { conversationId: 7 })).toEqual({ deleted: false, live: true })
  })

  it('clearAll routes to query(clear-all) and unwraps the single row', async () => {
    querySpy.mockResolvedValue([{ deletedRuns: 5, deletedMessages: 40 }])
    const out = await invoke(IPC.LOGS2_CLEAR_ALL)
    expect(querySpy).toHaveBeenCalledWith('clear-all', {})
    expect(out).toEqual({ deletedRuns: 5, deletedMessages: 40 })
  })

  it('ingestStatus routes to query(ingest-stats) and unwraps the single row (or null)', async () => {
    querySpy.mockResolvedValue([{ transcripts: [], messageCount: 0 }])
    const out = await invoke(IPC.LOGS2_INGEST_STATUS, { sessionId: 'sess' })
    expect(querySpy).toHaveBeenCalledWith('ingest-stats', { sessionId: 'sess' })
    expect(out).toEqual({ transcripts: [], messageCount: 0 })
  })

  it('ingestStatus returns null when the worker has no row for the session', async () => {
    querySpy.mockResolvedValue([])
    const out = await invoke(IPC.LOGS2_INGEST_STATUS, { sessionId: 'sess' })
    expect(out).toBeNull()
  })

  // -------------------------------------------------------------------------
  // Validation — bad args REJECT before the supervisor is ever called
  // -------------------------------------------------------------------------

  it('readMessages rejects a scope with NEITHER conversationId nor sessionId', async () => {
    await expect(invoke(IPC.LOGS2_READ_MESSAGES, { scope: {}, anchor: 'tail', dir: 'older', limit: 10 })).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('readMessages rejects a scope with BOTH conversationId and sessionId', async () => {
    await expect(
      invoke(IPC.LOGS2_READ_MESSAGES, { scope: { conversationId: 3, sessionId: 's' }, anchor: 'tail', dir: 'older', limit: 10 }),
    ).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  // LOGS40 PR 2: the pane reads the tab's conversation by its conversation, so nothing asks by session any more.
  it('readMessages rejects a scope by session, alone or with a conversation, and never reaches the worker', async () => {
    for (const scope of [{ sessionId: 'sess' }, { sessionId: 'sess', conversationId: 7 }]) {
      await expect(invoke(IPC.LOGS2_READ_MESSAGES, { scope, anchor: 'tail', dir: 'older', limit: 10 })).rejects.toThrow()
    }
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('readMessages rejects the scope by config that the page no longer uses, and an id that is not a whole number above 0', async () => {
    for (const scope of [{ configId: 'c1' }, { conversationId: 0 }, { conversationId: -2 }, { conversationId: 1.5 }, { conversationId: '7' }]) {
      await expect(invoke(IPC.LOGS2_READ_MESSAGES, { scope, anchor: 'tail', dir: 'older', limit: 10 })).rejects.toThrow()
    }
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('readMessages rejects a bad dir', async () => {
    await expect(
      invoke(IPC.LOGS2_READ_MESSAGES, { scope: { conversationId: 3 }, anchor: 'tail', dir: 'sideways', limit: 10 }),
    ).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('readMessages rejects a limit over the bound', async () => {
    await expect(
      invoke(IPC.LOGS2_READ_MESSAGES, { scope: { conversationId: 3 }, anchor: 'tail', dir: 'older', limit: 100000 }),
    ).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('readMessages rejects a malformed pair anchor (missing idx)', async () => {
    await expect(
      invoke(IPC.LOGS2_READ_MESSAGES, { scope: { conversationId: 3 }, anchor: { runId: 1 }, dir: 'older', limit: 10 }),
    ).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('search rejects an empty query', async () => {
    await expect(invoke(IPC.LOGS2_SEARCH, { query: '' })).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('search rejects a limit over the bound', async () => {
    await expect(invoke(IPC.LOGS2_SEARCH, { query: 'x', limit: 99999 })).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('conversationGroups rejects a grouping it does not know, and any extra field', async () => {
    for (const args of [{ by: 'sideways' }, {}, { by: 'recent', extra: 1 }]) await expect(invoke(IPC.LOGS2_CONVERSATION_GROUPS, args)).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('conversations rejects a bad grouping, key, page before or limit (the most a page holds is 200)', async () => {
    const good = { by: 'dates', key: '2026-06-06', limit: 20 }
    for (const bad of [
      { ...good, by: 'sideways' }, { ...good, key: 5 }, { ...good, key: 'k'.repeat(501) }, { ...good, limit: 0 }, { ...good, limit: 201 },
      { ...good, limit: 1.5 }, { ...good, before: { lastTs: 1 } }, { ...good, before: { lastTs: 1, conversationId: 0 } },
      { ...good, before: { lastTs: 1, conversationId: 2, extra: true } }, { ...good, extra: true },
    ]) await expect(invoke(IPC.LOGS2_CONVERSATIONS, bad)).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('outline, conversationForSession and deleteConversation reject a bad id', async () => {
    for (const ch of [IPC.LOGS2_OUTLINE, IPC.LOGS2_DELETE_CONVERSATION, IPC.LOGS2_CONVERSATION]) {
      for (const args of [{}, { conversationId: 0 }, { conversationId: -1 }, { conversationId: 2.5 }, { conversationId: '4' }, { conversationId: 4, extra: 1 }]) {
        await expect(invoke(ch, args), ch).rejects.toThrow()
      }
    }
    for (const args of [{}, { sessionId: '' }, { sessionId: 5 }, { sessionId: 's', extra: 1 }]) await expect(invoke(IPC.LOGS2_CONVERSATION_FOR_SESSION, args)).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('the channels of the old page are gone: by slot, turn summary, delete slot and config of a session', () => {
    for (const name of ['LOGS2_LIST_SLOTS', 'LOGS2_TURN_SUMMARY', 'LOGS2_DELETE_SLOT', 'LOGS2_SESSION_CONFIG']) expect(IPC, name).not.toHaveProperty(name)
    for (const ch of ['logs2:listSlots', 'logs2:turnSummary', 'logs2:deleteSlot', 'logs2:sessionConfig']) expect(handlers.has(ch), ch).toBe(false)
  })

  it('ingestStatus rejects a missing sessionId', async () => {
    await expect(invoke(IPC.LOGS2_INGEST_STATUS, {})).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Supervisor unavailable -> reject (renderer never hangs)
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // LOGS40 PR 4: Size and Reclaim space (Settings, Logs group): no argument at all, never a path
  // -------------------------------------------------------------------------

  it('storage routes to query(storage) with no argument and unwraps the single row', async () => {
    const row = { bytes: 8192, conversations: 4, ready: true, older: { 365: 0, 90: 1, 30: 2 } }
    querySpy.mockResolvedValue([row])
    expect(await invoke(IPC.LOGS2_STORAGE)).toEqual(row)
    expect(querySpy).toHaveBeenCalledWith('storage', {})
  })

  it('storage with nothing answered says nothing is stored and the counts are not known; and it takes no argument (a path, an age, anything is refused before the worker)', async () => {
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_STORAGE)).toEqual({ bytes: 0, conversations: 0, ready: false, older: { 365: 0, 90: 0, 30: 0 } })
    querySpy.mockClear()
    for (const arg of [{}, { path: 'C:/x' }, { days: 30 }, 'x', 1, null]) await expect(invoke(IPC.LOGS2_STORAGE, arg)).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('reclaim routes to query(reclaim) with no argument, gives the worker a long time, and answers the sizes or the room it needs', async () => {
    querySpy.mockResolvedValue([{ before: 9000, after: 4000 }])
    expect(await invoke(IPC.LOGS2_RECLAIM)).toEqual({ before: 9000, after: 4000 })
    expect(querySpy).toHaveBeenCalledWith('reclaim', {}, expect.any(Number))
    expect(querySpy.mock.calls[0][2]).toBeGreaterThanOrEqual(60_000)
    querySpy.mockResolvedValue([{ noRoom: true, need: 700 }])
    expect(await invoke(IPC.LOGS2_RECLAIM)).toEqual({ noRoom: true, need: 700 })
  })

  it('reclaim takes no argument, and with nothing answered it says nothing was reclaimed', async () => {
    querySpy.mockResolvedValue([])
    expect(await invoke(IPC.LOGS2_RECLAIM)).toEqual({ before: 0, after: 0 })
    querySpy.mockClear()
    for (const arg of [{}, { path: 'C:/x' }, { force: true }, 'x']) await expect(invoke(IPC.LOGS2_RECLAIM, arg)).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // LOGSDEL40: Size and Delete all with NO log service (the app started with Logging off). Main alone names the file: the
  // path comes from the logging service's own start, never from the renderer; neither channel takes an argument.
  // -------------------------------------------------------------------------

  describe('with no log service (the run started with Logging off)', () => {
    const INDEX = 'C:\\data\\transcripts.db'
    beforeEach(() => { supervisorPresent = false; closedPath = INDEX })

    it('storage answers the size of the files main owns, as a closed answer with no count, and asks no worker', async () => {
      closedIndex.closedIndexBytes.mockResolvedValue(1_300_000)
      expect(await invoke(IPC.LOGS2_STORAGE)).toEqual({ bytes: 1_300_000, conversations: 0, ready: false, closed: true, older: { 365: 0, 90: 0, 30: 0 } })
      expect(closedIndex.closedIndexBytes).toHaveBeenCalledExactlyOnceWith(INDEX)
      expect(querySpy).not.toHaveBeenCalled()
    })

    it('storage that cannot be read rejects, and the answer carries no path', async () => {
      closedIndex.closedIndexBytes.mockRejectedValue(Object.assign(new Error('refused C:\\Users\\someone\\data'), { reason: 'refused' }))
      const err = await invoke(IPC.LOGS2_STORAGE).then(() => null, (e: Error) => e)
      expect(err).toBeInstanceOf(Error)
      expect((err as Error).message).not.toMatch(/someone|Users|data/)
    })

    it('storage that cannot be read is written to the log with its reason and code, and no path: the log says why Size reads Unavailable', async () => {
      closedIndex.closedIndexBytes.mockRejectedValue(Object.assign(new Error('refused C:\\Users\\someone\\data'), { reason: 'refused', code: 'EPERM' }))
      await invoke(IPC.LOGS2_STORAGE).then(() => null, () => null)
      expect(appLog.error).toHaveBeenCalledTimes(1)
      const line = String(appLog.error.mock.calls[0][0])
      expect(line).toContain('Size with no log service')
      expect(line).toContain('refused')
      expect(line).toContain('EPERM')
      expect(line).not.toMatch(/someone|Users|C:|data/)
    })

    it('storage that is read writes nothing to the log (Size is read each time the group is shown)', async () => {
      closedIndex.closedIndexBytes.mockResolvedValue(10)
      await invoke(IPC.LOGS2_STORAGE)
      expect(appLog.error).not.toHaveBeenCalled()
      expect(appLog.info).not.toHaveBeenCalled()
    })

    it('clearAll deletes the files main owns, once, and answers at once (both callers drop the counts); the worker is never asked', async () => {
      closedIndex.deleteClosedIndex.mockResolvedValue({ removed: ['transcripts.db', 'transcripts.db-wal'] })
      expect(await invoke(IPC.LOGS2_CLEAR_ALL)).toEqual({ deletedRuns: 0, deletedMessages: 0 })
      expect(closedIndex.deleteClosedIndex).toHaveBeenCalledExactlyOnceWith(INDEX)
      expect(querySpy).not.toHaveBeenCalled()
    })

    it('clearAll takes the index through the copies of other machines, which note every copy first and cut it after', async () => {
      const done: string[] = []
      closedIndex.deleteClosedIndex.mockImplementation(async () => { done.push('index'); return { removed: [] } })
      setAppMachineConversations({ deleteAll: async (drop: () => Promise<void>) => { done.push('noted'); await drop(); done.push('cut') } } as never)
      try {
        expect(await invoke(IPC.LOGS2_CLEAR_ALL)).toEqual({ deletedRuns: 0, deletedMessages: 0 })
      } finally { setAppMachineConversations(null as never) }
      expect(done).toEqual(['noted', 'index', 'cut'])
    })

    it('clearAll that cannot delete rejects with no path in the answer (a file in use, a link refused)', async () => {
      closedIndex.deleteClosedIndex.mockRejectedValue(Object.assign(new Error('unlink C:\\Users\\someone\\data\\transcripts.db'), { reason: 'in-use', code: 'EBUSY', removed: [], left: ['transcripts.db'] }))
      const err = await invoke(IPC.LOGS2_CLEAR_ALL).then(() => null, (e: Error) => e)
      expect(err).toBeInstanceOf(Error)
      expect((err as Error).message).not.toMatch(/someone|Users|data|transcripts/)
      expect(querySpy).not.toHaveBeenCalled()
    })

    it('clearAll takes no argument at all, on this route too: a path, an age or anything is refused before a file is touched', async () => {
      for (const arg of [{}, { path: 'C:/x' }, { dbPath: 'C:/x/transcripts.db' }, 'x', 1, null, [], false]) await expect(invoke(IPC.LOGS2_CLEAR_ALL, arg), JSON.stringify(arg)).rejects.toThrow()
      expect(closedIndex.deleteClosedIndex).not.toHaveBeenCalled()
      expect(closedIndex.closedIndexBytes).not.toHaveBeenCalled()
    })

    it('a closed Reclaim space still rejects (there is nothing to compact), and touches no file', async () => {
      await expect(invoke(IPC.LOGS2_RECLAIM)).rejects.toThrow(/^transcripts service not running$/)
      expect(closedIndex.deleteClosedIndex).not.toHaveBeenCalled()
      expect(closedIndex.closedIndexBytes).not.toHaveBeenCalled()
    })

    it('registering the handlers touches no file: the files are read only when Size or Delete all is asked', () => {
      expect(closedIndex.closedIndexBytes).not.toHaveBeenCalled()
      expect(closedIndex.deleteClosedIndex).not.toHaveBeenCalled()
    })
  })

  it('with a log service running both go to the worker as before, and the file route is never touched', async () => {
    querySpy.mockResolvedValue([{ bytes: 8192, conversations: 4, ready: true, older: { 365: 0, 90: 1, 30: 2 } }])
    await invoke(IPC.LOGS2_STORAGE)
    querySpy.mockResolvedValue([{ deletedRuns: 5, deletedMessages: 40 }])
    await invoke(IPC.LOGS2_CLEAR_ALL)
    expect(querySpy.mock.calls.map((c) => c[0])).toEqual(['storage', 'clear-all'])
    expect(closedIndex.closedIndexBytes).not.toHaveBeenCalled()
    expect(closedIndex.deleteClosedIndex).not.toHaveBeenCalled()
  })

  it('with no log service and no closed index (a start that failed) both reject as before and touch no file', async () => {
    supervisorPresent = false
    closedPath = null
    await expect(invoke(IPC.LOGS2_STORAGE)).rejects.toThrow(/^transcripts service not running$/)
    await expect(invoke(IPC.LOGS2_CLEAR_ALL)).rejects.toThrow(/^transcripts service not running$/)
    expect(closedIndex.closedIndexBytes).not.toHaveBeenCalled()
    expect(closedIndex.deleteClosedIndex).not.toHaveBeenCalled()
  })

  it('clearAll takes no argument with a log service running either (the argument is refused before the worker)', async () => {
    querySpy.mockResolvedValue([{ deletedRuns: 1, deletedMessages: 2 }])
    for (const arg of [{}, { path: 'C:/x' }, 'x', 1, null]) await expect(invoke(IPC.LOGS2_CLEAR_ALL, arg), JSON.stringify(arg)).rejects.toThrow()
    expect(querySpy).not.toHaveBeenCalled()
  })

  it('rejects when the transcripts supervisor is not running', async () => {
    supervisorPresent = false
    await expect(invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'recent' })).rejects.toThrow(/^transcripts service not running$/)
  })

  it('rethrows when the underlying query rejects (worker down)', async () => {
    querySpy.mockRejectedValue(new Error('logging worker not available (state=down)'))
    await expect(invoke(IPC.LOGS2_CONVERSATION_GROUPS, { by: 'recent' })).rejects.toThrow(/not available/)
  })

  // -------------------------------------------------------------------------
  // new-messages push forwarder
  // -------------------------------------------------------------------------

  it('subscribes to the supervisor new-messages fan-out at registration', () => {
    expect(onNewMessagesSpy).toHaveBeenCalledTimes(1)
    expect(typeof newMessagesCb).toBe('function')
  })

  it('forwards a new-messages event to the window over LOGS2_NEW_MESSAGES', () => {
    newMessagesCb!({ sessionId: 'sess', configId: 'c1', count: 3 })
    expect(sent).toEqual([{ channel: IPC.LOGS2_NEW_MESSAGES, payload: { sessionId: 'sess', configId: 'c1', count: 3 } }])
  })

  it('forwards the conversation a batch went into, and the notice that the build is done, as they come', () => {
    newMessagesCb!({ sessionId: 'sess', configId: 'c1', count: 2, conversationId: 4 } as never)
    newMessagesCb!({ sessionId: '', configId: null, count: 0, conversationId: null, built: true } as never)
    expect(sent).toEqual([
      { channel: IPC.LOGS2_NEW_MESSAGES, payload: { sessionId: 'sess', configId: 'c1', count: 2, conversationId: 4 } },
      { channel: IPC.LOGS2_NEW_MESSAGES, payload: { sessionId: '', configId: null, count: 0, conversationId: null, built: true } },
    ])
  })

  it('does not throw when the window is gone during a push', () => {
    const win = getWindow()
    win.isDestroyed = () => true
    expect(() => newMessagesCb!({ sessionId: 'sess', configId: null, count: 1 })).not.toThrow()
    expect(sent).toEqual([])
  })

  it('does not subscribe when the supervisor is absent at registration', () => {
    handlers.clear()
    onNewMessagesSpy.mockClear()
    supervisorPresent = false
    registerLogs2Handlers(getWindow, () => false)
    expect(onNewMessagesSpy).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // #536 — rename carries the name onto the transcript via the sidecar
  // -------------------------------------------------------------------------

  it('rename while BOUND writes the sidecar with customName and RETIRES the pending entry (no /clear bleed)', async () => {
    exactPathForRename = 'C:\\p\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's1', configLabel: 'Config A', customName: 'Auth Bug' })
    expect(renameRunSpy).toHaveBeenCalledWith('s1', 'Config A', 'Auth Bug')
    expect(sidecar.writeNameSidecar).toHaveBeenCalledWith(exactPathForRename, 'Auth Bug', sidecar.nodeNameSidecarDeps)
    // The critical regression guard: an already-bound rename must NOT leave a
    // pending entry, or it bleeds onto the next conversation after a /clear.
    expect(sidecar.forgetSessionName).toHaveBeenCalledWith('s1')
    expect(sidecar.rememberSessionName).not.toHaveBeenCalled()
  })

  it('rename while NOT bound remembers the name (onExactBind writes it later), no direct write', async () => {
    exactPathForRename = null
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's2', configLabel: 'Config A', customName: 'Docs sweep' })
    expect(sidecar.rememberSessionName).toHaveBeenCalledWith('s2', 'Docs sweep')
    expect(sidecar.writeNameSidecar).not.toHaveBeenCalled()
  })

  it('rename on a tab whose conversation main cannot know still writes its name beside the transcript it is bound to', async () => {
    exactPathForRename = '/transcripts/started-on.jsonl'
    conversationUnknownForRename = true
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's6', configLabel: 'Config A', customName: 'Auth Bug' })
    expect(sidecar.writeNameSidecar).toHaveBeenCalledWith('/transcripts/started-on.jsonl', 'Auth Bug', sidecar.nodeNameSidecarDeps)
    expect(sidecar.rememberSessionName).not.toHaveBeenCalled()
  })

  // With Transcripts off the binder still knows the conversation; a name file is a Transcripts write, so none is made.
  it('rename with no log service (Transcripts off) writes no name file beside a bound transcript', async () => {
    supervisorPresent = false
    exactPathForRename = 'C:\\p\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's5', configLabel: 'Config A', customName: 'Auth Bug' })
    expect(sidecar.writeNameSidecar).not.toHaveBeenCalled()
    expect(sidecar.rememberSessionName).toHaveBeenCalledWith('s5', 'Auth Bug')
  })

  it('a blank customName is the cleared signal (empty string, not the config label)', async () => {
    exactPathForRename = 'C:\\p\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's3', configLabel: 'Config A', customName: '' })
    expect(sidecar.writeNameSidecar).toHaveBeenCalledWith(exactPathForRename, '', sidecar.nodeNameSidecarDeps)
  })

  it('back-compat: an omitted customName falls back to configLabel', async () => {
    exactPathForRename = null
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's4', configLabel: 'Config A' })
    expect(sidecar.rememberSessionName).toHaveBeenCalledWith('s4', 'Config A')
    expect(renameRunSpy).toHaveBeenCalledWith('s4', 'Config A', undefined)
  })

  // -------------------------------------------------------------------------
  // P3.12 (row 32): a Codex session's rename writes the name file next to its
  // exactly claimed rollout, in its realm; else it is remembered
  // -------------------------------------------------------------------------

  const ROLLOUT = { path: 'C:\\r\\sessions\\2026\\09\\29\\rollout-2026-09-29T10-00-00-019dd000-0001-7000-8000-00000000000a.jsonl', sessionsDir: 'C:\\r\\sessions' }

  it('P3.12: a Codex session exactly on a rollout: the name file is written there (the realm writer), the pending entry retired; never Claude\'s sidecar', async () => {
    exactPathForRename = 'C:\\claude\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    codex.binder = { knows: (sid) => sid === 'cx1', exactRollout: () => ROLLOUT }
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 'cx1', configLabel: 'Codex A', customName: 'Auth Bug' })
    expect(renameRunSpy).toHaveBeenCalledWith('cx1', 'Codex A', 'Auth Bug')
    expect(sidecar.writeRealmNameSidecar).toHaveBeenCalledWith(ROLLOUT.path, ROLLOUT.sessionsDir, 'Auth Bug', sidecar.nodeRealmNameFs)
    expect(sidecar.forgetSessionName).toHaveBeenCalledWith('cx1')
    expect(sidecar.writeNameSidecar).not.toHaveBeenCalled()
    expect(sidecar.rememberSessionName).not.toHaveBeenCalled()
  })

  it('P3.12: a Codex session not yet exactly on a rollout: remembered for its exact claim, nothing written', async () => {
    exactPathForRename = 'C:\\claude\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    codex.binder = { knows: (sid) => sid === 'cx2', exactRollout: () => null }
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 'cx2', configLabel: 'Codex A', customName: 'Docs' })
    expect(sidecar.rememberSessionName).toHaveBeenCalledWith('cx2', 'Docs')
    expect(sidecar.writeRealmNameSidecar).not.toHaveBeenCalled()
    expect(sidecar.writeNameSidecar).not.toHaveBeenCalled()
  })

  it('P3.12: a session the Codex binder does not know takes Claude\'s path, as before', async () => {
    exactPathForRename = 'C:\\p\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    codex.binder = { knows: () => false, exactRollout: () => ROLLOUT }
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 's9', configLabel: 'Config A', customName: 'X' })
    expect(sidecar.writeNameSidecar).toHaveBeenCalledWith(exactPathForRename, 'X', sidecar.nodeNameSidecarDeps)
    expect(sidecar.writeRealmNameSidecar).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// P3.12 round 1: every logs2 channel answers only the app's own window (its
// main frame), as the account handlers do (trusted-sender.ts); a request from
// anywhere else is refused before the supervisor, the binders or the name
// files are touched. And the rename reads the caller's own session (B4), on
// Codex's path only for a Codex session (Q1).
// ---------------------------------------------------------------------------

describe('logs2 IPC handlers: the sender (P3.12 round 1)', () => {
  let win: any
  const CALLS: Array<[string, unknown[]]> = [
    [IPC.LOGS2_CONVERSATION_GROUPS, [{ by: 'recent' }]],
    [IPC.LOGS2_CONVERSATIONS, [{ by: 'recent', key: 'live', limit: 10 }]],
    [IPC.LOGS2_OUTLINE, [{ conversationId: 7 }]],
    [IPC.LOGS2_CONVERSATION, [{ conversationId: 7 }]],
    [IPC.LOGS2_CONVERSATION_FOR_SESSION, [{ sessionId: 's' }]],
    [IPC.LOGS2_READ_MESSAGES, [{ scope: { conversationId: 7 } }]],
    [IPC.LOGS2_SEARCH, [{ query: 'needle' }]],
    [IPC.LOGS2_DELETE_CONVERSATION, [{ conversationId: 7 }]],
    [IPC.LOGS2_CLEAR_ALL, []],
    [IPC.LOGS2_RENAME_SESSION, [{ sessionId: 'cx1', configLabel: 'A', customName: 'N' }]],
    [IPC.LOGS2_INGEST_STATUS, [{ sessionId: 's' }]],
    [IPC.LOGS2_FOLLOW, [{ on: true }]],
    [IPC.LOGS2_WIPE_DETECT, []],
    [IPC.LOGS2_WIPE_CONFIRM, []],
    // LOGS40 PR 3: the actions on a conversation (logs2-actions.test.ts has what each does); a conversation the worker does
    // not know answers before a dialog, the shell or the clipboard is reached
    [IPC.LOGS2_RESUME_TARGET, [{ conversationId: 7 }]],
    [IPC.LOGS2_EXPORT, [{ conversationId: 7, format: 'markdown' }]],
    [IPC.LOGS2_RENAME_CONVERSATION, [{ conversationId: 7, name: 'N' }]],
    [IPC.LOGS2_OPEN_PROJECT_FOLDER, [{ conversationId: 7 }]],
    // LOGS40 PR 4: the Logs group of Settings (Size, Reclaim space)
    [IPC.LOGS2_STORAGE, []],
    [IPC.LOGS2_RECLAIM, []],
  ]
  const knows = vi.fn((_sid: string) => true)
  const exactRollout = vi.fn((_sid: string) => ({ path: 'C:\\r\\sessions\\2026\\09\\29\\rollout-x.jsonl', sessionsDir: 'C:\\r\\sessions' }))
  const untouched = () => {
    expect(querySpy).not.toHaveBeenCalled()
    expect(renameRunSpy).not.toHaveBeenCalled()
    expect(setFollowSpy).not.toHaveBeenCalled()
    expect(knows).not.toHaveBeenCalled()
    expect(exactRollout).not.toHaveBeenCalled()
    expect(sidecar.writeRealmNameSidecar).not.toHaveBeenCalled()
    expect(sidecar.writeNameSidecar).not.toHaveBeenCalled()
    expect(sidecar.rememberSessionName).not.toHaveBeenCalled()
    expect(wipe.detectOldLogArtifacts).not.toHaveBeenCalled()
    expect(wipe.executeWipe).not.toHaveBeenCalled()
    expect(closedIndex.closedIndexBytes).not.toHaveBeenCalled()
    expect(closedIndex.deleteClosedIndex).not.toHaveBeenCalled()
  }

  beforeEach(() => {
    handlers.clear()
    querySpy.mockReset()
    querySpy.mockResolvedValue([])
    renameRunSpy.mockReset()
    setFollowSpy.mockReset()
    sidecar.rememberSessionName.mockReset()
    sidecar.forgetSessionName.mockReset()
    sidecar.writeNameSidecar.mockReset()
    sidecar.writeRealmNameSidecar.mockReset()
    wipe.detectOldLogArtifacts.mockClear()
    wipe.executeWipe.mockClear()
    closedIndex.closedIndexBytes.mockReset().mockResolvedValue(0)
    closedIndex.deleteClosedIndex.mockReset().mockResolvedValue({ removed: [] })
    closedPath = null
    knows.mockClear()
    exactRollout.mockClear()
    codex.binder = { knows, exactRollout }
    supervisorPresent = true
    exactPathForRename = null
    let destroyed = false
    win = { isDestroyed: () => destroyed, destroy: () => { destroyed = true }, webContents: { send: () => {}, mainFrame: { name: 'main' } } }
    trustedEvent = { sender: win.webContents, senderFrame: win.webContents.mainFrame }
    runsAsCodex = (sid) => sid.startsWith('cx')
    registerLogs2Handlers(() => win, (sid) => runsAsCodex(sid))
    registerLogsWipeHandlers(() => win)
  })

  it('from the app\'s window: every channel answers', async () => {
    for (const [ch, args] of CALLS) await expect(handlers.get(ch)!(trustedEvent, ...args)).resolves.not.toThrow()
    expect(querySpy).toHaveBeenCalled()
    expect(wipe.executeWipe).toHaveBeenCalledTimes(1)
  })

  it('from another web contents: every channel refuses, nothing is touched', async () => {
    const other = { sender: { send: () => {} }, senderFrame: win.webContents.mainFrame }
    for (const [ch, args] of CALLS) await expect(Promise.resolve().then(() => handlers.get(ch)!(other, ...args)), ch).rejects.toThrow(/not accepted/)
    untouched()
  })

  it('from another web contents, with the index closed: Size and Delete all refuse, and no file is touched', async () => {
    supervisorPresent = false
    closedPath = 'C:\\data\\transcripts.db'
    const other = { sender: { send: () => {} }, senderFrame: win.webContents.mainFrame }
    for (const ch of [IPC.LOGS2_STORAGE, IPC.LOGS2_CLEAR_ALL]) await expect(Promise.resolve().then(() => handlers.get(ch)!(other)), ch).rejects.toThrow(/not accepted/)
    untouched()
  })

  it('from a frame inside the window (not its main frame), or with no frame: refused', async () => {
    for (const [ch, args] of CALLS) {
      await expect(Promise.resolve().then(() => handlers.get(ch)!({ sender: win.webContents, senderFrame: { name: 'sub' } }, ...args)), ch).rejects.toThrow(/not accepted/)
      await expect(Promise.resolve().then(() => handlers.get(ch)!({ sender: win.webContents, senderFrame: null }, ...args)), ch).rejects.toThrow(/not accepted/)
    }
    untouched()
  })

  it('with the window gone: refused', async () => {
    win.destroy()
    for (const [ch, args] of CALLS) await expect(Promise.resolve().then(() => handlers.get(ch)!(trustedEvent, ...args)), ch).rejects.toThrow(/not accepted/)
    untouched()
  })

  it('B4: the rename asks the Codex binder about the caller\'s own session, and only it', async () => {
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 'cx7', configLabel: 'A', customName: 'Named' })
    expect(knows.mock.calls).toEqual([['cx7']])
    expect(exactRollout.mock.calls).toEqual([['cx7']])
    expect(sidecar.writeRealmNameSidecar).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'Named', sidecar.nodeRealmNameFs)
  })

  it('Q1: a session the Codex binder still knows but that runs as Claude now takes Claude\'s path', async () => {
    exactPathForRename = 'C:\\p\\aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'
    await invoke(IPC.LOGS2_RENAME_SESSION, { sessionId: 'k1', configLabel: 'A', customName: 'Named' })
    expect(exactRollout).not.toHaveBeenCalled()
    expect(sidecar.writeRealmNameSidecar).not.toHaveBeenCalled()
    expect(sidecar.writeNameSidecar).toHaveBeenCalledWith(exactPathForRename, 'Named', sidecar.nodeNameSidecarDeps)
  })
})
