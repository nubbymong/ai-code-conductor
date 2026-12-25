// The Agent Canvas plugin — the agent-side half of the product (P6 seed).
//
// The VM transcript (2026-08-13) showed the canvas failing as a PRODUCT while
// every tool call technically worked: the agent pasted 37KB of HTML inline
// (11 minutes in the approval prompt), the user had to say "repush to canvas",
// and nobody knew the loop. The MCP provides verbs; this plugin provides the
// workflow, so the user never has to know a tool name — the superpowers
// lesson: smoothness lives in a skill, not in plumbing.
//
// Delivery: a Claude Code plugin directory materialized under
// `<resourcesDir>/canvas-plugin/` (the statusline-script pattern — embedded
// content, CCC-owned location, rewritten each app run) and passed to the CLI
// per session via `--plugin-dir`. Session-scoped by construction: nothing is
// written to the user's ~/.claude, and external `claude` runs are untouched.

import * as fs from 'fs'
import * as path from 'path'
import { atomicWriteSecure, hardenCredentialDir, hardenCredentialDirOffThread, mkdirOnce, mkdirSecure, realFolderId } from '../account-profiles'
import { getResourcesDirectory } from '../ipc/setup-handlers'
import { logWarn } from '../debug-logger'
import { pluginFileTexts, VISION_SKILL } from './canvas-plugin-text'
import { skillsSwitchedOff } from '../conductor-tools-switch'

/**
 * Exactly what this tree may contain, relative to the plugin root — and, for
 * the files, exactly what they must CONTAIN, as the bytes themselves.
 *
 * One table, read by both the writer and the verifier. That is the point: the
 * expected content is not a second copy that can drift from what is written,
 * it is the same `Buffer` object, so it is not possible to change what lands on
 * disk without changing what the integrity check demands.
 */
// The text is canvas-plugin-text.ts's, given a page by its path (this computer: the agent writes the file and passes the path); a
// session on another machine is sent the same files with the page given as text (PARI42 PR 6, D45).
interface OwnedTree {
  folder: string
  files: ReadonlyArray<readonly [rel: string, bytes: Buffer]>
  /** Every directory we create, parents first. `''` is the plugin root itself: it is in the list so the ROOT is verified to be a
   *  real directory too; a symlink swapped in at the root passes a `readdir`-only check happily. */
  dirs: readonly string[]
}

function ownedTree(folder: string, off: readonly string[]): OwnedTree {
  const files = pluginFileTexts('path', off).map(([rel, text]) => [rel, Buffer.from(text, 'utf8')] as const)
  const dirs = ['', ...new Set(files.flatMap(([rel]) => {
    const parts = rel.split('/').slice(0, -1)
    return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
  }))]
  return { folder, files, dirs }
}

// A start takes the tree that fits the switches of that moment: the whole plugin, or the one without the browser skill while Vision is
// off. Each has a folder of its own, so a switch never changes the files a running session was started with.
const WHOLE = ownedTree('canvas-plugin', [])
const WITHOUT_VISION = ownedTree('canvas-plugin-no-vision', [VISION_SKILL])
const treeNow = (): OwnedTree => (skillsSwitchedOff().includes(VISION_SKILL) ? WITHOUT_VISION : WHOLE)

/** The plugin's skills, each by its folder name with its SKILL.md bytes: the
 *  very Buffers the integrity check below demands, never a second copy.
 *  WP2 PR 4, P4.1: the realm staging (codex-realm-skills.ts) writes and
 *  verifies exactly these, and the instruction text (codex-guidance.ts)
 *  names them. */
export interface CanvasSkillFile {
  name: string
  bytes: Buffer
  /** The skill's frontmatter description, folded to one line. */
  description: string
}

/** The frontmatter `description: >` block of a SKILL.md, folded to one line. */
function skillDescription(md: string): string {
  const lines = md.split('\n')
  const at = lines.findIndex((l) => /^description:\s*>?\s*$/.test(l))
  if (at < 0) return ''
  const out: string[] = []
  for (let i = at + 1; i < lines.length && /^\s+\S/.test(lines[i]); i++) out.push(lines[i].trim())
  return out.join(' ')
}

