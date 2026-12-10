/**
 * aicc_planning#570 (beta.33 lane V5): a Switch Account that carries the
 * conversation keeps its background workflows resumable.
 *
 * The switch restarts the tab on the new account with `--resume <old id>`.
 * Claude Code then copies the conversation for that account and goes on
 * under a NEW id, so its later writes are under `<new id>`. A workflow
 * keeps its journal in the conversation's companion folder,
 * `<project folder>/<id>/subagents/workflows/<run>/journal.jsonl`, and a
 * resume (`resumeFromRunId`) looks only under the id the session is on now:
 * every run of the old id reported "nothing to resume".
 *
 * So, once the switched session reports its new id, the old companion
 * folder's `subagents/` is copied under `<new id>/subagents/`, in the same
 * project folder of the new account's projects folder:
 *
 *  - Only after a switch that carried a conversation: a launch of the tab on
 *    another account than the one its conversation last ran on, resuming a
 *    conversation by id (`armed`). The first other id the session reports
 *    with its transcript there gets the copy, once. A new id that never
 *    arrives (Claude Code's own question answered with Exit, a crash) means
 *    the copy never runs; a Switch back after such an Exit is a launch on
 *    the account the conversation last ran on, so it arms nothing.
 *  - A session that shows it stayed on the carried id (a prompt while its
 *    last report names that id) is disarmed: no later id (a /clear, a new
 *    conversation) takes the old journals.
 *  - A carry that waits (the new transcript not there yet) is checked again
 *    at a later report, at most CARRY_CHECKS times; a report from another
 *    projects folder is refused once and its folder is not checked again.
 *    The arm, the first answer of each kind that keeps it armed, and every
 *    final answer go to its log (this computer's: the main log).
 *  - A copy, never a link: a junction would let a later delete there reach
 *    the folder it came from. A file already there is never replaced
 *    (the new process may have written its own); a link in the source is
 *    not followed and a link in the destination is never written through.
 *  - Only that conversation's own folder, only inside the projects folder:
 *    an id that is not a plain conversation id, a project folder name that
 *    is not a plain name, and a path that resolves outside the projects
 *    folder are refused.
 *  - A missing companion folder, a companion folder with no `subagents/`
 *    (a conversation that never delegated; an earlier build's layout) and a
 *    missing projects folder each copy nothing.
 *
 * Running workflows ended with the old process; their journals keep what
 * finished, which is what a resume replays.
 *
 * The same rule runs on another machine through the session helper's
 * `journals` script (remote-helper/scripts.ts, scripts-windows.ts), whose
 * folder and ids are read here (transcriptNamed), with two differences of
 * means, not of rule: the scripts walk with no recursion (find's listing; a
 * queue on Windows), so the entry and byte bounds hold them and they have no
 * depth bound, where the walk here recurses and stops at CARRY_MAX_DEPTH;
 * and a script writes each file under a temporary name first and gives it
 * its own name only once it is whole, never replacing one (an exec cut off
 * by its time or a dropped connection must not leave a short file that a
 * later exec keeps).
 *
 * Pure but for the default file steps (nodeCarryFs): the tests run it on a
 * temporary tree. This computer's tabs reach it through
 * local-journal-carries.ts, which gives it the main log; this module imports
 * no logger, so the script tables that read its patterns and bounds
 * (remote-helper/scripts.ts, scripts-windows.ts) load nothing more.
 */
import * as fs from 'fs'
import * as path from 'path'

/** A Claude Code conversation id: a UUID (its transcript's name, the value `--resume` takes). */
export const CONVERSATION_ID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** A project folder's name in a projects folder (Claude Code names one after
 *  its launch folder, every other character a dash): a plain name of
 *  letters, digits, `.`, `_` and `-`, never one starting with a dot (so
 *  never `.` or `..`). */
export const PROJECT_FOLDER_RE = /^(?!\.)[A-Za-z0-9._-]{1,255}$/

