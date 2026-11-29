// A sign-in tab on this computer starts Claude Code itself (nubbymong/aicc_planning#458).
//
// Adding a Claude account (or signing one in again) opens a shell-only tab
// under that account. It used to open a bare shell and tell the user to "Run
// claude". On Windows the shell is Windows PowerShell 5.1, and with Claude
// Code installed by npm the folder holds claude.ps1 beside claude.cmd:
// PowerShell reads `claude` as claude.ps1, the default script policy refuses
// it, and the account was never signed in. Now the tab types the line a
// Claude tab types (buildClaudeLaunchCommand, through buildClaudeSignInLine),
// for the Claude Code a Claude tab would start (resolveClaudeForPty: on
// Windows the full path of claude.exe, claude.cmd or claude.bat), so the user
// only types /login.
//
// The real spawnPty, the real line builder and, on a Windows host, the real
// resolveClaudeBinary over a PATH folder holding npm's claude.cmd and
// claude.ps1. node-pty records the line; nothing is started.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  built: [] as Array<Record<string, unknown>>,
  writes: [] as string[],
  spawned: 0,
  asked: 0,
  bin: '',
  notFound: false,
}))

vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => process.env.TEMP },
}))
vi.mock('node-pty', () => ({ spawn: (file: string) => {
  h.spawned++
  return {
    pid: 4848, cols: 80, rows: 24, process: file,
    onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }),
    write: (d: string) => { h.writes.push(String(d)) }, resize() {}, kill() {}, pause() {}, resume() {}, clear() {},
  }
} }))
vi.mock('../../../src/main/login-shell', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/login-shell')>()),
  localSessionShell: () => '/bin/bash',
}))

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { registerFakeClaudePackage } = await import('../../helpers/claude-package')
const { resolveClaudeBinary } = await import('../../../src/main/providers/claude/spawn')
const { buildClaudeLaunchCommand, buildClaudeSignInLine, LAUNCHER_PROGRAM_LOOKUP, CLAUDE_BIN_BRACKETS_REFUSAL } = await import('../../../src/main/spawn-claude-command')
const { PS_SET_LOCATION } = await import('../../../src/main/terminal-launch-line')

const WIN = process.platform === 'win32'
const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never
const NOT_FOUND = 'Claude Code was not found in a folder PATH names'
let folder = ''
let seq = 0
let SID = ''

beforeEach(() => {
  vi.useFakeTimers()
  SID = `signintab${String(++seq).padStart(15, '0')}`
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-signin-tab-')))
  // npm's install of Claude Code on Windows: the batch launcher and the
  // PowerShell script side by side, and nothing else named claude.
  h.bin = path.join(folder, 'npm')
  fs.mkdirSync(h.bin)
  fs.writeFileSync(path.join(h.bin, 'claude.cmd'), '@ECHO off\r\n')
  fs.writeFileSync(path.join(h.bin, 'claude.ps1'), '#!/usr/bin/env pwsh\r\n')
  h.built = []
  h.writes = []
  h.spawned = 0
  h.asked = 0
  h.notFound = false
  registerFakeClaudePackage({
    id: 'claude', displayName: 'Claude',
    // On Windows the real lookup, over a PATH that names only npm's folder;
    // elsewhere `claude`, which is what resolveClaudeBinary answers for a
    // sh-family login shell.
    resolveBinary: () => {
      h.asked++
      if (h.notFound) throw new Error(NOT_FOUND)
      return WIN ? resolveClaudeBinary(undefined, { PATH: h.bin }) : { cmd: 'claude', args: [] }
    },
    buildSpawnCommand: (opts: Record<string, unknown>) => { h.built.push(opts); return { cmd: WIN ? 'powershell.exe' : '/bin/bash', args: WIN ? [] : ['-l'], env: {} } },
    detectUiRunning: () => false,
    ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
    getSshSettingsPath: () => '', getSshMcpConfigPath: () => '', configureRemoteSettings: () => '',
  } as never)
})
afterEach(() => {
  try { killPty(SID) } catch { /* not started */ }
  vi.useRealTimers()
  if (folder && path.dirname(folder) === fs.realpathSync.native(os.tmpdir()) && /^ccc-signin-tab-/.test(path.basename(folder))) fs.rmSync(folder, { recursive: true, force: true })
})

/** Open a tab with these options and let its 300 ms launch write run. */
const open = (options: Record<string, unknown>): void => {
  spawnPty(win, SID, { cwd: folder, ...options } as never)
  vi.advanceTimersByTime(400)
}
/** A sign-in tab's options, as TerminalView sends them for useAddAccount's tab. */
const SIGN_IN = { shellOnly: true, provider: 'claude', localAccountSignIn: true }

