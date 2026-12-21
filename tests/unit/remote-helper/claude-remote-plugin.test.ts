/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D45): a Claude Code session on another machine is given the app's canvas and browser skills as
 * the local one is. The plugin's four files go with the session's own files under four fixed flat names (pluginFlatFiles, the page
 * given as the page's text), the launch says so (`pluginFiles`: core then has the machine's `plugin` script move them into the
 * session folder's own plugin/ tree), and the CLI is started with --plugin-dir on that tree, named by the folder's own separator.
 * Only while the app serves its tools to the session: the skills drive tools it would not have. Pure: the provider's launch.
 * The sizes the plan names: six files in all, and a layout of about 115 characters (WINDOWS_FILES_LAYOUT_MAX is 160).
 */
import { describe, it, expect } from 'vitest'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { PLUGIN_FLAT_NAMES, pluginFlatFiles } from '../../../src/main/canvas/canvas-plugin-text'
import { SESSION_FILES_MAX, sessionFilesInput } from '../../../src/main/remote-helper/session-files'
import { WINDOWS_FILES_LAYOUT_MAX, WINDOWS_FILES_LAYOUT_RE } from '../../../src/main/remote-helper/scripts-windows'
import { remoteHelperCommands } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { RemoteLaunchOptions } from '../../../src/main/providers/types'

const SHA = 'a'.repeat(64)
const POSIX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const WINDOWS: RemoteMachineRecord = {
  ...POSIX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const SID = `rm${'1'.repeat(30)}`

function launchOn(m: RemoteMachineRecord, over: Partial<RemoteLaunchOptions> = {}) {
  const o: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev/work', settings: null, tools: true, ...over }
  const helper = remoteHelperCommands(m, SID)
  return { launch: claudeRemoteLaunch.launch(o, m, helper, []), helper }
}

describe('D45: the plugin goes with the session\'s files and the CLI is started with it', () => {
  it('the four files go under their flat names, after the settings and the tools\' file, and the launch asks core to move them', () => {
    const { launch } = launchOn(POSIX)
    expect(launch.files.map((f) => f.name)).toEqual(['settings.json', 'mcp.json', ...PLUGIN_FLAT_NAMES])
    expect(launch.files.slice(2)).toEqual(pluginFlatFiles('text'))
    expect(launch.pluginFiles).toBe(true)
  })

  it('--plugin-dir names the session folder\'s plugin/ tree, by the folder\'s own separator', () => {
    const posix = launchOn(POSIX)
    expect(posix.launch.args).toContain('--plugin-dir')
    expect(posix.launch.args[posix.launch.args.indexOf('--plugin-dir') + 1]).toBe(`${posix.helper.folder}/plugin`)
    const win = launchOn(WINDOWS)
    expect(win.helper.folder).toMatch(/^C:\\/)
    expect(win.launch.args[win.launch.args.indexOf('--plugin-dir') + 1]).toBe(`${win.helper.folder}\\plugin`)
    // It comes after the two flags of the session's files.
    expect(posix.launch.args.indexOf('--plugin-dir')).toBeGreaterThan(posix.launch.args.indexOf('--mcp-config'))
  })

  it('a session in an account\'s own folder is given them too', () => {
    const { launch } = launchOn(POSIX, { configDir: '/home/dev/.aicc/accounts/p1' })
    expect(launch.files.map((f) => f.name)).toEqual(['settings.json', 'mcp.json', ...PLUGIN_FLAT_NAMES])
    expect(launch.args).toContain('--plugin-dir')
  })

  it('none while the app serves no tools to the session: no files, no flag, nothing to move', () => {
    const { launch } = launchOn(POSIX, { tools: false })
    expect(launch.files.map((f) => f.name)).toEqual(['settings.json'])
    expect(launch.args).not.toContain('--plugin-dir')
    expect(launch.pluginFiles).toBeFalsy()
  })

  it('a sign-in tab is given none', () => {
    const { launch } = launchOn(POSIX, { configDir: '/home/dev/.aicc/accounts/p1', signIn: { email: 'a@example.com', method: 'claudeai' } as never })
    expect(launch.files).toEqual([])
    expect(launch.args).not.toContain('--plugin-dir')
    expect(launch.pluginFiles).toBeFalsy()
  })

  it('the files are within what a session takes: six of eight, and a layout inside the Windows script\'s hundred and sixty characters', () => {
    const { launch } = launchOn(WINDOWS)
    expect(launch.files).toHaveLength(6)
    expect(launch.files.length).toBeLessThanOrEqual(SESSION_FILES_MAX)
    const { layout } = sessionFilesInput(launch.files)
    expect(layout.length).toBeLessThan(WINDOWS_FILES_LAYOUT_MAX)
    expect(WINDOWS_FILES_LAYOUT_RE.test(layout)).toBe(true)
    // With the session's own account files, a launch's own files and a settings file ten times its size, still inside.
    expect(layout.length).toBeLessThan(WINDOWS_FILES_LAYOUT_MAX - 20)
  })
})
