// [host] aicc_planning#451: the first local Claude Code start of a run made
// its folders owner-only on the main thread. Each writer of the spawn
// (the settings file, the MCP config, the status-URL file, the canvas
// plugin's tree) hardens its folder and then writes, in one synchronous
// call, and on Windows hardening is icacls started with execFileSync: fifteen
// runs back to back, a 1.15-1.36 s stall under load on CI.
//
// The start now does that work ahead of the spawn with every icacls run
// started by execFile and awaited (spawn-folders-ahead.ts,
// hardenCredentialDirOffThread, ensureCanvasPluginOffThread), and the
// spawn's writers find their folders done. What these cases hold it to:
//   - measured: the start runs the fifteen icacls runs the spawn made (none
//     dropped, none added), none of them on the main thread, and the event
//     loop turns while each one runs; the spawn's own writers then start none;
//   - the order: nothing is made inside a folder before that folder's
//     hardening has answered, and nothing is written ahead into ~/.claude
//     (nor into the staging folder, planning #579);
//   - the off-thread hardening asks icacls exactly what the main-thread one
//     asks, in the same order, for every folder shape the main-thread cases
//     cover, and answers the same. The one read it can add (to prove a folder
//     it wrote) is the caller's choice, and is the read the next main-thread
//     call would have made; the plugin's rebuild does not ask for it, so it
//     asks exactly what the synchronous rebuild asks;
//   - what it could not prove (a folder, or the plugin's tree) is left to the
//     spawn's own step on the main thread, as before, and the start does not
//     wait for it again for ten minutes, nor try it again meanwhile when a
//     start is held for the other; ten minutes on it is tried again, off the
//     thread, and not answered with the first try's result;
//   - a second call for a folder already being hardened joins the first, even
//     once the run it joined has ended, and two starts at once share one
//     rebuild of the plugin; a folder forgotten, or swapped, while its read
//     ran is not remembered; a pair learned while an off-thread learning read
//     ran stays the pair;
//   - a main-thread hardening of a folder while its off-thread one is between
//     steps ends with both answering true and the folder owner-only;
//   - a write run off the thread is never killed for what it prints, and
//     every run off the thread has the main-thread run's time limit, which
//     is at most 5 s;
//   - an off-thread read that does not end on its own with an answer (an
//     error, a time-out, a signal, an exit code) proves nothing, whatever it
//     saved, and the writer's own step runs; an off-thread write that does
//     not, or that cannot even be started, is no success, exactly as on the
//     main thread;
//   - a start waits for its folders at most one run's time limit and as long
//     again, then goes on, and the writers do their folders themselves; a
//     start done sooner leaves no timer behind and logs nothing of the bound;
//   - the plugin's rebuild, in either driver, hands out only a tree whose
//     every folder it made itself, or no plugin: a folder already there or a
//     parent gone when it makes one (each is made once, never from below), a
//     folder that is not a real folder once made (a link), or a folder that
//     is no longer the one it made when its hardening answers, true or false,
//     or once the files are written (the root alone, or a folder below it
//     alone, included), all mean no plugin, and no folder is made inside a
//     folder it did not make (the files may already be written when the last
//     check refuses the tree); this holds with a synchronous rebuild run while
//     the off-thread one waits on any folder. A folder it could not make
//     owner-only, the root included, is logged and the tree is still handed
//     out, each folder made once, as it always was, so the start and the
//     spawn do not try it again;
//   - nothing is held before main has started (armSpawnFoldersAhead), and
//     main arms it at start, before the first window and the pty handlers
//     (index.ts, read as text).
//
// Host-safe: icacls and whoami are a fake in memory (`node:child_process` is
// mocked: execFileSync and execFile answer from the fake, every other program
// start throws). A read is `icacls <folder> /save <file> /Q`
// (aicc_planning#474): the fake writes the folder's list to that file as
// SDDL, as icacls does, and logs the read as the folder alone. whoami answers
// with the user's SID, logged on its own (it is not an icacls run); off the
// thread it answers in the same turn, so the runs the cases answer one at a
// time are icacls runs only. The folders are plain temp folders of the test's own, so the
// steps can read their file identity; no access list on this machine is read
// or written. The steps only run their Windows half on Windows, so these
// cases run there (this machine and the Windows legs of CI).
//
// 2.1.3-beta.35 (planning #579): ~/.claude itself is never made owner-only
// now, on either thread. When another tool's sandbox setup added a reader to
// it, its re-lock rewrote the whole tree, each icacls run was killed at its
// limit before it was done, and a writer that came before the step ahead had
// answered ran it again on the main thread (a 21 s freeze, and a start
// ended while it held). The token files go through the app's own small
// owner-only folder in ~/.claude instead (the staging folder,
// hooks/session-token-files.ts), and that folder is what the step ahead makes
// owner-only. Where the cases below said ~/.claude they say the staging
// folder now; what changed besides:
//   - no icacls run of a whole start, ahead or at the spawn, names ~/.claude,
//     and another tool's entry on it is left there;
//   - the spawn's writers and its plugin step start no program on the main
//     thread, whatever the step ahead did (done, failed, still running past
//     the wait, or never armed for the writers);
//   - a token is first written inside the staging folder once it is owner-only,
//     and moved into place: owner-only from its first byte, at the same path;
//   - a writer that comes before the folder is proven writes straight into
//     ~/.claude, as a writer did when it could not make its folder owner-only,
//     and says so once;
//   - a canvas plugin not ready at an armed spawn is rebuilt off the thread,
//     and that session launches without it.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface Folder {
  entries: string[]
  reads: number
  writes: number
  /** Writes end with "access denied". */
  refuseWrites?: boolean
  /** Reads end with "access denied". */
  unreadable?: boolean
  /** A write naming a principal to remove fails as a name that does not
   *  resolve; every other write succeeds and changes nothing. */
  unprovable?: boolean
}

const h = vi.hoisted(() => ({
  /** By folder key and file identity, so a folder made again is a new one. */
  folders: new Map<string, Folder>(),
  /** What a folder icacls meets for the first time holds. */
  shapeFor: null as null | ((target: string) => Partial<Folder> & { entries: string[] }),
  /** Every icacls run, in order, how it was started, and the options it was
   *  started with; a read as the folder alone (its save file is in `saves`). */
  calls: [] as Array<{ how: 'main thread' | 'off thread'; argv: string[]; opts?: Record<string, unknown> }>,
  /** Each read's save file, in order. */
  saves: [] as string[],
  /** How each whoami run was started, in order. */
  whoami: [] as Array<'main thread' | 'off thread'>,
  /** Off-thread runs not answered yet; the test answers them (drive). */
  pending: [] as Array<() => void>,
  /** Runs as each icacls run starts. */
  onStart: null as null | ((argv: string[]) => void),
  /** A run that does not end on its own with an answer: what the error
   *  carries on each thread, and, for a read, the list it saved to its file
   *  before it ended. The folder is left as it was. With `atStart`, off the
   *  thread it cannot even be started: execFile throws the error at once
   *  instead of handing it to its callback. */
  failRun: null as null | ((argv: string[]) => { offThread: Record<string, unknown>; mainThread: Record<string, unknown>; saved?: string[]; atStart?: boolean } | null),
  resources: '',
  conductorOn: true,
  /** The app's MCP server's port: 0 (not started) unless a case starts it. */
  mcpPort: 0,
  /** How many times the built-in tools switch (a read of the settings file) was asked. */
  switchAsked: 0,
  /** Every warning logged, in order. */
  warned: [] as string[],
  /** By file key and file identity: a file's own list, once
   *  `/inheritance:d` gave it one (planning #579); a file not here takes
   *  its folder's. */
  /** Keyed by the file's identity (its ino), which a move keeps. */
  files: new Map<string, { entries: string[] }>(),
  /** What a file's list holds once `/inheritance:d` has run on it: by
   *  default, what it inherited, made its own. */
  protectAs: null as null | ((file: string, inherited: string[]) => string[]),
}))

