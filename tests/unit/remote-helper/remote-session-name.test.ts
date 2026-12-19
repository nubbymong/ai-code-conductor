// 2.1.3-beta.34 (lane NS): a tab through the session helper on another
// machine hands Claude Code its name at every start, and reads it back.
//  - core's launch (remoteLaunchOf) takes the tab's name from the spawn
//    (configLabel, which TerminalView sets at every start: a fresh one, a
//    Restart, a reconnect, an account's own folder), never for an Ask
//    Conductor tab or a sign-in tab;
//  - the package's arguments carry `--name` and the name, before where the
//    conversation is resumed: exactly the name on a POSIX machine, whose
//    login shell's wrapper takes them as positional parameters; its Windows
//    form on a Windows machine, whose cmd.exe and PowerShell lines refuse a
//    value with `"` or `%` or a trailing backslash, so a name never stops a
//    launch there;
//  - the status keeps `session_name` and gives it to the tab as `sessionName`,
//    where a /rename in the session renames the tab.
// Pure: nothing is dialled.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CLAUDE_STATUS_KEEP, claudeRemoteArgs, claudeRemoteLaunch, claudeRemoteStatusLine } from '../../../src/main/providers/claude/remote-launch'
import { remoteLaunchOf } from '../../../src/main/remote-helper'
import { remoteHelperCommands, remoteLaunchSpec, remoteSessionId, windowsProgramStart } from '../../../src/main/remote-helper/session'
import { checkLaunch } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { RemoteLaunchOptions } from '../../../src/main/providers/types'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { cleanSessionName, sessionNameForWindowsShell } from '../../../src/shared/session-name'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, path: '',
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows',
}
const SSH_TAB: SSHOptions = { host: 'box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const NAMES = [
  'fix login bug',
  "Zo\u00eb O'Neil's \"big\" fix",
  '$(touch pwned) `id` ; rm -rf ~ && echo $HOME | cat > out < in',
  '100% done ^& !x! (paren) %PATH%',
  'C:\\temp\\',
  'tab\there\r\nnew line',
  '-n --dangerously-skip-permissions',
]

const opts = (over: Partial<RemoteLaunchOptions> = {}): RemoteLaunchOptions => ({ reconnect: false, cwd: '/home/dev/work', settings: null, tools: false, ...over })
const after = (args: readonly string[], flag: string): string | undefined => {
  const at = args.indexOf(flag)
  return at < 0 ? undefined : args[at + 1]
}

describe('the package\'s arguments', () => {
  // Mutation to prove this can fail: leave the name out of claudeRemoteArgs.
  it('a POSIX machine: exactly the name, after the config\'s options and before the conversation', () => {
    for (const name of NAMES) {
      const args = claudeRemoteArgs(opts({ sessionName: cleanSessionName(name)!, model: 'opus', reconnect: true, conversation: UUID, extraArgs: '--verbose' }))
      expect(after(args, '--name'), name).toBe(cleanSessionName(name))
      expect(args.indexOf('--name')).toBeGreaterThan(args.indexOf('opus'))
      expect(args.indexOf('--name')).toBeLessThan(args.indexOf('--resume'))
      expect(args[args.length - 1]).toBe('--verbose')
    }
  })

  // Mutation to prove this can fail: hand a Windows machine the name as it is.
  it('a Windows machine: its Windows form, which its cmd.exe line never refuses', () => {
    for (const name of NAMES) {
      const clean = cleanSessionName(name)!
      const args = claudeRemoteArgs(opts({ sessionName: clean }), true)
      expect(after(args, '--name'), name).toBe(sessionNameForWindowsShell(clean))
      expect(() => windowsProgramStart(WINDOWS, WINDOWS.claudePath!, args), name).not.toThrow()
    }
  })

  it('no name, no option; the package launch reads the machine\'s flavour', () => {
    expect(claudeRemoteArgs(opts())).not.toContain('--name')
    const win = claudeRemoteLaunch.launch(opts({ sessionName: 'a "b" 5%', cwd: 'C:\\Users\\dev\\work' }), WINDOWS, remoteHelperCommands(WINDOWS, remoteSessionId('t')), [])
    expect(after(win.args, '--name')).toBe('a \u201db\u201d 5\uff05')
    const posix = claudeRemoteLaunch.launch(opts({ sessionName: 'a "b" 5%' }), LINUX, remoteHelperCommands(LINUX, remoteSessionId('t')), [])
    expect(after(posix.args, '--name')).toBe('a "b" 5%')
    // An npm shim on the Windows machine: cmd.exe's exact line, which the launch check takes.
    const shim = remoteLaunchSpec(WINDOWS, win, {}, '~\\work', 80, 24, remoteHelperCommands(WINDOWS, remoteSessionId('t')).folder)
    expect(shim.line).toContain(' "--name" "a \u201db\u201d 5\uff05"')
    expect(checkLaunch(shim, 'windows')).toBeNull()
  })

  it('an exclamation mark on a Windows machine: as written where its Claude Code is an .exe, U+FF01 elsewhere', () => {
    const named = (m: RemoteMachineRecord) => after(claudeRemoteLaunch.launch(opts({ sessionName: 'done!' }), m, remoteHelperCommands(m, remoteSessionId('t')), []).args, '--name')
    expect(named({ ...WINDOWS, claudePath: 'C:\\Users\\dev\\.local\\bin\\claude.exe' })).toBe('done!')
    expect(named(WINDOWS)).toBe('done\uff01')
    expect(named(LINUX)).toBe('done!')
  })

  it('a sign-in tab\'s launch has no name', () => {
    const l = claudeRemoteLaunch.launch(opts({ sessionName: 'x', signIn: {}, configDir: '/home/dev/.aicc/accounts/p1' }), LINUX, remoteHelperCommands(LINUX, remoteSessionId('t')), [])
    expect(l.args).not.toContain('--name')
  })
})