/** Every skill the app has, whatever the switches say. */
export function canvasSkillFiles(): ReadonlyArray<CanvasSkillFile> {
  return WHOLE.files
    .filter(([rel]) => /^skills\/[^/]+\/SKILL\.md$/.test(rel))
    .map(([rel, bytes]) => ({ name: rel.split('/')[1], bytes, description: skillDescription(bytes.toString('utf8')) }))
}

/**
 * The exact directory listing each owned directory must have, DERIVED from the
 * two tables above rather than written out a second time.
 *
 * It was a hand-maintained literal. That is one list too many: adding a skill
 * meant editing three places, and forgetting the third would not fail loudly —
 * either the tree would be judged impure on every single spawn (a wipe and
 * rebuild before every session, for the life of the app), or, if the literal
 * were the more permissive one, an unexpected entry would be tolerated in a
 * directory whose whole purpose is that nothing unexpected lives there. Deriving
 * it means the writer, the verifier and the listing cannot disagree.
 */
function expectedListing(tree: OwnedTree): Array<[string, Set<string>]> {
  const byDir = new Map<string, Set<string>>(tree.dirs.map((d) => [d, new Set<string>()]))
  const add = (rel: string) => {
    const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
    const name = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel
    byDir.get(parent)?.add(name)
  }
  for (const dir of tree.dirs) if (dir !== '') add(dir)
  for (const [rel] of tree.files) add(rel)
  return [...byDir.entries()]
}

/** `O_NOFOLLOW` where the platform has it (POSIX). Windows has no equivalent
 *  open flag — there the `lstat` below is what refuses a link, and the DACL
 *  applied at creation is what stops one being planted in the first place. */
const O_NOFOLLOW = (fs.constants as { O_NOFOLLOW?: number }).O_NOFOLLOW ?? 0

/**
 * True when `file` is a real, unlinked file whose bytes are EXACTLY `expected`.
 *
 * Content, not shape. The check this replaces compared directory entry names
 * and `isFile()` and never opened anything, so overwriting SKILL.md IN PLACE
 * left the tree "pristine" forever: the memo handed the same path back to every
 * later spawn and the planted bytes were fed to every session for the life of
 * the app process (proven — 25 consecutive `ensureCanvasPlugin()` calls, planted
 * bytes still there, only a restart healing it). SKILL.md is not inert data:
 * its frontmatter `description` enters the model's context with no user or model
 * action, and `allowed-tools` is a frontmatter key the CLI parses — so "a file
 * exists at this path" was never the property worth verifying.
 *
 * Link-safe in one pass. `lstat` rejects a symlink outright (`isFile()` is false
 * for a link under lstat — unlike the `statSync` this replaces, which followed
 * it and let content be edited from outside the tree indefinitely), and then the
 * bytes are read from a SINGLE descriptor, opened `O_NOFOLLOW` where that
 * exists and re-checked with `fstat` on that same descriptor. Whatever is
 * compared is whatever that one descriptor points at, so a swap between the
 * check and the read cannot get a different file compared than the one read.
 *
 * A hardlink needs no rule of its own: it shares the inode, so an edit through
 * the attacker's name changes the bytes compared here and the tree is rebuilt.
 */
function fileHasExactly(file: string, expected: Buffer): boolean {
  let fd: number | undefined
  try {
    if (!fs.lstatSync(file).isFile()) return false
    fd = fs.openSync(file, fs.constants.O_RDONLY | O_NOFOLLOW)
    const st = fs.fstatSync(fd)
    // Size first: it makes the common mismatch cheap, and it stops a hostile
    // multi-gigabyte replacement being read into memory only to be rejected.
    if (!st.isFile() || st.size !== expected.length) return false
    const buf = Buffer.alloc(expected.length)
    let read = 0
    while (read < expected.length) {
      const n = fs.readSync(fd, buf, read, expected.length - read, null)
      if (n <= 0) break
      read += n
    }
    return read === expected.length && buf.equals(expected)
  } catch {
    return false
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd) } catch { /* best-effort */ } }
  }
}

