// The Claude CLI readiness check (isCliReady,
// setup-handlers.ts) also matches the setup terminal's folder by its real
// path, since Claude Code keys the real path of the folder it starts in. Here
// the saved install folder is reached through a directory link, and Claude
// Code's state file (~/.claude.json) keys the folder behind it.
// setup-cli-ready.test.ts holds every other case, and covers the same match
// with no link planted.
//
// HOST QUARANTINE: this suite plants a directory link (a junction on Windows,
// a symbolic link elsewhere) in a temp folder. It runs in CI and on the VM,
// never on the owner's workstation. [CI] [VM] It starts no process and reads
// no real home folder.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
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

/** A directory link: a junction on Windows (no privilege needed), a symlink elsewhere. */
function linkDir(target: string, at: string): void {
  fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir')
}

let home = ''
let link = ''

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-ready-links-'))
  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  state.installPath = ''
})

afterEach(() => {
  vi.unstubAllEnvs()
  // The link goes first, as the link, so nothing is removed through it.
  if (link) {
    try { fs.unlinkSync(link) } catch { /* not made */ }
    link = ''
  }
  if (home.startsWith(path.join(os.tmpdir(), 'cli-ready-links-'))) fs.rmSync(home, { recursive: true, force: true })
})

describe('isCliReady matches an install folder reached through a link [CI] [VM]', () => {
  it('is ready when Claude Code records trust for the folder behind the link', () => {
    const real = path.join(home, 'real', 'AI Code Conductor')
    fs.mkdirSync(real, { recursive: true })
    link = path.join(home, 'linked install')
    linkDir(real, link)
    // The saved path is not the real path, so only the real path can match.
    expect(fs.realpathSync(link)).not.toBe(link)
    state.installPath = link
    const realKey = fs.realpathSync(real).replace(/\\/g, '/')
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: { [realKey]: { hasTrustDialogAccepted: true } } }))
    expect(isCliReady()).toBe(true)
  })
})