const DOMAIN = 'TESTDOM'
/** The user's SID: what whoami gives, and what a read names the user's entries by. */
const ME = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
/** Entries as a read saves them, in SDDL. */
const EVERYONE_FULL = '(A;OICI;FA;;;WD)'
const USERS_READ_INHERITED = '(A;OICIID;0x1200a9;;;BU)'
const AUTH_MODIFY_INHERITED = '(A;OICIID;0x1301bf;;;AU)'
const AUTH_MODIFY = '(A;OICI;0x1301bf;;;AU)'
const AUTH_DENY_WRITE = '(D;OICI;0x116;;;AU)'
/** The list the step writes: the user and SYSTEM, full control, passed down. */
const ownerOnly = (): string[] => [`(A;OICI;FA;;;${ME})`, '(A;OICI;FA;;;SY)']

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const nodePath = await import('node:path')
  const nodeFs = await import('node:fs')
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const isIcacls = (file: unknown, args: unknown): args is string[] =>
    typeof file === 'string' && nodePath.win32.basename(file).toLowerCase() === 'icacls.exe' && Array.isArray(args)
  const isWhoami = (file: unknown, args: unknown): boolean =>
    typeof file === 'string' && nodePath.win32.basename(file).toLowerCase() === 'whoami.exe' && Array.isArray(args) && args.join(' ') === '/user /fo csv /nh'
  const whoamiSays = () => `"testdom\\dev","${ME}"\r\n`
  const isRead = (args: string[]) => args[1] === '/save'
  /** A run as the cases read it: a read as the folder alone. */
  const logged = (args: string[]) => (isRead(args) ? [args[0]] : [...args])
  /** A read's save file: the folder's name, then `entries` as SDDL, in UTF-16. */
  const save = (args: string[], entries: string[]) =>
    nodeFs.writeFileSync(args[2], Buffer.from(`${nodePath.win32.basename(args[0])}\r\nD:${entries.join('')}\r\n`, 'utf16le'))
  /** The fake's record of folder `target`, met for the first time now or
   *  not; null when it is not a folder. */
  const folderOf = (target: string): Folder | null => {
    let id: string
    try {
      const st = nodeFs.lstatSync(target, { bigint: true })
      if (!st.isDirectory()) return null
      id = `${nodePath.win32.resolve(target).toLowerCase()}|${st.ino}`
    } catch { return null }
    let f = h.folders.get(id)
    if (!f) {
      const shape = h.shapeFor?.(target) ?? { entries: [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED] }
      f = { reads: 0, writes: 0, ...shape }
      h.folders.set(id, f)
    }
    return f
  }
  /** What a file takes from its folder's list: each entry passed down to
   *  files (OI), marked inherited, and nothing more passed on. */
  const inheritedByFile = (folderEntries: string[]): string[] => folderEntries.flatMap((ace) => {
    const [type, flags, ...rest] = ace.slice(1, -1).split(';')
    return ((flags.match(/[A-Z]{2}/g) ?? []) as string[]).includes('OI') ? [`(${type};ID;${rest.join(';')})`] : []
  })
  /** A file's key: its identity alone, which a move within the volume keeps
   *  (so does its own list). */
  const fileKey = (file: string): string => String(nodeFs.lstatSync(file, { bigint: true }).ino)
  /** A file's list as SDDL: its own, protected, or its folder's, passed down. */
  const fileSddl = (file: string, folder: Folder): string => {
    const own = h.files.get(fileKey(file))
    return own ? `D:PAI${own.entries.join('')}` : `D:AI${inheritedByFile(folder.entries).join('')}`
  }
  /** icacls on `<folder>\<name with *>` (planning #579's blanks): a read
   *  saves each file's name and list; `/inheritance:d` gives each file what
   *  it inherits as a list of its own (h.protectAs may say otherwise). No
   *  file matching: exit 2, as icacls. */
  const answerFiles = (argv: string[]): { status: number; out: string } => {
    const target = String(argv[0])
    const dir = nodePath.dirname(target)
    const folder = folderOf(dir)
    if (!folder) return { status: 2, out: '' }
    const re = new RegExp(`^${nodePath.basename(target).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i')
    const names = nodeFs.readdirSync(dir).filter((n) => re.test(n) && nodeFs.lstatSync(nodePath.join(dir, n)).isFile())
    if (names.length === 0) return { status: 2, out: '' }
    if (argv[1] === '/save') {
      nodeFs.writeFileSync(argv[2], Buffer.from(names.map((n) => `${n}\r\n${fileSddl(nodePath.join(dir, n), folder)}\r\n`).join(''), 'utf16le'))
      return { status: 0, out: '' }
    }
    if (argv[1] === '/inheritance:d') {
      for (const n of names) {
        const file = nodePath.join(dir, n)
        if (h.files.has(fileKey(file))) continue
        const inherited = inheritedByFile(folder.entries).map((ace) => ace.replace(';ID;', ';;'))
        h.files.set(fileKey(file), { entries: h.protectAs ? h.protectAs(file, inherited) : inherited })
      }
      return { status: 0, out: '' }
    }
    return { status: 87, out: '' }
  }
  /** The fake: what icacls does to the folder and prints. */
  const answer = (argv: string[]): { status: number; out: string } => {
    const target = String(argv[0])
    const ops = argv.slice(1)
    if (target.includes('*')) return answerFiles(argv)
    const f = folderOf(target)
    if (!f) return { status: 2, out: '' }
    if (ops[0] === '/save') {
      f.reads++
      if (f.unreadable) return { status: 5, out: '' }
      save(argv, f.entries)
      return { status: 0, out: 'Successfully processed 0 files; Failed processing 0 files\r\n' }
    }
    if (f.refuseWrites) return { status: 5, out: '' }
    if (f.unprovable) {
      if (ops.includes('/remove')) return { status: 1332, out: '' }
      f.writes++
      return { status: 0, out: '' }
    }
    f.writes++
    f.entries = ownerOnly()
    return { status: 0, out: '' }
  }
  const execFileSync = vi.fn((file: unknown, args: unknown, opts?: unknown) => {
    if (isWhoami(file, args)) { h.whoami.push('main thread'); return whoamiSays() }
    if (!isIcacls(file, args)) return no(file)
    const run = logged(args)
    h.calls.push({ how: 'main thread', argv: run, opts: opts as Record<string, unknown> })
    if (isRead(args)) h.saves.push(args[2])
    h.onStart?.([...run])
    const failed = h.failRun?.([...run])
    if (failed) {
      if (isRead(args) && failed.saved) save(args, failed.saved)
      throw Object.assign(new Error('icacls did not end with an answer'), failed.mainThread)
    }
    const r = answer(args)
    if (r.status !== 0) throw Object.assign(new Error(`icacls exit ${r.status}`), { status: r.status })
    return r.out
  })
  const execFile = vi.fn((file: unknown, args: unknown, opts: unknown, cb: unknown) => {
    if (isWhoami(file, args) && typeof cb === 'function') {
      h.whoami.push('off thread')
      process.nextTick(() => (cb as (e: unknown, out: string, err: string) => void)(null, whoamiSays(), ''))
      return {}
    }
    if (!isIcacls(file, args) || typeof cb !== 'function') return no(file)
    const run = logged(args)
    h.calls.push({ how: 'off thread', argv: run, opts: opts as Record<string, unknown> })
    if (isRead(args)) h.saves.push(args[2])
    h.onStart?.([...run])
    const failed = h.failRun?.([...run])
    if (failed?.atStart) throw Object.assign(new Error('icacls could not be started'), failed.offThread)
    // It "runs" until the test answers it; what it does to the folder happens then.
    h.pending.push(() => {
      if (failed) {
        if (isRead(args) && failed.saved) save(args, failed.saved)
        ;(cb as (e: unknown, out: string, err: string) => void)(Object.assign(new Error('Command failed'), failed.offThread), '', '')
        return
      }
      const r = answer(args)
      ;(cb as (e: unknown, out: string, err: string) => void)(r.status === 0 ? null : Object.assign(new Error(`icacls exit ${r.status}`), { code: r.status }), r.out, '')
    })
    return {}
  })
  const stubs = { execFileSync, execFile, spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

// The main-thread operations noted by label, as the freeze tracking would name
// them (review round 3, planning #579): the real ones still run.
const ops = vi.hoisted(() => ({ labels: [] as string[] }))
vi.mock('../../../src/main/main-thread-ops', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/main-thread-ops')>()
  return { ...real, noteMainThreadOp: (label: string) => { ops.labels.push(label); return real.noteMainThreadOp(label) } }
})

vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (...args: unknown[]) => { h.warned.push(args.map(String).join(' ')) }, logInfo: () => {}, logError: () => {} }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => h.resources,
  registerSetupHandlers: () => {},
}))
vi.mock('../../../src/main/conductor-tools-switch', () => ({ conductorToolsMasterOn: () => { h.switchAsked++; return h.conductorOn } }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => h.mcpPort, issueMcpSessionToken: () => 'tok' }))
vi.mock('../../../src/main/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers')>()),
  getProvider: () => ({ statusPostUrl: () => '', statuslineSetting: () => undefined }),
}))

import {
  hardenDirAclWindows, hardenCredentialDirOffThread, credentialDirHardeningStartsIcacls, forgetHardenedDir,
  _resetAclStateForTest, ICACLS_TIMEOUT_MS, hardenProfileFolder, _setRootsForTest, _setCredentialFolderRuleForTest, checkProfileCredentialFolders,
} from '../../../src/main/account-profiles'
import { ensureAskMod, askModDir } from '../../../src/main/ask-conductor/ask-mod'
import { ensureHelpWorkspace, helpWorkspaceDir, prepareHelpWorkspaceAhead } from '../../../src/main/help-workspace'
import { ensureCanvasPlugin, ensureCanvasPluginOffThread, canvasPluginMaterialized, _resetCanvasPluginForTest } from '../../../src/main/canvas/canvas-plugin'
import { writeLocalSessionSettings, writeLocalSessionMcpConfig, writeLocalSessionStatusUrl, removeLocalSessionSettings, switchMcpConfigToHelper } from '../../../src/main/hooks/per-session-settings'
import { injectHooks, switchHooksToHelper } from '../../../src/main/hooks/session-hooks-writer'
import { localSessionStagingDir } from '../../../src/main/hooks/local-session-files-dir'
import {
  sessionStagingReady, prepareSessionStagingDir, _resetSessionTokenFilesForTest, _blanksForTest, RETRY_AFTER_FAILURE_MS, BLANKS_TARGET, BLANKS_LOW,
  TOKEN_FILES_RESERVED_PER_START, TOKEN_FILES_WAIT_MS, reserveSessionTokenFiles, sessionStartsWithoutTokenFiles,
  forgetSessionTokenFiles, giveBackSessionTokenFiles, markStartWithoutAppFiles, _reservedForTest,
} from '../../../src/main/hooks/session-token-files'
import {
  armSpawnFoldersAhead, spawnFoldersWantHardeningAhead, hardenSpawnFoldersAhead, SPAWN_FOLDERS_WAIT_MS, _resetSpawnFoldersAheadForTest,
  startTokenFiles, reserveStartTokenFilesNow, startWithoutTokenFiles, giveBackStartTokenFiles,
} from '../../../src/main/spawn-folders-ahead'

/** The account name the process runs as, set for the test (never this machine's). */
const USER = 'dev'
const TEN_MINUTES = 10 * 60 * 1000

let home = ''
let root = ''
let realHomedir: typeof os.homedir
h.resources = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-spawn-ahead-res-'))
const inTemp = (p: string) => !!p && path.resolve(p).startsWith(path.resolve(os.tmpdir()) + path.sep)
const claudeDir = () => path.join(home, '.claude')
/** The app's own folder in ~/.claude its token files are first written in (planning #579). */
const stagingDir = () => path.join(claudeDir(), 'ccc-session-staging')
/** What a writer logs, by the file's name, for a token it did not write
 *  for want of an owner-only file (planning #579). */
const REFUSED_LINE = 'was not written: the app\'s owner-only files for a session were not ready'
const refusedLines = (): string[] => h.warned.filter((w) => w.includes(REFUSED_LINE))
/** The blanks in the staging folder: empty files the token files are
 *  written into (hooks/session-token-files.ts). */
const blankNames = (): string[] => fs.readdirSync(stagingDir()).filter((n) => n.endsWith('.blank'))
/** The token files a spawn writes for `sid`. */
const tokenFiles = (sid: string): string[] => [`settings-${sid}.json`, `mcp-${sid}.json`, `ccc-status-${sid}.url`]
const pluginDir = () => path.join(h.resources, 'canvas-plugin')
const underPlugin = (p: string) => path.resolve(p).toLowerCase().startsWith(pluginDir().toLowerCase())

/** How many icacls runs `run` started on the main thread (each one held it). */
function mainThreadRuns(run: () => void): number {
  const seen = h.calls.length
  run()
  return h.calls.slice(seen).filter((c) => c.how === 'main thread').length
}

/**
 * Await `p` as the app would: each off-thread icacls run is answered only
 * after a whole turn of the event loop with it still running, the turn in
 * which a timer, an IPC message or PTY data would have run. Returns the value
 * and how many runs were answered that way.
 */
async function drive<T>(p: Promise<T>): Promise<{ value: T; answered: number }> {
  let settled = false
  let value: T | undefined
  void p.then((v) => { settled = true; value = v })
  let answered = 0
  for (let i = 0; i < 2000 && !settled; i++) {
    await new Promise<void>((r) => setImmediate(r))
    const next = h.pending.shift()
    if (next) { answered++; next() }
  }
  expect(settled, 'the off-thread work settled').toBe(true)
  return { value: value as T, answered }
}

/** Answer the oldest off-thread icacls run still running, after a turn of
 *  the event loop, and let what waits for it go on to its next run. */
async function answerOne(): Promise<void> {
  await new Promise<void>((r) => setImmediate(r))
  const next = h.pending.shift()
  expect(next, 'an off-thread run to answer').toBeDefined()
  next!()
  await new Promise<void>((r) => setImmediate(r))
}

/** The folder the fake icacls keeps for `dir` as it is now. */
function fakeFolder(dir: string): Folder {
  const id = `${path.win32.resolve(dir).toLowerCase()}|${fs.lstatSync(dir, { bigint: true }).ino}`
  const f = h.folders.get(id)
  if (!f) throw new Error(`icacls has not met ${dir}`)
  return f
}

/** Whether the fake holds a list of `file`'s own (set by /inheritance:d). */
function fileOwnList(file: string): boolean {
  return h.files.has(String(fs.lstatSync(file, { bigint: true }).ino))
}

/** The fake's record of `dir`, made with `entries` if icacls has not met it. */
function meetFolder(dir: string, entries: string[]): Folder {
  const id = `${path.win32.resolve(dir).toLowerCase()}|${fs.lstatSync(dir, { bigint: true }).ino}`
  if (!h.folders.has(id)) h.folders.set(id, { reads: 0, writes: 0, entries: [...entries] })
  return h.folders.get(id)!
}

/** Each run as 'read' or 'write'. */
const kinds = (calls: Array<{ argv: string[] }>): string[] => calls.map((c) => (c.argv.length === 1 ? 'read' : 'write'))

/** One path, however it is spelled, as Windows compares it. */
const samePath = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()

/** Let `n` turns of the event loop go by. */
async function turns(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r))
}

/** What the spawn does on the main thread (pty-manager.ts spawnPtyResolved):
 *  the status-URL file and the settings file, the hooks written into that
 *  settings file, the MCP config, then the canvas plugin. */
function spawnWriters(sid: string): void {
  writeLocalSessionStatusUrl(sid, 'http://127.0.0.1:1/status?token=t')
  writeLocalSessionSettings(sid, { allowCanvasTools: true })
  injectHooks({ sessionId: sid, settingsPath: path.join(claudeDir(), `settings-${sid}.json`), port: 1, secret: 'hook-secret', cwd: root, homeDir: home })
  writeLocalSessionMcpConfig(sid, true)
  expect(ensureCanvasPlugin()).toBe(pluginDir())
}

/** A folder hardened on the main thread earlier in the run, as the config
 *  folder is at start: it teaches the module this machine's pair. */
function learnPairAtStart(): void {
  const dir = path.join(root, 'config')
  fs.mkdirSync(dir)
  expect(hardenDirAclWindows(dir)).toBe(true)
}

const savedDomain = process.env.USERDOMAIN
let userInfoSpy: { mockRestore: () => void } | null = null
beforeEach(() => {
  process.env.USERDOMAIN = DOMAIN
  userInfoSpy = vi.spyOn(os, 'userInfo').mockImplementation(() => ({ username: USER, uid: -1, gid: -1, shell: null, homedir: os.tmpdir() }))
  h.folders.clear()
  h.calls.length = 0
  h.saves.length = 0
  h.whoami.length = 0
  h.pending.length = 0
  h.onStart = null
  h.failRun = null
  h.shapeFor = null
  h.conductorOn = true
  h.mcpPort = 0
  h.warned.length = 0
  h.files.clear()
  h.protectAs = null
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-spawn-ahead-'))
  home = path.join(root, 'home')
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  realHomedir = os.homedir
  ;(os as { homedir: () => string }).homedir = () => home
  fs.rmSync(pluginDir(), { recursive: true, force: true })
  vi.useFakeTimers({ toFake: ['performance'] })
  _resetAclStateForTest()
  _resetCanvasPluginForTest()
  _resetSpawnFoldersAheadForTest()
  _resetSessionTokenFilesForTest()
})
afterEach(() => {
  userInfoSpy?.mockRestore()
  userInfoSpy = null
  ;(os as { homedir: () => string }).homedir = realHomedir
  if (savedDomain === undefined) delete process.env.USERDOMAIN
  else process.env.USERDOMAIN = savedDomain
  vi.useRealTimers()
  if (inTemp(root)) fs.rmSync(root, { recursive: true, force: true })
  root = ''
})
afterAll(() => {
  if (inTemp(h.resources)) fs.rmSync(h.resources, { recursive: true, force: true })
})

describe.runIf(process.platform === 'win32')('a local Claude Code start makes its folders owner-only off the main thread', () => {
  // The fake checked against the shape measured on CI, unarmed (before main
  // has started): the plugin's rebuild, its six folders read and written, on
  // the main thread as it always was there. Until beta.34 the token writers
  // made ~/.claude owner-only first, three runs more: the fifteen measured.
  // Mutation to prove this can fail: a writer making its folder owner-only
  // again (hardenCredentialDir(dirname(file)) in writeSessionTokenFile).
  it('before (the fake checked): unarmed, the plugin\'s rebuild alone holds the main thread, for its twelve icacls runs; the token writers start none, and no run names ~/.claude (planning #579)', () => {
    expect(USER, 'this test needs the account name').not.toBe('')
    learnPairAtStart()
    const seen = h.calls.length
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(12)
    expect(h.calls.slice(seen).filter((c) => !underPlugin(c.argv[0])), 'every one of them the plugin\'s').toEqual([])
    for (const f of tokenFiles('s1')) expect(fs.existsSync(path.join(claudeDir(), f)), f).toBe(true)
  })

  it('measured: the start runs every icacls run it used to, none on the main thread, the event loop turning while each runs; the spawn\'s writers then start none', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    expect(spawnFoldersWantHardeningAhead()).toBe(true)

    const seen = h.calls.length
    const otherWork: number[] = []
    const ahead = hardenSpawnFoldersAhead()
    // Work the main thread is asked for meanwhile (an IPC message, PTY data).
    setImmediate(() => otherWork.push(h.pending.length))
    const { answered } = await drive(ahead)
    const calls = h.calls.slice(seen)

    expect(calls.filter((c) => c.how === 'main thread'), 'no icacls run on the main thread').toEqual([])
    expect(answered, 'each run answered only after the event loop turned with it running').toBe(calls.length)
    expect(otherWork, 'other work ran while the first icacls run was still running').toEqual([1])
    // The same work as before, with the staging folder where ~/.claude was
    // (planning #579): it read, written and read again (the read that proves
    // it), then the batch of blanks given their own lists and read back (one
    // run each, for all of them), then each of the plugin's six folders read
    // and written: seventeen.
    expect(calls.length, 'seventeen runs').toBe(17)
    const reads = calls.filter((c) => c.argv.length === 1).length
    const writes = calls.length - reads
    expect(writes, 'every folder written owner-only, and the blanks given their own lists').toBe(8)
    expect(reads, 'each folder read, the staging folder read again once written, and the blanks read back').toBe(9)
    expect(kinds(calls.filter((c) => samePath(c.argv[0], stagingDir())))).toEqual(['read', 'write', 'read'])
    const batch = calls.filter((c) => c.argv[0].includes('*'))
    expect(batch.map((c) => kinds([c])[0]), 'the blanks: given their own lists, then read').toEqual(['write', 'read'])
    expect(batch[0].argv.slice(1)).toEqual(['/inheritance:d', '/Q'])
    expect(samePath(path.dirname(batch[0].argv[0]), stagingDir()), 'blanks in the staging folder').toBe(true)
    expect(calls.filter((c) => samePath(c.argv[0], claudeDir())), 'no run names ~/.claude').toEqual([])
    // Every one of them bounded as the main-thread run is (the folder hardened
    // at start ran there): a run that does not answer is ended at that limit.
    const limits = new Set(h.calls.slice(0, seen).filter((c) => c.how === 'main thread').map((c) => c.opts?.timeout))
    expect([...limits], 'the main-thread runs\' time limit').toEqual([ICACLS_TIMEOUT_MS])
    for (const c of calls) expect(c.opts?.timeout, `the ${kinds([c])[0]} of ${c.argv[0]} has the same time limit`).toBe(ICACLS_TIMEOUT_MS)

    h.switchAsked = 0
    expect(spawnFoldersWantHardeningAhead(), 'nothing left to do ahead').toBe(false)
    expect(h.switchAsked, 'the settings file is not read to learn the plugin is ready').toBe(0)
    // The spawn itself: its writers write through the proven staging folder.
    const made = blankNames().length
    expect(made, 'a batch of blanks').toBe(16)
    expect(mainThreadRuns(() => spawnWriters('s1')), 'the spawn\'s writers start no icacls').toBe(0)
    for (const f of tokenFiles('s1')) expect(fs.existsSync(path.join(claudeDir(), f)), f).toBe(true)
    expect(fs.readdirSync(stagingDir()).filter((n) => !n.endsWith('.blank')), 'nothing but blanks left there').toEqual([])
    expect(blankNames().length, 'one blank for each token: the status line\'s address and the hooks (the MCP config has no server here)').toBe(made - 2)
    expect(refusedLines(), 'none refused').toEqual([])
    // And the next start waits for nothing.
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    expect(mainThreadRuns(() => spawnWriters('s2'))).toBe(0)
  })

  it('the first start of a run, before any folder taught the module its pair: still nothing on the main thread, at the start or in the spawn', async () => {
    armSpawnFoldersAhead()
    const seen = h.calls.length
    await drive(hardenSpawnFoldersAhead())
    expect(h.calls.slice(seen).filter((c) => c.how === 'main thread')).toEqual([])
    // The user's SID too (aicc_planning#474): asked once, off the thread.
    expect(h.whoami).toEqual(['off thread'])
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
    expect(h.whoami, 'the spawn asks for it no more').toEqual(['off thread'])
  })

  it('every read, on either thread, saves to a file of its own in the temp folder, and the file is gone once it has answered (aicc_planning#474)', async () => {
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(h.saves.length, 'reads were made').toBeGreaterThan(0)
    expect(new Set(h.saves).size, 'a file of its own for each').toBe(h.saves.length)
    for (const s of h.saves) {
      expect(path.dirname(s)).toBe(os.tmpdir())
      expect(fs.existsSync(s), 'gone').toBe(false)
    }
    const offThread = h.saves.length
    const dir = path.join(root, 'main-thread-read')
    fs.mkdirSync(dir)
    expect(hardenDirAclWindows(dir)).toBe(true)
    expect(h.saves.length).toBeGreaterThan(offThread)
    for (const s of h.saves.slice(offThread)) expect(fs.existsSync(s), 'gone').toBe(false)
  })

  it('the order: nothing is made inside a plugin folder until its hardening has answered, and nothing but the staging folder is made ahead in ~/.claude, with nothing written in it', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    const madeTooSoon: string[] = []
    h.onStart = (argv) => {
      if (underPlugin(argv[0]) && fs.readdirSync(argv[0]).length > 0) madeTooSoon.push(`${path.relative(pluginDir(), argv[0]) || '<root>'} held ${fs.readdirSync(argv[0]).join(', ')}`)
    }
    await drive(hardenSpawnFoldersAhead())
    expect(madeTooSoon).toEqual([])
    expect(fs.readdirSync(claudeDir()), 'no token file is written ahead of the spawn').toEqual(['ccc-session-staging'])
    expect(fs.readdirSync(stagingDir()).filter((n) => !n.endsWith('.blank')), 'blanks alone').toEqual([])
    for (const n of blankNames()) expect(fs.statSync(path.join(stagingDir(), n)).size, `${n} is empty`).toBe(0)
    // The plugin's files are there, and its tree is what the spawn checks.
    expect(canvasPluginMaterialized()).toBe(true)
  })

  it('with the built-in tools off, only the staging folder is done ahead and the plugin is left alone', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(fs.existsSync(pluginDir())).toBe(false)
    expect(localSessionStagingDir()).toBe(stagingDir())
    expect(credentialDirHardeningStartsIcacls(stagingDir())).toBe(false)
    expect(sessionStagingReady()).toBe(true)
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
  })

  it('before main has started nothing is wanted and nothing runs', async () => {
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    const seen = h.calls.length
    await hardenSpawnFoldersAhead()
    expect(h.calls.length).toBe(seen)
  })

  // planning #579 review: a blank's proof lasts ten minutes, as a folder's.
  it('ten minutes on, the start reads the staging folder again off the main thread, writes nothing into a folder still owner-only, and makes a new batch of blanks in place of the old', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    const old = blankNames()
    vi.advanceTimersByTime(TEN_MINUTES)
    expect(spawnFoldersWantHardeningAhead()).toBe(true)
    const seen = h.calls.length
    await drive(hardenSpawnFoldersAhead())
    const calls = h.calls.slice(seen)
    expect(calls.every((c) => c.how === 'off thread'), 'off the thread').toBe(true)
    expect(calls.filter((c) => !c.argv[0].includes('*')).map((c) => `${kinds([c])[0]} ${c.argv[0]}`), 'the folder only read').toEqual([`read ${stagingDir()}`])
    expect(calls.filter((c) => c.argv[0].includes('*')).map((c) => kinds([c])[0]), 'a new batch').toEqual(['write', 'read'])
    expect(blankNames().filter((n) => old.includes(n)), 'the old blanks are gone').toEqual([])
    expect(mainThreadRuns(() => spawnWriters('s3'))).toBe(0)
    expect(refusedLines()).toEqual([])
  })

  // Mutations to prove this can fail (with the cases' own): a batch that
  // proved no blank not keeping off further batches for two minutes
  // (sessionStagingWanted ignoring RETRY_AFTER_FAILURE_MS); a token written
  // straight into ~/.claude when no blank is to hand, as the first build of
  // this lane did (planning #579 review: fail closed).
  it('a staging folder the start could not make owner-only: no blank is made, a token is not written (each writer says so, by file), a write with no secret still is, no icacls is started on the main thread; the start does not wait for it again for two minutes, nor try it meanwhile for a start held for the plugin', async () => {
    learnPairAtStart()
    h.shapeFor = (t) => (samePath(t, stagingDir()) ? { entries: [EVERYONE_FULL], refuseWrites: true } : { entries: [USERS_READ_INHERITED] })
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(credentialDirHardeningStartsIcacls(stagingDir())).toBe(true)
    expect(sessionStagingReady(), 'no blank').toBe(false)
    expect(blankNames(), 'none made in a folder not proven').toEqual([])
    // The plugin was done; the staging folder was tried and is not waited for again.
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    const resources = h.resources
    try {
      // A later start held for the plugin (the resources folder moved, so its
      // tree is made again there) does that, and leaves the staging folder alone.
      h.resources = fs.mkdtempSync(path.join(root, 'moved-res-'))
      expect(spawnFoldersWantHardeningAhead(), 'held, for the plugin').toBe(true)
      const seen = h.calls.length
      await drive(hardenSpawnFoldersAhead())
      expect(canvasPluginMaterialized()).toBe(true)
      expect(h.calls.slice(seen).filter((c) => samePath(c.argv[0], stagingDir()) || c.argv[0].includes('*')).map((c) => c.argv), 'the staging folder is not tried again').toEqual([])
      expect(mainThreadRuns(() => spawnWriters('s1')), 'the spawn\'s writers start none').toBe(0)
      expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-s1.url')), 'the status line\'s address (a token) is not written').toBe(false)
      const settings = JSON.parse(fs.readFileSync(path.join(claudeDir(), 'settings-s1.json'), 'utf8')) as { hooks?: unknown }
      expect(settings.hooks, 'the settings file, with no secret in it, is written; the hooks (a token) are not').toBeUndefined()
      expect(fs.existsSync(path.join(claudeDir(), 'mcp-s1.json')), 'an MCP config with no server in it carries no token, and is written').toBe(true)
      expect(fs.readdirSync(stagingDir()), 'nothing went through it').toEqual([])
      expect(refusedLines().filter((w) => w.includes('settings-s1.json')), 'the hooks writer says so').toHaveLength(1)
      expect(h.warned.filter((w) => w.includes('ccc-status-s1.url') && w.includes('owner-only files for a session were not ready')), 'the status line writer says so').toHaveLength(1)
      expect(mainThreadRuns(() => spawnWriters('s2'))).toBe(0)
      expect(refusedLines().filter((w) => w.includes('settings-s2.json')), 'said for each session, by its file').toHaveLength(1)
      expect(h.calls.filter((c) => samePath(c.argv[0], claudeDir())), 'no run names ~/.claude').toEqual([])
      vi.advanceTimersByTime(RETRY_AFTER_FAILURE_MS)
      expect(spawnFoldersWantHardeningAhead(), 'tried again two minutes on').toBe(true)
    } finally {
      h.resources = resources
    }
  })

  it('a first start with no ~/.claude yet: the start makes it as its writers do, makes the staging folder in it and hardens that, and still writes nothing into either', async () => {
    fs.rmSync(claudeDir(), { recursive: true, force: true })
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(fs.readdirSync(claudeDir())).toEqual(['ccc-session-staging'])
    expect(fs.readdirSync(stagingDir()).filter((n) => !n.endsWith('.blank')), 'blanks alone').toEqual([])
    expect(credentialDirHardeningStartsIcacls(stagingDir())).toBe(false)
    expect(h.calls.filter((c) => samePath(c.argv[0], claudeDir())), 'no run names ~/.claude').toEqual([])
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
    for (const f of tokenFiles('s1')) expect(fs.existsSync(path.join(claudeDir(), f)), f).toBe(true)
  })

  it('two starts at once (tabs restored together) share the work: the fifteen runs of one start, and the plugin\'s tree is not wiped under the first one\'s rebuild', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    let firstTree: bigint | null = null
    h.onStart = (argv) => {
      if (firstTree === null && path.resolve(argv[0]) === path.resolve(pluginDir())) firstTree = fs.lstatSync(pluginDir(), { bigint: true }).ino
    }
    const seen = h.calls.length
    await drive(Promise.all([hardenSpawnFoldersAhead(), hardenSpawnFoldersAhead()]))
    expect(h.calls.length - seen, 'the runs of one start').toBe(17)
    expect(blankNames().length, 'one batch').toBe(16)
    expect(firstTree).not.toBeNull()
    expect(fs.lstatSync(pluginDir(), { bigint: true }).ino, 'the tree the first rebuild made').toBe(firstTree)
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
  })

  // Mutation to prove this can fail: ensureCanvasPlugin rebuilding the tree on
  // the main thread once armed, as it did until beta.34 (no
  // rebuildOffThreadOnly branch).
  it('a canvas plugin the start could not make ready: the armed spawn launches without it and starts no icacls, the plugin is rebuilt off the thread for the next one (one rebuild, joined), and the start does not wait for it again for ten minutes (planning #579)', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    const resources = h.resources
    // A resources folder the plugin cannot be made in: a file where it would be.
    h.resources = path.join(root, 'not-a-folder')
    fs.writeFileSync(h.resources, '')
    try {
      await drive(hardenSpawnFoldersAhead())
      expect(canvasPluginMaterialized()).toBe(false)
    } finally {
      h.resources = resources
    }
    expect(credentialDirHardeningStartsIcacls(stagingDir()), 'the staging folder was done').toBe(false)
    expect(spawnFoldersWantHardeningAhead(), 'the plugin is not waited for again').toBe(false)
    const seen = h.calls.length
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin(), 'this session launches without it').toBeNull()), 'the spawn\'s own step starts none').toBe(0)
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBeNull()), 'nor a second spawn meanwhile').toBe(0)
    expect(h.warned.filter((w) => w.includes('launches without it; it is made ready off the main thread')), 'said once').toHaveLength(1)
    await drive(ensureCanvasPluginOffThread())
    const calls = h.calls.slice(seen)
    expect(calls.filter((c) => c.how === 'main thread')).toEqual([])
    expect(calls.length, 'one rebuild\'s runs: the spawns\' and this call joined it').toBe(12)
    expect(canvasPluginMaterialized()).toBe(true)
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBe(pluginDir())), 'the next spawn has it, and starts none').toBe(0)
  })

  // Mutation to prove this can fail: never release the plugin's join once a
  // rebuild has ended (rebuildingOffThread left set), so every later call is
  // handed the first rebuild's answer.
  it('ten minutes after a plugin rebuild that failed, with the resources folder put right, the start rebuilds it again off the thread, and the spawn\'s own step then starts no icacls', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    const resources = h.resources
    h.resources = path.join(root, 'not-a-folder')
    fs.writeFileSync(h.resources, '')
    try {
      await drive(hardenSpawnFoldersAhead())
      expect(canvasPluginMaterialized()).toBe(false)
    } finally {
      h.resources = resources
    }
    vi.advanceTimersByTime(TEN_MINUTES)
    // The staging folder read again (here, by the test).
    expect(hardenDirAclWindows(stagingDir())).toBe(true)
    expect(spawnFoldersWantHardeningAhead()).toBe(true)
    const seen = h.calls.length
    await drive(hardenSpawnFoldersAhead())
    const calls = h.calls.slice(seen)
    expect(calls.filter((c) => c.how === 'main thread'), 'no icacls run on the main thread').toEqual([])
    expect(calls.filter((c) => underPlugin(c.argv[0])).length, 'a rebuild\'s runs, not the first try\'s answer handed back').toBe(12)
    expect(calls.filter((c) => !underPlugin(c.argv[0])).map((c) => c.argv[0].includes('*')), 'and a new batch of blanks, the old ones past their ten minutes').toEqual([true, true])
    expect(canvasPluginMaterialized()).toBe(true)
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBe(pluginDir())), 'the spawn\'s own step starts none').toBe(0)
  })
})

describe.runIf(process.platform === 'win32')('the off-thread hardening runs the main-thread sequence, not another one', () => {
  /** What one way of hardening asks icacls, with the folder named <dir>, and
   *  whether the folder is remembered as owner-only after it. */
  async function sequenceOf(how: 'main thread' | 'off thread', shape: Partial<Folder> & { entries: string[] }, learnFirst: boolean, readBackAfterWrite = false): Promise<{ answer: boolean; argv: string[][]; remembered: boolean }> {
    _resetAclStateForTest()
    h.shapeFor = null
    if (learnFirst) learnPairAtStart()
    const dir = fs.mkdtempSync(path.join(root, 'shape-'))
    h.shapeFor = () => ({ ...shape, entries: [...shape.entries] })
    const seen = h.calls.length
    const answer = how === 'main thread' ? hardenDirAclWindows(dir) : (await drive(hardenCredentialDirOffThread(dir, { readBackAfterWrite }))).value
    const remembered = !credentialDirHardeningStartsIcacls(dir)
    h.shapeFor = null
    if (learnFirst) fs.rmSync(path.join(root, 'config'), { recursive: true, force: true })
    const argv = h.calls.slice(seen).map((c) => {
      expect(c.how).toBe(how)
      return c.argv.map((a) => (a === dir ? '<dir>' : a))
    })
    return { answer, argv, remembered }
  }

  const shapes: Array<{ name: string; shape: Partial<Folder> & { entries: string[] }; proves: boolean }> = [
    { name: 'a folder on its parent\'s list', shape: { entries: [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED] }, proves: true },
    { name: 'an explicit broad grant', shape: { entries: [EVERYONE_FULL, USERS_READ_INHERITED] }, proves: true },
    { name: 'a deny entry of another', shape: { entries: [AUTH_DENY_WRITE, USERS_READ_INHERITED] }, proves: true },
    { name: 'a name that does not resolve back (the fallback\'s "not proven")', shape: { entries: [AUTH_MODIFY], unprovable: true }, proves: false },
    { name: 'writes refused', shape: { entries: [USERS_READ_INHERITED], refuseWrites: true }, proves: false },
    { name: 'an unreadable list', shape: { entries: [USERS_READ_INHERITED], unreadable: true }, proves: false },
  ]

  for (const learnFirst of [false, true]) {
    for (const { name, shape, proves } of shapes) {
      it(`${name}, ${learnFirst ? 'the pair already learned' : 'the first folder of a run'}: the same runs in the same order and the same answer, plus one proving read where the answer was a write and the caller asked for it`, async () => {
        const here = await sequenceOf('main thread', shape, learnFirst)
        expect(here.remembered, 'a write is never remembered').toBe(false)
        // Without the proving read: exactly what the main thread asks.
        const bare = await sequenceOf('off thread', shape, learnFirst, false)
        expect(bare.answer).toBe(here.answer)
        expect(bare.argv).toEqual(here.argv)
        expect(bare.remembered, 'not remembered by a write').toBe(false)
        // With it: the read the main thread's next call would have made.
        const there = await sequenceOf('off thread', shape, learnFirst, true)
        expect(there.answer).toBe(here.answer)
        const writeAnswered = here.answer && here.argv.some((a) => a.length > 1)
        expect(there.argv).toEqual(writeAnswered ? [...here.argv, ['<dir>']] : here.argv)
        // Remembered only where a read showed the owner-only list.
        expect(there.remembered, 'remembered').toBe(proves)
      })
    }
  }

  it('a folder already owner-only, the pair learned: one read, off the thread, and it is remembered', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'already')
    fs.mkdirSync(dir)
    h.shapeFor = () => ({ entries: ownerOnly() })
    const seen = h.calls.length
    expect((await drive(hardenCredentialDirOffThread(dir, { readBackAfterWrite: true }))).value).toBe(true)
    expect(h.calls.slice(seen).map((c) => [c.how, c.argv.length])).toEqual([['off thread', 1]])
    expect(mainThreadRuns(() => expect(hardenDirAclWindows(dir)).toBe(true))).toBe(0)
  })

  it('a second call for a folder being hardened joins the first: one sequence', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'twice')
    fs.mkdirSync(dir)
    const seen = h.calls.length
    const a = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    const b = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    const c = hardenCredentialDirOffThread(dir, { readBackAfterWrite: false })
    expect(b).toBe(a)
    expect(c, 'a call that does not want the proving read joins one that makes it').toBe(a)
    expect((await drive(Promise.all([a, b, c]))).value).toEqual([true, true, true])
    // Read, write, proving read: once.
    expect(kinds(h.calls.slice(seen))).toEqual(['read', 'write', 'read'])
  })

  it('a call that wants the proving read, joining one that does not, waits for that one and then makes the read; a third call joins the read', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'join-read')
    fs.mkdirSync(dir)
    const seen = h.calls.length
    const bare = hardenCredentialDirOffThread(dir, { readBackAfterWrite: false })
    const proving = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    const again = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    expect(proving, 'not the bare run: it adds the read').not.toBe(bare)
    expect(again, 'a third call joins the second').toBe(proving)
    expect((await drive(Promise.all([bare, proving, again]))).value).toEqual([true, true, true])
    expect(kinds(h.calls.slice(seen)), 'one sequence, then one read').toEqual(['read', 'write', 'read'])
    expect(credentialDirHardeningStartsIcacls(dir), 'proven by that read').toBe(false)
  })

  // Mutation to prove this can fail: when a run ends, drop the folder's entry
  // whatever it is now (not only its own), so the run that joined it and
  // added the read is forgotten while its read still runs.
  it('a call made once the run it would join has ended, while the read a later call added still runs, joins that read', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'join-late')
    fs.mkdirSync(dir)
    const seen = h.calls.length
    const bare = hardenCredentialDirOffThread(dir, { readBackAfterWrite: false })
    const proving = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    let bareEnded = false
    void bare.then(() => { bareEnded = true })
    await answerOne()
    await answerOne()
    expect(bareEnded, 'the bare run has ended').toBe(true)
    expect(kinds(h.calls.slice(seen)), 'its read and write answered, the proving read running').toEqual(['read', 'write', 'read'])
    expect(h.pending.length).toBe(1)
    const late = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    expect(late, 'joins the proving read').toBe(proving)
    expect((await drive(Promise.all([bare, proving, late]))).value).toEqual([true, true, true])
    expect(kinds(h.calls.slice(seen)), 'nothing run again').toEqual(['read', 'write', 'read'])
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
  })

  it('a read during which a folder was forgotten (a write into it failed meanwhile) proves nothing: the folder is read again, and only that later read is remembered', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'forgotten')
    fs.mkdirSync(dir)
    h.shapeFor = () => ({ entries: ownerOnly() })
    const seen = h.calls.length
    const p = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    forgetHardenedDir(dir)
    expect((await drive(p)).value).toBe(true)
    expect(h.calls.slice(seen).map((c) => c.argv), 'read twice, written never').toEqual([[dir], [dir]])
    expect(credentialDirHardeningStartsIcacls(dir)).toBe(false)
  })

  it('a folder swapped for another while its read ran is not remembered by that read: the new folder is read again', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'swapped')
    fs.mkdirSync(dir)
    h.shapeFor = () => ({ entries: ownerOnly() })
    const seen = h.calls.length
    const p = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir)
    await drive(p)
    expect(h.calls.slice(seen).map((c) => c.argv), 'read twice, written never').toEqual([[dir], [dir]])
  })

  it('never rejects: icacls that cannot be started answers as the main-thread step does', async () => {
    const cp = await import('node:child_process')
    const execFile = vi.mocked(cp.execFile)
    execFile.mockImplementationOnce((() => { throw new Error('cannot start') }) as never)
    const dir = path.join(root, 'nostart')
    fs.mkdirSync(dir)
    await expect(drive(hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })).then((r) => typeof r.value)).resolves.toBe('boolean')
  })

  it('the plugin\'s off-thread rebuild leaves the tree the synchronous one checks: the spawn rebuilds nothing', async () => {
    learnPairAtStart()
    expect((await drive(ensureCanvasPluginOffThread())).value).toBe(pluginDir())
    const before = fs.lstatSync(pluginDir(), { bigint: true }).ino
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBe(pluginDir()))).toBe(0)
    expect(fs.lstatSync(pluginDir(), { bigint: true }).ino, 'not wiped and made again').toBe(before)
  })

  it('two plugin rebuilds asked for at once are one: the same answer, the runs of one rebuild, and the tree the first one made', async () => {
    learnPairAtStart()
    let firstTree: bigint | null = null
    h.onStart = (argv) => {
      if (firstTree === null && path.resolve(argv[0]) === path.resolve(pluginDir())) firstTree = fs.lstatSync(pluginDir(), { bigint: true }).ino
    }
    const seen = h.calls.length
    const a = ensureCanvasPluginOffThread()
    const b = ensureCanvasPluginOffThread()
    expect(b).toBe(a)
    expect((await drive(Promise.all([a, b]))).value).toEqual([pluginDir(), pluginDir()])
    expect(h.calls.length - seen).toBe(12)
    expect(fs.lstatSync(pluginDir(), { bigint: true }).ino).toBe(firstTree)
  })

  it('the plugin\'s off-thread rebuild asks icacls exactly what the synchronous rebuild asks, in the same order', async () => {
    learnPairAtStart()
    const named = (argv: string[]): string[] => argv.map((a) => (path.resolve(a).toLowerCase().startsWith(pluginDir().toLowerCase()) ? `<plugin>/${path.relative(pluginDir(), a).split(path.sep).join('/')}` : a))
    let seen = h.calls.length
    expect(ensureCanvasPlugin()).toBe(pluginDir())
    const here = h.calls.slice(seen)
    expect(here.every((c) => c.how === 'main thread')).toBe(true)
    // The same rebuild again, from nothing, off the thread.
    _resetCanvasPluginForTest()
    fs.rmSync(pluginDir(), { recursive: true, force: true })
    seen = h.calls.length
    expect((await drive(ensureCanvasPluginOffThread())).value).toBe(pluginDir())
    const there = h.calls.slice(seen)
    expect(there.every((c) => c.how === 'off thread')).toBe(true)
    expect(there.map((c) => named(c.argv))).toEqual(here.map((c) => named(c.argv)))
    expect(kinds(there), 'each of the six folders read and written').toEqual(Array.from({ length: 6 }, () => ['read', 'write']).flat())
  })

  it('a pair learned on the main thread while an off-thread learning read runs stays the pair: that read, whatever it answers, learns nothing', async () => {
    // No pair learned yet: the off-thread sequence for `first` writes, then reads to learn.
    const first = path.join(root, 'learn-first')
    fs.mkdirSync(first)
    const p = hardenCredentialDirOffThread(first, { readBackAfterWrite: true })
    await answerOne()
    await answerOne()
    expect(kinds(h.calls), 'its read and write answered, its learning read running').toEqual(['read', 'write', 'read'])
    expect(h.pending.length).toBe(1)
    // Meanwhile a folder hardened on the main thread teaches the module this machine's pair.
    learnPairAtStart()
    // The read still running then answers another list, one that could be learned.
    fakeFolder(first).entries = ['OTHERDOM\\someone:(OI)(CI)(F)']
    expect((await drive(p)).value).toBe(true)
    expect(credentialDirHardeningStartsIcacls(first), 'a list that is not the pair is not owner-only').toBe(true)
    // The first pair is still the pair: a folder showing it is read once and written never.
    const second = path.join(root, 'learn-second')
    fs.mkdirSync(second)
    h.shapeFor = () => ({ entries: ownerOnly() })
    expect(mainThreadRuns(() => expect(hardenDirAclWindows(second)).toBe(true))).toBe(1)
  })

  for (const between of ['its first read', 'its write'] as const) {
    it(`a main-thread hardening of the folder while the off-thread one waits on ${between}: both answer true, and the folder ends owner-only and proven`, async () => {
      learnPairAtStart()
      const dir = path.join(root, 'both')
      fs.mkdirSync(dir)
      h.shapeFor = () => ({ entries: [EVERYONE_FULL, USERS_READ_INHERITED] })
      const seen = h.calls.length
      const p = hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      if (between === 'its write') await answerOne()
      expect(kinds(h.calls.slice(seen)), 'the off-thread run now running').toEqual(between === 'its write' ? ['read', 'write'] : ['read'])
      expect(h.pending.length).toBe(1)
      // The main thread reads the list as it is (not yet written) and writes it.
      expect(mainThreadRuns(() => expect(hardenDirAclWindows(dir)).toBe(true))).toBe(2)
      expect((await drive(p)).value).toBe(true)
      expect(fakeFolder(dir).entries).toEqual(ownerOnly())
      expect(credentialDirHardeningStartsIcacls(dir), 'proven').toBe(false)
      const offThread = h.calls.slice(seen).filter((c) => c.how === 'off thread')
      // Its read answered after the main thread's write proves the folder at
      // once; its write answered after it is read back and proves it then.
      expect(kinds(offThread)).toEqual(between === 'its write' ? ['read', 'write', 'read'] : ['read'])
    })
  }

  it('a write run off the thread is never killed for what icacls prints, so it is never stopped part-way for that; a read keeps the default limit, as the synchronous read does', async () => {
    learnPairAtStart()
    const dir = path.join(root, 'output')
    fs.mkdirSync(dir)
    const seen = h.calls.length
    await drive(hardenCredentialDirOffThread(dir, { readBackAfterWrite: true }))
    const calls = h.calls.slice(seen)
    expect(kinds(calls)).toEqual(['read', 'write', 'read'])
    for (const c of calls) {
      if (c.argv.length > 1) expect(c.opts?.maxBuffer, 'a write').toBe(Infinity)
      else expect(c.opts?.maxBuffer, 'a read').toBeUndefined()
    }
  })
})

describe.runIf(process.platform === 'win32')('an off-thread icacls run that does not end on its own with an answer', () => {
  // Each failing read below has saved the owner-only list to its file before
  // it ended, so only the run's own answer can keep that list from proving
  // the folder.
  // As execFile reports each one: an error with what was printed so far; a
  // run ended on its time limit (on Windows it is ended with exit code 1 and
  // reported as killed by SIGTERM); a run killed by a signal, with no exit
  // code; and a run that exited with a code of its own.
  const readFailures: Array<[string, Record<string, unknown>]> = [
    ['ends in an error', { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }],
    ['times out', { killed: true, signal: 'SIGTERM', code: 1 }],
    ['is killed by a signal', { killed: false, signal: 'SIGKILL', code: null }],
    ['exits non-zero', { killed: false, signal: null, code: 5 }],
  ]
  // Mutation to prove these can fail: read what a failed read saved
  // (`resolve(takeAclSaveFile(saveFile, true))`, whatever `err` is).
  for (const which of ['its first read', 'the read that proves it once written'] as const) {
    for (const [how, offThread] of readFailures) {
      it(`the staging folder, ${which} ${how} having saved the owner-only list: nothing is remembered, no blank is made, and a token is not written, the writer starting no icacls`, async () => {
        learnPairAtStart()
        h.conductorOn = false
        // For its first read, a list that is not owner-only and writes refused,
        // so that read alone could prove it; for the proving read, a list the
        // write makes owner-only.
        h.shapeFor = (t) => (samePath(t, stagingDir()) && which === 'its first read'
          ? { entries: [EVERYONE_FULL], refuseWrites: true }
          : { entries: [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED] })
        const failing = which === 'its first read' ? 1 : 2
        let reads = 0
        h.failRun = (argv) => (argv.length === 1 && samePath(argv[0], stagingDir()) && ++reads === failing
          ? { offThread, mainThread: { status: null }, saved: ownerOnly() }
          : null)
        armSpawnFoldersAhead()
        await drive(hardenSpawnFoldersAhead())
        h.failRun = null
        expect(reads, 'the read that fails was made').toBeGreaterThanOrEqual(failing)
        expect(credentialDirHardeningStartsIcacls(stagingDir()), 'not remembered as owner-only').toBe(true)
        expect(sessionStagingReady(), 'not proven').toBe(false)
        expect(mainThreadRuns(() => expect(writeLocalSessionStatusUrl('s1', 'http://127.0.0.1:1/status?token=t'), 'refused').toBe('')), 'the writer starts none').toBe(0)
        expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-s1.url'))).toBe(false)
        expect(fs.readdirSync(stagingDir()), 'no blank, nothing written there').toEqual([])
      })
    }
  }

  // The same ways for a write, each beside what the main-thread run reports
  // for it (execFileSync: no exit status).
  const writeFailures: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    ['times out', { killed: true, signal: 'SIGTERM', code: 1 }, { status: null, signal: 'SIGTERM' }],
    ['is killed by a signal, with no exit code', { killed: false, signal: 'SIGTERM', code: null }, { status: null, signal: 'SIGTERM' }],
    ['cannot be started', { code: 'ENOENT', errno: -4058, syscall: 'spawn' }, { status: null, code: 'ENOENT' }],
  ]
  // Mutation to prove these can fail: read a run that did not end on its own
  // as a success (`... ? 0 : e.code`).
  for (const learnFirst of [false, true]) {
    for (const [how, offThread, mainThread] of writeFailures) {
      it(`a write that ${how}, ${learnFirst ? 'the pair already learned' : 'the first folder of a run'}: not a success, so the same runs follow as on the main thread, with the same answer, and true only for a folder now owner-only`, async () => {
        const harden = async (on: 'main thread' | 'off thread'): Promise<{ answer: boolean; ownerOnlyNow: boolean; argv: string[][] }> => {
          _resetAclStateForTest()
          if (learnFirst) learnPairAtStart()
          const dir = fs.mkdtempSync(path.join(root, 'write-fails-'))
          h.shapeFor = () => ({ entries: [EVERYONE_FULL, USERS_READ_INHERITED] })
          let writes = 0
          h.failRun = (argv) => (argv.length > 1 && samePath(argv[0], dir) && ++writes === 1 ? { offThread, mainThread } : null)
          const seen = h.calls.length
          const answer = on === 'main thread' ? hardenDirAclWindows(dir) : (await drive(hardenCredentialDirOffThread(dir, { readBackAfterWrite: false }))).value
          h.failRun = null
          h.shapeFor = null
          expect(writes, 'the write that fails was made').toBeGreaterThanOrEqual(1)
          const ownerOnlyNow = JSON.stringify(fakeFolder(dir).entries) === JSON.stringify(ownerOnly())
          if (learnFirst) fs.rmSync(path.join(root, 'config'), { recursive: true, force: true })
          return { answer, ownerOnlyNow, argv: h.calls.slice(seen).map((c) => c.argv.map((a) => (a === dir ? '<dir>' : a))) }
        }
        const here = await harden('main thread')
        const there = await harden('off thread')
        expect(there.argv).toEqual(here.argv)
        expect(there.answer).toBe(here.answer)
        if (there.answer) expect(there.ownerOnlyNow, 'true only for an owner-only folder').toBe(true)
        expect(there.argv.filter((a) => a.length > 1).length, 'a write after the one that failed was tried').toBeGreaterThan(1)
      })
    }
  }

  // A write icacls cannot even be started for, where execFile throws at once
  // rather than handing the failure to its callback: Node does that for most
  // ways a program can fail to start (one blocked by policy, for one). The
  // main thread's execFileSync throws with no exit status. Every write fails
  // so, so neither thread can make the folder owner-only.
  // Mutation to prove this can fail: read a write that throws at once as a
  // success (`} catch { resolve(0) }` in icaclsStatusOffThread).
  for (const learnFirst of [false, true]) {
    it(`a write that cannot be started at all, ${learnFirst ? 'the pair already learned' : 'the first folder of a run'}: not a success, so the same runs follow as on the main thread, with the same answer, and the folder is not owner-only`, async () => {
      const harden = async (on: 'main thread' | 'off thread'): Promise<{ answer: boolean; ownerOnlyNow: boolean; argv: string[][] }> => {
        _resetAclStateForTest()
        if (learnFirst) learnPairAtStart()
        const dir = fs.mkdtempSync(path.join(root, 'write-not-started-'))
        h.shapeFor = () => ({ entries: [EVERYONE_FULL, USERS_READ_INHERITED] })
        h.failRun = (argv) => (argv.length > 1 && samePath(argv[0], dir)
          ? { offThread: { code: 'EPERM', errno: -4048, syscall: 'spawn' }, mainThread: { status: null, code: 'EPERM' }, atStart: true }
          : null)
        const seen = h.calls.length
        const answer = on === 'main thread' ? hardenDirAclWindows(dir) : (await drive(hardenCredentialDirOffThread(dir, { readBackAfterWrite: false }))).value
        h.failRun = null
        h.shapeFor = null
        const ownerOnlyNow = JSON.stringify(fakeFolder(dir).entries) === JSON.stringify(ownerOnly())
        if (learnFirst) fs.rmSync(path.join(root, 'config'), { recursive: true, force: true })
        return { answer, ownerOnlyNow, argv: h.calls.slice(seen).map((c) => c.argv.map((a) => (a === dir ? '<dir>' : a))) }
      }
      const here = await harden('main thread')
      const there = await harden('off thread')
      expect(here.answer, 'refused on the main thread').toBe(false)
      expect(there.argv.filter((a) => a.length > 1).length, 'a write was tried').toBeGreaterThan(0)
      expect(there.answer, 'the same answer as the main thread').toBe(here.answer)
      expect(there.argv).toEqual(here.argv)
      expect(there.ownerOnlyNow, 'the folder keeps its list').toBe(false)
    })
  }
})

describe.runIf(process.platform === 'win32')('a start waits a bounded time for its folders', () => {
  // Mutation to prove this can fail: hardenSpawnFoldersAhead hands back the
  // work itself, with no bound.
  it('a start whose icacls run does not answer waits no longer than one run\'s time limit and as long again, then goes on; its token is not written, the writer starting no icacls, and the work runs on to its end, after which the writers write into its blanks', async () => {
    expect(SPAWN_FOLDERS_WAIT_MS, 'longer than one run may take').toBeGreaterThan(ICACLS_TIMEOUT_MS)
    expect(SPAWN_FOLDERS_WAIT_MS, 'one run\'s limit and a margin, no more').toBeLessThanOrEqual(2 * ICACLS_TIMEOUT_MS)
    learnPairAtStart()
    h.conductorOn = false
    armSpawnFoldersAhead()
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
    let goneOn = false
    void hardenSpawnFoldersAhead().then(() => { goneOn = true })
    await turns(5)
    expect(h.pending.length, 'its first run started, and not answered').toBe(1)
    vi.advanceTimersByTime(SPAWN_FOLDERS_WAIT_MS - 1)
    await turns(5)
    expect(goneOn, 'still waiting, just short of the bound').toBe(false)
    vi.advanceTimersByTime(1)
    await turns(5)
    expect(goneOn, 'gone on at the bound').toBe(true)
    expect(h.warned.filter((w) => w.includes('ahead of the start within')), 'it logs that it waited out the bound').toHaveLength(1)
    expect(mainThreadRuns(() => expect(writeLocalSessionStatusUrl('s1', 'http://127.0.0.1:1/status?token=t')).toBe('')), 'the writer starts none').toBe(0)
    expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-s1.url')), 'not written').toBe(false)
    expect(h.warned.filter((w) => w.includes('ccc-status-s1.url') && w.includes('owner-only files for a session were not ready')), 'it says so').toHaveLength(1)
    // The run answers at last, and the work goes on to its end off the thread,
    // proving the staging folder and its blanks: the next write goes into one.
    for (let i = 0; i < 50 && h.pending.length > 0; i++) await answerOne()
    expect(h.pending.length).toBe(0)
    expect(credentialDirHardeningStartsIcacls(stagingDir()), 'proven once its runs answered').toBe(false)
    expect(sessionStagingReady()).toBe(true)
    expect(mainThreadRuns(() => expect(writeLocalSessionStatusUrl('s2', 'http://127.0.0.1:1/status?token=t')).not.toBe('')), 'none').toBe(0)
    expect(fs.readFileSync(path.join(claudeDir(), 'ccc-status-s2.url'), 'utf8')).toBe('http://127.0.0.1:1/status?token=t')
    expect(h.calls.filter((c) => samePath(c.argv[0], claudeDir())), 'no run names ~/.claude').toEqual([])
  })

  // Mutation to prove this can fail: leave the bound's timer running once the
  // work is done (no clearTimeout), so a start done in time still logs, at
  // the bound, that it was not.
  it('a start whose folders are done in time leaves no timer behind, and never logs that it waited out the bound', async () => {
    learnPairAtStart()
    h.conductorOn = false
    armSpawnFoldersAhead()
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
    const before = vi.getTimerCount()
    const { value, answered } = await drive(hardenSpawnFoldersAhead())
    expect(answered, 'its runs were made, and answered').toBeGreaterThan(0)
    expect(value, 'it answers that the work ended in time').toBe(true)
    expect(credentialDirHardeningStartsIcacls(stagingDir()), 'done in time').toBe(false)
    expect(vi.getTimerCount() - before, 'the bound\'s timer is cleared once the work is done').toBe(0)
    vi.advanceTimersByTime(SPAWN_FOLDERS_WAIT_MS)
    await turns(3)
    expect(h.warned.filter((w) => w.includes('ahead of the start within')), 'no word of a bound it did not reach').toEqual([])
  })

  // aicc_planning#513 review: a start that asks again (pty-handlers.ts) waits
  // only what its earlier wait left of the bound, and it reads whether the
  // work ended in time, so a start whose wait ran out its bound is not held
  // for the same work again. Mutations to prove this can fail: wait
  // SPAWN_FOLDERS_WAIT_MS whatever is given (setTimeout(..., SPAWN_FOLDERS_WAIT_MS));
  // answer nothing (resolve() at the bound, or once the work is done).
  it('a wait given less of the bound waits only that and answers that the work did not end in time; a wait whose work ends in time answers so', async () => {
    learnPairAtStart()
    h.conductorOn = false
    armSpawnFoldersAhead()
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
    let answer: boolean | undefined
    void hardenSpawnFoldersAhead(3000).then((v) => { answer = v })
    await turns(5)
    expect(h.pending.length, 'its first run started, and not answered').toBe(1)
    vi.advanceTimersByTime(2999)
    await turns(5)
    expect(answer, 'still waiting, just short of what it was given').toBeUndefined()
    vi.advanceTimersByTime(1)
    await turns(5)
    expect(answer, 'ran out at the 3 s it was given').toBe(false)
    expect(h.warned.filter((w) => w.includes('ahead of the start within 3 s')), 'it logs the bound it was given').toHaveLength(1)
    // The work goes on to its end; a wait for folders done by then answers
    // that the work ended in time.
    for (let i = 0; i < 50 && h.pending.length > 0; i++) await answerOne()
    expect(credentialDirHardeningStartsIcacls(stagingDir()), 'proven once its runs answered').toBe(false)
    expect((await drive(hardenSpawnFoldersAhead())).value).toBe(true)
  })

  // Every bound above is relative to one run's time limit, so only this holds
  // the wait itself. Mutation to prove this can fail: raise ICACLS_TIMEOUT_MS
  // (to 120000, say, which makes the hold 240 s).
  it('one icacls run\'s time limit is at most 5 s, so no start waits more than 10 s for its folders', () => {
    expect(ICACLS_TIMEOUT_MS).toBeLessThanOrEqual(5000)
    expect(SPAWN_FOLDERS_WAIT_MS).toBeLessThanOrEqual(10_000)
  })
})

describe.runIf(process.platform === 'win32')('the plugin\'s rebuild hands out only a tree whose every folder it made itself, or no plugin', () => {
  const OWNED = ['', '.claude-plugin', 'skills', 'skills/agent-canvas', 'skills/canvas-plan', 'skills/conductor-vision']
  const name = (rel: string): string => rel || 'the root'
  /** Each folder of the tree as it is now: absent, never made owner-only, or
   *  what its list is in the fake. */
  function tree(): string[] {
    return OWNED.map((rel) => {
      const dir = path.join(pluginDir(), rel)
      if (!fs.existsSync(dir)) return `${name(rel)}: absent`
      let f: Folder
      try { f = fakeFolder(dir) } catch { return `${name(rel)}: never made owner-only` }
      return `${name(rel)}: ${JSON.stringify(f.entries) === JSON.stringify(ownerOnly()) ? 'owner-only' : 'not owner-only'}`
    })
  }
  const whole = (): string[] => OWNED.map((rel) => `${name(rel)}: owner-only`)
  /** fs.mkdirSync failing once for `target`: a folder that cannot be made
   *  again at once after its removal. */
  function mkdirFailsOnceFor(target: string): { tripped: () => boolean; restore: () => void } {
    const real = fs.mkdirSync
    let tripped = false
    const spy = vi.spyOn(fs, 'mkdirSync').mockImplementation(((p: fs.PathLike, o?: fs.MakeDirectoryOptions) => {
      if (!tripped && samePath(String(p), target)) {
        tripped = true
        throw Object.assign(new Error(`EPERM: operation not permitted, mkdir '${String(p)}'`), { code: 'EPERM' })
      }
      return real.call(fs, p, o)
    }) as typeof fs.mkdirSync)
    return { tripped: () => tripped, restore: () => spy.mockRestore() }
  }
  /** Answer the off-thread rebuild's runs until it has started the `kind` of `dir`. */
  async function answerUntil(kind: 'read' | 'write', dir: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const last = h.calls[h.calls.length - 1]
      if (last?.how === 'off thread' && kinds([last])[0] === kind && samePath(last.argv[0], dir)) return
      await answerOne()
    }
    throw new Error(`the rebuild never came to the ${kind} of ${dir}`)
  }

  // A synchronous rebuild (a spawn's own step) run while the off-thread one
  // waits on a folder. However the synchronous one ends, the off-thread one
  // answers no plugin, because the folders at those paths are no longer the
  // ones it made; and any tree handed out is whole and owner-only.
  // Mutation to prove these can fail: each folder made recursively and never
  // asked whether a folder is still the one made (with a false answer logged
  // and gone on from, as it is here too).
  for (const rel of OWNED) {
    for (const syncEnds of ['with its own tree', 'unable to make the root again after its removal'] as const) {
      it(`a synchronous rebuild while the off-thread one waits on the first read of ${name(rel)}, ending ${syncEnds}: the off-thread one hands out no plugin, and a tree handed out is whole and owner-only`, async () => {
        learnPairAtStart()
        const P = pluginDir()
        const offThread = ensureCanvasPluginOffThread()
        await answerUntil('read', path.join(P, rel))
        expect(h.pending.length).toBe(1)
        let sync: string | null
        if (syncEnds === 'with its own tree') {
          sync = ensureCanvasPlugin()
          expect(sync).toBe(P)
        } else {
          const fail = mkdirFailsOnceFor(P)
          try { sync = ensureCanvasPlugin() } finally { fail.restore() }
          expect(fail.tripped(), 'the root was not made again').toBe(true)
          expect(sync).toBeNull()
        }
        expect((await drive(offThread)).value, 'the off-thread rebuild hands out no plugin').toBeNull()
        if (sync === null) {
          expect(canvasPluginMaterialized(), 'nothing handed out').toBe(false)
          expect(fs.existsSync(P), 'the root is not made again from below').toBe(false)
          // The spawn's own step then makes it on the main thread, as it always did.
          expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBe(P))).toBe(12)
        } else {
          expect(canvasPluginMaterialized(), 'the synchronous rebuild\'s tree').toBe(true)
        }
        expect(tree()).toEqual(whole())
      })
    }
  }

  it('a synchronous rebuild while the off-thread one waits on the root\'s write, unable to make the root again after its removal: no plugin, and the root is not made again from below', async () => {
    learnPairAtStart()
    const P = pluginDir()
    const offThread = ensureCanvasPluginOffThread()
    await answerUntil('write', P)
    const fail = mkdirFailsOnceFor(P)
    let sync: string | null
    try { sync = ensureCanvasPlugin() } finally { fail.restore() }
    expect(fail.tripped()).toBe(true)
    expect(sync).toBeNull()
    expect((await drive(offThread)).value).toBeNull()
    expect(canvasPluginMaterialized()).toBe(false)
    expect(fs.existsSync(P), 'the root is not made again from below').toBe(false)
  })

  for (const driver of ['the synchronous rebuild', 'the off-thread rebuild'] as const) {
    it(`${driver}: a root that is gone by the time its hardening runs means no plugin, and the root is not made again from below`, async () => {
      learnPairAtStart()
      const P = pluginDir()
      let gone = false
      h.onStart = (argv) => { if (!gone && argv.length === 1 && samePath(argv[0], P)) { gone = true; fs.rmdirSync(P) } }
      const answer = driver === 'the synchronous rebuild' ? ensureCanvasPlugin() : (await drive(ensureCanvasPluginOffThread())).value
      h.onStart = null
      expect(gone).toBe(true)
      expect(answer).toBeNull()
      expect(canvasPluginMaterialized()).toBe(false)
      expect(fs.existsSync(P), 'not made again from below').toBe(false)
    })

    // Mutations to prove these can fail: a false answer means no plugin (the
    // rebuild throws on it); a false answer makes that folder again before
    // the rebuild goes on.
    for (const rel of ['', 'skills']) {
      it(`${driver}: ${rel ? 'a folder below the root' : 'the root'} that cannot be made owner-only is logged and the tree is still handed out, as it always was, and no folder is made twice`, async () => {
        learnPairAtStart()
        const P = pluginDir()
        const refused = path.join(P, rel)
        const broad = (): string[] => [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED]
        h.shapeFor = (t) => (samePath(t, refused) ? { entries: broad(), refuseWrites: true } : { entries: broad() })
        const ownedAt = (p: string): string | undefined => OWNED.find((r) => samePath(p, path.join(P, r)))
        /** Each folder's file identity when its hardening first ran. */
        const askedAbout = new Map<string, bigint>()
        h.onStart = (argv) => {
          const r = ownedAt(argv[0])
          if (r !== undefined && !askedAbout.has(r)) askedAbout.set(r, fs.lstatSync(argv[0], { bigint: true }).ino)
        }
        /** How many times each folder was made (a call that made one). */
        const madeTimes = new Map<string, number>()
        const realMkdir = fs.mkdirSync
        const spy = vi.spyOn(fs, 'mkdirSync').mockImplementation(((p: fs.PathLike, o?: fs.MakeDirectoryOptions) => {
          const r = ownedAt(String(p))
          const fresh = r !== undefined && !fs.existsSync(p)
          const out = realMkdir.call(fs, p, o)
          if (fresh && r !== undefined) madeTimes.set(r, (madeTimes.get(r) ?? 0) + 1)
          return out
        }) as typeof fs.mkdirSync)
        let answer: string | null = null
        try {
          answer = driver === 'the synchronous rebuild' ? ensureCanvasPlugin() : (await drive(ensureCanvasPluginOffThread())).value
        } finally {
          spy.mockRestore()
          h.onStart = null
        }
        expect(kinds(h.calls.filter((c) => samePath(c.argv[0], refused))), 'its hardening was asked, and tried to write').toContain('write')
        expect(answer, 'handed out').toBe(P)
        expect(canvasPluginMaterialized()).toBe(true)
        expect(fs.existsSync(path.join(P, '.claude-plugin', 'plugin.json')), 'its files written').toBe(true)
        expect(OWNED.map((r) => madeTimes.get(r) ?? 0), 'each folder made once').toEqual(OWNED.map(() => 1))
        expect(OWNED.map((r) => fs.lstatSync(path.join(P, r), { bigint: true }).ino), 'each folder still the one its hardening was asked about').toEqual(OWNED.map((r) => askedAbout.get(r)))
        expect(tree()).toEqual(OWNED.map((r) => `${name(r)}: ${r === rel ? 'not owner-only' : 'owner-only'}`))
      })
    }
  }

  // Mutation to prove this can fail: a false answer means no plugin (the
  // rebuild throws on it), so the start and every spawn try it again.
  it('a plugin whose folder cannot be made owner-only is handed out as it always was: the start does not try it again, and the spawn\'s own step starts no icacls', async () => {
    learnPairAtStart()
    const skills = path.join(pluginDir(), 'skills')
    h.shapeFor = (t) => (samePath(t, skills) ? { entries: [USERS_READ_INHERITED], refuseWrites: true } : { entries: [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED] })
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(canvasPluginMaterialized()).toBe(true)
    expect(spawnFoldersWantHardeningAhead(), 'nothing left to do ahead').toBe(false)
    expect(mainThreadRuns(() => expect(ensureCanvasPlugin()).toBe(pluginDir())), 'the spawn\'s own step starts none').toBe(0)
  })

  // Mutation to prove this can fail: make each folder recursively, or over a
  // folder already there.
  it('a folder of the tree that is already there when the rebuild comes to make it means no plugin, and nothing is written into it', async () => {
    learnPairAtStart()
    const P = pluginDir()
    const early = path.join(P, '.claude-plugin')
    let made = false
    // Made here while the root's first read runs, before the rebuild makes it.
    h.onStart = (argv) => { if (!made && argv.length === 1 && samePath(argv[0], P)) { made = true; fs.mkdirSync(early) } }
    const { value } = await drive(ensureCanvasPluginOffThread())
    h.onStart = null
    expect(made).toBe(true)
    expect(value).toBeNull()
    expect(canvasPluginMaterialized()).toBe(false)
    expect(fs.readdirSync(early), 'nothing written into it').toEqual([])
  })

  // Mutation to prove this can fail: make each folder recursively.
  it('a root that is gone when the rebuild makes the first folder inside it means no plugin, and the root is not made again from below', async () => {
    learnPairAtStart()
    const P = pluginDir()
    const first = path.join(P, '.claude-plugin')
    const real = fs.mkdirSync
    let gone = false
    const spy = vi.spyOn(fs, 'mkdirSync').mockImplementation(((p: fs.PathLike, o?: fs.MakeDirectoryOptions) => {
      if (!gone && samePath(String(p), first)) { gone = true; fs.rmdirSync(P) }
      return real.call(fs, p, o)
    }) as typeof fs.mkdirSync)
    let answer: string | null = ''
    try { answer = (await drive(ensureCanvasPluginOffThread())).value } finally { spy.mockRestore() }
    expect(gone).toBe(true)
    expect(answer).toBeNull()
    expect(fs.existsSync(P), 'not made again from below').toBe(false)
  })

  // Mutation to prove this can fail: take a folder's hardening answer without
  // asking whether it is still the folder made.
  it('a root that is no longer the folder this rebuild made when its hardening answers means no plugin, even with that answer owner-only, and nothing is made inside it', async () => {
    learnPairAtStart()
    const P = pluginDir()
    let remade = false
    // The root made again here while its first read runs; the folder read
    // then shows the owner-only list.
    h.onStart = (argv) => { if (!remade && argv.length === 1 && samePath(argv[0], P)) { remade = true; fs.rmdirSync(P); fs.mkdirSync(P) } }
    h.shapeFor = (t) => (samePath(t, P) ? { entries: ownerOnly() } : { entries: [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED] })
    const { value } = await drive(ensureCanvasPluginOffThread())
    h.onStart = null
    expect(remade).toBe(true)
    expect(kinds(h.calls.filter((c) => samePath(c.argv[0], P))), 'answered by one read, owner-only').toEqual(['read'])
    expect(value).toBeNull()
    expect(canvasPluginMaterialized()).toBe(false)
    expect(fs.readdirSync(P), 'nothing made inside it').toEqual([])
  })

  // Mutations to prove these can fail: hand the tree out without asking, once
  // the files are written, whether its folders are still the ones made; ask
  // that of every folder but the root (`made.slice(1)`).
  for (const driver of ['the synchronous rebuild', 'the off-thread rebuild'] as const) {
    it(`${driver}: a root that is not still the folder this rebuild made once the files are written, every folder below it still the one made, means no plugin`, async () => {
      learnPairAtStart()
      const P = pluginDir()
      const last = path.join(P, 'skills', 'conductor-vision')
      const aside = path.join(root, 'tree-aside')
      const below = OWNED.filter((rel) => rel !== '')
      const idOf = (rel: string): bigint => fs.lstatSync(path.join(P, rel), { bigint: true }).ino
      let rootBefore: bigint | null = null
      let belowBefore: bigint[] = []
      // While the last folder's first read runs (every other folder's own
      // checks done by then), the test puts a new root in place and moves the
      // two folders the root holds into it, so only the root is not the folder
      // made: every folder below it is, and its own answer still stands.
      h.onStart = (argv) => {
        if (rootBefore !== null || argv.length !== 1 || !samePath(argv[0], last)) return
        rootBefore = idOf('')
        belowBefore = below.map(idOf)
        fs.renameSync(P, aside)
        fs.mkdirSync(P)
        for (const rel of ['.claude-plugin', 'skills']) fs.renameSync(path.join(aside, rel), path.join(P, rel))
      }
      let answer: string | null = ''
      try {
        answer = driver === 'the synchronous rebuild' ? ensureCanvasPlugin() : (await drive(ensureCanvasPluginOffThread())).value
      } finally {
        h.onStart = null
      }
      expect(rootBefore, 'the root was put in place again').not.toBeNull()
      expect(idOf(''), 'a new root').not.toBe(rootBefore)
      expect(below.map(idOf), 'every folder below it still the one made').toEqual(belowBefore)
      expect(answer).toBeNull()
      expect(canvasPluginMaterialized()).toBe(false)
    })

    // Mutation to prove this can fail: ask that last of the root alone
    // (`made.slice(0, 1)`).
    it(`${driver}: a folder below the root that is not still the folder this rebuild made once the files are written, the root and every other folder still the ones made, means no plugin`, async () => {
      learnPairAtStart()
      const P = pluginDir()
      const last = path.join(P, 'skills', 'conductor-vision')
      const remade = '.claude-plugin'
      const aside = path.join(root, 'claude-plugin-aside')
      const kept = OWNED.filter((rel) => rel !== remade)
      const idOf = (rel: string): bigint => fs.lstatSync(path.join(P, rel), { bigint: true }).ino
      let remadeBefore: bigint | null = null
      let keptBefore: bigint[] = []
      // While the last folder's first read runs (the folder's own check after
      // its hardening already done), the test moves it aside and makes a new
      // one in its place: the root and every other folder are still the ones
      // made, and each one's own answer still stands.
      h.onStart = (argv) => {
        if (remadeBefore !== null || argv.length !== 1 || !samePath(argv[0], last)) return
        remadeBefore = idOf(remade)
        keptBefore = kept.map(idOf)
        fs.renameSync(path.join(P, remade), aside)
        fs.mkdirSync(path.join(P, remade))
      }
      let answer: string | null = ''
      try {
        answer = driver === 'the synchronous rebuild' ? ensureCanvasPlugin() : (await drive(ensureCanvasPluginOffThread())).value
      } finally {
        h.onStart = null
      }
      expect(remadeBefore, `${remade} was put in place again`).not.toBeNull()
      expect(idOf(remade), `a new ${remade}`).not.toBe(remadeBefore)
      expect(kept.map(idOf), 'the root and every other folder still the ones made').toEqual(keptBefore)
      expect(answer).toBeNull()
      expect(canvasPluginMaterialized()).toBe(false)
    })

    // Mutation to prove this can fail: ask whether a folder is still the one
    // made only after an answer of true (the check in an else branch of the
    // false answer's log). The last check still refuses such a tree, so the
    // answer alone cannot tell them apart; what does is that the rebuild then
    // goes on to make folders inside a folder it did not make.
    it(`${driver}: a root that is no longer the folder this rebuild made when its hardening answers false (its writes refused) means no plugin, and nothing is made inside it`, async () => {
      learnPairAtStart()
      const P = pluginDir()
      const broad = (): string[] => [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED]
      let remade = false
      // The root made again here while its first read runs; that folder's
      // list is not owner-only and its writes are refused.
      h.onStart = (argv) => { if (!remade && argv.length === 1 && samePath(argv[0], P)) { remade = true; fs.rmdirSync(P); fs.mkdirSync(P) } }
      h.shapeFor = (t) => (samePath(t, P) ? { entries: broad(), refuseWrites: true } : { entries: broad() })
      let answer: string | null = ''
      try {
        answer = driver === 'the synchronous rebuild' ? ensureCanvasPlugin() : (await drive(ensureCanvasPluginOffThread())).value
      } finally {
        h.onStart = null
      }
      expect(remade).toBe(true)
      expect(kinds(h.calls.filter((c) => samePath(c.argv[0], P))), 'its hardening tried to write, and answered').toContain('write')
      expect(answer).toBeNull()
      expect(canvasPluginMaterialized()).toBe(false)
      expect(fs.readdirSync(P), 'nothing made inside it').toEqual([])
    })

    // mkdirOnce's own refusal. A folder that is not a real folder once made
    // (here lstat reports a link at the root from its mkdir on) has no
    // identity, and every later check would then compare nothing with nothing.
    // Mutation to prove this can fail: mkdirOnce hands back realFolderId's
    // answer without refusing a null one (`if (id === null) throw` removed).
    it(`${driver}: a root that is a link, not a folder, from the moment it is made means no plugin, and nothing is made inside it or asked of icacls about it`, async () => {
      learnPairAtStart()
      const P = pluginDir()
      let made = false
      const realMkdir = fs.mkdirSync
      const realLstat = fs.lstatSync
      const mk = vi.spyOn(fs, 'mkdirSync').mockImplementation(((p: fs.PathLike, o?: fs.MakeDirectoryOptions) => {
        const out = realMkdir.call(fs, p, o)
        if (samePath(String(p), P)) made = true
        return out
      }) as typeof fs.mkdirSync)
      const ls = vi.spyOn(fs, 'lstatSync').mockImplementation(((p: fs.PathLike, o?: fs.StatSyncOptions) => {
        const st = (realLstat as (p: fs.PathLike, o?: fs.StatSyncOptions) => fs.Stats | fs.BigIntStats)(p, o)
        if (made && samePath(String(p), P)) {
          return Object.create(st, { isSymbolicLink: { value: () => true }, isDirectory: { value: () => false }, isFile: { value: () => false } })
        }
        return st
      }) as typeof fs.lstatSync)
      let answer: string | null = ''
      try {
        answer = driver === 'the synchronous rebuild' ? ensureCanvasPlugin() : (await drive(ensureCanvasPluginOffThread())).value
      } finally {
        mk.mockRestore()
        ls.mockRestore()
      }
      expect(made, 'the root was made').toBe(true)
      expect(answer).toBeNull()
      expect(canvasPluginMaterialized()).toBe(false)
      expect(fs.readdirSync(P), 'nothing made inside it').toEqual([])
      expect(h.calls.filter((c) => samePath(c.argv[0], P)), 'nothing asked of icacls about it').toEqual([])
    })
  }
})

// planning #579: each token file protected on its own, and ~/.claude left
// as the user and their other tools set it.
describe.runIf(process.platform === 'win32')('a session\'s token files have an owner-only list of their own from their first byte, and ~/.claude is left as the user\'s tools set it (planning #579)', () => {
  /** A reader another tool adds to ~/.claude, passed down to what is in it. */
  const FOREIGN_READ = '(A;OICI;FR;;;S-1-5-21-9-9-9-4242)'
  /** A file's list as the fake holds it now: its own, or what it takes from
   *  its folder. */
  const fileList = (file: string): { own: boolean; entries: string[] } => {
    const own = h.files.get(String(fs.lstatSync(file, { bigint: true }).ino))
    if (own) return { own: true, entries: own.entries }
    return {
      own: false,
      entries: fakeFolder(path.dirname(file)).entries.filter((a) => a.split(';')[1].includes('OI')).map((a) => a.replace(/^\(([A-Z]+);[A-Z]*;/, '($1;ID;')),
    }
  }
  const OWNER_ONLY_FILE = [`(A;;FA;;;${ME})`, '(A;;FA;;;SY)']
  const ownerOnlyOwn = (file: string): boolean => {
    const l = fileList(file)
    return l.own && [...l.entries].sort().join('') === [...OWNER_ONLY_FILE].sort().join('')
  }
  /** The token files of spawnWriters that carry a secret here (the MCP
   *  config has no server in it: the fake server has no port). */
  const secretFiles = (sid: string): string[] => [`settings-${sid}.json`, `ccc-status-${sid}.url`]

  // Mutations to prove this can fail: write a token straight to its path
  // when a blank is to hand (writeSessionTokenFile never taking one); give
  // the blanks no list of their own (no /inheritance:d run: the token file
  // then takes ~/.claude's list once moved, and a reader added there later
  // reaches it, as in the first build of this lane).
  it('each token is written into a blank whose list was already its own, the user and SYSTEM only, at its first byte, and the blank moved into place; a reader another tool adds to ~/.claude later does not reach it', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    const atFirstByte = new Map<string, boolean>()
    const realWrite = fs.writeFileSync
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation(((file: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, opts?: fs.WriteFileOptions) => {
      if (typeof file === 'number') {
        const ino = String(fs.fstatSync(file, { bigint: true }).ino)
        const own = h.files.get(ino)
        atFirstByte.set(String(data).slice(0, 12), !!own && [...own.entries].sort().join('') === [...OWNER_ONLY_FILE].sort().join(''))
      }
      return realWrite(file, data, opts)
    }) as typeof fs.writeFileSync)
    try {
      expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
    } finally {
      spy.mockRestore()
    }
    expect([...atFirstByte.values()], 'two tokens, each written into a file already owner-only with a list of its own').toEqual([true, true])
    for (const f of secretFiles('s1')) {
      expect(ownerOnlyOwn(path.join(claudeDir(), f)), `${f}: the user and SYSTEM, its own list`).toBe(true)
    }
    expect(fs.readFileSync(path.join(claudeDir(), 'ccc-status-s1.url'), 'utf8')).toBe('http://127.0.0.1:1/status?token=t')
    expect(JSON.stringify(JSON.parse(fs.readFileSync(path.join(claudeDir(), 'settings-s1.json'), 'utf8')).hooks), 'the hooks token in the settings file').toContain('hook-secret')
    // Another tool grants its group read on ~/.claude, passed down to what is
    // in it (the fake meets ~/.claude here: no run of the app names it).
    meetFolder(claudeDir(), [USERS_READ_INHERITED, AUTH_MODIFY_INHERITED]).entries.push(FOREIGN_READ)
    for (const f of secretFiles('s1')) {
      expect(fileList(path.join(claudeDir(), f)).entries, `${f}: the reader does not reach it`).not.toContain('(A;ID;FR;;;S-1-5-21-9-9-9-4242)')
      expect(ownerOnlyOwn(path.join(claudeDir(), f)), `${f}: still the user and SYSTEM only`).toBe(true)
    }
    // The control: a file that takes ~/.claude's list does take the reader.
    fs.writeFileSync(path.join(claudeDir(), 'plain.txt'), 'x')
    expect(fileList(path.join(claudeDir(), 'plain.txt')).entries).toContain('(A;ID;FR;;;S-1-5-21-9-9-9-4242)')
  })

  // Mutation to prove this can fail: keep a blank whatever its read-back
  // says (proven.has(...) dropped in makeBlanks).
  it('a blank whose read-back is not the user and SYSTEM alone is not kept, and is removed', async () => {
    learnPairAtStart()
    h.conductorOn = false
    let marked = ''
    h.protectAs = (file, inherited) => {
      if (marked !== '') return inherited
      marked = path.basename(file)
      return [...inherited, '(A;;FR;;;S-1-5-21-9-9-9-4242)']
    }
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(marked).not.toBe('')
    expect(_blanksForTest().map((b) => path.basename(b)), 'not in the store').not.toContain(marked)
    expect(blankNames(), 'and not left in the folder').not.toContain(marked)
    expect(_blanksForTest().length, 'the rest kept').toBe(BLANKS_TARGET - 1)
  })

  // Mutation to prove this can fail: ~/.claude made owner-only again, on
  // either thread (the step ahead hardening localSessionFilesDir() as beta.34
  // did, or a writer hardening its own folder).
  it('a reader another tool added to ~/.claude stays: no icacls run of a whole start, ahead, at the spawn, ten minutes on, or for a session kept through an update, names ~/.claude', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(mainThreadRuns(() => spawnWriters('s1'))).toBe(0)
    // A session kept through an update: its status line file emptied at the
    // next start (launch-bindings.ts holdKeptLaunchFiles).
    expect(mainThreadRuns(() => writeLocalSessionStatusUrl('s1', '')), 'the kept session\'s file starts none').toBe(0)
    expect(fs.readFileSync(path.join(claudeDir(), 'ccc-status-s1.url'), 'utf8')).toBe('')
    vi.advanceTimersByTime(TEN_MINUTES)
    expect(mainThreadRuns(() => spawnWriters('s2'))).toBe(0)
    await drive(hardenSpawnFoldersAhead())
    await turns(3)
    expect(h.pending, 'nothing left running').toEqual([])
    expect(h.calls.filter((c) => samePath(c.argv[0], claudeDir())), 'no run names ~/.claude').toEqual([])
    expect(h.calls.filter((c) => c.how === 'main thread' && !samePath(c.argv[0], path.join(root, 'config'))), 'no main-thread run but the folder the test hardened at start').toEqual([])
  })

  // planning #579 review (lapsed proof): a blank older than ten minutes is
  // not written into. Mutations to prove this can fail: take a blank whatever
  // its age (no age check in takeBlank); never start the next batch from a
  // write (no `void prepareSessionStagingDir()`).
  it('ten minutes on, no blank is written into: the token is not written, the writer says so by file, the next batch is started off the thread without waiting, and a start asked meanwhile joins it', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    vi.advanceTimersByTime(TEN_MINUTES)
    const seen = h.calls.length
    expect(sessionStagingReady(), 'no blank within its ten minutes').toBe(false)
    expect(mainThreadRuns(() => expect(writeLocalSessionStatusUrl('s1', 'http://127.0.0.1:1/status?token=t')).toBe('')), 'the writer starts none on the main thread').toBe(0)
    expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-s1.url')), 'not written').toBe(false)
    expect(h.warned.filter((w) => w.includes('ccc-status-s1.url') && w.includes('owner-only files for a session were not ready'))).toHaveLength(1)
    await turns(3)
    expect(h.pending.length, 'the next batch began off the thread: the staging folder\'s read').toBe(1)
    await drive(hardenSpawnFoldersAhead())
    expect(h.calls.slice(seen).map((c) => `${c.how} ${kinds([c])[0]} ${c.argv[0].includes('*') ? 'blanks' : path.relative(claudeDir(), c.argv[0])}`), 'one batch: the start joined it').toEqual([
      'off thread read ccc-session-staging', 'off thread write blanks', 'off thread read blanks',
    ])
    expect(sessionStagingReady()).toBe(true)
    expect(writeLocalSessionStatusUrl('s2', 'http://127.0.0.1:1/status?token=t')).not.toBe('')
  })

  // planning #579 review: a failed write into a blank forgets the staging
  // folder's proof too. Mutations to prove this can fail: keep the store
  // after a failed write (no stagingFailed()); keep the folder's proof (no
  // forgetHardenedDir in stagingFailed); write into a blank that is not the
  // file proven (no identity check in writeIntoBlank).
  for (const [what, spoil] of [
    ['swapped for another file', (b: string) => { fs.rmSync(b); fs.writeFileSync(b, '') }],
    ['given a second name', (b: string) => { fs.linkSync(b, path.join(root, 'second-name')) }],
    ['not empty', (b: string) => { fs.writeFileSync(b, 'x') }],
  ] as const) {
    it(`a blank ${what} after it was proven is not written into: the token is not written, every blank is dropped and the staging folder\'s proof forgotten, so the next start waits for a new batch, made and proven`, async () => {
      h.conductorOn = false
      learnPairAtStart()
      armSpawnFoldersAhead()
      await drive(hardenSpawnFoldersAhead())
      const first = _blanksForTest()[0]
      spoil(first)
      expect(mainThreadRuns(() => expect(writeLocalSessionStatusUrl('s1', 'http://127.0.0.1:1/status?token=t'), 'refused').toBe('')), 'starts none').toBe(0)
      expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-s1.url')), 'not written').toBe(false)
      expect(_blanksForTest(), 'every blank dropped').toEqual([])
      expect(credentialDirHardeningStartsIcacls(stagingDir()), 'the folder\'s proof forgotten').toBe(true)
      expect(spawnFoldersWantHardeningAhead(), 'the next start is held').toBe(true)
      expect(writeLocalSessionStatusUrl('s2', 'http://127.0.0.1:1/status?token=t'), 'nor any later write meanwhile').toBe('')
      await drive(hardenSpawnFoldersAhead())
      expect(sessionStagingReady(), 'a new batch').toBe(true)
      expect(writeLocalSessionStatusUrl('s3', 'http://127.0.0.1:1/status?token=t')).not.toBe('')
      for (const f of fs.readdirSync(stagingDir())) expect(f.endsWith('.blank'), `${f}: only blanks left`).toBe(true)
    })
  }

  // planning #579 review (fail closed). Mutation to prove this can fail:
  // leave the file there when its write is refused (atomicJsonWrite not
  // removing it): the session would launch on the last start's token.
  it('an MCP config with the app\'s server in it: written into a blank; refused once none is to hand, and the file there is removed (the launch then goes without it), said by its name', async () => {
    h.mcpPort = 4242
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    const cfg = path.join(claudeDir(), 'mcp-m1.json')
    expect(mainThreadRuns(() => writeLocalSessionMcpConfig('m1', true))).toBe(0)
    expect(fs.readFileSync(cfg, 'utf8')).toContain('token=tok')
    expect(fileOwnList(cfg), 'its own list').toBe(true)
    vi.advanceTimersByTime(TEN_MINUTES)
    expect(mainThreadRuns(() => writeLocalSessionMcpConfig('m1', true))).toBe(0)
    expect(fs.existsSync(cfg), 'removed, not left with the last token').toBe(false)
    expect(refusedLines().filter((w) => w.includes('mcp-m1.json'))).toHaveLength(1)
    // With no server in it, it carries no token and is written.
    writeLocalSessionMcpConfig('m1', false)
    expect(JSON.parse(fs.readFileSync(cfg, 'utf8'))).toEqual({ mcpServers: {} })
  })

  // planning #579 review (the log): a write with no secret in it is not a
  // refusal and says nothing. Mutation to prove this can fail: refuse an empty
  // write too (the secret test without `data.length > 0`).
  it('with no blank to hand, a write with no secret still goes straight to its path, starting nothing and logging nothing: a kept session\'s empty status line file, a settings file before its hooks, an MCP config with no server', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    expect(sessionStagingReady()).toBe(false)
    const seen = h.calls.length
    expect(writeLocalSessionStatusUrl('k1', ''), 'the kept session\'s file').not.toBe('')
    expect(fs.readFileSync(path.join(claudeDir(), 'ccc-status-k1.url'), 'utf8')).toBe('')
    writeLocalSessionSettings('k1', { allowCanvasTools: true })
    expect(fs.existsSync(path.join(claudeDir(), 'settings-k1.json'))).toBe(true)
    writeLocalSessionMcpConfig('k1', true)
    expect(fs.existsSync(path.join(claudeDir(), 'mcp-k1.json'))).toBe(true)
    await turns(3)
    expect(h.calls.length - seen, 'no program started').toBe(0)
    expect(h.warned, 'nothing logged').toEqual([])
  })

  // Tabs started together. Mutation to prove this can fail: a write that
  // takes a blank never starting the next batch (no `void
  // prepareSessionStagingDir()` when few are left).
  it('a write that leaves fewer than a start\'s margin of blanks starts the next batch off the thread, and a start asked then waits for it; the store never runs dry for starts asked one after another', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    // Bounded: a writer that took no blank would never bring the store down.
    for (let sid = 1; sid <= BLANKS_TARGET && _blanksForTest().length >= BLANKS_LOW; sid++) {
      expect(writeLocalSessionStatusUrl(`t${sid}`, 'http://127.0.0.1:1/status?token=t')).not.toBe('')
    }
    expect(_blanksForTest().length, 'each write took one').toBe(BLANKS_LOW - 1)
    await turns(3)
    expect(h.pending.length, 'the next batch began').toBeGreaterThan(0)
    expect(spawnFoldersWantHardeningAhead(), 'a start now waits for it').toBe(true)
    await drive(hardenSpawnFoldersAhead())
    expect(_blanksForTest().length, 'filled again').toBeGreaterThanOrEqual(BLANKS_TARGET)
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    expect(prepareSessionStagingDir, 'exported for the step ahead').toBeTypeOf('function')
  })
})