/** True when the tree on disk is EXACTLY what we wrote — no extra entry at any
 *  level, and both owned files byte-for-byte ours. A plugin root auto-loads
 *  `hooks/`, `.mcp.json`, `commands/` and `agents/`, so one unexpected entry is
 *  unapproved code execution in every session spawned afterwards; and one
 *  rewritten SKILL.md steers every one of them. Any mismatch is treated
 *  identically — the tree is wiped and rebuilt from these constants. */
function treeIsPristine(pluginDir: string, tree: OwnedTree): boolean {
  for (const [rel, allowed] of expectedListing(tree)) {
    let entries: string[]
    try {
      entries = fs.readdirSync(path.join(pluginDir, rel))
    } catch {
      return false
    }
    if (entries.length !== allowed.size) return false
    for (const entry of entries) if (!allowed.has(entry)) return false
  }
  for (const [rel, bytes] of tree.files) {
    if (!fileHasExactly(path.join(pluginDir, rel), bytes)) return false
  }
  for (const rel of tree.dirs) {
    try {
      if (!fs.lstatSync(path.join(pluginDir, rel)).isDirectory()) return false
    } catch {
      return false
    }
  }
  return true
}

/** The trees made in this run, by their folder's path. */
const ensured = new Set<string>()

/**
 * 2.1.3-beta.35: once main has armed the session start's work
 * ahead of its spawn (spawn-folders-ahead.ts, Windows only), a tree that is
 * not ready when ensureCanvasPlugin is asked is never rebuilt on the main
 * thread: every rebuild makes each folder owner-only with icacls, and a
 * session start must start none there. The rebuild runs off the main thread
 * instead (ensureCanvasPluginOffThread, joined when one runs already), and
 * this session launches without the plugin, as it does when the tree cannot
 * be made; the next one finds it ready. Unarmed (a test, POSIX), the rebuild
 * runs here as it always did.
 */
let rebuildOffThreadOnly = false
/** The line saying sessions launched without it: at most once a minute, with
 *  how many did since the last one (ensureCanvasPlugin is not told which
 *  session asks, so it counts them), so a later launch without it is never
 *  silent for long. */
const WITHOUT_PLUGIN_LOG_EVERY_MS = 60 * 1000
/** When that line was last logged (performance.now()), or null. */
let withoutPluginLoggedAt: number | null = null
/** Launches without it not yet in a line. */
let withoutPluginUnlogged = 0

/** Main has armed the session start's work ahead (Windows): from now on the
 *  tree is rebuilt off the main thread only. */
export function rebuildCanvasPluginOffThreadOnly(): void {
  rebuildOffThreadOnly = true
}

/**
 * Materialize the plugin under the resources dir and return its path for
 * `--plugin-dir`, or null when it could not be written or a folder of it was
 * not the one its rebuild made (rebuildSteps). The session then launches
 * without it: the plugin is a convenience, never a spawn blocker.
 *
 * The directory is WIPED and rewritten first, every app run.
 *
 * That is not tidiness, it is the security property. A Claude Code plugin root
 * loads by convention `hooks/hooks.json`, `.mcp.json`, `commands/`, `agents/`
 * and `skills/` — so pointing `--plugin-dir` at a directory CCC does not fully
 * control turns it into an execution surface: adversarial review (2026-08-14)
 * noted that an agent with nothing but file-write could drop a `hooks/` entry
 * there and get unapproved command execution in every later session, surviving
 * app restarts. Nothing but the owned files below may live in this tree, and
 * the cheapest way to guarantee that is to not carry anything forward.
 *
 * Only SUCCESS is memoised: caching a failure would disable the workflow skill
 * for the rest of the app's life after one transient AV lock or a resources dir
 * that was not ready at first spawn.
 */