/** The most entries one copy walks, the most bytes it copies, and the
 *  deepest folder it enters. Past one the copy stops; what it copied stays.
 *  The depth bound is this computer's (its walk recurses); the scripts'
 *  walks do not recurse, and hold to the other two. */
export const CARRY_MAX_ENTRIES = 20_000
export const CARRY_MAX_BYTES = 512 * 1024 * 1024
export const CARRY_MAX_DEPTH = 16

/** The most checks one switch's carry runs on this computer: a report whose
 *  answer may change (the new transcript not there yet; another projects
 *  folder) keeps it armed for a later report, this many times at most. A
 *  check is a few file reads; the remote exec's own bound is
 *  REMOTE_CARRY_TRIES (remote-helper/journals.ts). */
export const CARRY_CHECKS = 30

/** The file steps a copy takes. `mkdir` makes one folder (never its
 *  parents) and fails with EEXIST when the name is taken; `copyFileExcl`
 *  fails with EEXIST when the destination name is taken, a link included,
 *  so nothing there is replaced or written through. */
export interface CarryFs {
  realpath(p: string): Promise<string>
  lstat(p: string): Promise<{ isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean; size: number }>
  readdir(p: string): Promise<string[]>
  mkdir(p: string): Promise<void>
  copyFileExcl(from: string, to: string): Promise<void>
}

export const nodeCarryFs: CarryFs = {
  realpath: (p) => fs.promises.realpath(p),
  lstat: (p) => fs.promises.lstat(p),
  readdir: (p) => fs.promises.readdir(p),
  mkdir: async (p) => { await fs.promises.mkdir(p) },
  copyFileExcl: (from, to) => fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL),
}

/** What one copy did. `waiting`: the new conversation's transcript is not
 *  in its project folder yet, so nothing was copied and a later report may
 *  copy. */
export type CarryOutcome =
  | { done: 'copied'; files: number; kept: number; skipped: number; failed: number; stopped?: 'entries' | 'bytes' | 'depth' }
  | { done: 'nothing'; why: 'no-projects-folder' | 'no-project-folder' | 'no-companion-folder' | 'no-subagents' | 'unreadable' }
  | { done: 'waiting'; why: 'no-transcript' }
  | { done: 'refused'; why: 'bad-id' | 'same-id' | 'bad-folder' | 'outside-projects' | 'target-not-a-folder' | 'target-unwritable' }

export interface CarryLimits { entries: number; bytes: number; depth: number }
const LIMITS: CarryLimits = { entries: CARRY_MAX_ENTRIES, bytes: CARRY_MAX_BYTES, depth: CARRY_MAX_DEPTH }

const errCode = (e: unknown): string | undefined => (e && typeof e === 'object' ? (e as { code?: unknown }).code as string | undefined : undefined)

