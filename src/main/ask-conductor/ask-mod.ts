// The Ask Conductor mod's folder (2.1.3-beta.34, the approved "Ask Conductor
// with mods" v2, canvas 5811407c): a Claude Code plugin of one hooks module
// that gives the Ask Conductor session its own look (the AICC mark in the
// welcome, the Conducting spinner word, the Ask Conductor placeholder) and a
// live band and two read-only panes fed by the Conductor MCP server's
// app_state tool (mod/register.mjs, mod/view.mjs).
//
// Scoped to that one session: pty:spawn rebuilds the folder right before an
// Ask Conductor launch on Claude Code on this computer and marks the launch
// (ask-sessions.ts); the spawn hands Claude Code the folder in that session's
// environment alone (providers/claude/spawn.ts, CLAUDE_CODE_PLUGIN_DIRS).
// Nothing is written to the user's Claude Code folder, and no other session
// is handed it.
//
// Rebuilt from nothing before every such launch, as the help folder is
// (help-workspace.ts): everything in it goes (links removed as links, never
// followed), then the app's own files are written into an owner-only folder
// and read back. Claude Code writes into a plugin folder it watches (its
// type files), and a session could write there too; none of that reaches the
// next launch. A folder that cannot be rebuilt gives no mod: Ask Conductor
// then starts as it did before, plain, with nothing said (the mod is a look,
// never a reason not to start).
//
// Claude Code before ASK_MOD_MIN_CLAUDE_CODE gets no mod either: the welcome,
// placeholder and cell-raster places the mod draws on are in that build's
// own plugin types (2.1.337) and not proven before it, so an older Claude
// Code runs plain Ask Conductor, with no error. Which Claude Code that is,
// is main's last reading when that already takes the mod (a fresh reading
// starts beside the launch, none waits for it, and it updates main's reading
// for the next launch); only a version main does not know, or knows to be
// older, is read afresh and waited for (askModAhead), bounded, while the
// launch waits for the help folder's runs to end.
import * as fs from 'fs'
import * as path from 'path'
import { atomicWriteSecure, credentialDirHardeningStartsIcacls, hardenCredentialDir, hardenCredentialDirOffThread, mkdirSecure } from '../account-profiles'
import { startWorkOffThreadOnly } from '../start-off-thread'
import { removeNoFollow } from '../help-workspace'
import { logWarn } from '../debug-logger'
import { peekClaudeCliVersion, probeClaudeCliVersion } from '../claude-cli-version'
import { ASK_MOD_FOLDERS, askModAllowed, askModFiles } from './ask-mod-files'

export { ASK_MOD_MIN_CLAUDE_CODE, ASK_MOD_NAME, askModAllowed, askModAppModule, askModAppVersion, askModFiles } from './ask-mod-files'

const FOLDERS = ASK_MOD_FOLDERS

/** The mod's folder in a resources folder. */
export function askModDir(resourcesDir: string): string {
  return path.join(resourcesDir, 'ask-mod')
}

/** True when a file's bytes are exactly `expected` (a real file, not a link). */
function fileIs(file: string, expected: Buffer): boolean {
  try {
    const st = fs.lstatSync(file)
    if (!st.isFile() || st.size !== expected.length) return false
    return fs.readFileSync(file).equals(expected)
  } catch {
    return false
  }
}

/** True when `dir` holds exactly the mod's folders and files, byte for byte. */
function holdsTheMod(dir: string, files: ReadonlyArray<readonly [string, Buffer]>): boolean {
  try {
    const top = fs.readdirSync(dir).sort()
    if (top.join('/') !== [...FOLDERS].sort().join('/')) return false
    for (const f of FOLDERS) {
      const st = fs.lstatSync(path.join(dir, f))
      if (!st.isDirectory() || st.isSymbolicLink()) return false
      const want = files.filter(([rel]) => path.dirname(rel) === f).map(([rel]) => path.basename(rel)).sort()
      if (fs.readdirSync(path.join(dir, f)).sort().join('/') !== want.join('/')) return false
    }
  } catch {
    return false
  }
  return files.every(([rel, bytes]) => fileIs(path.join(dir, rel), bytes))
}

/** A failure as the log may hold it: a file system error by its code, never
 *  a message (it names the path). */
function failureForLog(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  if (typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code)) return code
  if (err instanceof Error && /reparse point/.test(err.message)) return 'a link or junction where a folder should be'
  return err instanceof Error && err.message === NOT_THE_MOD ? NOT_THE_MOD : 'an unexpected error'
}

const NOT_THE_MOD = 'the folder is not the mod\'s own files after a rebuild'

/** How long an Ask Conductor launch waits, at most, for the work ahead of
 *  its mod (askModAhead); past it the launch goes on with what main knew. */
export const ASK_MOD_AHEAD_WAIT_MS = 3000

export interface AskModAheadDeps {
  /** A fresh reading of Claude Code's version (joins one running). */
  probe: () => Promise<string | null>
  /** Main's last reading. */
  peek: () => string | null
  mkdir: (dir: string) => void
  harden: (dir: string, opts: { readBackAfterWrite: boolean }) => Promise<boolean>
  waitMs: number
}

