/**
 * 2.1.3-beta.30, plan lane L6: Claude Code's remote launch on
 * a Windows machine through the session helper: its status line and hook
 * commands (L5's hand-off 2), and its session files (step L6.3), written as
 * the local Windows launch writes them. Pure: the provider's launch, from the
 * helper commands core gives a Windows record.
 */
import { describe, it, expect } from 'vitest'
import { HOOK_ARGS_MIN_CLAUDE } from '../../../src/main/hooks/helper-hook-commands'
import { claudeRemoteHookLauncher, claudeRemoteLaunch, claudeRemoteProgram, claudeRemoteSettings } from '../../../src/main/providers/claude/remote-launch'
import { HELPER_HOOK_KINDS, checkLaunch } from '../../../src/main/session-helper/protocol'
import { claudeHookKinds } from '../../../src/main/hooks/helper-hook-commands'
import { remoteHelperCommands, remoteLaunchSpec, windowsStartGap } from '../../../src/main/remote-helper/session'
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
const DEVICE = `C:\\Users\\ops\\AppData\\Local\\aicc\\${WINDOWS.did}`
/** The same folder as Git Bash takes it. */
const DEVICE_FWD = DEVICE.replace(/\\/g, '/')
/** The events asked of a host whose Claude Code version is `v` (#861: Interrupt only from 2.1.335). */
const asked = (v?: string): string[] => claudeHookKinds(HELPER_HOOK_KINDS, v)