describe.runIf(process.platform === 'win32')('tabs started together each get every token file their start writes (planning #579 review round 2)', () => {
  /** The helper's copy and store, as a holder's launch names them (session-helper/manager.ts beforeLaunch). */
  const helperTarget = () => ({ helperPath: path.join(root, 'helper', 'aicc-helper.exe'), store: path.join(root, 'helper', 'store'), sid: 'ag0123456789abcdef0123456789abcd', launcher: 'git-bash' as const })
  const relayFor = () => ({ helperPath: path.join(root, 'helper', 'aicc-helper.exe'), store: path.join(root, 'helper', 'store'), sid: 'ag0123456789abcdef0123456789abcd' })

  // MAJOR 1 of the second review: eight tabs (a restore after an update,
  // Start the rest) asked for at once all waited on one batch of sixteen,
  // then each spawn took three and each holder's launch two more: the later
  // sessions started without their hooks, their MCP server and their status
  // line's address. Mutations to prove this can fail: no reservation (a
  // start's writes take from the shared store only); a batch not sized to
  // the starts waiting for it; a start that waits for one batch only.
  it('eight starts asked for at once, then eight spawns back to back and eight holders\' launches (switched to the helper, and back): every token is written, none refused, in at most two batches', async () => {
    h.mcpPort = 4242
    learnPairAtStart()
    armSpawnFoldersAhead()
    const sids = Array.from({ length: 8 }, (_, i) => `r${i + 1}`)
    const seen = h.calls.length
    await drive(Promise.all(sids.map((sessionId) => hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, { sessionId, tokenFiles: TOKEN_FILES_RESERVED_PER_START }))))
    // The spawns, back to back on the main thread, as pty-manager writes their files.
    for (const sid of sids) expect(mainThreadRuns(() => spawnWriters(sid)), sid).toBe(0)
    // Then each holder's launch (beforeLaunch): its hooks and its MCP config
    // switched to the helper; then, the holder refusing it, both put back.
    const backs: Array<() => boolean> = []
    for (const sid of sids) {
      expect(switchHooksToHelper({ settingsPath: path.join(claudeDir(), `settings-${sid}.json`), sessionId: sid, target: helperTarget(), onSwitched: (b) => { backs.push(b) } }), `${sid} hooks`).toBe('switched')
      expect(switchMcpConfigToHelper({ configPath: path.join(claudeDir(), `mcp-${sid}.json`), sessionId: sid, relay: relayFor(), onSwitched: (b) => { backs.push(b) } }), `${sid} MCP config`).toBe('switched')
    }
    expect(backs).toHaveLength(16)
    for (const back of backs) expect(back(), 'put back').toBe(true)
    expect(refusedLines(), 'no token refused').toEqual([])
    for (const sid of sids) {
      expect(fs.readFileSync(path.join(claudeDir(), `ccc-status-${sid}.url`), 'utf8'), `${sid} status line address`).toContain('token=')
      expect(fs.readFileSync(path.join(claudeDir(), `settings-${sid}.json`), 'utf8'), `${sid} hooks`).toContain('hook-secret')
      expect(fs.readFileSync(path.join(claudeDir(), `mcp-${sid}.json`), 'utf8'), `${sid} MCP server`).toContain('token=tok')
      for (const f of tokenFiles(sid)) expect(fileOwnList(path.join(claudeDir(), f)), `${f}: a list of its own`).toBe(true)
    }
    expect(h.calls.slice(seen).filter((c) => c.argv.includes('/inheritance:d')).length, 'at most two batches').toBeLessThanOrEqual(2)
    expect(h.calls.filter((c) => c.how === 'main thread' && !samePath(c.argv[0], path.join(root, 'config'))), 'nothing on the main thread').toEqual([])
  })

  // Mutation to prove this can fail: a write taking from the shared store
  // before its session's own set (takeBlankFor ignoring `sessionId`).
  it('what a start set aside is its own: another session\'s writes never take it, and once that session has ended it goes back to the store', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, { sessionId: 'a1', tokenFiles: TOKEN_FILES_RESERVED_PER_START }))
    expect(_reservedForTest('a1')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    const mine = new Set(_reservedForTest('a1'))
    // a1 writes into its own set, with blanks in the store as well.
    const inStore = _blanksForTest().length
    expect(inStore, 'blanks in the store too').toBeGreaterThan(0)
    expect(writeLocalSessionStatusUrl('a1', 'http://127.0.0.1:1/status?token=t'), 'a1 writes').not.toBe('')
    expect(_blanksForTest(), 'the store untouched').toHaveLength(inStore)
    expect(_reservedForTest('a1'), 'one of its own taken').toHaveLength(TOKEN_FILES_RESERVED_PER_START - 1)
    // Another session writes until the store is empty: none of a1's is taken.
    for (let i = 0; i < 40 && _blanksForTest().length > 0; i++) writeLocalSessionStatusUrl(`o${i}`, 'http://127.0.0.1:1/status?token=t')
    expect(_blanksForTest(), 'the store is empty').toEqual([])
    expect(_reservedForTest('a1').filter((b) => mine.has(b)), 'a1\'s set untouched').toHaveLength(TOKEN_FILES_RESERVED_PER_START - 1)
    forgetSessionTokenFiles('a1')
    expect(_reservedForTest('a1')).toEqual([])
    expect(_blanksForTest(), 'back in the store').toHaveLength(TOKEN_FILES_RESERVED_PER_START - 1)
    // A tab whose session the update kept sets aside a whole start's too: its
    // take-over can be refused, and the start then goes on as a fresh launch
    // (review round 3, planning #579).
    expect(startTokenFiles('k1')).toEqual({ sessionId: 'k1', tokenFiles: TOKEN_FILES_RESERVED_PER_START })
    // A start refused later in pty:spawn gives its set back (giveBackStartTokenFiles).
    expect(reserveStartTokenFilesNow({ sessionId: 'g2', tokenFiles: 3 }), 'three to hand').toBe(true)
    expect(_reservedForTest('g2')).toHaveLength(3)
    const inStoreNow = _blanksForTest().length
    giveBackStartTokenFiles('g2')
    expect(_reservedForTest('g2')).toEqual([])
    expect(_blanksForTest(), 'back in the store').toHaveLength(inStoreNow + 3)
  })

  // MINOR 1 of the third review (a restore after an update). A tab whose
  // session the update kept sets aside a whole start's, for its take-over can
  // be refused (the kept session runs on another account, or the helper is
  // updating or quitting) and the start then goes on as a fresh launch, which
  // writes five token files and two more on their way back. The kept session's
  // cleanup (removeKeptLaunchFiles, which the helper manager's endKeptForTab
  // reaches before that launch) removes the session's files through
  // removeLocalSessionSettings; it handed the start's set back to the store,
  // where another start in flight took it, and the launch then wrote into a
  // dry store: refused, with nothing on the tab. Mutations to prove this can
  // fail: removeLocalSessionSettings giving the set back again; a kept tab
  // asking for a take-over's one file.
  it('a tab whose kept session\'s take-over is refused goes on as a fresh launch: the kept session\'s cleanup does not give its set back, so another start in flight cannot take it, and every token write lands from a store holding fewer than five', async () => {
    h.mcpPort = 4242
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(_blanksForTest()).toHaveLength(BLANKS_TARGET)
    expect(reserveStartTokenFilesNow(startTokenFiles('k1')), 'a whole start\'s to hand').toBe(true)
    expect(_reservedForTest('k1')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    // Other writes take from the store until fewer than a start's five are left.
    for (let i = 0; _blanksForTest().length > 4; i++) {
      expect(writeLocalSessionStatusUrl(`d${i}`, 'http://127.0.0.1:1/status?token=t'), 'a write from the store').not.toBe('')
    }
    expect(_blanksForTest()).toHaveLength(4)
    // The take-over is refused: the kept session's cleanup runs, then another
    // start in flight sets its own aside from the store.
    removeLocalSessionSettings('k1')
    reserveStartTokenFilesNow(startTokenFiles('o2'))
    // k1's fresh launch: three files at the spawn, two at its holder's launch, and both put back.
    expect(mainThreadRuns(() => spawnWriters('k1')), 'the spawn starts none').toBe(0)
    const backs: Array<() => boolean> = []
    expect(switchHooksToHelper({ settingsPath: path.join(claudeDir(), 'settings-k1.json'), sessionId: 'k1', target: helperTarget(), onSwitched: (b) => { backs.push(b) } })).toBe('switched')
    expect(switchMcpConfigToHelper({ configPath: path.join(claudeDir(), 'mcp-k1.json'), sessionId: 'k1', relay: relayFor(), onSwitched: (b) => { backs.push(b) } })).toBe('switched')
    for (const back of backs) expect(back(), 'put back').toBe(true)
    expect(refusedLines(), 'no token refused').toEqual([])
    expect(fs.readFileSync(path.join(claudeDir(), 'ccc-status-k1.url'), 'utf8')).toContain('token=')
    expect(fs.readFileSync(path.join(claudeDir(), 'settings-k1.json'), 'utf8')).toContain('hook-secret')
    expect(fs.readFileSync(path.join(claudeDir(), 'mcp-k1.json'), 'utf8')).toContain('token=tok')
    // The other start in flight has its own set too, from the batch made for it.
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('o2')))
    expect(_reservedForTest('o2')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    expect(startWithoutTokenFiles('o2')).toBe(false)
  })

  // MINOR 2 of the third review. One failed write into one blank dropped
  // every session's set-aside blanks as well as the store, so starts already
  // past their hold had their spawn writes refused, with nothing on their tabs.
  // The other sets are checked blank by blank at each write (lstat and file
  // identity, size, one name, ten minutes), so they stay. Mutation to prove
  // this can fail: stagingFailed clearing every session's set again.
  it('a write into a blank that fails drops the store and forgets the folder\'s proof, not what other starts set aside: s2 still writes from its own set, and s1 from the rest of its own', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('s1')))
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('s2')))
    expect(_reservedForTest('s1')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    expect(_reservedForTest('s2')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    expect(_blanksForTest().length, 'blanks in the store too').toBeGreaterThan(0)
    // s1's first blank is swapped for another file after it was proven.
    const first = _reservedForTest('s1')[0]
    fs.rmSync(first)
    fs.writeFileSync(first, '')
    expect(writeLocalSessionStatusUrl('s1', 'http://127.0.0.1:1/status?token=t'), 'that write fails').toBe('')
    expect(_blanksForTest(), 'the store is dropped').toEqual([])
    expect(credentialDirHardeningStartsIcacls(stagingDir()), 'the folder\'s proof forgotten').toBe(true)
    expect(_reservedForTest('s2'), 's2\'s set is kept').toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    expect(_reservedForTest('s1'), 'and the rest of s1\'s').toHaveLength(TOKEN_FILES_RESERVED_PER_START - 1)
    expect(writeLocalSessionStatusUrl('s2', 'http://127.0.0.1:1/status?token=t'), 's2 writes from its own set').not.toBe('')
    expect(writeLocalSessionStatusUrl('s1', 'http://127.0.0.1:1/status?token=t'), 's1 writes from the rest of its own').not.toBe('')
    expect(refusedLines(), 'no token refused').toEqual([])
    expect(sessionStartsWithoutTokenFiles('s2')).toBe(false)
  })

  // NIT 1 of the fourth review (a restore after an update). A kept tab sets
  // aside a whole start's seven, but a take-over that succeeds writes one
  // (its status line's address). The other six were left set aside until the
  // blanks' ten minutes ran out, so with N kept tabs started together the
  // batches made about seven blanks a tab instead of one. They go back to
  // the store as soon as the take-over has written its file
  // (launch-bindings.ts takeOverKeptLaunch), and a start's mark of having
  // gone without its files is kept, so its tab still says it. Mutations to
  // prove this can fail: no give-back; a give-back that forgets the mark
  // (forgetSessionTokenFiles in its place).
  it('a kept tab\'s take-over writes one file and the other six of its set go back to the store at once, to be taken by another start; the mark of a start without its files is kept', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('k1')))
    expect(_reservedForTest('k1')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    // The take-over's one write: its status line's address.
    expect(writeLocalSessionStatusUrl('k1', 'http://127.0.0.1:1/status?token=t'), 'written from its set').not.toBe('')
    const inStore = _blanksForTest().length
    giveBackSessionTokenFiles('k1')
    expect(_reservedForTest('k1'), 'nothing left set aside for it').toEqual([])
    expect(_blanksForTest(), 'the six are back in the store').toHaveLength(inStore + TOKEN_FILES_RESERVED_PER_START - 1)
    // Another start takes them from the store, with no batch made for it.
    const seen = h.calls.length
    expect(reserveStartTokenFilesNow({ sessionId: 'o1', tokenFiles: TOKEN_FILES_RESERVED_PER_START }), 'taken from what is back').toBe(true)
    expect(h.calls.length - seen, 'no run for it').toBe(0)
    // Nothing set aside any more: a give-back again changes nothing.
    giveBackSessionTokenFiles('k1')
    expect(_blanksForTest()).toHaveLength(inStore - 1)
  })

  it('a give-back keeps the mark of a start that went without its token files, so its tab still says so; the session\'s own end clears it', async () => {
    learnPairAtStart()
    h.conductorOn = false
    h.shapeFor = (t) => (samePath(t, stagingDir()) ? { entries: [EVERYONE_FULL], refuseWrites: true } : { entries: [USERS_READ_INHERITED] })
    armSpawnFoldersAhead()
    const start = startTokenFiles('f1')
    expect(reserveStartTokenFilesNow(start)).toBe(false)
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, start))
    expect(startWithoutTokenFiles('f1')).toBe(true)
    giveBackSessionTokenFiles('f1')
    expect(startWithoutTokenFiles('f1'), 'the mark stays').toBe(true)
    forgetSessionTokenFiles('f1')
    expect(startWithoutTokenFiles('f1'), 'the session\'s end clears it').toBe(false)
  })

  // NIT 3 of the fourth review (a failure that was only logged). A start
  // that holds its whole set can still have its own write into one of its
  // blanks fail: the blank was changed after its proof, or an open or write
  // error. Its hooks or its MCP config are then not written, and it starts
  // without them with nothing on its tab, as before round 2's rule ("no
  // start launches without hooks or tools with no word on its tab"). The
  // two files the app's hooks and tools come from are marked when they fail
  // (a separate mark from the batch's, so the rest of its writes still go);
  // a failed status line address falls back to file delivery, and a failed
  // switch to the helper leaves the file as it was (the session stays on the
  // gateway's hooks and the loopback MCP server), so neither is marked.
  // Mutations to prove this can fail: injectHooks not marking its failure;
  // the MCP config's write not marking its failure; the status line's write
  // marking its failure; a switch to the helper marking its failure; a mark
  // that makes the rest of the session's writes refuse; a mark not cleared
  // at the session's end or at the next start of the tab.
  for (const [which, index, marked] of [
    ['its hooks', 1, true],
    ['its MCP config', 2, true],
    ['its status line\'s address', 0, false],
  ] as const) {
    it(`a start that holds its whole set whose own write of ${which} fails: ${marked ? 'its tab is told it started without the app tools' : 'its status line falls back to file delivery and its tab says nothing'}, and the rest of its files are written`, async () => {
      h.mcpPort = 4242
      learnPairAtStart()
      armSpawnFoldersAhead()
      await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('s1')))
      expect(_reservedForTest('s1')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
      expect(startWithoutTokenFiles('s1')).toBe(false)
      // Its blank for that write is swapped for another file after it was proven.
      const blank = _reservedForTest('s1')[index]
      fs.rmSync(blank)
      fs.writeFileSync(blank, '')
      spawnWriters('s1')
      expect(startWithoutTokenFiles('s1'), `told on the tab: ${marked}`).toBe(marked)
      expect(sessionStartsWithoutTokenFiles('s1')).toBe(marked)
      expect(h.warned.filter((w) => w.includes('secure write of')), 'logged, by file').toHaveLength(1)
      expect(refusedLines(), 'it was a failed write, not a refused one').toEqual([])
      const written = (f: string): boolean => fs.existsSync(path.join(claudeDir(), f))
      expect(written('ccc-status-s1.url'), 'its status line\'s address').toBe(index !== 0)
      expect(written('mcp-s1.json'), 'its MCP config').toBe(index !== 2)
      expect(fs.readFileSync(path.join(claudeDir(), 'settings-s1.json'), 'utf8').includes('hook-secret'), 'its hooks').toBe(index !== 1)
      // The mark is not the batch's: the rest of its writes are not refused.
      expect(_reservedForTest('s1'), 'what it did not use is still its own').toHaveLength(TOKEN_FILES_RESERVED_PER_START - 3)
      if (!marked) return
      // The session's end clears it, and so does the next start of the tab.
      forgetSessionTokenFiles('s1')
      expect(startWithoutTokenFiles('s1'), 'its end').toBe(false)
    })
  }

  // A write that failed is the same wherever the app runs; the batch's mark
  // can only be made on Windows once main has armed the step. Mutation to
  // prove this can fail: startWithoutTokenFiles false before main has armed
  // it again (`if (!armed) return false`).
  it('a mark a writer made is read whether or not main armed the step: a failed write is the same off Windows', () => {
    expect(startWithoutTokenFiles('u1')).toBe(false)
    markStartWithoutAppFiles('u1')
    expect(startWithoutTokenFiles('u1'), 'unarmed').toBe(true)
    forgetSessionTokenFiles('u1')
    expect(startWithoutTokenFiles('u1')).toBe(false)
  })

  it('a failed switch of a started session\'s hooks to the helper leaves the file as it was and is not a start without the app tools; the next start of a tab marked for a failed hooks write clears the mark', async () => {
    h.mcpPort = 4242
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('s1')))
    spawnWriters('s1')
    expect(startWithoutTokenFiles('s1')).toBe(false)
    const settingsFile = path.join(claudeDir(), 'settings-s1.json')
    const before = fs.readFileSync(settingsFile, 'utf8')
    // The next blank it would take is swapped after its proof: the switch is not written.
    const blank = _reservedForTest('s1')[0]
    fs.rmSync(blank)
    fs.writeFileSync(blank, '')
    expect(switchHooksToHelper({ settingsPath: settingsFile, sessionId: 's1', target: helperTarget(), onSwitched: () => {} })).toBe('not-written')
    expect(fs.readFileSync(settingsFile, 'utf8'), 'the file is as it was: the session stays on the gateway\'s hooks').toBe(before)
    expect(startWithoutTokenFiles('s1'), 'nothing is lost, so nothing is said').toBe(false)
    // A failed hooks write at a start, then the tab's Restart: a new start clears the mark.
    const blank2 = _reservedForTest('s1')[0]
    fs.rmSync(blank2)
    fs.writeFileSync(blank2, '')
    injectHooks({ sessionId: 's1', settingsPath: settingsFile, port: 1, secret: 'hook-secret-2', cwd: root, homeDir: home })
    expect(startWithoutTokenFiles('s1'), 'a hooks write that failed').toBe(true)
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('s1')))
    expect(startWithoutTokenFiles('s1'), 'its Restart is a new start: the mark is cleared').toBe(false)
  })

  // NIT 4 of the third review: the start is counted among those waiting
  // before its first look at the store, so the batch that look starts is sized
  // to it. Mutation to prove this can fail: waiting.set after the first reserveNow.
  it('the first batch a start asks for is sized to that start: twenty files from an empty store are made in one batch', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    const seen = h.calls.length
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, { sessionId: 'z1', tokenFiles: 20 }))
    expect(_reservedForTest('z1')).toHaveLength(20)
    expect(h.calls.slice(seen).filter((c) => c.argv.includes('/inheritance:d')).length, 'one batch').toBe(1)
  })

  // NIT 3 of the third review: a batch of up to sixty-four blanks is made
  // with synchronous calls, on the main thread, after the folder's proof;
  // it is noted, by its number alone, so freeze tracking names a stall in it.
  // Mutation to prove this can fail: the creation loop not noted.
  it('the blanks of a batch are made and checked as noted main-thread operations, by their number alone', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    ops.labels.length = 0
    await drive(hardenSpawnFoldersAhead())
    expect(ops.labels.filter((l) => l.startsWith('make of '))).toEqual([`make of ${BLANKS_TARGET} blanks`])
    expect(ops.labels.filter((l) => l.startsWith('check of '))).toEqual([`check of ${BLANKS_TARGET} blanks`])
  })

  // NIT 2 of the fourth review: the rest of a batch's synchronous file work
  // (the staging folder looked at, the blanks that expired and the ones an
  // earlier run left removed: an lstat and an unlink each, under real-time
  // scanning) runs on the main thread too, in the turn of the write or the
  // start that started the batch. Noted by number alone, so freeze tracking
  // names a stall in it. An earlier run's blank is found by name; this run's
  // own are tracked, so they are not looked at again. Mutations to prove
  // this can fail: the look at the folder not noted; the tidy not noted; the
  // sweep reading this run's own blanks again (the label then counts them).
  it('the tidy before a batch is a noted main-thread operation, by its number alone: the folder looked at, the blanks that expired and the ones an earlier run left, this run\'s own not looked at again', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    ops.labels.length = 0
    await drive(hardenSpawnFoldersAhead())
    expect(ops.labels.filter((l) => l.includes('staging folder')), 'the folder looked at').toEqual(['look at the staging folder'])
    expect(ops.labels.filter((l) => l.startsWith('tidy of ')), 'nothing to tidy at the first batch').toEqual([])
    // An earlier run's leftovers: two older than an hour, one younger (another copy of the app's, which is left).
    const left = [1, 2].map((i) => path.join(stagingDir(), `tok-4242-${'ab'.repeat(8)}-${i}.blank`))
    const young = path.join(stagingDir(), `tok-4243-${'cd'.repeat(8)}-0.blank`)
    for (const f of [...left, young]) fs.writeFileSync(f, '')
    const twoHoursAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000
    for (const f of left) fs.utimesSync(f, twoHoursAgo, twoHoursAgo)
    vi.advanceTimersByTime(TEN_MINUTES)
    ops.labels.length = 0
    await drive(hardenSpawnFoldersAhead())
    // BLANKS_TARGET expired, three of an earlier run looked at.
    expect(ops.labels.filter((l) => l.startsWith('tidy of ')), 'the expired and the earlier run\'s, by number').toEqual([`tidy of ${BLANKS_TARGET + 3} blanks`])
    expect(ops.labels.filter((l) => l.includes('staging folder'))).toEqual(['look at the staging folder'])
    expect(left.map((f) => fs.existsSync(f)), 'the old ones are removed').toEqual([false, false])
    expect(fs.existsSync(young), 'a younger one is left').toBe(true)
    expect(ops.labels.every((l) => !l.includes(path.sep) && !l.includes(root)), 'no path in any label').toBe(true)
  })

  // The orchestrator's rule for review round 2: no start launches without its
  // token files because the store ran dry; only a batch that FAILED leaves it
  // without them, and then its tab says so. Mutations to prove this can
  // fail: a failed batch not marking the start (no startedWithout.add); a
  // marked start's writes not refused (takeBlankFor ignoring the mark).
  it('a start whose batch fails starts without its token files: none is written for it, even into a blank to hand later; the log says why once; a later start of the tab, the batch working, has them all', async () => {
    learnPairAtStart()
    h.conductorOn = false
    h.shapeFor = (t) => (samePath(t, stagingDir()) ? { entries: [EVERYONE_FULL], refuseWrites: true } : { entries: [USERS_READ_INHERITED] })
    armSpawnFoldersAhead()
    const start = startTokenFiles('f1')
    expect(reserveStartTokenFilesNow(start), 'none to hand: the start is held').toBe(false)
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, start))
    expect(startWithoutTokenFiles('f1')).toBe(true)
    expect(sessionStartsWithoutTokenFiles('f1')).toBe(true)
    const said = h.warned.filter((w) => w.includes('Session f1 starts without the app\'s hooks and tools'))
    expect(said, 'the log says why, once').toHaveLength(1)
    expect(said[0]).toContain('the batch of owner-only files failed')
    // The staging folder is put right; blanks are made for another start.
    h.shapeFor = null
    forgetHardenedDir(stagingDir())
    h.folders.clear()
    await drive(reserveSessionTokenFiles('g1', 1))
    expect(_blanksForTest().length, 'blanks to hand').toBeGreaterThan(0)
    expect(writeLocalSessionStatusUrl('f1', 'http://127.0.0.1:1/status?token=t'), 'still none for f1').toBe('')
    expect(fs.existsSync(path.join(claudeDir(), 'ccc-status-f1.url'))).toBe(false)
    // Its Restart: a new start of the tab, whose batch works.
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, startTokenFiles('f1')))
    expect(startWithoutTokenFiles('f1')).toBe(false)
    expect(_reservedForTest('f1')).toHaveLength(TOKEN_FILES_RESERVED_PER_START)
    expect(writeLocalSessionStatusUrl('f1', 'http://127.0.0.1:1/status?token=t')).not.toBe('')
  })

  // Mutation to prove this can fail: the hold ends with the folders' work
  // (hardenSpawnFoldersAhead not waiting for the start's own files).
  it('the hold ends once the start\'s own files are set aside, not when the folders are done: a start needing more than one batch waits for the next', async () => {
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    await drive(hardenSpawnFoldersAhead())
    expect(spawnFoldersWantHardeningAhead(), 'the folders are done').toBe(false)
    const need = _blanksForTest().length + 64 + 20
    await drive(hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS, { sessionId: 'big', tokenFiles: need }))
    expect(_reservedForTest('big'), 'all of them, from two batches').toHaveLength(need)
    expect(startWithoutTokenFiles('big')).toBe(false)
  })

  // Mutation to prove this can fail: a batch that has not settled within the
  // bound waited out (no 'late' branch: the start would wait on runs that do
  // not answer, for as long as they take).
  it('a start waits for its token files at most TOKEN_FILES_WAIT_MS (30 s, six run limits): a batch not settled by then counts as failed, and the work runs on to its own end', async () => {
    expect(TOKEN_FILES_WAIT_MS).toBe(30 * 1000)
    expect(TOKEN_FILES_WAIT_MS).toBe(6 * ICACLS_TIMEOUT_MS)
    h.conductorOn = false
    learnPairAtStart()
    armSpawnFoldersAhead()
    // No run is answered (the test answers none): the batch does not settle.
    const late = reserveSessionTokenFiles('w1', TOKEN_FILES_RESERVED_PER_START, 20)
    await new Promise((r) => setTimeout(r, 60))
    expect(await late, 'counted as failed').toBe(false)
    expect(sessionStartsWithoutTokenFiles('w1')).toBe(true)
    expect(h.warned.filter((w) => w.includes('Session w1 starts without') && w.includes('no batch of owner-only files was ready within'))).toHaveLength(1)
    // The batch goes on; once it lands, the next start has its files at once.
    await drive(prepareSessionStagingDir())
    expect(reserveStartTokenFilesNow(startTokenFiles('w2'))).toBe(true)
  })

  // NIT 5 of the second review. Mutation to prove this can fail: each call
  // its own run (prepareHelpWorkspaceAhead with no join).
  it('two Ask Conductor starts at once share one making of the help folder: one run, joined, and the start then finds it ready, starting none', async () => {
    learnPairAtStart()
    const resources = fs.mkdtempSync(path.join(root, 'help-res-'))
    armSpawnFoldersAhead()
    const first = prepareHelpWorkspaceAhead(resources, { appVersion: '1.0.0' })
    const second = prepareHelpWorkspaceAhead(resources, { appVersion: '1.0.0' })
    expect(second, 'joined').toBe(first)
    await drive(Promise.all([first, second]))
    expect(mainThreadRuns(() => expect(ensureHelpWorkspace(resources, { appVersion: '1.0.0', atSessionStart: true })).toBe(helpWorkspaceDir(resources))), 'ready: none').toBe(0)
    expect(h.warned.filter((w) => w.includes('help folder')), 'no refusal').toEqual([])
  })
})