/** `p` is strictly inside `root` (both already resolved). */
function inside(root: string, p: string): boolean {
  const rel = path.relative(root, p)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** A real folder there (not a link, not a file). */
async function realFolder(fsx: CarryFs, p: string): Promise<boolean> {
  try {
    const st = await fsx.lstat(p)
    return st.isDirectory() && !st.isSymbolicLink()
  } catch {
    return false
  }
}

/** A plain file there (not a link, not a folder). */
async function plainFile(fsx: CarryFs, p: string): Promise<boolean> {
  try {
    const st = await fsx.lstat(p)
    return st.isFile() && !st.isSymbolicLink()
  } catch {
    return false
  }
}

/** The folder `p`, made when it is not there: `made` or `there` (a real
 *  folder), `not-a-folder` (a link or a file holds the name: never entered),
 *  or `failed`. */
async function folderThere(fsx: CarryFs, p: string): Promise<'made' | 'there' | 'not-a-folder' | 'failed'> {
  try {
    await fsx.mkdir(p)
    return 'made'
  } catch (e) {
    if (errCode(e) !== 'EEXIST') return 'failed'
    return (await realFolder(fsx, p)) ? 'there' : 'not-a-folder'
  }
}

interface Tally { files: number; kept: number; skipped: number; failed: number; entries: number; bytes: number; stopped?: 'entries' | 'bytes' | 'depth' }

/** Copies the tree `from` into the folder `to` (there already), file by
 *  file, never replacing one, never following or writing through a link. */
async function copyTree(fsx: CarryFs, from: string, to: string, depth: number, t: Tally, lim: CarryLimits): Promise<void> {
  if (depth > lim.depth) { t.stopped ??= 'depth'; return }
  let names: string[]
  try {
    names = await fsx.readdir(from)
  } catch {
    t.failed++
    return
  }
  for (const name of [...names].sort()) {
    if (t.stopped) return
    if (++t.entries > lim.entries) { t.stopped = 'entries'; return }
    const src = path.join(from, name)
    const dst = path.join(to, name)
    let st: Awaited<ReturnType<CarryFs['lstat']>>
    try {
      st = await fsx.lstat(src)
    } catch {
      t.failed++
      continue
    }
    if (st.isSymbolicLink()) { t.skipped++; continue }
    if (st.isDirectory()) {
      const there = await folderThere(fsx, dst)
      if (there === 'not-a-folder') { t.skipped++; continue }
      if (there === 'failed') { t.failed++; continue }
      await copyTree(fsx, src, dst, depth + 1, t, lim)
      continue
    }
    if (!st.isFile()) { t.skipped++; continue }
    if (t.bytes + st.size > lim.bytes) { t.stopped = 'bytes'; return }
    try {
      await fsx.copyFileExcl(src, dst)
      t.files++
      t.bytes += st.size
    } catch (e) {
      if (errCode(e) === 'EEXIST') t.kept++
      else t.failed++
    }
  }
}

/**
 * Copies `<projectsRoot>/<folder>/<from>/subagents/` under
 * `<projectsRoot>/<folder>/<to>/subagents/`, by the rules of the module
 * comment, once `<to>.jsonl` is there. Never throws.
 */
export async function carrySubagents(projectsRoot: string, folder: string, from: string, to: string, fsx: CarryFs = nodeCarryFs, lim: CarryLimits = LIMITS): Promise<CarryOutcome> {
  try {
    if (typeof from !== 'string' || typeof to !== 'string' || !CONVERSATION_ID_RE.test(from) || !CONVERSATION_ID_RE.test(to)) return { done: 'refused', why: 'bad-id' }
    if (from.toLowerCase() === to.toLowerCase()) return { done: 'refused', why: 'same-id' }
    if (typeof folder !== 'string' || !PROJECT_FOLDER_RE.test(folder)) return { done: 'refused', why: 'bad-folder' }
    let root: string
    try {
      root = await fsx.realpath(projectsRoot)
    } catch {
      return { done: 'nothing', why: 'no-projects-folder' }
    }
    const project = path.join(root, folder)
    if (!(await realFolder(fsx, project))) return { done: 'nothing', why: 'no-project-folder' }
    if (!(await plainFile(fsx, path.join(project, `${to}.jsonl`)))) return { done: 'waiting', why: 'no-transcript' }
    const fromDir = path.join(project, from)
    if (!(await realFolder(fsx, fromDir))) return { done: 'nothing', why: 'no-companion-folder' }
    const source = path.join(fromDir, 'subagents')
    if (!(await realFolder(fsx, source))) return { done: 'nothing', why: 'no-subagents' }
    if (!inside(root, await fsx.realpath(source))) return { done: 'refused', why: 'outside-projects' }
    const toDir = path.join(project, to)
    const target = path.join(toDir, 'subagents')
    for (const step of [toDir, target]) {
      const there = await folderThere(fsx, step)
      if (there === 'not-a-folder') return { done: 'refused', why: 'target-not-a-folder' }
      // Not made, and nothing holds the name: the folder above refused it (no write access, a full disk).
      if (there === 'failed') return { done: 'refused', why: 'target-unwritable' }
    }
    if (!inside(root, await fsx.realpath(target))) return { done: 'refused', why: 'outside-projects' }
    const t: Tally = { files: 0, kept: 0, skipped: 0, failed: 0, entries: 0, bytes: 0 }
    await copyTree(fsx, source, target, 0, t, lim)
    return { done: 'copied', files: t.files, kept: t.kept, skipped: t.skipped, failed: t.failed, ...(t.stopped ? { stopped: t.stopped } : {}) }
  } catch {
    return { done: 'nothing', why: 'unreadable' }
  }
}

/**
 * The conversation a transcript path names, with its project folder and the
 * projects folder above it: `<projects>/<folder>/<id>.jsonl`, split at
 * either separator (a path from a Windows machine has `\`). Null when the
 * file name is not `<conversation id>.jsonl` or the folder is not a plain
 * project folder name. Untrusted input: a hook's report.
 */
export function transcriptNamed(transcriptPath: unknown): { projects: string; folder: string; id: string } | null {
  if (typeof transcriptPath !== 'string' || transcriptPath.length > 4096) return null
  const parts = transcriptPath.split(/[\\/]/)
  if (parts.length < 3) return null
  const file = parts[parts.length - 1]
  const folder = parts[parts.length - 2]
  if (!file.endsWith('.jsonl')) return null
  const id = file.slice(0, -'.jsonl'.length)
  if (!CONVERSATION_ID_RE.test(id) || !PROJECT_FOLDER_RE.test(folder)) return null
  return { projects: parts.slice(0, -2).join(transcriptPath.includes('\\') && !transcriptPath.includes('/') ? '\\' : '/'), folder, id }
}

/** A launch of a tab, as the carry reads it: the account it runs on (`''`:
 *  this computer's own sign-in), and the conversation it resumes by id. */
export interface CarryLaunch { account: string; resumes: string | null | undefined }

/** One tab's carry, armed by a switch that carried conversation `from`:
 *  whether a check runs now, how many ran, the projects folders a report
 *  came from that were refused (never checked again), and the answers that
 *  kept it armed already logged (each is logged once). */
interface Armed { from: string; busy: boolean; checks: number; refusedFrom: Set<string>; said: Set<string> }

export interface JournalCarryDeps {
  /** The projects folder the tab's launches use (this computer: the shared
   *  `~/.claude/projects` every account's folder links to). */
  projectsRoot: () => string
  fs?: CarryFs
  log?: (msg: string) => void
}

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/**
 * The tabs of this computer: each tab's latest launch's account, the account
 * its conversation last ran on, the id it reported last, and the carry a
 * switch armed. `launched` at every launch of a tab (null for a launch that
 * runs no Claude Code here), `reported` with every transcript path its hooks
 * and status line report, `prompted` at each prompt its hooks report,
 * `forget` when the tab closes.
 */
export class JournalCarries {
  private readonly accounts = new Map<string, string>()
  /** The account of the launch that last reported a conversation it runs:
   *  every report but a switched launch's report of the id it carries,
   *  which Claude Code may name before it goes on under a new one. */
  private readonly ranOn = new Map<string, string>()
  private readonly lastId = new Map<string, string>()
  private readonly armed = new Map<string, Armed>()
  constructor(private readonly deps: JournalCarryDeps) {}

  /** Whether a carry is armed for the tab (tests, diagnostics). */
  isArmed(sessionId: string): boolean { return this.armed.has(sessionId) }

  /** beta.34 S2.1.2 (planning #307 phase 3): whether each per-tab store
   *  holds `sessionId`, for the teardown ledger only
   *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
  storesForTest(sessionId: string): Readonly<Record<string, boolean>> {
    return { accounts: this.accounts.has(sessionId), ranOn: this.ranOn.has(sessionId), lastId: this.lastId.has(sessionId), armed: this.armed.has(sessionId) }
  }

  launched(sessionId: string, launch: CarryLaunch | null): void {
    // The account the conversation last ran on; a tab with no report yet: its launch before.
    const before = this.ranOn.get(sessionId) ?? this.accounts.get(sessionId)
    this.armed.delete(sessionId)
    this.lastId.delete(sessionId)
    if (!launch) { this.accounts.delete(sessionId); this.ranOn.delete(sessionId); return }
    this.accounts.set(sessionId, launch.account)
    if (before === undefined || before === launch.account) return
    if (typeof launch.resumes !== 'string' || !CONVERSATION_ID_RE.test(launch.resumes)) return
    this.armed.set(sessionId, { from: launch.resumes, busy: false, checks: 0, refusedFrom: new Set(), said: new Set() })
    this.deps.log?.(`[journals] ${sessionId}: switched account on conversation ${launch.resumes}; its workflow journals go under the new id it reports`)
  }

  /** The tab reported the transcript it is on. A promise of what the copy
   *  did when this report ran one; null when it ran none. Never rejects. */
  reported(sessionId: string, transcriptPath: string): Promise<CarryOutcome> | null {
    const account = this.accounts.get(sessionId)
    if (account === undefined) return null
    const named = transcriptNamed(transcriptPath)
    if (!named) return null
    this.lastId.set(sessionId, named.id)
    const a = this.armed.get(sessionId)
    const onCarried = a !== undefined && sameId(named.id, a.from)
    if (!onCarried) this.ranOn.set(sessionId, account)
    if (!a || a.busy || onCarried || a.refusedFrom.has(named.projects)) return null
    a.busy = true
    a.checks++
    const fsx = this.deps.fs ?? nodeCarryFs
    return (async (): Promise<CarryOutcome> => {
      let outcome: CarryOutcome
      try {
        const root = this.deps.projectsRoot()
        let same = false
        try { same = path.relative(await fsx.realpath(root), await fsx.realpath(named.projects)) === '' } catch { same = false }
        outcome = same ? await carrySubagents(root, named.folder, a.from, named.id, fsx) : { done: 'refused', why: 'outside-projects' }
      } catch {
        outcome = { done: 'nothing', why: 'unreadable' }
      }
      // A report that may be followed by a better one keeps the carry armed, CARRY_CHECKS times at most.
      const outside = outcome.done === 'refused' && outcome.why === 'outside-projects'
      const again = outcome.done === 'waiting' || outside
      const words = describeOutcome(outcome)
      let gaveUp = false
      if (this.armed.get(sessionId) === a) {
        if (outside) a.refusedFrom.add(named.projects)
        if (again && a.checks < CARRY_CHECKS) a.busy = false
        else { this.armed.delete(sessionId); gaveUp = again }
      }
      // Every final answer; an answer that keeps it armed once (a waiting carry is checked at each status line).
      if (!again || gaveUp || !a.said.has(words)) {
        a.said.add(words)
        this.deps.log?.(`[journals] ${sessionId}: ${a.from} -> ${named.id}: ${words}${gaveUp ? `; gave up after ${a.checks} checks` : ''}`)
      }
      return outcome
    })()
  }

  /** The tab's hooks reported a prompt. When its last report names the
   *  carried id, Claude Code stayed on that conversation: no later id takes
   *  its journals, and that is the account it runs on. */
  prompted(sessionId: string): void {
    const a = this.armed.get(sessionId)
    const id = this.lastId.get(sessionId)
    const account = this.accounts.get(sessionId)
    if (!a || id === undefined || account === undefined || !sameId(id, a.from)) return
    this.armed.delete(sessionId)
    this.ranOn.set(sessionId, account)
    this.deps.log?.(`[journals] ${sessionId}: stayed on conversation ${a.from} after the switch; nothing to carry`)
  }

  forget(sessionId: string): void {
    this.accounts.delete(sessionId)
    this.ranOn.delete(sessionId)
    this.lastId.delete(sessionId)
    this.armed.delete(sessionId)
  }
}

/** One log line's words for an outcome. */
export function describeOutcome(o: CarryOutcome): string {
  if (o.done === 'copied') return `copied ${o.files} file(s), kept ${o.kept} already there, skipped ${o.skipped}, failed ${o.failed}${o.stopped ? `, stopped at its ${o.stopped} bound` : ''}`
  return `${o.done} (${o.why})`
}