describe('L5\'s hand-off 2: the status line and hook commands take a Windows machine\'s helper path', () => {
  it('a Windows drive path runs through Git for Windows\' bash, its backslashes made forward slashes; any other through /bin/sh', () => {
    expect(claudeRemoteHookLauncher(remoteHelperCommands(WINDOWS, SID))).toBe('git-bash')
    expect(claudeRemoteHookLauncher(remoteHelperCommands(POSIX, SID))).toBe('sh')
    const settings = claudeRemoteSettings(remoteHelperCommands(WINDOWS, SID), []) as { statusLine: { command: string }; hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
    // Lane L7 part 2b's second fix round (fact F10): a path of letters,
    // digits and `._/:-` only is not quoted, so PowerShell, which Claude
    // Code runs them in when Git for Windows is not there, reads it as Git
    // Bash does (hooks/helper-hook-commands.ts).
    const exe = `${DEVICE_FWD}/helper/${WINDOWS.helper.folder}/aicc-helper.exe`
    expect(settings.statusLine).toEqual({ type: 'command', command: `${exe} status --store ${DEVICE_FWD}/store --session ${SID}` })
    expect(Object.keys(settings.hooks).sort()).toEqual(asked().sort())
    for (const kind of asked()) expect(settings.hooks[kind][0].hooks[0].command, kind).toBe(`${exe} hook --store ${DEVICE_FWD}/store --session ${SID}`)
  })

  it('a profile folder with a space and letters outside ASCII: those characters alone single-quoted, each path from its drive letter', () => {
    const helper = remoteHelperCommands({ ...WINDOWS, home: 'C:\\Users\\b\u00e9b\u00e9 ok' }, SID)
    const settings = claudeRemoteSettings(helper, []) as { statusLine: { command: string } }
    expect(settings.statusLine.command).toBe(`C:/Users/b'\u00e9'b'\u00e9 'ok/AppData/Local/aicc/${WINDOWS.did}/helper/${WINDOWS.helper.folder}/aicc-helper.exe status --store C:/Users/b'\u00e9'b'\u00e9 'ok/AppData/Local/aicc/${WINDOWS.did}/store --session ${SID}`)
  })

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026: Sean O'Brien's profile
  // folder): a quote mark no longer keeps the Git Bash form alone, which
  // PowerShell cannot read (fact F10); the mark goes in double quotes, which
  // both shells read as that one character inside the word.
  it('a profile folder with a quote mark: the form both shells read, the mark in double quotes', () => {
    const helper = remoteHelperCommands({ ...WINDOWS, home: 'C:\\Users\\b\u00e9b\u00e9 o\'k' }, SID)
    const settings = claudeRemoteSettings(helper, []) as { statusLine: { command: string } }
    expect(settings.statusLine.command).toBe(`C:/Users/b'\u00e9'b'\u00e9 'o"'"k/AppData/Local/aicc/${WINDOWS.did}/helper/${WINDOWS.helper.folder}/aicc-helper.exe status --store C:/Users/b'\u00e9'b'\u00e9 'o"'"k/AppData/Local/aicc/${WINDOWS.did}/store --session ${SID}`)
  })

  it('a POSIX machine\'s commands are as before', () => {
    const settings = claudeRemoteSettings(remoteHelperCommands(POSIX, SID), []) as { statusLine: { command: string } }
    expect(settings.statusLine.command).toBe(`'/home/dev/.aicc/${POSIX.did}/helper/${POSIX.helper.folder}/aicc-helper' status --store '/home/dev/.aicc/${POSIX.did}/store' --session ${SID}`)
  })
})

describe('L6.3: the session\'s files on a Windows machine, named as Claude Code there takes them', () => {
  const OPTIONS: RemoteLaunchOptions = { model: 'opus[1m]', effortLevel: 'high', reconnect: false, cwd: 'C:\\Users\\ops\\work', settings: null, tools: true }
  const helper = remoteHelperCommands(WINDOWS, SID)
  const folder = `${DEVICE}\\sessions\\${SID}`

  it('its settings and tools files by the session folder\'s own separator, and the tools\' relay by the helper\'s Windows path', () => {
    const launch = claudeRemoteLaunch.launch(OPTIONS, WINDOWS, helper, [])
    expect(launch.program).toBe(WINDOWS.claudePath)
    expect(launch.args.slice(0, 4)).toEqual(['--settings', `${folder}\\settings.json`, '--mcp-config', `${folder}\\mcp.json`])
    // 2.1.3-beta.42 (PARI42 PR 6, D45): the plugin's four files with them, and its folder by the same separator.
    expect(launch.files.map((f) => f.name)).toEqual(['settings.json', 'mcp.json', 'plugin.json', 'sk-canvas.md', 'sk-plan.md', 'sk-vision.md'])
    expect(launch.args.slice(4, 6)).toEqual(['--plugin-dir', `${folder}\\plugin`])
    const mcp = JSON.parse(launch.files[1].content) as { mcpServers: { conductor: { command: string; args: string[] } } }
    expect(mcp.mcpServers.conductor).toEqual({ type: 'stdio', command: helper.helperPath, args: ['mcp', '--store', `${DEVICE}\\store`, '--session', SID] })
    const settings = JSON.parse(launch.files[0].content) as { statusLine: { command: string } }
    // From its drive letter, read alike by Git Bash and PowerShell (fact F10).
    expect(settings.statusLine.command.startsWith(`${DEVICE_FWD}/helper/`)).toBe(true)
    // Without the tools, the settings file alone.
    expect(claudeRemoteLaunch.launch({ ...OPTIONS, tools: false }, WINDOWS, helper, []).args.slice(0, 3)).toEqual(['--settings', `${folder}\\settings.json`, '--effort'])
  })

  it('the launch the holder gets: an .exe by itself, an npm shim through cmd.exe\'s line, and either one the launch check takes', () => {
    const launch = claudeRemoteLaunch.launch(OPTIONS, WINDOWS, helper, [])
    const exe = remoteLaunchSpec(WINDOWS, launch, {}, '~\\work', 80, 24, helper.folder)
    expect(exe.argv).toEqual([WINDOWS.claudePath, ...launch.args])
    expect(checkLaunch(exe, 'windows')).toBeNull()
    const shimmed: RemoteMachineRecord = { ...WINDOWS, claudePath: 'C:\\Users\\ops\\AppData\\Roaming\\npm\\claude.cmd' }
    const shim = remoteLaunchSpec(shimmed, claudeRemoteLaunch.launch(OPTIONS, shimmed, helper, []), {}, '~\\work', 80, 24, helper.folder)
    expect(shim.argv).toEqual(['C:\\Windows\\System32\\cmd.exe'])
    expect(shim.line).toBe(`"C:\\Windows\\System32\\cmd.exe" /d /v:off /s /c ""${shimmed.claudePath}"${launch.args.map((a) => ` "${a}"`).join('')}"`)
    expect(checkLaunch(shim, 'windows')).toBeNull()
  })

  it('a POSIX machine\'s session files are named as before', () => {
    const posix = remoteHelperCommands(POSIX, SID)
    expect(claudeRemoteLaunch.launch(OPTIONS, POSIX, posix, []).args.slice(0, 4)).toEqual(['--settings', `/home/dev/.aicc/${POSIX.did}/sessions/${SID}/settings.json`, '--mcp-config', `/home/dev/.aicc/${POSIX.did}/sessions/${SID}/mcp.json`])
  })
})

// 2.1.3-beta.30 (plan lane L6; L5's hand-off 3): the note of a tab whose
// machine's Check found no Claude Code names where that Check looked: on a
// Windows machine, its logon's Path and the usual install folders.
describe('a Windows machine with no Claude Code found: the sentence names where its Check looked there', () => {
  it('its Path or the usual places on a Windows record, through the provider\'s launch; the PATH of its login shell elsewhere, as before', () => {
    const none = { ...WINDOWS, claudePath: null }
    const helper = remoteHelperCommands(WINDOWS, SID)
    const options: RemoteLaunchOptions = { reconnect: false, cwd: 'C:\\Users\\ops\\work', settings: null, tools: true }
    const WIN = 'Claude Code was not found on its machine at its last Check (not on its Path or in the usual places there); install Claude Code there'
    expect(() => claudeRemoteProgram(none)).toThrow(new Error(WIN))
    expect(() => claudeRemoteLaunch.launch(options, none, helper, [])).toThrow(new Error(WIN))
    expect(() => claudeRemoteProgram({ ...POSIX, claudePath: null })).toThrow(new Error('Claude Code was not found on its machine at its last Check (not on the PATH of its login shell there); install Claude Code there'))
    expect(claudeRemoteProgram(WINDOWS)).toBe(WINDOWS.claudePath)
  })
})

// 2.1.3-beta.30 (lane L6's fix round, review MAJOR): a Claude Code launch
// reads settings files on the host and writes the session's own files there
// before its CLI starts. The Windows table has no script for either yet, so a
// launch that needs one is refused before any exec, with a sentence that
// names what it needs (the tab keeps the usual path); a launch that needs
// neither, and every launch on a POSIX machine, is not.
describe('a Windows launch that needs a script the Windows table does not have yet', () => {
  const OPTIONS: RemoteLaunchOptions = { reconnect: false, cwd: 'C:\\Users\\ops\\work', settings: null, tools: true }
  const planOf = (m: RemoteMachineRecord, o: RemoteLaunchOptions = OPTIONS) => {
    const helper = remoteHelperCommands(m, SID)
    const reads = claudeRemoteLaunch.hostReads(o, m)
    return { name: 'Claude Code', reads, first: claudeRemoteLaunch.launch(o, m, helper, reads.map((r) => ({ from: r.from, path: r.path, content: null }))) }
  }

  /** The table before lane L8 part 1: neither script. */
  const neither = (n: string): boolean => n !== 'reads' && n !== 'files'
  /** The table after lane L8 part 1's build and before its fix round: the session files' script alone. */
  const noReads = (n: string): boolean => n !== 'reads'

  // Lane L8 part 1's fix round (review MAJOR 1): this build's table has both
  // scripts, so Claude Code's launch passes the scripts' gap; the record must
  // still keep its local folder.
  it('Claude Code\'s launch: with this build\'s table, only the local folder is asked for; a table with no host reads names them, and with neither script, both', () => {
    expect(windowsStartGap(WINDOWS, planOf(WINDOWS))).toBe('Claude Code\'s launch names files in the session helper\'s folder on win.lan, and its record does not keep where that folder is (its local application data folder); press Check on its card')
    expect(windowsStartGap({ ...WINDOWS, local: 'C:\\Users\\ops\\AppData\\Local' }, planOf(WINDOWS))).toBeNull()
    expect(windowsStartGap(WINDOWS, planOf(WINDOWS), noReads)).toBe('Claude Code\'s launch needs the session helper to read its settings files on the machine, which it does not do on a Windows machine')
    expect(windowsStartGap(WINDOWS, planOf(WINDOWS), neither)).toBe('Claude Code\'s launch needs the session helper to read its settings files on the machine and write the session\'s own files there, which it does not do on a Windows machine')
  })

  it('each alone names only itself; a provider with no name is Claude Code', () => {
    const plan = planOf(WINDOWS)
    expect(windowsStartGap(WINDOWS, { ...plan, first: { ...plan.first, files: [] } }, noReads)).toBe('Claude Code\'s launch needs the session helper to read its settings files on the machine, which it does not do on a Windows machine')
    expect(windowsStartGap(WINDOWS, { name: 'Other', reads: [], first: plan.first }, neither)).toBe('Other\'s launch needs the session helper to write the session\'s own files there, which it does not do on a Windows machine')
    expect(windowsStartGap(WINDOWS, { reads: plan.reads, first: { ...plan.first, files: [] } }, noReads)).toMatch(/^Claude Code's launch needs/)
  })

  it('a launch that needs neither (a sign-in), no plan, and a POSIX machine\'s launch: none', () => {
    const signIn = planOf(WINDOWS, { ...OPTIONS, configDir: '.aicc-accounts/p1', signIn: {} })
    expect(signIn.reads).toEqual([])
    expect(signIn.first.files).toEqual([])
    expect(windowsStartGap(WINDOWS, signIn)).toBeNull()
    expect(windowsStartGap(WINDOWS, undefined)).toBeNull()
    expect(windowsStartGap(POSIX, planOf(POSIX, { ...OPTIONS, cwd: '/home/dev/work' }))).toBeNull()
  })

  // Lane L6's second fix round (the recheck's MINOR): the Windows table's
  // scripts alone never lift the gate; the record must keep the local
  // application data folder its Check read (machines.ts `local`).
  it('with the scripts there (`has`), a record with no local folder is still refused, naming the Check; one with it is not', () => {
    const all = (): boolean => true
    const plan = planOf(WINDOWS)
    expect(windowsStartGap(WINDOWS, plan, all)).toBe('Claude Code\'s launch names files in the session helper\'s folder on win.lan, and its record does not keep where that folder is (its local application data folder); press Check on its card')
    expect(windowsStartGap({ ...WINDOWS, local: 'C:\\Users\\ops\\AppData\\Local' }, plan, all)).toBeNull()
    // The scripts' gap is said first, with or without the folder.
    expect(windowsStartGap({ ...WINDOWS, local: 'C:\\Users\\ops\\AppData\\Local' }, plan, noReads)).toMatch(/^Claude Code's launch needs the session helper to read its settings files/)
    // Each needs the folder alone; a launch that names none (a sign-in) does not.
    expect(windowsStartGap(WINDOWS, { ...plan, first: { ...plan.first, files: [] } }, all)).toMatch(/does not keep where that folder is/)
    expect(windowsStartGap(WINDOWS, { name: 'Other', reads: [], first: plan.first }, all)).toMatch(/^Other's launch names files in the session helper's folder on win\.lan/)
    expect(windowsStartGap(WINDOWS, planOf(WINDOWS, { ...OPTIONS, configDir: '.aicc-accounts/p1', signIn: {} }), all)).toBeNull()
  })
})

// Lane L6's second fix round (review MINOR F10): a machine whose User Shell
// Folders moved its local application data folder. The scripts make
// `aicc\<did>\` where GetFolderPath finds that folder, and its Check keeps
// that reading (`local`), so a launch names the helper, its store and the
// session's files there, never under the profile's AppData\Local.
describe('a Windows machine whose local application data folder was moved', () => {
  const MOVED: RemoteMachineRecord = { ...WINDOWS, local: 'D:\\Profiles\\ops\\Local\\' }
  const AT = `D:\\Profiles\\ops\\Local\\aicc\\${WINDOWS.did}`

  it('the helper, its store and the session folder are under the record\'s local folder', () => {
    expect(remoteHelperCommands(MOVED, SID)).toEqual({
      helperPath: `${AT}\\helper\\${WINDOWS.helper.folder}\\aicc-helper.exe`, store: `${AT}\\store`, sid: SID, folder: `${AT}\\sessions\\${SID}`,
    })
    // A record with none (no Check of this build): the profile's AppData\Local, as before.
    expect(remoteHelperCommands(WINDOWS, SID).helperPath).toBe(`${DEVICE}\\helper\\${WINDOWS.helper.folder}\\aicc-helper.exe`)
  })

  it('Claude Code\'s files, tools relay and status line name that folder', () => {
    const helper = remoteHelperCommands(MOVED, SID)
    const launch = claudeRemoteLaunch.launch({ reconnect: false, cwd: 'D:\\work', settings: null, tools: true }, MOVED, helper, [])
    expect(launch.args.slice(0, 4)).toEqual(['--settings', `${AT}\\sessions\\${SID}\\settings.json`, '--mcp-config', `${AT}\\sessions\\${SID}\\mcp.json`])
    const mcp = JSON.parse(launch.files[1].content) as { mcpServers: { conductor: { command: string; args: string[] } } }
    expect(mcp.mcpServers.conductor.command).toBe(`${AT}\\helper\\${WINDOWS.helper.folder}\\aicc-helper.exe`)
    const settings = JSON.parse(launch.files[0].content) as { statusLine: { command: string } }
    expect(settings.statusLine.command).toBe(`${AT.replace(/\\/g, '/')}/helper/${WINDOWS.helper.folder}/aicc-helper.exe status --store ${AT.replace(/\\/g, '/')}/store --session ${SID}`)
  })
})

// 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1): a host whose record says its
// Claude Code is at the floor (HOOK_ARGS_MIN_CLAUDE) or later is given the hook mode as a program and its
// arguments, so the host starts the helper with no shell (on a Windows host two
// processes in place of four). The record's own version is the one asked: no
// new question goes to the host, and a record with none, an older one, or one a
// container tab runs from (its Claude Code is the container's own) is given the
// command string as before.
describe('the form of the hook entries on a host follows the version its record says (2.1.3-beta.40)', () => {
  const MAC: RemoteMachineRecord = {
    ...POSIX, host: 'mac.lan', user: 'dev', label: 'Mac', os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', shellIsSh: false,
    claudePath: '/Users/dev/.local/bin/claude', path: '/Users/dev/.local/bin:/usr/bin:/bin',
  }
  const OPTIONS: RemoteLaunchOptions = { model: 'opus[1m]', effortLevel: 'high', reconnect: false, cwd: '/work', settings: null, tools: true }
  type Entry = { type: string; command: string; args?: string[]; timeout: number }
  const hooksOf = (m: RemoteMachineRecord): Record<string, Array<{ matcher: string; hooks: Entry[] }>> => {
    const helper = remoteHelperCommands(m, SID)
    const launch = claudeRemoteLaunch.launch(OPTIONS, m, helper, [])
    return (JSON.parse(launch.files[0].content) as { hooks: Record<string, Array<{ matcher: string; hooks: Entry[] }>> }).hooks
  }
  const statusOf = (m: RemoteMachineRecord): string => {
    const helper = remoteHelperCommands(m, SID)
    return (JSON.parse(claudeRemoteLaunch.launch(OPTIONS, m, helper, []).files[0].content) as { statusLine: { command: string } }).statusLine.command
  }
  const record = (base: RemoteMachineRecord, version?: string): RemoteMachineRecord => (version === undefined ? base : { ...base, claudeVersion: version })

  it.each([['Windows', WINDOWS], ['macOS', MAC], ['Linux', POSIX]] as const)('%s at the floor: all of them are the helper program and its arguments, nothing for a shell', (_name, base) => {
    const m = record(base, HOOK_ARGS_MIN_CLAUDE)
    const helper = remoteHelperCommands(m, SID)
    const hooks = hooksOf(m)
    expect(Object.keys(hooks).sort()).toEqual(asked(HOOK_ARGS_MIN_CLAUDE).sort())
    for (const kind of asked(HOOK_ARGS_MIN_CLAUDE)) {
      // An agent's start alone runs in the background.
      const background = kind === 'SubagentStart' ? { async: true } : {}
      expect(hooks[kind], kind).toEqual([{ matcher: '', hooks: [{ type: 'command', command: helper.helperPath, args: ['hook', '--store', helper.store, '--session', SID], timeout: 10, ...background }] }])
    }
    expect(JSON.stringify(hooks)).not.toMatch(/\bhook --store\b/)
    // Only the hook entries change: the status line stays the command string it was.
    expect(statusOf(m)).toBe(statusOf(base))
    expect(statusOf(m)).toContain(' status ')
  })

  it('a newer version takes it too, and the Windows path goes in as the record gives it, backslashes and all', () => {
    const m = record(WINDOWS, '2.1.290')
    const helper = remoteHelperCommands(m, SID)
    expect(helper.helperPath).toMatch(/^C:\\Users\\ops\\AppData\\Local\\aicc\\/)
    expect(hooksOf(m).Stop[0].hooks[0]).toEqual({ type: 'command', command: helper.helperPath, args: ['hook', '--store', helper.store, '--session', SID], timeout: 10 })
  })

  it.each([['2.1.277'], ['2.1.139'], ['2.0.0'], [`${HOOK_ARGS_MIN_CLAUDE}-rc.1`], ['garbage']] as const)('a record that says %s, one that says nothing: the command string, as before', (version) => {
    for (const base of [WINDOWS, MAC, POSIX]) {
      const asBefore = hooksOf(base)
      expect(JSON.stringify(hooksOf(record(base, version))), `${base.os} ${version}`).toBe(JSON.stringify(asBefore))
      for (const kind of asked()) {
        expect(asBefore[kind][0].hooks[0].args, `${base.os} ${kind}`).toBeUndefined()
        expect(asBefore[kind][0].hooks[0].command, `${base.os} ${kind}`).toContain(' hook --store ')
        expect('async' in asBefore[kind][0].hooks[0], `${base.os} ${kind}`).toBe(kind === 'SubagentStart')
      }
    }
  })

  it('a record a container tab runs from gets the command string, whatever version it carries (the Claude Code there is the container\'s own)', () => {
    const container = { engine: 'docker' as const, id: 'f'.repeat(12), sudo: 'plain' as const }
    const inContainer = { ...POSIX, claudeVersion: '2.1.290', container }
    expect(JSON.stringify(hooksOf(inContainer))).toBe(JSON.stringify(hooksOf(POSIX)))
    expect(hooksOf(inContainer).Stop[0].hooks[0].args).toBeUndefined()
  })

  it('the host\'s own hooks stay first, in their order, and the helper\'s entry is the last of each event', () => {
    const m = record(POSIX, HOOK_ARGS_MIN_CLAUDE)
    const helper = remoteHelperCommands(m, SID)
    const reads = [{ from: 'home' as const, path: '.claude/settings.json', content: JSON.stringify({ hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'node', args: ['notify.js'] }] }], PreCompact: [{ matcher: '', hooks: [{ type: 'command', command: 'compact.sh' }] }] } }) }]
    const settings = JSON.parse(claudeRemoteLaunch.launch(OPTIONS, m, helper, reads).files[0].content) as { hooks: Record<string, Array<{ hooks: Entry[] }>> }
    expect(settings.hooks.Stop).toHaveLength(2)
    expect(settings.hooks.Stop[0].hooks[0]).toEqual({ type: 'command', command: 'node', args: ['notify.js'] })
    expect(settings.hooks.Stop[1].hooks[0].command).toBe(helper.helperPath)
    expect(settings.hooks.Stop[1].hooks[0].args).toEqual(['hook', '--store', helper.store, '--session', SID])
    expect(settings.hooks.PreCompact).toHaveLength(1)
  })

  it('a path the host\'s shells cannot take is still refused, so the tab starts nothing and says why', () => {
    const odd: RemoteMachineRecord = { ...WINDOWS, claudeVersion: HOOK_ARGS_MIN_CLAUDE, home: 'C:\\Users\\o"ps' }
    const helper = remoteHelperCommands(odd, SID)
    expect(() => claudeRemoteSettings(helper, [], false, HOOK_ARGS_MIN_CLAUDE)).toThrow(/cannot be put in a status line or hook command safely/)
    expect(() => claudeRemoteSettings(helper, [], false)).toThrow(/cannot be put in a status line or hook command safely/)
  })
})

