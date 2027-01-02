// The kept login-shell PATH for a test that reads what the app starts its own
// programs with (login-shell.ts withLoginShellFolders).
import { keepLoginShellPath, _resetKeptLoginShellPathForTest } from '../../src/main/login-shell'

/** Run `body` as on Linux, with a PATH of /usr/bin and the login shell having
 *  given `kept` (by default a PATH with a node folder), then put all back. */
export async function withKeptFolders<T>(body: () => Promise<T>, kept = '/opt/ccc-nodes/bin:/usr/bin'): Promise<T> {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const saved = process.env[key]
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  delete process.env[key]
  process.env.PATH = '/usr/bin'
  keepLoginShellPath(kept)
  try {
    return await body()
  } finally {
    _resetKeptLoginShellPathForTest()
    delete process.env.PATH
    if (saved !== undefined) process.env[key] = saved
    Object.defineProperty(process, 'platform', platform)
  }
}
