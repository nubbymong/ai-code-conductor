/**
 * An owner-only copy of the session helper program, for the one case the
 * Windows ssh client cannot start it from where it is (2.1.3-beta.39, lane
 * LEG39, PR 5; ADR-030 probe P2): the app's folder has a letter outside plain
 * ASCII in its name and Windows keeps no plain short name for it
 * (askpass.ts windowsShortPath). The copy is in a folder of plain ASCII, one
 * folder directly under ProgramData for this account, named by a hash of the
 * account and never by its name.
 *
 * Why this can be trusted to be what the installer put there:
 *   - the folder is made owner-only (the app's own rule for folders of
 *     programs, injected as `secure`: owner-only-folders.ts
 *     secureScriptFoldersRule, which reads the rights back and also reads what
 *     is directly inside the folder) before anything is trusted in it, and no
 *     copy is made where that does not pass. ProgramData lets every local
 *     account put a file into a folder made there before its rights are
 *     written, so an entry that another account made first is taken over by
 *     this account or refuses the folder, never accepted as it stands;
 *   - the copy is written whole into a staging file in that folder, checked
 *     against the SHA-256 of the program it came from, and only then moved to
 *     its name (`aicc-helper-<12 hex of that SHA-256>.exe`), so ssh never
 *     starts from a half-written file;
 *   - the copy is checked against that SHA-256 again before each use
 *     (AskpassCopy.check, asked by every lease): one that changed is made
 *     again once, and one that still does not match, or is not a plain file,
 *     is not run: ssh signs in by key, with a note;
 *   - a copy of an older build goes when this build's is in place.
 * The check and ssh's own start are two steps: what stands between them is
 * the folder's owner-only rights, which keep every other account out, and the
 * copy inside it, which no other account owns or can write (the rule above).
 *
 * Nothing here reads or writes a password, a passphrase or a token.
 */
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { copyMatches, retryWhileBusy, sha256File } from '../session-helper/install'

/** A copy's name starts with this, then 12 hex of its SHA-256, then `.exe`. */
export const ASKPASS_COPY_PREFIX = 'aicc-helper-'
const COPY_SUFFIX = '.exe'
const STAGING_PREFIX = '.new-'
const FOLDER_PREFIX = 'aicc-askpass-'
const LOG = '[remote-helper] the owner-only copy of the session helper program for ssh\'s password prompt:'

/**
 * This account's folder for the copy: `<ProgramData>\aicc-askpass-<12 hex>`,
 * where ProgramData is a full drive path of plain ASCII with no space; null
 * where it is not. The hash is of the account's name and profile folder, so
 * two accounts of one computer never share a folder, and the name carries
 * nothing of either.
 */
export function askpassCopyFolder(o: { env: Readonly<Record<string, string | undefined>>; user: string; home: string }): string | null {
  const base = o.env.ProgramData
  if (typeof base !== 'string' || !/^[A-Za-z]:\\[\x21-\x7e]+$/.test(base) || base.includes('..')) return null
  const account = createHash('sha256').update(['aicc-askpass-copy', o.user, o.home].join('\0')).digest('hex').slice(0, 12)
  return path.win32.join(base, `${FOLDER_PREFIX}${account}`)
}

/** A copy in place: its path, and the check before each use (true: it matches). */
export interface AskpassCopy {
  path: string
  check(): Promise<boolean>
}

export interface AskpassCopyDeps {
  /** This account's folder (askpassCopyFolder), or null where there is none. */
  folder: () => string | null
  /** Makes `dir` owner-only and reads its rights back: true when it passed. */
  secure: (dir: string) => Promise<boolean>
  log: (message: string) => void
}

/**
 * The copy of `program` in place, or null (the program or the folder is not
 * there, the folder cannot be made owner-only, the copy does not match): the
 * reason is logged and the caller keeps its own (the folder's name).
 */
export function askpassCopyMaker(d: AskpassCopyDeps): (program: string) => Promise<AskpassCopy | null> {
  return async (program) => {
    try {
      const sha256 = await sha256File(program)
      const dir = d.folder()
      if (dir === null) { d.log(`${LOG} no folder of plain ASCII for it`); return null }
      if (!(await d.secure(dir))) { d.log(`${LOG} its folder could not be made owner-only`); return null }
      const file = path.join(dir, `${ASKPASS_COPY_PREFIX}${sha256.slice(0, 12)}${COPY_SUFFIX}`)
      /** The copy as it should be: true when it matches, made again once when it does not. */
      const place = async (): Promise<boolean> => {
        if (await copyMatches(file, sha256)) return true
        const staged = path.join(dir, `${STAGING_PREFIX}${randomBytes(6).toString('hex')}`)
        try {
          await fs.promises.copyFile(program, staged)
          if (!(await copyMatches(staged, sha256))) return false
          // A file there is replaced; a folder or a link in its place is not (the rename fails).
          await retryWhileBusy(() => fs.promises.rename(staged, file))
          return await copyMatches(file, sha256)
        } catch {
          return false
        } finally {
          await fs.promises.rm(staged, { force: true }).catch(() => { /* removed at the next start */ })
        }
      }
      if (!(await place())) { d.log(`${LOG} it does not match the program it was made from`); return null }
      // An older build's copy, and a staging file a failed copy left, go: only what this module names.
      for (const name of await fs.promises.readdir(dir).catch(() => [] as string[])) {
        const own = (name.startsWith(ASKPASS_COPY_PREFIX) && name.endsWith(COPY_SUFFIX) && name !== path.basename(file)) || name.startsWith(STAGING_PREFIX)
        if (own) await fs.promises.rm(path.join(dir, name), { force: true }).catch(() => { /* one an ssh still runs from: tried at the next start */ })
      }
      return { path: file, check: () => place().catch(() => false) }
    } catch (err) {
      d.log(`${LOG} ${(err as Error).message}`)
      return null
    }
  }
}
