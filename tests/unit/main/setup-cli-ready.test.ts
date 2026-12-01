// The Claude CLI readiness check (isCliReady, setup-handlers.ts) that decides
// whether a new version shows the Claude CLI Setup screen again
// (aicc_planning#467). It looks in ~/.claude/projects for the folder Claude
// Code makes for the folder the setup terminal runs in: the install folder
// when one is saved and is there, else the home folder (cliSetupFolder, the
// same rule setup:spawnCliSetup starts the terminal by). Claude Code turns
// every character that is not a letter or a digit into `-`, one each, so the
// default Windows install folder, which has spaces, has a name with no spaces.
// A setup with no message sent makes no such folder, so the check also reads
// Claude Code's own ~/.claude.json (aicc_planning#471, at the end of this file).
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
  // Which folder the check asks about does not depend on the platform: these
  // cases guard against a platform branch coming back.
  it.each(['darwin', 'linux', 'win32'] as const)('with no install folder saved, is not ready on %s until Claude Code has made the folder for the home folder', (platform) => {
    runAs(platform)
    expect(isCliReady()).toBe(false)
    projectFolder('some-other-folder')
    expect(isCliReady()).toBe(false)
    projectFolder(dashedName(home))
    expect(isCliReady()).toBe(true)
  })
})

// aicc_planning#471. Claude Code's own state file, ~/.claude.json, written here
// as Claude Code wrote it on Linux (Claude Code 2.1.332, the #467 check): in the
// home folder it trusts for one session only, so after Yes it records the home
// folder with trust false and makes no project folder. Its keys are the folder
// with forward slashes and no slash at the end.
const writeClaudeState = (content: unknown) => fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(content))
const forwardSlashes = (folder: string) => folder.replace(/\\/g, '/')
const signedIn = { hasCompletedOnboarding: true, oauthAccount: { emailAddress: 'jane@example.com' } }
const INSTALL_KEY = 'C:/Users/jane/AppData/Local/Programs/AI Code Conductor'

