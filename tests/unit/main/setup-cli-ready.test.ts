// The Claude CLI readiness check (isCliReady, setup-handlers.ts) that decides
// whether a new version shows the Claude CLI Setup screen again
// (aicc_planning#467). It looks in ~/.claude/projects for the folder Claude
// Code makes for the folder the setup terminal runs in: the install folder
// when one is saved and is there, else the home folder (cliSetupFolder, the
// same rule setup:spawnCliSetup starts the terminal by). Claude Code turns
// every character that is not a letter or a digit into `-`, one each, so the
// default Windows install folder, which has spaces, has a name with no spaces.
//
// The Windows names are written out by hand, never worked out by the code
// under test. That install folder is not on this computer, so it is handed to
// the check directly (and saved as the install folder too, as the installer
// would). The home folder is a temporary one, so its name is worked out here
// by the rule written out by hand, from its real path.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

// The real module (tests/unit/setup.ts stands it in for every other file).
vi.unmock('../../../src/main/ipc/setup-handlers')

const state = vi.hoisted(() => ({ installPath: '' }))
vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => '' },
}))
vi.mock('node-pty', () => ({ spawn: vi.fn() }))
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'claude', args: [] }) }))
vi.mock('../../../src/main/update-watcher', () => ({ getInstallPath: () => state.installPath, getProjectRootPath: () => '' }))
vi.mock('../../../src/main/claude-cli-probe', () => ({ probeClaudeCli: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/data-paths', () => ({
  getDataDirectory: () => '', getResourcesDirectory: () => '', setDataDirectory: vi.fn(), setResourcesDirectory: vi.fn(), isDataDirFromRegistry: () => false,
}))

const { isCliReady } = await import('../../../src/main/ipc/setup-handlers')

const DEFAULT_WINDOWS_INSTALL = 'C:\\Users\\jane\\AppData\\Local\\Programs\\AI Code Conductor'

let home = ''
const projectFolder = (name: string) => fs.mkdirSync(path.join(home, '.claude', 'projects', name), { recursive: true })
// Claude Code's rule, written out by hand: the real path of the folder, every
// character that is not a letter or a digit turned into one `-`. Temporary
// folders are short, so the cut for names past 200 characters never applies.
const dashedName = (folder: string) => {
  const name = fs.realpathSync(folder).replace(/[^A-Za-z0-9]/g, '-')
  if (name.length > 200) throw new Error('the temporary folder path is too long for this test')
  return name
}

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const runAs = (platform: NodeJS.Platform) => Object.defineProperty(process, 'platform', { ...realPlatform, value: platform })

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-ready-'))
  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  state.installPath = ''
})

afterEach(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  vi.unstubAllEnvs()
  fs.rmSync(home, { recursive: true, force: true })
})

describe('isCliReady on a default Windows install', () => {
  it('is ready once Claude Code has made the folder for the install folder', () => {
    state.installPath = DEFAULT_WINDOWS_INSTALL
    projectFolder('C--Users-jane-AppData-Local-Programs-AI-Code-Conductor')
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL)).toBe(true)
  })

  it('is not ready when only the name with the spaces kept is there', () => {
    state.installPath = DEFAULT_WINDOWS_INSTALL
    projectFolder('C--Users-jane-AppData-Local-Programs-AI Code Conductor')
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL)).toBe(false)
  })

  it('turns an underscore and a dot into one dash each', () => {
    state.installPath = 'D:\\dev_tools\\Conductor.app'
    projectFolder('D--dev_tools-Conductor.app')
    expect(isCliReady('D:\\dev_tools\\Conductor.app')).toBe(false)
    projectFolder('D--dev-tools-Conductor-app')
    expect(isCliReady('D:\\dev_tools\\Conductor.app')).toBe(true)
  })

  it('is not ready, and does not throw, when ~/.claude/projects is a file', () => {
    state.installPath = DEFAULT_WINDOWS_INSTALL
    fs.mkdirSync(path.join(home, '.claude'))
    fs.writeFileSync(path.join(home, '.claude', 'projects'), 'not a folder')
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL)).toBe(false)
  })
})

describe('isCliReady looks where the setup terminal runs Claude Code', () => {
  it('uses the install folder when one is saved and is there', () => {
    const installed = path.join(home, 'Programs', 'AI Code Conductor')
    fs.mkdirSync(installed, { recursive: true })
    state.installPath = installed
    projectFolder(dashedName(home))
    expect(isCliReady()).toBe(false)
    projectFolder(dashedName(installed))
    expect(isCliReady()).toBe(true)
  })

  it('uses the home folder when the saved install folder is not there', () => {
    state.installPath = path.join(home, 'removed install')
    expect(isCliReady()).toBe(false)
    projectFolder(dashedName(home))
    expect(isCliReady()).toBe(true)
  })

  // macOS and Linux never save an install folder, so a computer with no
  // Claude Code must answer not ready there too: that is what brings a first
  // run left at the Claude CLI step, or at its full stop, back on the next start.
  // The check does not read the platform: these cases guard against a
  // platform branch coming back.
  it.each(['darwin', 'linux', 'win32'] as const)('with no install folder saved, is not ready on %s until Claude Code has made the folder for the home folder', (platform) => {
    runAs(platform)
    expect(isCliReady()).toBe(false)
    projectFolder('some-other-folder')
    expect(isCliReady()).toBe(false)
    projectFolder(dashedName(home))
    expect(isCliReady()).toBe(true)
  })
})
