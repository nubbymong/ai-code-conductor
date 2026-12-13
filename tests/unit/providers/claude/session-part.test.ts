/**
 * S2.7, second part: Claude Code's run part and tab slot
 * (src/main/providers/claude/session-part.ts), held against the session
 * directory itself: the part is made by the launch's bind in the spawn's slot
 * (after the process started, so no wait before a spawn holds one) and is the
 * run's from its adoption; the transcript and the projects folder a run names
 * are its fields, with their rules, their not-indexed windows and their
 * bound (each field its own order, the oldest run's first); the teardown lets
 * go of them by the part the tab's id reaches; the ledger's reader reads the
 * parts the tab's runs still carry and the slot; the resume target a respawn
 * kept is a fact of the tab's slot (kept, read, dropped, and taken by the
 * launch that follows without settling the record its spawn holds). And the
 * take-over's output guard asks the core's current-process door, never a map
 * of processes by tab.
 *
 * The windows' writer (indexing-gaps.ts) is recorded; the keys are its own.
 * The take-over's other bindings reach stubs whose every export does nothing
 * (tests/unit/main/take-over-output.test.ts's).
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  kept: [] as Array<[string, string, number, Record<string, unknown> | undefined]>,
  closed: [] as Array<[string, string]>,
  keepAnswer: 'kept' as string,
  /** A module whose every export is a function that does nothing. */
  stub: () => new Proxy({}, {
    has: (_t, key) => key !== 'then',
    get: (_t, key) => (key === 'then' ? undefined : () => undefined),
  }),
}))
vi.mock('../../../../src/main/logging/indexing-gaps', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  keepNotIndexedWindow: (sid: string, key: string, since: number, _now: number, opts?: Record<string, unknown>) => {
    h.kept.push([sid, key, since, opts])
    return h.keepAnswer
  },
  closeHeldNotIndexedWindow: (sid: string, key: string) => { h.closed.push([sid, key]) },
}))
vi.mock('../../../../src/main/debug-logger', () => h.stub())
vi.mock('../../../../src/main/canvas/canvas-worktree', () => h.stub())
vi.mock('../../../../src/main/canvas/canvas-store', () => h.stub())
vi.mock('../../../../src/main/hooks/per-session-settings', () => h.stub())
vi.mock('../../../../src/main/claude-account-identity', () => h.stub())
vi.mock('../../../../src/main/conductor-mcp-server', () => h.stub())

const dir = await import('../../../../src/main/sessions/session-directory')
const part = await import('../../../../src/main/providers/claude/session-part')
const { CLAUDE_LIFECYCLE } = await import('../../../../src/main/providers/claude/lifecycle')
const { CLAUDE_TRANSCRIPTS_MAX } = await import('../../../../src/main/providers/types')
const { PROVIDER_IDS } = await import('../../../../src/shared/providers')
const { claudeProjectDirName } = await import('../../../../src/main/logging/transcript-discovery')
const { conversationKey } = await import('../../../../src/main/logging/indexing-gaps')
const { claudeFolderKey, claudeProjectsRootKey } = await import('../../../../src/main/logging/claude-folder-key')
const { recordOutputReaders } = await import('../../../helpers/session-output-readers')

const OWN = 'claude'
const OTHER = PROVIDER_IDS.find((p) => p !== OWN)!

/** The core's doors a package is handed (launch-bindings.ts lifecycleCore), from the directory itself. */
const core = {
  partOf: dir.partOf, spawnPartOf: dir.spawnPartOf, partsOf: dir.partsOf, tabPartsOf: dir.tabPartsOf,
  tabFact: dir.tabFact, setTabFact: dir.setTabFact, dropTabFact: dir.dropTabFact, takeTabFact: dir.takeTabFact, tabFacts: dir.tabFacts,
  isCurrentProcess: dir.isCurrentProcess, notIndexedOf: dir.notIndexedOf, dropNotIndexed: (sid: string) => dir.setNotIndexed(sid, null),
}
const c = core as never