describe('isCliReady after a setup with no message sent', () => {
  // The setup folder is the home folder on macOS and Linux, and on Windows
  // when no install folder is saved (a Store package or a dev run).
  it.each(['darwin', 'linux', 'win32'] as const)('on %s, is ready once Claude Code has finished its own setup, though home trust lasted one session and no folder was made', (platform) => {
    runAs(platform)
    writeClaudeState({ ...signedIn, projects: { [forwardSlashes(home)]: { hasTrustDialogAccepted: false } } })
    expect(isCliReady()).toBe(true)
  })

  it.each(['darwin', 'linux', 'win32'] as const)('on %s, is not ready while Claude Code has not finished its own setup in the home folder', (platform) => {
    runAs(platform)
    writeClaudeState({ projects: { [forwardSlashes(home)]: { hasTrustDialogAccepted: false } } })
    expect(isCliReady()).toBe(false)
    writeClaudeState({ hasCompletedOnboarding: false })
    expect(isCliReady()).toBe(false)
    // Only the value true counts.
    writeClaudeState({ hasCompletedOnboarding: 'true' })
    expect(isCliReady()).toBe(false)
  })

  it('on Windows, is ready once Claude Code records trust for the install folder, though no folder was made', () => {
    state.installPath = DEFAULT_WINDOWS_INSTALL
    writeClaudeState({ ...signedIn, projects: { [INSTALL_KEY]: { hasTrustDialogAccepted: true } } })
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL, 'win32')).toBe(true)
  })

  it('on Windows, letter case and a slash at the end do not matter', () => {
    writeClaudeState({ projects: { 'c:/users/JANE/AppData/Local/Programs/AI Code Conductor/': { hasTrustDialogAccepted: true } } })
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL, 'win32')).toBe(true)
  })

  // Claude Code's own trust check walks up from the folder it starts in: when
  // a folder above it is trusted it asks nothing there, and saves nothing for
  // the folder itself (or only an entry with trust false).
  it.each([
    ['the folder it is in', 'C:/Users/jane/AppData/Local/Programs'],
    ['the home folder', 'C:/Users/jane'],
    ['the drive', 'C:/'],
  ])('on Windows, is ready when Claude Code records trust for a folder above the install folder (%s), as it then asks nothing there', (_what, above) => {
    writeClaudeState({ ...signedIn, projects: { [INSTALL_KEY]: { hasTrustDialogAccepted: false }, [above]: { hasTrustDialogAccepted: true } } })
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL, 'win32')).toBe(true)
  })

  it('on Windows, is not ready when trust is not true, or is for a folder that is neither the install folder nor above it', () => {
    writeClaudeState({ ...signedIn, projects: { [INSTALL_KEY]: { hasTrustDialogAccepted: false } } })
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL, 'win32')).toBe(false)
    writeClaudeState({ projects: { [INSTALL_KEY]: { hasTrustDialogAccepted: 'true' }, 'C:/Users/jane': { hasTrustDialogAccepted: 'true' } } })
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL, 'win32')).toBe(false)
    // A folder beside it, one below it, two whose names only start like it or
    // like a folder above it, and another drive.
    writeClaudeState({
      projects: {
        'C:/Users/jane/AppData/Local/Programs/Other App': { hasTrustDialogAccepted: true },
        'C:/Users/jane/AppData/Local/Programs/AI Code Conductor/resources': { hasTrustDialogAccepted: true },
        'C:/Users/jane/AppData/Local/Programs/AI Code Conductor Old': { hasTrustDialogAccepted: true },
        'C:/Users/jane/AppData/Local/Prog': { hasTrustDialogAccepted: true },
        'D:/': { hasTrustDialogAccepted: true },
      },
    })
    expect(isCliReady(DEFAULT_WINDOWS_INSTALL, 'win32')).toBe(false)
  })

  // Trust in the install folder lasts, so Claude Code's own setup being done
  // is not enough there: that rule is for the home folder alone. The home
  // folder is above this install folder, so its trust is false here, as
  // Claude Code records it.
  it('in the install folder, Claude Code having finished its own setup is not enough', () => {
    const installed = path.join(home, 'Programs', 'AI Code Conductor')
    fs.mkdirSync(installed, { recursive: true })
    state.installPath = installed
    writeClaudeState({ ...signedIn, projects: { [forwardSlashes(home)]: { hasTrustDialogAccepted: false } } })
    expect(isCliReady()).toBe(false)
  })

  it('in the install folder, trust recorded for a folder above it (here the home folder) is enough', () => {
    const installed = path.join(home, 'Programs', 'AI Code Conductor')
    fs.mkdirSync(installed, { recursive: true })
    state.installPath = installed
    writeClaudeState({ projects: { [forwardSlashes(home)]: { hasTrustDialogAccepted: true } } })
    expect(isCliReady()).toBe(true)
  })

  // Claude Code keys the real path of the folder it starts in. A link or a
  // junction is the usual way the saved install folder differs from it; that
  // case plants a link, so it is in setup-cli-ready-links.test.ts, which runs
  // in CI and on the VM only. Here a step back up (`..`) in the saved path
  // stands in for it.
  it('matches the install folder by its real path when the saved path names it another way', () => {
    const installed = path.join(home, 'Programs', 'AI Code Conductor')
    fs.mkdirSync(installed, { recursive: true })
    state.installPath = [home, 'Programs', '..', 'Programs', 'AI Code Conductor'].join(path.sep)
    writeClaudeState({ projects: { [forwardSlashes(fs.realpathSync(installed))]: { hasTrustDialogAccepted: true } } })
    expect(isCliReady()).toBe(true)
  })

  it.each([
    ['not JSON', '{ "hasCompletedOnboarding": tru'],
    ['a list', '[{ "hasCompletedOnboarding": true }]'],
    ['projects as a list', JSON.stringify({ projects: [{ hasTrustDialogAccepted: true }] })],
  ])('is not ready, and does not throw, when ~/.claude.json is %s', (_what, text) => {
    fs.writeFileSync(path.join(home, '.claude.json'), text)
    expect(isCliReady()).toBe(false)
  })

  it('is not ready, and does not throw, when ~/.claude.json is a folder', () => {
    fs.mkdirSync(path.join(home, '.claude.json'))
    expect(isCliReady()).toBe(false)
  })
})