describe('a sign-in tab starts the Claude Code a Claude tab would start, so the user only types /login', () => {
  it('types the Claude tab\'s own line for the resolved Claude Code, and never leaves the user to type claude', () => {
    open(SIGN_IN)
    const claudeBin = WIN ? path.join(h.bin, 'claude.cmd') : 'claude'
    const line = buildClaudeSignInLine({ platform: WIN ? 'win32' : 'posix', cwd: folder, claudeBin, sessionId: SID })
    // Mutation to prove this can fail: drop the sign-in branch of the
    // shell-only launch write; the tab then types only its cd line.
    expect(h.writes).toEqual([`${line}\r`])
    // Looked up once, as a Claude tab looks it up.
    expect(h.asked).toBe(1)
    if (WIN) {
      // npm's batch launcher by its full path, after the program lookup a
      // Claude tab applies before one; never the script PowerShell refuses.
      expect(line).toContain(`& '${claudeBin}'; exit`)
      expect(line).toContain(LAUNCHER_PROGRAM_LOOKUP)
      expect(line).not.toMatch(/claude\.ps1/i)
    } else {
      expect(line).toBe(`cd '${folder}' && 'claude'; exit`)
    }
  })

  it('its shell is the one a Claude session runs under (the builder is told it is a sign-in tab)', () => {
    open(SIGN_IN)
    expect(h.built).toHaveLength(1)
    expect(h.built[0]).toMatchObject({ shellOnly: true, signIn: true })
  })

  it('a terminal tab is as it was: its own folder line only, and Claude Code is not looked for', () => {
    open({ shellOnly: true, provider: 'claude' })
    expect(h.asked).toBe(0)
    expect(h.built[0].signIn).toBeFalsy()
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]).toMatch(WIN ? new RegExp(`^${PS_SET_LOCATION.replace(/[.\\]/g, '\\$&')} -LiteralPath `) : /^cd '/)
  })

  it('the mark does nothing on an elevated terminal: Claude Code is never started elevated', () => {
    open({ ...SIGN_IN, elevated: true })
    expect(h.asked).toBe(0)
    expect(h.built[0].signIn).toBeFalsy()
    // No line names Claude Code (the folder's own name may hold "claude").
    expect(h.writes.some((w) => /claude\.(cmd|exe|bat)'|'claude'/i.test(w))).toBe(false)
  })

  it('a Claude Code that is not found starts nothing, and the tab is told why', () => {
    h.notFound = true
    expect(() => spawnPty(win, SID, { cwd: folder, ...SIGN_IN } as never)).toThrow(NOT_FOUND)
    expect(h.spawned).toBe(0)
  })
})

describe('the sign-in line is the Claude tab\'s line with no options', () => {
  const NPM_CLAUDE = 'C:\\Users\\Jo Smith\\AppData\\Roaming\\npm\\claude.cmd'

  it('on Windows: npm\'s claude.cmd by its full path, in the tab\'s folder, after the program lookup', () => {
    const line = buildClaudeSignInLine({ platform: 'win32', cwd: 'C:\\Users\\Jo Smith', claudeBin: NPM_CLAUDE })
    expect(line).toBe(`${PS_SET_LOCATION} -LiteralPath 'C:\\Users\\Jo Smith'; ${LAUNCHER_PROGRAM_LOOKUP}& '${NPM_CLAUDE}'; exit`)
    expect(line).toBe(buildClaudeLaunchCommand({ platform: 'win32', cwd: 'C:\\Users\\Jo Smith', claudeBin: NPM_CLAUDE, extraFlags: '', agentsFlag: '', useResumePicker: false, pickerScript: null }))
  })

  it('on Windows: a claude.exe needs no program lookup, as in a Claude tab', () => {
    const exe = 'C:\\Users\\Jo Smith\\.local\\bin\\claude.exe'
    expect(buildClaudeSignInLine({ platform: 'win32', cwd: 'C:\\w', claudeBin: exe })).toBe(`${PS_SET_LOCATION} -LiteralPath 'C:\\w'; & '${exe}'; exit`)
  })

  it('keeps the Claude tab\'s refusals: a path a launch line cannot start a program from is refused', () => {
    expect(() => buildClaudeSignInLine({ platform: 'win32', cwd: 'C:\\w', claudeBin: 'C:\\tools[1]\\claude.exe' })).toThrow(CLAUDE_BIN_BRACKETS_REFUSAL)
  })

  it('on macOS and Linux: Claude Code as the session\'s sh-family shell finds it', () => {
    expect(buildClaudeSignInLine({ platform: 'posix', cwd: '/home/jo', claudeBin: 'claude' })).toBe("cd '/home/jo' && 'claude'; exit")
  })
})

describe.runIf(WIN)('on Windows, the Claude Code found beside npm\'s claude.ps1 is claude.cmd', () => {
  it('the lookup a Claude tab uses names claude.cmd by its full path, never claude.ps1 or the bare name', () => {
    expect(resolveClaudeBinary(undefined, { PATH: h.bin }).cmd).toBe(path.join(h.bin, 'claude.cmd'))
  })
})
