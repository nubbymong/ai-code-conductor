// Owner decision D3 (2026-10-10): an npm install needs Node.js. When node or
// npm is not found where the install tab would look, the npm option says so
// and its Run it for me is off (Copy still works). The check starts no
// process of its own: on Windows it walks PATH's fully qualified folders for
// the two programs the tab's line runs (npm.cmd, and node.exe, which npm.cmd
// starts); elsewhere it reads the login shell's PATH, as the tab's login
// shell builds it. PURE: the file checks and the shell are stand-ins.
import { describe, it, expect, vi } from 'vitest'

/** What the login shell prints for the cases that give no `loginShellPath`
 *  seam, and the questions put; no process is started. */
const sh = vi.hoisted(() => ({ asked: [] as string[], plain: '', interactive: '' }))
vi.mock('child_process', async (importOriginal) => {
  const { EventEmitter } = await import('node:events')
  return {
    ...(await importOriginal<typeof import('child_process')>()),
    execFile: (_file: string, _args: string[], _opts: unknown, cb: (err: Error | null, stdout: string) => void) => {
      sh.asked.push('plain')
      queueMicrotask(() => cb(null, sh.plain))
      return { stdin: { end: () => {} }, kill: () => true }
    },
    spawn: () => {
      sh.asked.push('interactive')
      const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {}, destroy: () => {} })
      const child = Object.assign(new EventEmitter(), { stdout, pid: undefined, kill: () => true })
      queueMicrotask(() => { stdout.emit('data', sh.interactive); child.emit('exit'); child.emit('close') })
      return child
    },
  }
})

const { nodeToolsFoundWith, createNodeToolsCheck } = await import('../../../src/main/node-tools-probe')
const marked = (found: string, pathValue: string): string => `__CCC_LOGIN_PATH_BEGIN__${found}__CCC_LOGIN_PATH_NEXT__${pathValue}__CCC_LOGIN_PATH_END__`

const BS = String.fromCharCode(92)
const w = (s: string) => s.replace(/\//g, BS)

describe('Windows: npm.cmd and node.exe in the folders PATH names in full', () => {
  const files = (...present: string[]) => {
    const asked: string[] = []
    return { asked, isFile: async (p: string) => { asked.push(p); return present.includes(p) } }
  }

  it('found only when both are there', async () => {
    const env = { Path: w('C:/Windows;C:/Program Files/nodejs') }
    const both = files(w('C:/Program Files/nodejs/npm.cmd'), w('C:/Program Files/nodejs/node.exe'))
    expect(await nodeToolsFoundWith({ platform: 'win32', env, isFile: both.isFile })).toBe(true)
    expect(await nodeToolsFoundWith({ platform: 'win32', env, isFile: files(w('C:/Program Files/nodejs/npm.cmd')).isFile })).toBe(false)
    expect(await nodeToolsFoundWith({ platform: 'win32', env, isFile: files(w('C:/Program Files/nodejs/node.exe')).isFile })).toBe(false)
    expect(sh.asked, 'no login shell is asked on Windows').toEqual([])
  })

  it('npm.exe alone is not enough: the line the tab types runs npm.cmd', async () => {
    const env = { Path: w('C:/nodejs') }
    expect(await nodeToolsFoundWith({ platform: 'win32', env, isFile: files(w('C:/nodejs/npm.exe'), w('C:/nodejs/node.exe')).isFile })).toBe(false)
  })

  it('a relative or %VAR% entry is never looked in', async () => {
    const env = { PATH: w('nodejs;%APPDATA%/npm;.;C:/real') }
    const f = files(w('nodejs/npm.cmd'), w('nodejs/node.exe'))
    expect(await nodeToolsFoundWith({ platform: 'win32', env, isFile: f.isFile })).toBe(false)
    expect(f.asked.every((p) => p.startsWith(w('C:/real/'))), f.asked.join(' ')).toBe(true)
  })
})

describe('macOS and Linux: npm and node in the login shell PATH', () => {
  it("looks in the login shell's PATH, not the app's own", async () => {
    const asked: string[] = []
    const found = await nodeToolsFoundWith({
      platform: 'darwin', env: { PATH: '/usr/bin', SHELL: '/bin/zsh' },
      loginShellPath: async () => '/opt/homebrew/bin:/usr/bin',
      runnable: async (p) => { asked.push(p); return p === '/opt/homebrew/bin/npm' || p === '/opt/homebrew/bin/node' },
    })
    expect(found).toBe(true)
    expect(asked).toContain('/opt/homebrew/bin/npm')
  })

  // nvm's own usual place is .zshrc or .bashrc, which the plain question
  // does not read.
  it('a Node.js only the interactive shell knows is found', async () => {
    const { promises } = await import('fs')
    const there = ['/ccc-none/nvm/bin/node', '/ccc-none/nvm/bin/npm']
    const stat = vi.spyOn(promises, 'stat').mockImplementation((async (p: unknown) => {
      if (there.includes(String(p))) return { isFile: () => true }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }) as never)
    const access = vi.spyOn(promises, 'access').mockImplementation(async () => {})
    try {
      sh.plain = marked('', '/ccc-none/usr')
      sh.interactive = marked('/ccc-none/nvm/bin/node', '/ccc-none/nvm/bin')
      expect(await nodeToolsFoundWith({ platform: 'linux', env: { PATH: '/ccc-none/usr', SHELL: '/bin/bash' } })).toBe(true)
      expect(sh.asked).toEqual(['plain', 'interactive'])
    } finally {
      stat.mockRestore()
      access.mockRestore()
    }
  })

  it("without an answer from the login shell, the process PATH's absolute folders", async () => {
    const asked: string[] = []
    const found = await nodeToolsFoundWith({
      platform: 'linux', env: { PATH: 'relative:/usr/local/bin' },
      loginShellPath: async () => null,
      runnable: async (p) => { asked.push(p); return p.startsWith('/usr/local/bin/') },
    })
    expect(found).toBe(true)
    expect(asked.some((p) => p.startsWith('relative'))).toBe(false)
  })

  it('npm without node is not found', async () => {
    expect(await nodeToolsFoundWith({
      platform: 'linux', env: { PATH: '/usr/bin' }, loginShellPath: async () => '/usr/bin',
      runnable: async (p) => p === '/usr/bin/npm',
    })).toBe(false)
  })
})

describe('one check at a time', () => {
  it('callers that ask while a check runs share its answer; the next call checks again', async () => {
    let release: (v: string | null) => void = () => {}
    const loginShellPath = vi.fn(() => new Promise<string | null>((r) => { release = r }))
    const check = createNodeToolsCheck(() => ({ platform: 'linux', env: { PATH: '/usr/bin' }, loginShellPath, runnable: async () => true }))
    const a = check()
    const b = check()
    await Promise.resolve()
    expect(loginShellPath).toHaveBeenCalledTimes(1)
    release('/usr/bin')
    expect(await a).toBe(true)
    expect(await b).toBe(true)
    const c = check()
    await Promise.resolve()
    expect(loginShellPath).toHaveBeenCalledTimes(2)
    release('/usr/bin')
    expect(await c).toBe(true)
  })
})
