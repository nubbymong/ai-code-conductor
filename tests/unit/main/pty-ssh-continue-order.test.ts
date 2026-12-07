// A reconnect's continue flag comes before the extra arguments.
//
// An SSH session's bare launch (no tmux wrap) carries `--continue` on a
// reconnect. The user's extra CLI arguments stay the last options on the line,
// after it, on a POSIX host and a Windows host alike, and on the bare retry
// after a refused tmux launch: an option among them that takes a value can
// never take `--continue` as its value. A launch with no reconnect is
// byte-for-byte the line it always was. The real spawnPty SSH branch and the
// real Claude provider; node-pty and Electron faked; nothing is dialled.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('os', async (importOriginal) => ({ ...(await importOriginal<typeof import('os')>()), platform: () => 'linux' }))
const h = vi.hoisted(() => ({ dataCbs: [] as Array<(d: string) => void>, writes: [] as string[] }))
vi.mock('node-pty', () => ({
  spawn: () => ({
    pid: 5252, process: 'ssh',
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
const { CLAUDE_ARG_TABLE, claudeExtraArgsProblem } = await import('../../../src/shared/extra-args')
registerProvider(new ClaudeProvider())

const fakeWin = { webContents: { send: () => {} }, isDestroyed: () => false } as never
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
const WORDS = '--append-system-prompt'
const feed = (d: string): void => { for (const cb of h.dataCbs) cb(d) }
let seq = 0
let SID = ''

beforeEach(() => {
  vi.useFakeTimers()
  SID = `sshcont${String(++seq).padStart(17, '0')}`
  h.dataCbs = []; h.writes = []
})
afterEach(() => {
  try { killPty(SID) } catch { /* gone */ }
  vi.useRealTimers()
})

/** Launch Claude and answer the host setup with `tmux`; the claude line written. */
const launchLine = (ssh: Record<string, unknown>, tmux: 'none' | 'path', extraArgs: string = WORDS): string => {
  spawnPty(fakeWin, SID, { ssh, extraArgs } as never)
  getSshFlow(SID)!.launchClaude()
  vi.advanceTimersByTime(300)
  feed(`setup ok ${_getSshNonceForTest(SID)} tmux=${tmux} acct=\r\n`)
  vi.advanceTimersByTime(1500)
  vi.advanceTimersByTime(300)
  const line = h.writes.find((w) => w.includes('claude ') && w.includes('--settings')) ?? ''
  return line.replace(/\r$/, '')
}

describe('a bare reconnect', () => {
  // Mutation to prove this can fail: append --continue to the finished line again.
  it('POSIX host: --continue comes before the extra arguments, which stay last', () => {
    const line = launchLine({ ...SSH, detachable: false, reconnect: true }, 'none')
    expect(line).toMatch(new RegExp(`--mcp-config \\S+ --continue ${WORDS}$`))
  })

  // Mutation to prove this can fail: put the continue flag after the extra flags in the Windows builder.
  it('Windows host: --continue comes before the extra arguments, which stay last', () => {
    const line = launchLine({ ...SSH, remoteOs: 'windows', detachable: false, reconnect: true }, 'none')
    expect(line).toMatch(new RegExp(`--mcp-config "[^"]+" --continue ${WORDS}$`))
  })

  it('a first connect has no --continue and the extra arguments last, as before', () => {
    const line = launchLine({ ...SSH, detachable: false }, 'none')
    expect(line).not.toContain('--continue')
    expect(line).toMatch(new RegExp(`--mcp-config \\S+ ${WORDS}$`))
  })
})

describe('the bare retry after a refused tmux launch', () => {
  // Mutation to prove this can fail: append the retry's flag to the finished line again.
  it('carries --continue before the extra arguments on a reconnect', () => {
    launchLine({ ...SSH, reconnect: true }, 'path')
    h.writes = []
    feed('open terminal failed: missing or unsuitable terminal: xterm-256color\r\n')
    const bare = h.writes.filter((w) => w.includes('claude ') && !w.includes('has-session')).map((w) => w.replace(/\r$/, ''))
    expect(bare).toHaveLength(1)
    expect(bare[0]).toMatch(new RegExp(`--mcp-config \\S+ --continue ${WORDS}$`))
  })
})

// aicc_planning #544: a channel option and its channels on the usual SSH path's
// remote line, as the user typed them: last, one word each, byte for byte, on
// a POSIX host bare and inside the tmux wrapper (whose single-quoted command
// carries them unchanged: no channel holds a quote), and on a Windows host's
// cmd.exe line (no channel holds a character cmd.exe reads: & | < > ^ % ! "
// ( )). A POSIX shell reads each as one word (claude-channels-shells.test.ts).
describe('a channel on the SSH launch line', () => {
  const CHANNELS = [
    '--dangerously-load-development-channels server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official',
    '--channels=plugin:telegram@claude-plugins-official --verbose',
  ]
  for (const words of CHANNELS) {
    it(`POSIX host, bare: ${JSON.stringify(words)} last, as typed`, () => {
      const line = launchLine({ ...SSH, detachable: false }, 'none', words)
      expect(line.endsWith(` ${words}`), line).toBe(true)
      expect(line).toMatch(/--mcp-config \S+ --/)
      expect(line.indexOf(` ${words}`)).toBeGreaterThan(line.indexOf(' --mcp-config '))
    })
    it(`POSIX host, a reconnect: --continue first, then ${JSON.stringify(words)} last`, () => {
      const line = launchLine({ ...SSH, detachable: false, reconnect: true }, 'none', words)
      expect(line.endsWith(` --continue ${words}`), line).toBe(true)
    })
    it(`POSIX host, in the tmux wrapper: ${JSON.stringify(words)} inside its single-quoted command, unchanged`, () => {
      const line = launchLine({ ...SSH }, 'path', words)
      // Each new-session (attach-or-create, and create) runs one single-quoted
      // command, and each ends with the words as typed: they hold no quote,
      // so the wrapper's quoting changed nothing in them.
      const creates = line.split('new-session').length - 1
      expect(creates).toBeGreaterThan(0)
      expect(line.split(` --mcp-config ~/.claude/mcp-${SID}.json ${words}'`).length - 1, line).toBe(creates)
      expect(words).not.toContain("'")
    })
    it(`Windows host: ${JSON.stringify(words)} last on the cmd.exe line, as typed`, () => {
      const line = launchLine({ ...SSH, remoteOs: 'windows', detachable: false }, 'none', words)
      expect(line.endsWith(` ${words}`), line).toBe(true)
      expect(words).not.toMatch(/[&|<>^%!"()]/)
    })
  }
})

// aicc_planning #544 part 2 (2.1.3-beta.31, lane L16.2): each option the
// extra CLI arguments table allows (src/shared/extra-args.ts), taken by the
// rule, on the usual SSH path's remote line as the user typed it: last, on a
// POSIX host bare and inside the tmux wrapper's single-quoted command, and on
// a Windows host's cmd.exe line (a drive path there; no character cmd.exe
// reads).
describe('each allowed option on the SSH launch line', () => {
  const ALLOWED: Array<[string, string]> = [
    // [macOS and Linux host form, Windows host form]
    ['--setting-sources=user,project', '--setting-sources=user,project'],
    ['--mcp-config=/home/dev/mcp/extra.json', '--mcp-config=C:\\mcp\\extra.json'],
    ['--strict-mcp-config', '--strict-mcp-config'],
    ['--plugin-dir=/home/dev/plugins/mine', '--plugin-dir=C:\\plugins\\mine'],
    ['--plugin-dir-no-mcp=/opt/plugins/mine', '--plugin-dir-no-mcp=D:/plugins/mine'],
    ['--agent=reviewer', '--agent=reviewer'],
    ['--teammate-mode=in-process', '--teammate-mode=in-process'],
    ['--allow-dangerously-skip-permissions', '--allow-dangerously-skip-permissions'],
    ['--restricted', '--restricted'],
  ]
  it('the list is every allowed row of the table', () => {
    const names = ALLOWED.map(([w]) => w.replace(/=.*$/, '').slice(2)).sort()
    expect(names).toEqual(CLAUDE_ARG_TABLE.filter((r) => r.decision === 'allow').flatMap((r) => r.names).sort())
  })
  for (const [posix, win] of ALLOWED) {
    const posixWords = `--verbose ${posix}`
    const winWords = `--verbose ${win}`
    it(`${posix}: taken by the rule, in either form`, () => {
      for (const v of [posixWords, winWords]) expect(claudeExtraArgsProblem(v), v).toBeNull()
    })
    it(`POSIX host, bare: ${posix} last, as typed`, () => {
      const line = launchLine({ ...SSH, detachable: false }, 'none', posixWords)
      expect(line.endsWith(` --mcp-config ~/.claude/mcp-${SID}.json ${posixWords}`), line).toBe(true)
      expect(posix).toMatch(/^[A-Za-z0-9._:@=,/-]+$/)
    })
    it(`POSIX host, in the tmux wrapper: ${posix} inside its single-quoted command, unchanged`, () => {
      const line = launchLine({ ...SSH }, 'path', posixWords)
      const creates = line.split('new-session').length - 1
      expect(creates).toBeGreaterThan(0)
      expect(line.split(` --mcp-config ~/.claude/mcp-${SID}.json ${posixWords}'`).length - 1, line).toBe(creates)
    })
    it(`Windows host: ${win} last on the cmd.exe line, as typed`, () => {
      const line = launchLine({ ...SSH, remoteOs: 'windows', detachable: false }, 'none', winWords)
      expect(line.endsWith(` ${winWords}`), line).toBe(true)
      expect(win).not.toMatch(/[&|<>^%!"()]/)
    })
  }
})
