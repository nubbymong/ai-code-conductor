// src/main/claude-backup.ts
// One-time safety snapshot of the user's REAL Claude config, taken before the
// multi-account feature touches anything, so their settings can be got back.
// It holds no sign-in: the sign-in file is not copied, and the identity file is
// written without its token fields. Claude Code keeps the sign-in itself. At
// start, a snapshot an earlier version made is brought to the same.
// Strictly READ-ONLY on the real home: it only reads OUT of ~/.claude(.json)
// into a separate backup dir, never writes/deletes the source.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { logInfo, logWarn } from './debug-logger'
import { getResourcesDirectory } from './ipc/setup-handlers'
import { mkdirSecure, hardenCredentialDir, stripIdentityTokens, atomicWriteSecure, proveFolderOffThread, rewriteWithoutTokenFields } from './account-profiles'
import type { SaveRequest } from './offthread-save'

/** Claude Code's sign-in file: never copied into the snapshot. */
const SIGN_IN_FILE = '.credentials.json'

/** Where backups live: a CCC-managed dir SEPARATE from account-profiles/account-homes
 *  (the feature never writes here), so a feature bug cannot touch the backup. */
function backupRoot(resourcesDir?: string): string {
  return path.join(resourcesDir ?? getResourcesDirectory(), 'claude-config-backups')
}

/**
 * Take a ONE-TIME snapshot of the real Claude config. Idempotent: if the initial
 * backup already exists, it is left untouched (we never overwrite the original
 * pre-feature snapshot). Writes ~/.claude.json without its token fields, and
 * copies every REGULAR FILE directly inside ~/.claude/ but the sign-in file
 * (NOT the big subdirs projects/memory/etc -- those are shared junction targets
 * the feature never destructively writes). Returns the backup dir path, or null
 * if nothing was backed up. Params injectable for tests.
 */
export function backupRealClaudeOnce(opts?: { homeDir?: string; resourcesDir?: string }): string | null {
  const home = opts?.homeDir ?? os.homedir()
  const root = backupRoot(opts?.resourcesDir)
  const dest = path.join(root, 'initial')
  // `initial/` only ever appears via the atomic rename at the END of a fully
  // successful snapshot, so its presence (not a bare half-written dir) is the
  // 'backup done' marker. A crashed/partial attempt leaves only `initial.tmp`,
  // which we clear + retry below.
  if (fs.existsSync(dest)) return null

  const staging = path.join(root, 'initial.tmp')
  try {
    // The staging path is fixed and predictable, and the user's own settings are
    // written into it. A crashed prior attempt leaves a REAL dir here; a reparse
    // point is a plant redirecting the copy into attacker space. Refuse before
    // rmSync, so we never recurse a `force` delete THROUGH a junction into
    // someone else's tree, and never copy through it.
    let stagingLink = false
    try { stagingLink = fs.lstatSync(staging).isSymbolicLink() } catch { /* absent */ }
    if (stagingLink) throw new Error(`staging path ${staging} is a reparse point, not a real directory`)
    // Clear any stale staging dir from a prior crashed attempt so we start clean.
    fs.rmSync(staging, { recursive: true, force: true })
    mkdirSecure(staging)
    // mkdirSecure refuses a reparse point; it does NOT set a DACL. Without this
    // the snapshot inherits the resources dir's ACL -- on a user-chosen folder
    // that is typically Users:(RX) + Authenticated Users:(M) over the user's
    // settings and identity.
    hardenCredentialDir(backupRoot(opts?.resourcesDir))
    hardenCredentialDir(staging)

    const present: string[] = []

    // 1) ~/.claude.json (the global identity). One that is there and cannot be
    //    read fails the attempt, so it is tried again.
    let identity: string | null = null
    try { identity = fs.readFileSync(path.join(home, '.claude.json'), 'utf8') } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'EISDIR') throw e
    }
    if (identity !== null) {
      // 'wx': fail if the destination already exists, so a link planted at the
      // staging leaf cannot capture the write. The staging dir is freshly
      // mkdirSecure'd, so the dest never legitimately pre-exists.
      fs.writeFileSync(path.join(staging, '.claude.json'), stripIdentityTokens(identity), { flag: 'wx', mode: 0o600 })
      present.push('.claude.json')
    }

    // 2) top-level regular files in ~/.claude/ (settings.json, etc.)
    const claudeDir = path.join(home, '.claude')
    if (fs.existsSync(claudeDir)) {
      const destClaude = path.join(staging, '.claude')
      // mkdirSecure, not a bare mkdir: a junction pre-planted at staging/.claude
      // would copy the user's files into attacker space just as a junction on
      // `staging` would.
      mkdirSecure(destClaude)
      hardenCredentialDir(destClaude)
      for (const ent of fs.readdirSync(claudeDir, { withFileTypes: true })) {
        if (!ent.isFile()) continue // skip projects/memory/etc subdirs (large; never destructively written)
        if (ent.name === SIGN_IN_FILE) continue
        try {
          // COPYFILE_EXCL: as 'wx' above (plain copyFileSync follows a link).
          fs.copyFileSync(path.join(claudeDir, ent.name), path.join(destClaude, ent.name), fs.constants.COPYFILE_EXCL)
          present.push(`.claude/${ent.name}`)
        } catch (e) {
          logWarn(`[backup] skip ${ent.name}: ${e}`)
        }
      }
    }

    // Record what was captured so a reader can tell a complete snapshot from an
    // (impossible-now) empty one, and write it INSIDE the staging dir.
    fs.writeFileSync(
      path.join(staging, '.backup-complete.json'),
      JSON.stringify({ capturedAt: Date.now(), present }, null, 2),
    )

    // Atomic publish: rename staging -> initial only now that every copy succeeded.
    fs.renameSync(staging, dest)
    // The rename gives the directory a new name, so re-assert: a Windows DACL
    // follows the inode, but an explicit re-harden also covers the POSIX chmod
    // and costs nothing on the one boot this runs.
    hardenCredentialDir(dest)
    logInfo(`[backup] initial Claude config snapshot written to ${dest} (files: ${present.length})`)
    return dest
  } catch (e) {
    // Leave NO `initial/` behind so the next boot retries. Clear the staging dir.
    try { fs.rmSync(staging, { recursive: true, force: true }) } catch { /* best-effort */ }
    logWarn(`[backup] initial snapshot failed (non-fatal, will retry next boot): ${e}`)
    return null
  }
}