const used: string[] = []
let n = 0
const fresh = (): string => { const id = `sp${String(++n).padStart(22, '0')}`; used.push(id); return id }
const proc = (): object => ({ pid: ++n })
const adopt = (sid: string, p: object = proc()) => dir.adoptRun(sid, { ptyProcess: p as never, window: null as never, agent: OWN as never, appStartedCli: true, signInProvider: null as never })

const UUID = (k: number): string => `7f3e0c1a-0000-4000-8000-${k.toString(16).padStart(12, '0')}`
const ROOT = path.join(os.homedir(), '.claude', 'projects')
/** The projects folder a launch in the temp folder names, and a transcript directly in it. */
const FOLDER = path.join(ROOT, claudeProjectDirName(os.tmpdir()))
const inFolder = (k: number): string => path.join(FOLDER, `${UUID(k)}.jsonl`)
const ownPart = (sid: string) => dir.partOf(sid)?.part as { transcript: string | null; folder: string | null } | undefined

/** A tab whose spawn's bind made its part and named its folder. */
function bound(sid: string = fresh()): string {
  part.makeRunPart(sid, c)
  part.noteRunFolder(sid, os.tmpdir(), c)
  return sid
}

let readers: ReturnType<typeof recordOutputReaders> | null = null
afterEach(() => {
  readers?.restore(); readers = null
  h.kept.length = 0; h.closed.length = 0; h.keepAnswer = 'kept'
  for (const sid of used.splice(0)) {
    part.unbindRunPart(sid, c)
    part.dropResumeTarget(sid, c)
    dir.setNotIndexed(sid, null)
    dir.dropSpawnClaims(sid)
    dir.dropRun(sid, 'ended')
  }
})

describe('the run part: made by the bind in the spawn\'s slot, the run\'s from its adoption', () => {
  it('made once; the adoption places the same part on the run; read by the tab\'s id before and after', () => {
    const sid = fresh()
    expect(dir.partOf(sid)).toBeNull()
    part.makeRunPart(sid, c)
    const made = dir.partOf(sid)
    expect(made?.id).toBe(OWN)
    expect(made?.part).toEqual({ transcript: null, folder: null })
    part.makeRunPart(sid, c)
    expect(dir.partOf(sid)).toBe(made)
    const run = adopt(sid)
    expect(run.provider).toBe(made)
    expect(dir.partOf(sid)?.part).toBe(made!.part)
  })

  it('a spawn whose part is another provider\'s: none is made, and nothing is noted on that part', () => {
    const sid = fresh()
    dir.spawnPartOf(sid, OTHER, () => ({}))
    part.makeRunPart(sid, c)
    part.noteRunFolder(sid, os.tmpdir(), c)
    part.noteTranscript(sid, inFolder(1), c)
    expect(dir.partOf(sid)).toEqual({ id: OTHER, part: {} })
    expect(part.namedTranscript(sid, c)).toBeUndefined()
  })

  it('a launch that fails before its adoption: its cleanup reaches the spawn\'s part by the tab\'s id, then the spawn\'s claims let go of it, and its record goes', () => {
    const sid = bound()
    expect(ownPart(sid)?.folder).toBe(FOLDER)
    part.unbindRunPart(sid, c) // the cleanup's telemetry row (launch-bindings.ts unbindLaunchTelemetry)
    expect(ownPart(sid)).toEqual({ transcript: null, folder: null })
    dir.dropSpawnClaims(sid)
    expect(dir.partOf(sid)).toBeNull()
    expect(dir.session(sid)).toBeUndefined()
  })
})