describe.runIf(process.platform === 'win32')('the other steps of a session start run no icacls on the main thread once armed (planning #579 review)', () => {
  /** The source with its comments removed. */
  const code = (rel: string): string => fs.readFileSync(path.join(__dirname, '../../../src/main', rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1'))
    .join('\n')
  /** A function's body, from its declaration to the next top-level function. */
  const body = (src: string, decl: string): string => {
    const at = src.indexOf(decl)
    expect(at, decl).toBeGreaterThan(-1)
    const next = src.indexOf('\nfunction ', at + decl.length)
    const nextExport = src.indexOf('\nexport function ', at + decl.length)
    const end = Math.min(...[next, nextExport].filter((i) => i > -1))
    return src.slice(at, end)
  }

  // Mutation to prove this can fail: setupProfileLinks or buildHomeLinks
  // hardening a profile's folder with hardenCredentialDir again.
  it('a profile\'s folders, as a session start refreshes them, go through hardenProfileFolder, never hardenCredentialDir', () => {
    const src = code('account-profiles.ts')
    const setup = body(src, 'export function setupProfileLinks(')
    const build = body(src, 'function buildHomeLinks(')
    expect(setup).toContain('hardenProfileFolder(home)')
    expect(build).toContain('hardenProfileFolder(claudeDir)')
    expect(setup + build).not.toContain('hardenCredentialDir(')
  })

  // Mutation to prove this can fail: hardenProfileFolder always hardening on
  // the main thread (hardenCredentialDir whatever main armed).
  it('a profile\'s folder not known owner-only: made owner-only off the thread, the start going on meanwhile; one the sign-in folder rule passed this run, or the memo knows: nothing at all; unarmed: on the main thread, as before', async () => {
    learnPairAtStart()
    const resources = fs.mkdtempSync(path.join(root, 'res-'))
    const home = path.join(resources, 'account-profiles', 'p1')
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
    _setRootsForTest({ resourcesDir: resources, sharedRoot: claudeDir() })
    try {
      // Unarmed: as before.
      expect(mainThreadRuns(() => hardenProfileFolder(home)), 'unarmed: on the main thread').toBeGreaterThan(0)
      armSpawnFoldersAhead()
      // Not known owner-only: off the thread.
      const claude = path.join(home, '.claude')
      expect(mainThreadRuns(() => hardenProfileFolder(claude)), 'armed: none on the main thread').toBe(0)
      await turns(3)
      expect(h.pending.length, 'its hardening began off the thread').toBeGreaterThan(0)
      await drive(hardenCredentialDirOffThread(claude, { readBackAfterWrite: true }))
      expect(credentialDirHardeningStartsIcacls(claude), 'and proved it').toBe(false)
      // The memo knows it: nothing.
      let seen = h.calls.length
      hardenProfileFolder(claude)
      await turns(3)
      expect(h.calls.length - seen, 'the memo: no run').toBe(0)
      // A passing verdict of the sign-in folder rule this run: nothing, even
      // with the memo lapsed.
      vi.advanceTimersByTime(TEN_MINUTES)
      _setCredentialFolderRuleForTest((dirs) => dirs.map((dir) => ({ dir, ok: true, detail: '' })))
      await checkProfileCredentialFolders('p1')
      expect(credentialDirHardeningStartsIcacls(home), 'the memo has lapsed').toBe(true)
      seen = h.calls.length
      hardenProfileFolder(home)
      hardenProfileFolder(claude)
      await turns(3)
      expect(h.calls.length - seen, 'the rule\'s verdict: no run').toBe(0)
    } finally {
      _setCredentialFolderRuleForTest(null)
      _setRootsForTest(null)
    }
  })

  // Mutation to prove this can fail: ensureAskMod hardening its folder on the
  // main thread whatever main armed (no startWorkOffThreadOnly branch).
  it('the Ask Conductor mod\'s folder not proven at its launch: that launch goes without the mod, with no icacls on the main thread; it is made owner-only off the thread, and the next launch has the mod, starting none', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    const resources = fs.mkdtempSync(path.join(root, 'ask-res-'))
    expect(mainThreadRuns(() => expect(ensureAskMod(resources, '1.0.0'), 'without the mod').toBeNull()), 'none on the main thread').toBe(0)
    expect(h.warned.filter((w) => w.includes('starts without the mod this time'))).toHaveLength(1)
    await drive(hardenCredentialDirOffThread(askModDir(resources), { readBackAfterWrite: true }))
    expect(mainThreadRuns(() => expect(ensureAskMod(resources, '1.0.0'), 'with the mod').toBe(askModDir(resources))), 'none on the main thread').toBe(0)
  })

  // Mutations to prove this can fail: ensureHelpWorkspace at a session start
  // hardening (or rebuilding) the folder on the main thread whatever main
  // armed (no offThreadOnly branch); prepareHelpWorkspaceAhead doing nothing;
  // pty:spawn not waiting for it, or not asking ensureHelpWorkspace as a
  // session start's.
  it('the help folder at an Ask Conductor start: not made ready ahead, the start is refused with no icacls on the main thread; made ready ahead off the thread (rebuilt when a session wrote in it), the start finds it ready and starts none', async () => {
    learnPairAtStart()
    const resources = fs.mkdtempSync(path.join(root, 'help-res-'))
    armSpawnFoldersAhead()
    expect(mainThreadRuns(() => expect(() => ensureHelpWorkspace(resources, { appVersion: '1.0.0', atSessionStart: true })).toThrow()), 'refused, none on the main thread').toBe(0)
    expect(h.warned.filter((w) => w.includes('the help folder was not made ready ahead of the start'))).toHaveLength(1)
    await drive(prepareHelpWorkspaceAhead(resources, { appVersion: '1.0.0' }))
    expect(mainThreadRuns(() => expect(ensureHelpWorkspace(resources, { appVersion: '1.0.0', atSessionStart: true })).toBe(helpWorkspaceDir(resources))), 'ready: none').toBe(0)
    // A session wrote into it: the next start's work ahead rebuilds it, off the thread.
    fs.writeFileSync(path.join(helpWorkspaceDir(resources), 'planted.md'), 'x')
    expect(mainThreadRuns(() => expect(() => ensureHelpWorkspace(resources, { appVersion: '1.0.0', atSessionStart: true })).toThrow()), 'not exact: refused, none on the main thread').toBe(0)
    await drive(prepareHelpWorkspaceAhead(resources, { appVersion: '1.0.0' }))
    expect(fs.existsSync(path.join(helpWorkspaceDir(resources), 'planted.md')), 'rebuilt').toBe(false)
    expect(mainThreadRuns(() => expect(ensureHelpWorkspace(resources, { appVersion: '1.0.0', atSessionStart: true })).toBe(helpWorkspaceDir(resources))), 'none').toBe(0)
    // Elsewhere than a session start (the boot call, the help panel's path), as before.
    fs.writeFileSync(path.join(helpWorkspaceDir(resources), 'planted.md'), 'x')
    expect(ensureHelpWorkspace(resources, { appVersion: '1.0.0' })).toBe(helpWorkspaceDir(resources))
    // pty:spawn waits for the work ahead once the runs there have ended, and
    // asks as a session start.
    const handlers = code('ipc/pty-handlers.ts')
    expect(handlers).toMatch(/if \(ended && startWorkOffThreadOnly\(\)\) await waitAtMost\(prepareHelpWorkspaceAhead\(resourcesDir, /)
    expect(handlers).toContain('ensureHelpWorkspace(resourcesDir, { appVersion: app.getVersion(), atSessionStart: true })')
    expect(handlers.indexOf('prepareHelpWorkspaceAhead(resourcesDir'), 'before the rebuild').toBeLessThan(handlers.indexOf('ensureHelpWorkspace(resourcesDir, { appVersion'))
    // The renderer's ask for the folder, just ahead of an Ask Conductor
    // start, the same once armed.
    const cli = body(code('ipc/cli-handlers.ts'), 'export function registerCliHandlers(')
    expect(cli).toMatch(/if \(startWorkOffThreadOnly\(\)\) \{\s*await prepareHelpWorkspaceAhead\(resourcesDir, \{ appVersion: app\.getVersion\(\) \}\)\s*return ensureHelpWorkspace\(resourcesDir, \{ appVersion: app\.getVersion\(\), atSessionStart: true \}\)/)
  })

  // planning #579 review: the line saying a session launched without the
  // canvas plugin is not said once per run. Mutation to prove this can fail:
  // log it once per process (the first build of this lane).
  it('sessions launched without the canvas plugin are said, at most once a minute, with how many', async () => {
    learnPairAtStart()
    armSpawnFoldersAhead()
    const resources = h.resources
    h.resources = path.join(root, 'not-a-folder')
    fs.writeFileSync(h.resources, '')
    try {
      const said = (): string[] => h.warned.filter((w) => w.includes('without it; it is made ready off the main thread'))
      expect(ensureCanvasPlugin()).toBeNull()
      expect(ensureCanvasPlugin()).toBeNull()
      expect(said(), 'once within the minute').toHaveLength(1)
      vi.advanceTimersByTime(60 * 1000)
      expect(ensureCanvasPlugin()).toBeNull()
      expect(said(), 'again a minute on').toHaveLength(2)
      expect(said()[1], 'with the count since the last line').toContain('2 session starts')
      await drive(ensureCanvasPluginOffThread())
    } finally {
      h.resources = resources
    }
  })
})

// What turns all of this on in the app is one line of index.ts. The cases
// above arm the step themselves, and the pty:spawn suite fakes this module,
// so without this check main could stop arming it (a bad merge, a tidy-up)
// with every case still green and the fix off in the product.
// Mutations to prove this can fail: delete the call; comment it out; move it
// after registerPtyHandlers(getWindow), or after the start's createWindow().
describe('main arms it at start', () => {
  it('index.ts calls armSpawnFoldersAhead() once, at start, before the first window and before the pty handlers are registered', () => {
    /** The source with its comments removed, so a commented-out line fails. */
    const code = fs.readFileSync(path.join(__dirname, '../../../src/main/index.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1'))
      .join('\n')
    expect(code).toMatch(/import \{ armSpawnFoldersAhead \} from '\.\/spawn-folders-ahead'/)
    expect(code.split('armSpawnFoldersAhead()').length, 'called once').toBe(2)
    const ready = code.indexOf('app.whenReady().then(() => {')
    const armed = code.indexOf('armSpawnFoldersAhead()')
    const firstWindow = code.indexOf('createWindow()', ready)
    const ptyHandlers = code.indexOf('registerPtyHandlers(getWindow)')
    expect(ready).toBeGreaterThan(-1)
    expect(firstWindow).toBeGreaterThan(-1)
    expect(ptyHandlers).toBeGreaterThan(-1)
    expect(armed, 'at start').toBeGreaterThan(ready)
    expect(armed, 'before the first window').toBeLessThan(firstWindow)
    expect(armed, 'before the pty handlers are registered').toBeLessThan(ptyHandlers)
  })
})

describe.runIf(process.platform !== 'win32')('off Windows nothing is done ahead', () => {
  it('nothing is wanted, even once armed, and the off-thread step is the same chmod as the main-thread one', async () => {
    armSpawnFoldersAhead()
    expect(spawnFoldersWantHardeningAhead()).toBe(false)
    expect(credentialDirHardeningStartsIcacls(claudeDir())).toBe(false)
    expect(await hardenCredentialDirOffThread(claudeDir(), { readBackAfterWrite: true })).toBe(true)
    expect(h.calls).toEqual([])
  })
})