/** Whether each of `folders` is there as a plain folder, never a link. */
async function plainFolders(folders: string[]): Promise<boolean> {
  try {
    const found = await Promise.all(folders.map((folder) => fs.promises.lstat(folder)))
    return found.every((stat) => stat.isDirectory())
  } catch { return false }
}

/** What a snapshot an earlier version made still holds of a sign-in, in `initial/`
 *  and in a left-over `initial.tmp`: the sign-in file is removed by its exact path,
 *  then an identity file that still holds a token field is written again without
 *  it, as an account's identity copy is (rewriteWithoutTokenFields). Nothing else
 *  of the snapshot changes. Never through a link (each folder down to a file must
 *  be a plain one), and this computer's own sign-in is not touched. Off the main
 *  thread. `deps`: a test passes its own. */
export async function removeSnapshotSignIns(
  resourcesDir?: string,
  deps: { prove?: (dir: string) => Promise<boolean>; save?: (request: SaveRequest) => boolean } = {},
): Promise<{ removed: number; rewritten: number; left: number }> {
  const prove = deps.prove ?? proveFolderOffThread
  let removed = 0
  let rewritten = 0
  let left = 0
  const root = backupRoot(resourcesDir)
  const snapshots: string[] = []
  // Every sign-in file first, before anything here waits on a folder's proof.
  for (const name of ['initial', 'initial.tmp']) {
    const snapshot = path.join(root, name)
    if (!(await plainFolders([root, snapshot]))) continue
    snapshots.push(snapshot)
    const claudeDir = path.join(snapshot, '.claude')
    const file = path.join(claudeDir, SIGN_IN_FILE)
    if (!(await plainFolders([claudeDir]))) continue
    try { await fs.promises.lstat(file) } catch { continue }
    try { await fs.promises.unlink(file); removed++ } catch { left++ }
  }
  for (const snapshot of snapshots) {
    const done = await rewriteWithoutTokenFields(snapshot, {
      save: deps.save,
      prove: () => prove(snapshot),
      now: (text) => {
        mkdirSecure(snapshot)
        atomicWriteSecure(path.join(snapshot, '.claude.json'), text, 0o600)
      },
    })
    if (done === 'rewritten') rewritten++
    else if (done === 'left') left++
  }
  return { removed, rewritten, left }
}
