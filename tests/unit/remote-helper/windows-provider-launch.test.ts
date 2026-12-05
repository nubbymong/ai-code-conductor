/**
 * 2.1.3-beta.30, plan lane L6 (planning #492): Claude Code's remote launch on
 * a Windows machine through the session helper: its status line and hook
 * commands (L5's hand-off 2), and its session files (step L6.3), written as
 * the local Windows launch writes them. Pure: the provider's launch, from the
 * helper commands core gives a Windows record.
 */
import { describe, it, expect } from 'vitest'
import { claudeRemoteHookLauncher, claudeRemoteSettings } from '../../../src/main/providers/claude/remote-launch'
import { HELPER_HOOK_KINDS } from '../../../src/main/session-helper/protocol'
import { remoteHelperCommands } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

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

describe('L5\'s hand-off 2: the status line and hook commands take a Windows machine\'s helper path', () => {
  it('a Windows drive path runs through Git for Windows\' bash, its backslashes made forward slashes; any other through /bin/sh', () => {
    expect(claudeRemoteHookLauncher(remoteHelperCommands(WINDOWS, SID))).toBe('git-bash')
    expect(claudeRemoteHookLauncher(remoteHelperCommands(POSIX, SID))).toBe('sh')
    const settings = claudeRemoteSettings(remoteHelperCommands(WINDOWS, SID), []) as { statusLine: { command: string }; hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
    const exe = `${DEVICE_FWD}/helper/${WINDOWS.helper.folder}/aicc-helper.exe`
    expect(settings.statusLine).toEqual({ type: 'command', command: `'${exe}' status --store '${DEVICE_FWD}/store' --session ${SID}` })
    expect(Object.keys(settings.hooks).sort()).toEqual([...HELPER_HOOK_KINDS].sort())
    for (const kind of HELPER_HOOK_KINDS) expect(settings.hooks[kind][0].hooks[0].command, kind).toBe(`'${exe}' hook --store '${DEVICE_FWD}/store' --session ${SID}`)
  })

  it('a profile folder with a space, a quote mark and letters outside ASCII is one quoted word', () => {
    const helper = remoteHelperCommands({ ...WINDOWS, home: 'C:\\Users\\b\u00e9b\u00e9 o\'k' }, SID)
    const settings = claudeRemoteSettings(helper, []) as { statusLine: { command: string } }
    expect(settings.statusLine.command).toBe(`'C:/Users/b\u00e9b\u00e9 o'\\''k/AppData/Local/aicc/${WINDOWS.did}/helper/${WINDOWS.helper.folder}/aicc-helper.exe' status --store 'C:/Users/b\u00e9b\u00e9 o'\\''k/AppData/Local/aicc/${WINDOWS.did}/store' --session ${SID}`)
  })

  it('a POSIX machine\'s commands are as before', () => {
    const settings = claudeRemoteSettings(remoteHelperCommands(POSIX, SID), []) as { statusLine: { command: string } }
    expect(settings.statusLine.command).toBe(`'/home/dev/.aicc/${POSIX.did}/helper/${POSIX.helper.folder}/aicc-helper' status --store '/home/dev/.aicc/${POSIX.did}/store' --session ${SID}`)
  })
})