describe('core\'s launch takes the tab\'s name from the spawn', () => {
  const spec = (o: Record<string, unknown>, launchAs: Record<string, unknown> = {}) =>
    remoteLaunchOf(claudeRemoteLaunch, LINUX, { ssh: SSH_TAB, ...o }, null, () => true, remoteSessionId('t'), 100, 30, false, false, launchAs).spec

  // Mutation to prove this can fail: drop sessionName from remoteLaunchOf's options.
  it('every start carries it as an argument, exactly', () => {
    for (const name of NAMES) expect(after(spec({ configLabel: name }).argv, '--name'), name).toBe(cleanSessionName(name))
  })

  it('a Restart after a rename in the app: the new name', () => {
    expect(after(spec({ configLabel: 'first' }).argv, '--name')).toBe('first')
    expect(after(spec({ configLabel: 'renamed' }).argv, '--name')).toBe('renamed')
  })

  it('never for an Ask Conductor tab, or a tab with no name', () => {
    expect(spec({ configLabel: 'Ask', isAsk: true }).argv).not.toContain('--name')
    expect(spec({}).argv).not.toContain('--name')
    expect(spec({ configLabel: '  ' }).argv).not.toContain('--name')
    expect(spec({ configLabel: 'default' }).argv).not.toContain('--name')
  })

  it('never for a sign-in tab', () => {
    expect(spec({ configLabel: 'x' }, { configDir: '/home/dev/.aicc/accounts/p1', signIn: {} }).argv).not.toContain('--name')
  })

  // Review finding 5 (fixer round). Mutation to prove this can fail: leave
  // extraArgs out of remoteLaunchOf's launchSessionName.
  it('never when the user\'s own extra arguments name the session: theirs is the only name', () => {
    const argv = spec({ configLabel: 'x', extraArgs: '-n mine' }).argv
    expect(argv).not.toContain('--name')
    expect(argv.filter((a: string) => a === '-n')).toHaveLength(1)
    expect(after(argv, '-n')).toBe('mine')
  })
})

describe('the status gives the tab Claude Code\'s name for the session', () => {
  it('session_name is kept', () => {
    expect(CLAUDE_STATUS_KEEP).toContain('session_name')
  })

  // Mutation to prove this can fail: drop sessionName from claudeRemoteStatusLine.
  it('as sessionName; absent or empty: none', () => {
    expect(claudeRemoteStatusLine({ session_name: 'renamed there', model: { id: 'm' } })).toMatchObject({ sessionName: 'renamed there' })
    expect(claudeRemoteStatusLine({ model: { id: 'm' } })).not.toHaveProperty('sessionName')
    expect(claudeRemoteStatusLine({ session_name: '', model: { id: 'm' } })).not.toHaveProperty('sessionName')
    expect(claudeRemoteStatusLine({ session_name: 42, model: { id: 'm' } })).not.toHaveProperty('sessionName')
  })

  // Review finding 1 (fixer round). Mutation to prove this can fail: drop
  // conversationId from claudeRemoteStatusLine.
  it('the conversation it is from, as conversationId (Claude Code\'s own id shape only), so a /clear or a /resume there is told apart', () => {
    const id = '0123abcd-4567-89ab-cdef-0123456789ab'
    expect(claudeRemoteStatusLine({ session_id: id, session_name: 'x' })).toMatchObject({ conversationId: id, sessionName: 'x' })
    for (const v of [undefined, '', 'another-session', `${id}x`, 42, { id }]) {
      expect(claudeRemoteStatusLine({ session_id: v, session_name: 'x' }), String(v)).not.toHaveProperty('conversationId')
    }
  })

  it('a name of astral characters stays inside the watcher\'s bound on a status string (256 UTF-16 units)', () => {
    const line = claudeRemoteStatusLine({ session_name: String.fromCodePoint(0x1f680).repeat(300) })
    expect(line!.sessionName!.length).toBeLessThanOrEqual(256)
    expect(line!.sessionName!.startsWith(String.fromCodePoint(0x1f680).repeat(100))).toBe(true)
  })
})

describe('the helper protocol names what the status keeps', () => {
  const doc = readFileSync(resolve(__dirname, '../../../docs/remote/helper-protocol.md'), 'utf8').replace(/\r\n/g, '\n').replace(/\s+/g, ' ')

  // Review finding 2 (fixer round). Mutation to prove this can fail: take
  // `session_name` out of the keep list in docs/remote/helper-protocol.md.
  it('every field of CLAUDE_STATUS_KEEP is named there (whole, or by the end of its path as the list abbreviates it), session_name included', () => {
    for (const field of CLAUDE_STATUS_KEEP) {
      const parts = field.split('.')
      const named = parts.some((_, i) => doc.includes('`' + parts.slice(i).join('.') + '`'))
      expect(named, field).toBe(true)
    }
    expect(doc.includes('`session_name`'), 'session_name').toBe(true)
  })

  it('says what the host\'s session id becomes: conversationId, in Claude Code\'s own shape, the one display key', () => {
    // (A plain boolean, so a failure does not print the whole document.)
    for (const word of ['`sessionName`', '`conversationId`', 'Claude Code\'s own UUID shape']) expect(doc.includes(word), word).toBe(true)
  })
})
