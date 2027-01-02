// #879: what the config.toml files a new Codex session reads say of its effort and approver, so that a launch line
// can leave out a -c Codex warns about. Codex's own layering, read on the safe side: a key may be left to the
// account's file alone, and a project's .codex/config.toml (from the start folder up to the folder that holds .git)
// with another value keeps it on the line. Codex counts a project's file only in a folder the user trusts; the app
// does not judge that, so an untrusted project's file keeps a key on the line too. A file that is there and cannot be
// read or understood keeps both. These reads run on the main thread, so a folder that is not on a local drive (a
// network share can hold a call until it times out), or cannot be resolved (a drive whose server is gone), is not
// looked at, and keeps both. Where the account's file gives neither key, no project folder is looked at.
import fs from 'node:fs'
import path from 'node:path'
import { codexFileChoices, type CodexFileChoices } from './settings'
import { isLocalAbsolutePath, sameDirectory } from './rollout-lookup'
import { SANDBOX_SMALL_FILE_MAX } from './discovery'

/** What a path leads to; undefined where there is nothing; null where that cannot be told. */
function statOf(file: string): fs.Stats | null | undefined {
  try {
    return fs.statSync(file)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? undefined : null
  }
}

/** A file's text; undefined where there is none; null where there is one this cannot read. */
function textOf(file: string): string | null | undefined {
  const stat = statOf(file)
  if (!stat) return stat
  // The bound the other small files of the CLI's own folders are read under (the account's file among them).
  if (!stat.isFile() || stat.size > SANDBOX_SMALL_FILE_MAX) return null
  try { return fs.readFileSync(file, 'utf8') } catch { return null }
}

/** The start folder and its parents up to the project root, as Codex finds it by default: the first whose `.git`
 *  is a file, or a folder that holds HEAD; one that cannot be looked at is passed by. With none, the start folder
 *  alone. */
function foldersToRoot(start: string): string[] {
  const up: string[] = []
  for (let dir = start; ; dir = path.dirname(dir)) {
    up.push(dir)
    const git = statOf(path.join(dir, '.git'))
    if (git && (!git.isDirectory() || statOf(path.join(dir, '.git', 'HEAD')))) return up
    if (path.dirname(dir) === dir) return [start]
  }
}

/** The project folders of a start: by the folder's name as written and as it resolves (a link, a junction); null
 *  where it cannot be resolved, or resolves to a network share: neither is looked into. */
function projectFolders(cwd: string): string[] | null {
  const written = path.resolve(cwd)
  let real: string
  try { real = fs.realpathSync.native(written) } catch { return null }
  if (!isLocalAbsolutePath(real)) return null
  return real === written ? foldersToRoot(written) : [...new Set([...foldersToRoot(written), ...foldersToRoot(real)])]
}

/** The effort and approver a session started in `cwd` with the Codex folder `home` would take from files. */
export function codexStartFilesSay(home: string | undefined, cwd: string | undefined): CodexFileChoices {
  if (!home || !cwd || !isLocalAbsolutePath(home) || !isLocalAbsolutePath(cwd)) return {}
  const own = textOf(path.join(home, 'config.toml'))
  const said = typeof own === 'string' ? codexFileChoices(own) : null
  // With neither key there is nothing a project's file could keep on the line.
  if (!said || (said.effort === undefined && said.reviewer === undefined)) return {}
  const folders = projectFolders(cwd)
  if (!folders) return {}
  for (const dir of folders) {
    const folder = path.join(dir, '.codex')
    if (sameDirectory(folder, home)) continue
    const text = textOf(path.join(folder, 'config.toml'))
    if (text === undefined) continue
    const theirs = text === null ? null : codexFileChoices(text)
    if (!theirs) return {}
    if (theirs.effort !== undefined && theirs.effort !== said.effort) delete said.effort
    if (theirs.reviewer !== undefined && theirs.reviewer !== said.reviewer) delete said.reviewer
  }
  return said
}