describe('the folder and the transcript a run names, and their rules', () => {
  it('the folder: the projects folder Claude Code names for the launch folder; none for no folder, none with no part (and no record made)', () => {
    const sid = fresh()
    part.makeRunPart(sid, c)
    part.noteRunFolder(sid, '', c)
    expect(ownPart(sid)?.folder).toBeNull()
    part.noteRunFolder(sid, os.tmpdir(), c)
    expect(ownPart(sid)?.folder).toBe(FOLDER)
    const none = fresh()
    part.noteRunFolder(none, os.tmpdir(), c)
    part.noteTranscript(none, inFolder(1), c)
    expect(dir.session(none)).toBeUndefined()
  })

  it('a transcript is taken only once the folder is known, and only as a conversation\'s name directly in its folder or in another project\'s', () => {
    const sid = fresh()
    part.makeRunPart(sid, c)
    part.noteTranscript(sid, inFolder(1), c)
    expect(part.namedTranscript(sid, c)).toBeUndefined()
    part.noteRunFolder(sid, os.tmpdir(), c)
    part.noteTranscript(sid, inFolder(2), c)
    expect(part.namedTranscript(sid, c)).toBe(inFolder(2))
    const other = path.join(ROOT, 'another-project', `${UUID(3)}.jsonl`)
    part.noteTranscript(sid, other, c)
    expect(part.namedTranscript(sid, c)).toBe(other)
    for (const refused of [
      path.join(FOLDER, UUID(4), 'subagents', `${UUID(5)}.jsonl`), // a subagent's
      path.join(FOLDER, 'notes.jsonl'), // not a conversation's name
      path.join(FOLDER, `${UUID(6)}.json`),
      path.join(os.tmpdir(), `${UUID(7)}.jsonl`), // outside the projects folders
      '',
    ]) {
      part.noteTranscript(sid, refused, c)
      expect(part.namedTranscript(sid, c), refused).toBe(other)
    }
  })

  it('while the tab runs not indexed as this provider: the transcript\'s window from the mark\'s moment, and the folder\'s held window closes', () => {
    const sid = bound()
    dir.setNotIndexed(sid, { since: 5, provider: OWN })
    part.noteTranscript(sid, inFolder(1), c)
    expect(h.kept).toEqual([[sid, conversationKey(inFolder(1)), 5, undefined]])
    expect(h.closed).toEqual([[sid, claudeFolderKey(FOLDER)]])
  })

  it('past the windows a session holds: covered from the same moment, by its own folder, or by the projects root for another project\'s', () => {
    const sid = bound()
    dir.setNotIndexed(sid, { since: 7, provider: OWN })
    h.keepAnswer = 'full'
    part.noteTranscript(sid, inFolder(1), c)
    const other = path.join(ROOT, 'another-project', `${UUID(2)}.jsonl`)
    part.noteTranscript(sid, other, c)
    expect(h.kept).toEqual([
      [sid, conversationKey(inFolder(1)), 7, undefined], [sid, claudeFolderKey(FOLDER), 7, { cover: true }],
      [sid, conversationKey(other), 7, undefined], [sid, claudeProjectsRootKey(ROOT), 7, { cover: true }],
    ])
    expect(h.closed).toEqual([])
  })

  it('a mark of another provider, or none: no window', () => {
    const sid = bound()
    part.noteTranscript(sid, inFolder(1), c)
    dir.setNotIndexed(sid, { since: 5, provider: OTHER })
    part.noteTranscript(sid, inFolder(2), c)
    expect(h.kept).toEqual([])
    expect(h.closed).toEqual([])
    expect(part.namedTranscript(sid, c)).toBe(inFolder(2))
  })

  it('the session becomes not indexed: its first window written at once, the transcript named, else its folder; covered when full', () => {
    const folderOnly = bound()
    part.openNotIndexedWindows(folderOnly, 3, 4, c)
    const named = bound()
    part.noteTranscript(named, inFolder(1), c)
    part.openNotIndexedWindows(named, 3, 4, c)
    h.keepAnswer = 'full'
    part.openNotIndexedWindows(named, 3, 4, c)
    part.openNotIndexedWindows(fresh(), 3, 4, c) // no part: nothing
    expect(h.kept).toEqual([
      [folderOnly, claudeFolderKey(FOLDER), 3, { writeNow: true }],
      [named, conversationKey(inFolder(1)), 3, { writeNow: true }],
      [named, conversationKey(inFolder(1)), 3, { writeNow: true }], [named, claudeFolderKey(FOLDER), 3, { writeNow: true, cover: true }],
    ])
  })
})

