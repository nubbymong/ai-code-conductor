// macOS and Linux: the system temp folder can be shared by every account, so the browser's
// profile folder there is this account's alone. Where the name is taken by
// something else, the browser gets a folder of the same name in the app's data
// folder.

import { chmod, lstat, mkdir } from 'node:fs/promises'

export interface ProfileDirOps {
  mkdir(dir: string, mode: number): Promise<void>
  lstat(dir: string): Promise<{ isDirectory(): boolean; uid: number }>
  chmod(dir: string, mode: number): Promise<void>
  /** This account's number; undefined where the system names none. */
  uid(): number | undefined
}

const realOps: ProfileDirOps = {
  mkdir: async (dir, mode) => { await mkdir(dir, { mode, recursive: true }) },
  lstat: (dir) => lstat(dir),
  chmod: (dir, mode) => chmod(dir, mode),
  uid: () => process.getuid?.(),
}

/**
 * `dir` as a folder of this account with mode 0700, made when missing; when
 * something else stands there, `elsewhere`, made the same way. Never throws.
 */
export async function ownProfileDir(dir: string, elsewhere: string, ops: ProfileDirOps = realOps): Promise<string> {
  // A folder already there is looked at below; any other failure shows there too.
  await ops.mkdir(dir, 0o700).catch(() => {})
  try {
    const found = await ops.lstat(dir)
    const me = ops.uid()
    if (found.isDirectory() && (me === undefined || found.uid === me)) {
      await ops.chmod(dir, 0o700)
      return dir
    }
  } catch { /* not a folder to use */ }
  await ops.mkdir(elsewhere, 0o700).catch(() => {})
  await ops.chmod(elsewhere, 0o700).catch(() => {})
  return elsewhere
}
