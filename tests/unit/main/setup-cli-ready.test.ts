// The Claude CLI readiness check (isCliReady, setup-handlers.ts) that decides
// whether a new version shows the Claude CLI Setup screen again
// (aicc_planning#467). It looks in ~/.claude/projects for the folder Claude
// Code makes for the app's install folder. Claude Code turns every character
// that is not a letter or a digit into `-`, one each, so the default Windows
// install folder, which has spaces, has a name with no spaces. The expected
// names are written out by hand here, never worked out by the code under test.
// On macOS and Linux no install folder is saved, so there is nothing to look
// for and the check answers ready. The home folder is a temporary one.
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

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-ready-'))
  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  state.installPath = ''
})

afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(home, { recursive: true, force: true })
})

describe('isCliReady on Windows', () => {
  it('is ready on a default install once Claude Code has made the folder for it', () => {
    state.installPath = DEFAULT_WINDOWS_INSTALL
    projectFolder('C--Users-jane-AppData-Local-Programs-AI-Code-Conductor')
    expect(isCliReady('win32')).toBe(true)
  })

  it('is not ready when only the name with the spaces kept is there', () => {
    state.installPath = DEFAULT_WINDOWS_INSTALL
    projectFolder('C--Users-jane-AppData-Local-Programs-AI Code Conductor')
    expect(isCliReady('win32')).toBe(false)
  })

  it('turns an underscore and a dot into one dash each', () => {
    state.installPath = 'D:\\dev_tools\\Conductor.app'
    projectFolder('D--dev_tools-Conductor.app')
    expect(isCliReady('win32')).toBe(false)
    projectFolder('D--dev-tools-Conductor-app')
    expect(isCliReady('win32')).toBe(true)
  })

  it('is not ready with no install folder saved, as before', () => {
    projectFolder('C--Users-jane')
    expect(isCliReady('win32')).toBe(false)
  })
})

describe('isCliReady on macOS and Linux, where no install folder is saved', () => {
  it('answers ready, so a new version does not show Claude CLI Setup again', () => {
    expect(isCliReady('darwin')).toBe(true)
    expect(isCliReady('linux')).toBe(true)
  })
})