export function ensureCanvasPlugin(): string | null {
  try {
    // The path is recomputed every call, never read back off the memo: once
    // `setResourcesDirectory` moved the resources dir, a remembered path kept
    // the OLD tree being handed to `--plugin-dir` — including in the one case
    // where it matters most, a user moving their resources precisely to leave a
    // compromised location behind. A new path is a tree not made in this run.
    const tree = treeNow()
    const pluginDir = path.join(getResourcesDirectory(), tree.folder)
    // VERIFIED on every call, not memoised into a one-time wipe. The memo made
    // the wipe run once per app process, so a hooks entry planted after the
    // first spawn was loaded by every session for the rest of the run — hours or
    // days in a desktop app people leave open (adversarial review round 2). The
    // check is a few readdirs and small file reads on the spawn path; a tree
    // that is not exactly ours, down to the bytes, is rebuilt from nothing.
    if (ensured.has(pluginDir) && treeIsPristine(pluginDir, tree)) return pluginDir
    ensured.delete(pluginDir)
    if (rebuildOffThreadOnly) {
      void ensureCanvasPluginOffThread()
      withoutPluginUnlogged++
      const now = performance.now()
      if (withoutPluginLoggedAt === null || now - withoutPluginLoggedAt < 0 || now - withoutPluginLoggedAt >= WITHOUT_PLUGIN_LOG_EVERY_MS) {
        logWarn(`[canvas-plugin] the canvas plugin was not ready for ${withoutPluginUnlogged === 1 ? 'a session start, which launches' : `${withoutPluginUnlogged} session starts, which launch`} without it; it is made ready off the main thread for the next one`)
        withoutPluginLoggedAt = now
        withoutPluginUnlogged = 0
      }
      return null
    }
    const steps = rebuildSteps(pluginDir, tree)
    for (let r = steps.next(); !r.done; r = steps.next(hardenCredentialDir(r.value)));
    ensured.add(pluginDir)
    return pluginDir
  } catch (err) {
    logWarn(`[canvas-plugin] could not materialize the canvas plugin: ${String(err)}`)
    return null
  }
}

/**
 * The rebuild, in its order: the tree wiped, then each owned folder made and
 * made owner-only before anything is made inside it, then the owned files.
 * Each folder to make owner-only is handed out (yielded), and the rebuild goes
 * on only once it is handed back whether that took, so the synchronous
 * rebuild (ensureCanvasPlugin) and the one that hardens off the main thread
 * (ensureCanvasPluginOffThread) are one sequence and cannot differ in order.
 *
 * A folder it could not make owner-only is logged and the rebuild goes on:
 * that folder keeps whatever access its parent grants.
 *
 * It throws, so the session starts without the plugin (the caller answers
 * null and memoises nothing), whenever a folder of the tree is not one it
 * made itself:
 *   - a folder it could not make: each is made once, not recursively (a
 *     parent that is gone is not made again from below it) and not over
 *     anything already there (right after the removal, nothing should be),
 *     so each folder below the root is made under a parent that this
 *     rebuild made, once that parent's hardening has answered;
 *   - a folder that is not, by the time its hardening answers or once the
 *     files are written, the folder this rebuild made (its file identity,
 *     never a link's): an answer about another folder at that path says
 *     nothing about this one.
 */
