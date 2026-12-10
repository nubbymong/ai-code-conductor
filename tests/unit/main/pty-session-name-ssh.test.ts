// 2.1.3-beta.34 (lane NS): a legacy SSH tab hands Claude Code its name on the
// line typed into the host's shell, through the real spawnPty SSH branch and
// the real Claude provider: on a POSIX host a single-quoted word after the
// app's options and before the user's words, bare, on a reconnect (before
// --continue's place is taken by nothing of the name's), and inside the tmux
// wrapper's quoted command; on a Windows host a double-quoted value cmd.exe
// reads as text. A Restart after a rename in the app carries the new name;
// a tab with no name gets no option. node-pty and Electron faked; nothing is
// dialled.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('os', async (importOriginal) => ({ ...(await importOriginal<typeof import('os')>()), platform: () => 'linux' }))
const h = vi.hoisted(() => ({ dataCbs: [] as Array<(d: string) => void>, writes: [] as string[] }))
vi.mock('node-pty', () => ({
  spawn: () => ({
    pid: 5253, process: 'ssh',
    onData: (cb: (d: string) => void) => { h.dataCbs.push(cb); return { dispose: () => {} } },
    onExit: () => ({ dispose: () => {} }),
    write: (d: string) => { h.writes.push(String(d)) }, resize: () => {}, kill: () => {},
  }),
}))
vi.mock('electron', () => ({
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  app: { getPath: () => '/tmp' },
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({ getWatchdogManager: () => null }))

const { spawnPty, getSshFlow, killPty, _getSshNonceForTest } = await import('../../../src/main/pty-manager')
const { registerProvider } = await import('../../../src/main/providers')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const { sshSessionNameFlag } = await import('../../../src/main/session-name-launch')
registerProvider(new ClaudeProvider())

const fakeWin = { webContents: { send: () => {} }, isDestroyed: () => false } as never
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
const NAME = "Zo\u00eb's \"big\" fix & $(id) `x` | 100% ^ <in> C:\\temp\\"
const feed = (d: string): void => { for (const cb of h.dataCbs) cb(d) }
let seq = 0
let SID = ''

beforeEach(() => {
  vi.useFakeTimers()
  SID = `sshname${String(++seq).padStart(17, '0')}`
  h.dataCbs = []; h.writes = []
})
afterEach(() => {
  try { killPty(SID) } catch { /* gone */ }
  vi.useRealTimers()
})

/** Launch Claude and answer the host setup with `tmux`; the claude line written. */
const launchLine = (ssh: Record<string, unknown>, tmux: 'none' | 'path', configLabel: string | undefined, extraArgs = '--verbose'): string => {
  spawnPty(fakeWin, SID, { ssh, extraArgs, ...(configLabel !== undefined ? { configLabel } : {}) } as never)
  getSshFlow(SID)!.launchClaude()
  vi.advanceTimersByTime(300)
  feed(`setup ok ${_getSshNonceForTest(SID)} tmux=${tmux} acct=\r\n`)
  vi.advanceTimersByTime(1500)
  vi.advanceTimersByTime(300)
  const line = h.writes.find((w) => w.includes('claude ') && w.includes('--settings')) ?? ''
  return line.replace(/\r$/, '')
}

describe('a POSIX host', () => {
  // Mutation to prove this can fail: leave sshNameFlag out of claudeAppFlags.
  it('bare: the quoted name after the app\'s options, before the user\'s words', () => {
    const line = launchLine({ ...SSH, detachable: false }, 'none', NAME)
    const flag = sshSessionNameFlag(NAME, false)
    expect(line.endsWith(`--mcp-config ~/.claude/mcp-${SID}.json ${flag} --verbose`), line).toBe(true)
  })

  it('a reconnect: --continue after the name, the user\'s words last', () => {
    const line = launchLine({ ...SSH, detachable: false, reconnect: true }, 'none', NAME)
    expect(line.endsWith(` ${sshSessionNameFlag(NAME, false)} --continue --verbose`), line).toBe(true)
  })

  it('inside the tmux wrapper: the bare line, quoted again, in every create', () => {
    const line = launchLine({ ...SSH }, 'path', NAME)
    const creates = line.split('new-session').length - 1
    expect(creates).toBeGreaterThan(0)
    // The wrapper's single quotes write each ' of the inner line as '\''.
    const inner = `--mcp-config ~/.claude/mcp-${SID}.json ${sshSessionNameFlag(NAME, false)} --verbose`
    expect(line.split(`${inner.replace(/'/g, `'\\''`)}'`).length - 1, line).toBe(creates)
  })

  it('a Restart after a rename in the app: the new name', () => {
    launchLine({ ...SSH, detachable: false }, 'none', NAME)
    killPty(SID)
    h.writes = []; h.dataCbs = []
    const line = launchLine({ ...SSH, detachable: false }, 'none', 'second name')
    expect(line).toContain(" --name 'second name' --verbose")
    expect(line).not.toContain('big')
  })

  // Review finding 5 (fixer round). Mutation to prove this can fail: leave
  // extraArgs out of the SSH branch's launchSessionName.
  it('the user\'s own --name in the extra arguments: theirs is the only name on the line', () => {
    for (const extraArgs of ['--name mine', '-n mine']) {
      h.writes = []; h.dataCbs = []
      const line = launchLine({ ...SSH, detachable: false }, 'none', NAME, extraArgs)
      expect(line).not.toContain(sshSessionNameFlag(NAME, false))
      expect(line.endsWith(`--mcp-config ~/.claude/mcp-${SID}.json ${extraArgs}`), line).toBe(true)
      killPty(SID)
    }
  })

  it('no name: no option, and the line is as before', () => {
    const line = launchLine({ ...SSH, detachable: false }, 'none', undefined)
    expect(line).not.toContain('--name')
    expect(line.endsWith(`--mcp-config ~/.claude/mcp-${SID}.json --verbose`), line).toBe(true)
  })
})

describe('a Windows host', () => {
  // Mutation to prove this can fail: leave sshNameFlag out of claudeCommonFlags.
  it('the double-quoted Windows form after the app\'s options, before the user\'s words', () => {
    const line = launchLine({ ...SSH, remoteOs: 'windows', detachable: false }, 'none', NAME)
    const flag = sshSessionNameFlag(NAME, true)
    expect(flag).toBe('--name "Zo\u00eb\'s \u201dbig\u201d fix & $(id) `x` | 100\uff05 ^ <in> C:\\temp"')
    expect(line.endsWith(` ${flag} --verbose`), line).toBe(true)
  })
})
