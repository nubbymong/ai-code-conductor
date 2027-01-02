/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D46): a Claude Code session on a machine is told its own id as a local one is
 * (CLAUDE_MULTI_SESSION_ID: what the hook and status commands, the tool server and the CLI's children name their session by). The
 * id on a machine is the session helper's own for the tab (the holder's, the one its hook, status and tool commands already carry),
 * so the value is the helper's `sid`, never the tab's id on this computer. A sign-in start is no session of the app's and is given
 * none; the worktree variable stays missing (the parity list says why: a machine has no worktree of the session's own yet).
 */
import { describe, it, expect } from 'vitest'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { SID_RE } from '../../../src/main/session-helper/protocol'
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
const O: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev/work', settings: null, tools: true }

describe('D46: the session is told its id', () => {
  it('CLAUDE_MULTI_SESSION_ID is the session helper\'s id for the tab, on a Linux and a Windows machine, with tools or without', () => {
    for (const m of [POSIX, WINDOWS]) for (const tools of [true, false]) {
      const helper = remoteHelperCommands(m, `rm${'4'.repeat(30)}`)
      const launch = claudeRemoteLaunch.launch({ ...O, tools }, m, helper, [])
      expect(launch.env.CLAUDE_MULTI_SESSION_ID, `${m.os} tools ${tools}`).toBe(helper.sid)
      expect(SID_RE.test(launch.env.CLAUDE_MULTI_SESSION_ID)).toBe(true)
    }
  })

  it('a session of an account in its own folder is told it too, beside the folder', () => {
    const helper = remoteHelperCommands(POSIX, `rm${'5'.repeat(30)}`)
    const launch = claudeRemoteLaunch.launch({ ...O, configDir: '/home/dev/.aicc/accounts/p1' }, POSIX, helper, [])
    expect(launch.env.CLAUDE_MULTI_SESSION_ID).toBe(helper.sid)
    expect(launch.env.CLAUDE_CONFIG_DIR).toBe('/home/dev/.aicc/accounts/p1')
  })

  it('a sign-in start is told none, and no start is told a worktree\'s variable', () => {
    const helper = remoteHelperCommands(POSIX, `rm${'6'.repeat(30)}`)
    const signIn = claudeRemoteLaunch.launch({ ...O, configDir: '/home/dev/.aicc/accounts/p1', signIn: { email: 'a@example.com', method: 'claudeai' } as never }, POSIX, helper, [])
    expect(signIn.env).not.toHaveProperty('CLAUDE_MULTI_SESSION_ID')
    const main = claudeRemoteLaunch.launch(O, POSIX, helper, [])
    expect(Object.keys(main.env).filter((k) => /WORKTREE/.test(k))).toEqual([])
  })
})