function* rebuildSteps(pluginDir: string, tree: OwnedTree): Generator<string, void, boolean> {
  // CCC-owned tree: anything already here is not ours (or is a stale copy
  // from an older version) and does not get to survive.
  fs.rmSync(pluginDir, { recursive: true, force: true })
  // The resources folder it sits in, made when it is not there yet. That is
  // the user's folder, above the tree; the tree's own folders are made below,
  // one at a time.
  mkdirSecure(path.dirname(pluginDir))
  /** Each folder of the tree, root first, with the identity it had when this
   *  rebuild made it. */
  const made: Array<[dir: string, id: string]> = []
  for (const rel of tree.dirs) {
    const dir = path.join(pluginDir, rel)
    const id = mkdirOnce(dir)
    // Owner-only, explicitly, and parents first so each child is created
    // under an already-restricted parent rather than inheriting and being
    // fixed up afterwards: mkdirSecure/atomicWriteSecure refuse planted
    // symlinks but do NOT restrict permissions unless asked, so this tree
    // would otherwise land 0755/0644 on POSIX and on whatever the resources
    // dir happens to grant on Windows. SKILL.md is instruction content fed to
    // the agent every session — its integrity is the whole point.
    if (!(yield dir)) {
      logWarn(`[canvas-plugin] could not restrict permissions on ${dir}; it keeps whatever access its parent grants`)
    }
    if (realFolderId(dir) !== id) throw new Error(`${dir} is no longer the folder this rebuild made`)
    made.push([dir, id])
  }
  for (const [rel, bytes] of tree.files) {
    atomicWriteSecure(path.join(pluginDir, rel), bytes, 0o600)
  }
  // Last, before the caller hands the tree out (`ensured`): every folder, the
  // root first, is still the one this rebuild made.
  for (const [dir, id] of made) {
    if (realFolderId(dir) !== id) throw new Error(`${dir} is no longer the folder this rebuild made`)
  }
}

/** The rebuilds under way off the main thread, by folder, which a second call joins. */
const rebuildingOffThread = new Map<string, Promise<string | null>>()

/**
 * ensureCanvasPlugin with each folder made owner-only off the main thread
 * (hardenCredentialDirOffThread): the same check of the
 * tree, the same rebuild in the same order (rebuildSteps), the same answer
 * and the same memo. For a session start to await before its spawn
 * (spawn-folders-ahead.ts), whose own ensureCanvasPlugin then finds the tree
 * ready and hardens nothing on the main thread; a tree that is not exactly
 * ours by then is rebuilt there, as before. Never rejects.
 *
 * Each folder is hardened without the read that would prove a folder it
 * wrote (`readBackAfterWrite: false`), so this asks icacls exactly what the
 * synchronous rebuild asks: nothing reads that memo for these folders (the
 * spawn checks the tree, not the memo, and a rebuild makes new folders).
 *
 * Two starts asking at once (tabs restored together) share one rebuild: a
 * second rebuild would wipe the tree under the first one's hardening.
 */
export function ensureCanvasPluginOffThread(): Promise<string | null> {
  const failed = (err: unknown): null => {
    logWarn(`[canvas-plugin] could not materialize the canvas plugin: ${String(err)}`)
    return null
  }
  let tree: OwnedTree
  let pluginDir: string
  try {
    tree = treeNow()
    pluginDir = path.join(getResourcesDirectory(), tree.folder)
  } catch (err) {
    return Promise.resolve(failed(err))
  }
  const running = rebuildingOffThread.get(pluginDir)
  if (running) return running
  const run = (async (): Promise<string | null> => {
    try {
      if (ensured.has(pluginDir) && treeIsPristine(pluginDir, tree)) return pluginDir
      ensured.delete(pluginDir)
      const steps = rebuildSteps(pluginDir, tree)
      for (let r = steps.next(); !r.done; r = steps.next(await hardenCredentialDirOffThread(r.value, { readBackAfterWrite: false })));
      ensured.add(pluginDir)
      return pluginDir
    } catch (err) {
      return failed(err)
    }
  })()
  rebuildingOffThread.set(pluginDir, run)
  void run.then(() => { if (rebuildingOffThread.get(pluginDir) === run) rebuildingOffThread.delete(pluginDir) })
  return run
}

/** Whether the plugin was materialized in this run for the resources folder
 *  set now: the memo ensureCanvasPlugin answers from (it checks the tree
 *  itself at the spawn). Starts nothing and never throws. */
export function canvasPluginMaterialized(): boolean {
  try {
    return ensured.has(path.join(getResourcesDirectory(), treeNow().folder))
  } catch {
    return false
  }
}

/** Test seam. */
export function _resetCanvasPluginForTest(): void {
  ensured.clear()
  rebuildingOffThread.clear()
  rebuildOffThreadOnly = false
  withoutPluginLoggedAt = null
  withoutPluginUnlogged = 0
}