function aheadDeps(): AskModAheadDeps {
  return { probe: probeClaudeCliVersion, peek: peekClaudeCliVersion, mkdir: mkdirSecure, harden: hardenCredentialDirOffThread, waitMs: ASK_MOD_AHEAD_WAIT_MS }
}

/**
 * The work ahead of an Ask Conductor launch's mod, off the main thread and
 * bounded (ASK_MOD_AHEAD_WAIT_MS), which pty:spawn runs beside its wait for
 * the help folder's runs to end:
 *  - Claude Code's version. One main already knows to take the mod is used
 *    as it is, with no wait: a fresh reading (probeClaudeCliVersion, joining
 *    a probe already running) starts all the same and nothing waits for it,
 *    so main's reading is current for the next launch (a roll-back below the
 *    floor while the app runs is judged then). One main does not know, or
 *    knows to be older, is read afresh and waited for: a Claude Code the
 *    start-up probe has not read yet, or one updated since, is judged by
 *    what is installed now. Past the wait, or with no answer, main's last
 *    reading; unknown still means plain Ask Conductor;
 *  - for a Claude Code that takes the mod, its folder made and hardened to
 *    its owner off the main thread (hardenCredentialDirOffThread, with the
 *    read that proves it), so ensureAskMod's own hardening, on the main
 *    thread, finds it proven and starts no icacls. Past the wait, once main
 *    has armed it (Windows, planning #579), ensureAskMod starts no icacls
 *    either: that launch goes without the mod; unarmed it hardens the folder
 *    itself, as before.
 * Resolves to the version to judge the mod by. Never rejects.
 */
export async function askModAhead(resourcesDir: string, given?: AskModAheadDeps): Promise<string | null> {
  let deps: AskModAheadDeps
  try { deps = given ?? aheadDeps() } catch { return null }
  // An object, not a variable: the reading lands from inside the closure.
  const got: { fresh: string | null } = { fresh: null }
  const read = (async () => {
    try { got.fresh = await deps.probe() } catch { got.fresh = null }
  })()
  const hardenIt = async (): Promise<void> => {
    try {
      const dir = askModDir(resourcesDir)
      deps.mkdir(dir)
      await deps.harden(dir, { readBackAfterWrite: true })
    } catch { /* ensureAskMod hardens it itself */ }
  }
  let known: string | null = null
  try { known = deps.peek() } catch { known = null }
  // A version main already knows to take the mod hardens at once and waits
  // for no reading (`read` never rejects: it runs on and lands in main's
  // cache for the next launch); otherwise the launch waits for the fresh
  // reading, and the folder is hardened once that one says it takes the mod.
  const takesIt = askModAllowed(known)
  const ahead = takesIt ? hardenIt() : read.then(() => (askModAllowed(got.fresh) ? hardenIt() : undefined))
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, deps.waitMs)
    ;(timer as { unref?: () => void }).unref?.()
  })
  try {
    await Promise.race([takesIt ? ahead : Promise.all([read, ahead]), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (takesIt) return known
  if (got.fresh !== null) return got.fresh
  try { return deps.peek() } catch { return null }
}

/**
 * The mod's folder for one Ask Conductor launch on Claude Code on this
 * computer: rebuilt and returned when that Claude Code takes the mod, else
 * null (plain Ask Conductor, nothing rebuilt). `appVersion`: the running
 * app's, for the welcome.
 */
export function askModForLaunch(
  o: { claudeVersion: string | null; resourcesDir: string; appVersion?: string },
  build: (resourcesDir: string, appVersion: string) => string | null = ensureAskMod,
): string | null {
  if (!askModAllowed(o.claudeVersion)) return null
  return build(o.resourcesDir, o.appVersion ?? '')
}

/**
 * Rebuild the mod's folder from nothing and return it, or null when it
 * could not be (logged by its code): the launch then has no mod.
 */
export function ensureAskMod(resourcesDir: string, appVersion = ''): string | null {
  const dir = askModDir(resourcesDir)
  try {
    mkdirSecure(dir)
    // 2.1.3-beta.35 (planning #579): once main has armed it (Windows), a
    // session start runs no icacls on the main thread. A folder the work
    // ahead (askModAhead) did not prove in time is made owner-only off the
    // thread for the next launch, and this one starts without the mod.
    if (startWorkOffThreadOnly() && credentialDirHardeningStartsIcacls(dir)) {
      void hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
      logWarn('[ask-mod] the Ask Conductor mod\'s folder was not made owner-only ahead of the start; Ask Conductor starts without the mod this time, and the folder is made owner-only off the main thread for the next one')
      return null
    }
    hardenCredentialDir(dir)
    for (const name of fs.readdirSync(dir)) removeNoFollow(path.join(dir, name))
    const files = askModFiles(appVersion)
    for (const f of FOLDERS) fs.mkdirSync(path.join(dir, f))
    for (const [rel, bytes] of files) atomicWriteSecure(path.join(dir, rel), bytes, 0o600)
    if (!holdsTheMod(dir, files)) throw new Error(NOT_THE_MOD)
    return dir
  } catch (err) {
    logWarn(`[ask-mod] the Ask Conductor mod could not be written: ${failureForLog(err)}; Ask Conductor starts without it`)
    return null
  }
}