// Claude Code puts the synchronized-output marks round each redraw when the
// variable says so. A Windows host's console sends the marks on ahead of the
// text they stand around, so no launch there is given it.
describe('Claude Code on another machine draws its redraws whole, except on a Windows host', () => {
  const NAME = 'CLAUDE_CODE_FORCE_SYNC_OUTPUT'
  const MAC: RemoteMachineRecord = { ...POSIX, host: 'mac.lan', label: 'Mac', os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', shellIsSh: false, claudePath: '/Users/dev/.local/bin/claude' }
  const TAB: RemoteLaunchOptions = { reconnect: false, cwd: '/work', settings: null, tools: true }
  const EVERY_SETTING_OFF: RemoteLaunchOptions = { ...TAB, settings: { classicTerminalCopyPaste: false, clickableQuestions: true, disableBackgroundTasks: false } }
  /** The variables of every start of Claude Code a tab on `m` can make: its session, a sign-in, and the run that renews its limits. */
  const starts = (m: RemoteMachineRecord, o: RemoteLaunchOptions): Record<string, Readonly<Record<string, string>>> => {
    const helper = remoteHelperCommands(m, SID)
    return {
      session: claudeRemoteLaunch.launch(o, m, helper, []).env,
      'sign-in': claudeRemoteLaunch.launch({ ...o, configDir: '.aicc-accounts/p1', signIn: {} }, m, helper, []).env,
      limits: claudeRemoteLaunch.limitsReading!(o, m, helper)!.env,
    }
  }

  it.each([['Linux', POSIX], ['macOS', MAC]] as const)('%s: each start carries it, whatever the settings', (_name, m) => {
    for (const o of [TAB, EVERY_SETTING_OFF]) {
      for (const [start, env] of Object.entries(starts(m, o))) expect(env[NAME], start).toBe('1')
    }
  })

  it('Windows: no start is given it', () => {
    for (const o of [TAB, EVERY_SETTING_OFF]) {
      for (const [start, env] of Object.entries(starts(WINDOWS, o))) expect(env, start).not.toHaveProperty(NAME)
    }
  })
})