describe('the bound: each field holds its runs up to CLAUDE_TRANSCRIPTS_MAX, the oldest run\'s first, in its own order', () => {
  it('named again a run is the newest; past the bound the oldest one\'s field goes; a run let go of leaves its place', () => {
    expect(CLAUDE_TRANSCRIPTS_MAX).toBe(512)
    const ids = Array.from({ length: CLAUDE_TRANSCRIPTS_MAX }, () => bound())
    for (const [i, sid] of ids.entries()) part.noteTranscript(sid, inFolder(i), c)
    part.noteTranscript(ids[0], inFolder(0), c) // the newest transcript now; its folder stays the oldest
    const next = bound() // the folder's bound: ids[0]'s folder goes
    part.noteTranscript(next, inFolder(9000), c) // the transcript's bound: ids[1]'s goes
    expect(ownPart(ids[0])?.folder).toBeNull()
    expect(part.namedTranscript(ids[0], c)).toBe(inFolder(0))
    expect(ownPart(ids[1])?.folder).toBe(FOLDER)
    expect(part.namedTranscript(ids[1], c)).toBeUndefined()
    expect(part.namedTranscript(ids[2], c)).toBe(inFolder(2))
    // A run let go of (its teardown) leaves its place in both orders: the next one evicts nothing.
    part.unbindRunPart(ids[5], c)
    const after = bound()
    part.noteTranscript(after, inFolder(9001), c)
    expect(part.namedTranscript(ids[2], c)).toBe(inFolder(2))
    expect(ownPart(ids[1])?.folder).toBe(FOLDER)
  })
})

describe('the teardown and the ledger\'s reader', () => {
  it('the teardown\'s half lets go of both fields of the part the tab\'s id reaches, and stops nothing', () => {
    const sid = bound()
    adopt(sid)
    part.noteTranscript(sid, inFolder(1), c)
    expect(part.partFactsForTest(sid, c)).toEqual({ claudeTranscripts: true, claudeFolders: true, lastResumeTarget: false })
    expect(part.unbindRunPart(sid, c)).toBeNull()
    expect(ownPart(sid)).toEqual({ transcript: null, folder: null })
    expect(part.partFactsForTest(sid, c)).toEqual({ claudeTranscripts: false, claudeFolders: false, lastResumeTarget: false })
  })

  it('a killed run\'s part is read while it is ending, and the walk of its end reaches it', () => {
    const sid = bound()
    const run = adopt(sid)
    part.noteTranscript(sid, inFolder(1), c)
    dir.dropRun(sid, 'ending')
    expect(dir.partOf(sid)).toBeNull()
    expect(part.partFactsForTest(sid, c)).toEqual({ claudeTranscripts: true, claudeFolders: true, lastResumeTarget: false })
    dir.walkingEnd(run, () => part.unbindRunPart(sid, c))
    expect(part.partFactsForTest(sid, c)).toEqual({ claudeTranscripts: false, claudeFolders: false, lastResumeTarget: false })
    dir.runGone(run)
  })
})

describe('the tab slot: the conversation a respawn captured before its own kill', () => {
  const target = { uuid: UUID(1), cwd: os.tmpdir() }

  it('kept, read, and kept across a new run\'s part and its teardown; let go of by a drop, and the record holding nothing else goes', () => {
    const sid = fresh()
    part.keepResumeTarget(sid, target, c)
    expect(part.resumeTarget(sid, c)).toEqual(target)
    expect(part.partFactsForTest(sid, c).lastResumeTarget).toBe(true)
    part.makeRunPart(sid, c)
    part.unbindRunPart(sid, c)
    dir.dropSpawnClaims(sid)
    expect(part.resumeTarget(sid, c)).toEqual(target)
    part.dropResumeTarget(sid, c)
    expect(part.resumeTarget(sid, c)).toBeUndefined()
    expect(dir.session(sid)).toBeUndefined()
  })

  it('the launch that follows takes it: read and let go of, the record its spawn holds kept until its adoption', () => {
    const sid = fresh()
    part.keepResumeTarget(sid, target, c)
    expect(part.takeResumeTarget(sid, c)).toEqual(target)
    expect(part.resumeTarget(sid, c)).toBeUndefined()
    expect(dir.session(sid)).toBeDefined()
    expect(part.takeResumeTarget(sid, c)).toBeUndefined()
    adopt(sid)
    expect(dir.currentRun(sid)).not.toBeNull()
  })

  it('kept for another provider\'s tab slot it is not this one\'s', () => {
    const sid = fresh()
    dir.setTabFact(sid, OTHER, 'resumeTarget', target, Infinity)
    expect(part.resumeTarget(sid, c)).toBeUndefined()
    expect(part.takeResumeTarget(sid, c)).toBeUndefined()
    dir.dropTabFact(sid, OTHER, 'resumeTarget')
  })
})

describe('the take-over: its output guard asks the core\'s current-process door', () => {
  function fakeProc() {
    const listeners: Array<(d: string) => void> = []
    return {
      onData: (cb: (d: string) => void) => { listeners.push(cb); return { dispose: () => {} } },
      emit: (d: string) => { for (const cb of listeners) cb(d) },
    }
  }

  it('given the part the calling door already found, the two notes ask the core for no part again', () => {
    const sid = fresh()
    part.makeRunPart(sid, c)
    const reached = dir.partOf(sid)!.part
    const askedAgain: string[] = []
    const noPartOf = { ...core, partOf: (id: string) => { askedAgain.push(id); return dir.partOf(id) } } as never
    part.noteRunFolder(sid, os.tmpdir(), noPartOf, reached)
    part.noteTranscript(sid, inFolder(1), noPartOf, reached)
    expect(askedAgain).toEqual([])
    expect(part.namedTranscript(sid, c)).toBe(inFolder(1))
    // Called without it (the part is looked up by the tab's id), the notes reach the same part.
    part.noteTranscript(sid, inFolder(2), noPartOf)
    expect(askedAgain).toEqual([sid])
    expect(part.namedTranscript(sid, c)).toBe(inFolder(2))
  })

  it('its bind makes the part in the spawn\'s slot; output reaches the window only while the core says its process is the tab\'s', () => {
    readers = recordOutputReaders()
    const sid = fresh()
    const sent: Array<[string, unknown]> = []
    const win = { isDestroyed: () => false, webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } } }
    const provider = { runScreen: { open: () => {}, feed: () => {}, resize: () => {}, close: () => {} } }
    const asked: string[] = []
    // No map of processes by tab is handed over: only the door.
    const takeOverCore = { ...core, isCurrentProcess: (id: string, p: unknown) => { asked.push(id); return dir.isCurrentProcess(id, p as never) } }
    const p = fakeProc()
    CLAUDE_LIFECYCLE.takeOver(
      { win, sessionId: sid, launch: { id: OWN, provider }, resolvedCwd: os.tmpdir(), cols: 80, rows: 24 } as never,
      p as never,
      { conversation: null, account: null, hookFolder: null, folder: null, at: 0 },
      os.tmpdir(),
      takeOverCore as never,
    )
    expect(dir.partOf(sid)?.id).toBe(OWN)
    p.emit('before its adoption')
    expect(sent).toEqual([])
    adopt(sid, p)
    expect(dir.currentRun(sid)?.provider?.id).toBe(OWN)
    p.emit('its output')
    expect(sent).toEqual([[`pty:data:${sid}`, 'its output']])
    adopt(sid) // a Restart replaced it
    p.emit('late')
    expect(sent).toHaveLength(1)
    expect(asked).toEqual([sid, sid, sid])
  })
})
