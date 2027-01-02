// The start-up sweep of ~/.claude/settings-<sid>.json: a
// file a local launch of this install wrote for a session that is over is
// removed; any other file keeps today's handling (the app's /hook/ entries
// taken out, the file kept).
//
// Each file is built by the app's own builders (the status line command, the
// gateway hooks and the session helper's hook mode), so a change to how a
// launch writes its file shows here. The home and the resources folder are
// this test's own temp folders; the owner-only writer is replaced by a plain
// write, so nothing but those folders is touched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => ({ resources: '', logs: [] as string[] }))

vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.resources }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) },
  logWarn: () => {}, logError: () => {},
}))
// A plain write in place of the owner-only one (only this test's folders).
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const nodeFs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (file: string, data: string) => { nodeFs.writeFileSync(file, data) },
  }
})

const { cleanupStaleHookEntries, cleanupStaleMcpConfigs } = await import('../../../src/main/hooks/boot-cleanup')
const { buildHooksBlock, buildHelperHooksBlock, MVP_EVENTS } = await import('../../../src/main/hooks/session-hooks-writer')
const { HOOK_ARGS_MIN_CLAUDE } = await import('../../../src/main/hooks/helper-hook-commands')
const { buildStatuslineSetting } = await import('../../../src/main/providers/claude/statusline-command')
const { heldAgentSessionId } = await import('../../../src/main/session-helper/protocol')
const { composeProviders } = await import('../../../src/main/providers/compose')

// The sweep takes hooks out by each package that writes such a file (SessionProvider.removeSessionHooks).
composeProviders()

/** App session ids: 12 random bytes as hex, as the app makes them. */
const SID = '181cf10c8af1b95dccecce06'
const OTHER = '51166611f2e5e31450c55ba0'
const HELPER = 'C:\\Users\\user\\AppData\\Local\\AI Code Conductor\\helper\\aicc-helper.exe'
const STORE = 'C:\\Users\\user\\AppData\\Local\\AI Code Conductor\\helper\\store'

let home = ''
let claudeDir = ''

beforeEach(() => {
  home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bootclean-own-')))
  claudeDir = path.join(home, '.claude')
  fs.mkdirSync(claudeDir, { recursive: true })
  h.resources = path.join(home, 'resources')
  h.logs.length = 0
  vi.spyOn(os, 'homedir').mockReturnValue(home)
})
afterEach(() => {
  vi.restoreAllMocks()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(home).startsWith('bootclean-own-') && path.dirname(home) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

/** The status line a local launch of this install writes for `sid`. */
function appStatusLine(sid: string, withUrlFile: boolean, resources = h.resources): unknown {
  const s = buildStatuslineSetting(resources, sid, withUrlFile ? path.join(claudeDir, `ccc-status-${sid}.url`) : undefined)
  expect(s).not.toBeNull()
  return s
}

/** The hooks of a held Claude Code session: the helper's hook mode for its holder
 *  (`claudeVersion`: the Claude Code version its tab ran, for the program form). */
function heldHooks(sid: string, holderOf = sid, claudeVersion?: string): Record<string, unknown[]> {
  const hooks = buildHelperHooksBlock({ helperPath: HELPER, store: STORE, sid: heldAgentSessionId(holderOf, 'claude'), launcher: 'git-bash' }, claudeVersion)
  expect(hooks).not.toBeNull()
  return hooks as Record<string, unknown[]>
}

function put(sid: string, body: unknown): string {
  const f = path.join(claudeDir, `settings-${sid}.json`)
  fs.writeFileSync(f, JSON.stringify(body, null, 2))
  return f
}

const read = (f: string): Record<string, unknown> => JSON.parse(fs.readFileSync(f, 'utf-8')) as Record<string, unknown>

describe('the start-up sweep removes a settings file this install\'s launch left', () => {
  // Mutation to prove this can fail: strip the hooks and keep the file, as before.
  it('a file with the launch\'s status line, its status file and its gateway hooks', () => {
    const f = put(SID, { effortLevel: 'high', statusLine: appStatusLine(SID, true), hooks: buildHooksBlock(SID, 19334, 'token') })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
    expect(h.logs).toEqual([expect.stringContaining('removed 1 settings file(s) an earlier run of the app left')])
  })

  it('the file an earlier start already rewrote with no hooks (the 462-byte leftover)', () => {
    const f = put(SID, { effortLevel: 'high', theme: 'dark', statusLine: appStatusLine(SID, true), permissions: { allow: ['mcp__conductor__canvas_snapshot'] } })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  it('a file whose status line has no status file (the tool server was not up)', () => {
    const f = put(SID, { statusLine: appStatusLine(SID, false), hooks: buildHooksBlock(SID, 19334, 'token') })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  // Mutation to prove this can fail: drop the hook-mode check.
  it('a held session\'s file with no status line of the app\'s (its hooks run the helper\'s hook mode)', () => {
    const f = put(SID, { statusLine: { type: 'command', command: 'my-own-status-line' }, hooks: heldHooks(SID) })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  it('a held session\'s file whose PreToolUse runs the hook mode too', () => {
    const command = (heldHooks(SID).Stop[0] as { hooks: Array<{ command: string }> }).hooks[0].command
    const hooks = Object.fromEntries(MVP_EVENTS.map((e) => [e, [{ matcher: '', hooks: [{ type: 'command', command, timeout: 10 }] }]]))
    const f = put(SID, { hooks })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  // Lane L7 part 2b's second fix round (fact F10): a Windows launch now
  // writes the hook mode with each path from its drive letter, so PowerShell
  // reads it too; a file a build before it wrote quotes each path whole.
  it('a held session\'s file in either Windows form: this build\'s, and the one an earlier build wrote', () => {
    const now = (heldHooks(SID).Stop[0] as { hooks: Array<{ command: string }> }).hooks[0].command
    expect(now.startsWith('C:/Users/user/AppData/Local/AI')).toBe(true)
    const before = `'${HELPER.replace(/\\/g, '/')}' hook --store '${STORE.replace(/\\/g, '/')}' --session ${heldAgentSessionId(SID, 'claude')}`
    for (const command of [now, before]) {
      const f = put(SID, { hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command, timeout: 10 }] }] } })
      expect(cleanupStaleHookEntries(new Set()), command).toBe(1)
      expect(fs.existsSync(f), command).toBe(false)
    }
  })

  // Mutation to prove this can fail: leave the settings files to the hooks pass.
  it('the always-run pass removes it too (the hooks switched off), with the sidecars', () => {
    const f = put(SID, { statusLine: appStatusLine(SID, true) })
    const user = put('work', { statusLine: { type: 'command', command: 'my-own-status-line' } })
    fs.writeFileSync(path.join(claudeDir, `mcp-${SID}.json`), '{}')
    fs.writeFileSync(path.join(claudeDir, `ccc-status-${SID}.url`), 'http://localhost:1/status')
    expect(cleanupStaleMcpConfigs(new Set())).toBe(3)
    expect(fs.existsSync(f)).toBe(false)
    expect(fs.existsSync(user)).toBe(true)
    expect(fs.readdirSync(claudeDir)).toEqual(['settings-work.json'])
  })
})

// 2.1.3-beta.40 (OPT40 PR 8): a Claude Code of 2.1.139 or later starts the hook
// mode from a program and its arguments, so a file an update of the app finds
// may hold three forms: the shell form of an earlier build, the program form,
// and (in a later step) one with both. Each is known as this install's for its
// session by what it runs, never by a shell word.
describe('the start-up sweep knows the program form of the hook mode too', () => {
  const FROM = HOOK_ARGS_MIN_CLAUDE
  const own = (sid: string): { command: string; args: string[] } => (heldHooks(sid, sid, FROM).Stop[0] as { hooks: Array<{ command: string; args: string[] }> }).hooks[0]

  // Mutation to prove this can fail: read the command only, as before.
  it('a held session\'s file with the program form, with the app\'s status line and without it (the user\'s own)', () => {
    expect(own(SID).args).toEqual(['hook', '--store', STORE, '--session', heldAgentSessionId(SID, 'claude')])
    for (const statusLine of [appStatusLine(SID, true), { type: 'command', command: 'my-own-status-line' }, undefined]) {
      const f = put(SID, { ...(statusLine === undefined ? {} : { statusLine }), hooks: heldHooks(SID, SID, FROM) })
      expect(cleanupStaleHookEntries(new Set()), JSON.stringify(statusLine)).toBe(1)
      expect(fs.existsSync(f), JSON.stringify(statusLine)).toBe(false)
      h.logs.length = 0
    }
  })

  it('the always-run pass removes it too (the hooks switched off)', () => {
    const f = put(SID, { hooks: heldHooks(SID, SID, FROM) })
    expect(cleanupStaleMcpConfigs(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  it('a file with PreToolUse alone running the program form is this install\'s too', () => {
    const f = put(SID, { hooks: { PreToolUse: [{ matcher: '', hooks: [own(SID)] }] } })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  // Mutation to prove this can fail: match the program form without the file's id.
  it('the program form for another session\'s holder is not this file\'s: the file stays as it is', () => {
    const body = { hooks: heldHooks(SID, OTHER, FROM) }
    const f = put(SID, body)
    expect(cleanupStaleHookEntries(new Set())).toBe(0)
    expect(cleanupStaleMcpConfigs(new Set())).toBe(0)
    expect(read(f)).toEqual(body)
  })

  it('an active session\'s file with the program form stays as it is', () => {
    const body = { hooks: heldHooks(SID, SID, FROM) }
    const f = put(SID, body)
    expect(cleanupStaleHookEntries(new Set([SID]))).toBe(0)
    expect(cleanupStaleMcpConfigs(new Set([SID]))).toBe(0)
    expect(read(f)).toEqual(body)
  })

  // Mutation to prove this can fail: take any command with arguments for the hook mode.
  it('a command hook of the user\'s own with arguments is left alone, even with the app\'s own words among them', () => {
    const holder = heldAgentSessionId(SID, 'claude')
    const users: Array<[string, unknown]> = [
      ['a program with arguments of its own', { type: 'command', command: 'node', args: ['C:\\tools\\notify.js', '--quiet'] }],
      ['another program with the helper\'s words', { type: 'command', command: 'C:\\tools\\notify.exe', args: ['hook', '--store', STORE, '--session', holder] }],
      ['the helper\'s program with another mode', { type: 'command', command: HELPER, args: ['status', '--store', STORE, '--session', holder] }],
      ['the helper\'s program with a word added', { type: 'command', command: HELPER, args: ['hook', '--store', STORE, '--session', holder, '--also'] }],
      ['the helper\'s program with no arguments', { type: 'command', command: HELPER }],
      ['arguments that are not text', { type: 'command', command: HELPER, args: ['hook', '--store', STORE, '--session', 7] }],
      ['not a command hook', { type: 'http', url: 'http://localhost:1/x', command: HELPER, args: ['hook', '--store', STORE, '--session', holder] }],
    ]
    for (const [what, hook] of users) {
      const body = { hooks: { Stop: [{ matcher: '', hooks: [hook] }] } }
      const f = put(SID, body)
      expect(cleanupStaleHookEntries(new Set()), what).toBe(0)
      expect(cleanupStaleMcpConfigs(new Set()), what).toBe(0)
      expect(read(f), what).toEqual(body)
    }
  })

  it('a file an earlier build wrote (the shell form) is still known, beside the program form', () => {
    const before = `'${HELPER.replace(/\\/g, '/')}' hook --store '${STORE.replace(/\\/g, '/')}' --session ${heldAgentSessionId(SID, 'claude')}`
    const f = put(SID, { hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: before, timeout: 10 }] }] } })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(false)
  })

  // Review finding (HOOK40 PR 1): the describe said a file may hold both forms, and no test wrote one. A file an update of the app finds can: a
  // settings file the shell form wrote, with a kind switched to the program form after it (or the other way round).
  describe('a file with both forms of the hook mode', () => {
    const mixed = (shellHolder: string, programHolder: string, shellFirst: boolean): Record<string, unknown> => {
      const shell = (heldHooks(SID, shellHolder).Stop[0] as { hooks: unknown[] }).hooks[0]
      const program = (heldHooks(SID, programHolder, FROM).Stop[0] as { hooks: unknown[] }).hooks[0]
      const entry = (hook: unknown) => [{ matcher: '', hooks: [hook] }]
      return shellFirst ? { Stop: entry(shell), PreToolUse: entry(program) } : { Stop: entry(program), PreToolUse: entry(shell) }
    }

    it('is this install\'s whichever form comes first: the shell form on one kind and the program form on another', () => {
      for (const shellFirst of [true, false]) {
        const f = put(SID, { hooks: mixed(SID, SID, shellFirst) })
        expect(cleanupStaleHookEntries(new Set()), String(shellFirst)).toBe(1)
        expect(fs.existsSync(f), String(shellFirst)).toBe(false)
      }
    })

    it('is this install\'s when one of the two forms is for this session\'s holder and the other is for another\'s', () => {
      for (const [shellHolder, programHolder] of [[SID, OTHER], [OTHER, SID]]) {
        const f = put(SID, { hooks: mixed(shellHolder, programHolder, true) })
        expect(cleanupStaleHookEntries(new Set()), `${shellHolder}/${programHolder}`).toBe(1)
        expect(fs.existsSync(f), `${shellHolder}/${programHolder}`).toBe(false)
      }
    })

    it('is not this install\'s when both forms are for another session\'s holder: the file stays as it is', () => {
      const body = { hooks: mixed(OTHER, OTHER, true) }
      const f = put(SID, body)
      expect(cleanupStaleHookEntries(new Set())).toBe(0)
      expect(cleanupStaleMcpConfigs(new Set())).toBe(0)
      expect(read(f)).toEqual(body)
    })
  })

  // 2.1.3-beta.43 (ADR-061): a held session whose tool events are posted to
  // its holder's port has http entries beside the command ones.
  describe('a file whose two tool events are posted to the holder\'s port', () => {
    const posted = (holderOf: string): Record<string, unknown[]> => buildHelperHooksBlock(
      { helperPath: HELPER, store: STORE, sid: heldAgentSessionId(holderOf, 'claude'), launcher: 'git-bash', post: { port: 50123, token: 'ab'.repeat(32) } }, FROM)!

    it('is this install\'s by its command entries, and goes', () => {
      expect(JSON.stringify(posted(SID).PreToolUse)).toContain('"type":"http"')
      const f = put(SID, { hooks: posted(SID) })
      expect(cleanupStaleHookEntries(new Set())).toBe(1)
      expect(fs.existsSync(f)).toBe(false)
    })

    it('is not this install\'s when the command entries are another session\'s: the file stays as it is', () => {
      const body = { hooks: posted(OTHER) }
      const f = put(SID, body)
      expect(cleanupStaleHookEntries(new Set())).toBe(0)
      expect(read(f)).toEqual(body)
    })
  })
})

describe('the start-up sweep keeps every other settings file', () => {
  // Mutation to prove these can fail: remove every stale settings file.
  it('an active session\'s file stays as it is', () => {
    const body = { statusLine: appStatusLine(SID, true), hooks: buildHooksBlock(SID, 19334, 'token') }
    const f = put(SID, body)
    expect(cleanupStaleHookEntries(new Set([SID]))).toBe(0)
    expect(cleanupStaleMcpConfigs(new Set([SID]))).toBe(0)
    expect(read(f)).toEqual(body)
  })

  it('a user\'s own file of the same name pattern stays as it is', () => {
    const body = { statusLine: { type: 'command', command: 'node "C:\\\\tools\\\\line.js"' }, hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'echo done' }] }] } }
    const app = put(OTHER, body)
    const named = put('work', body)
    expect(cleanupStaleHookEntries(new Set())).toBe(0)
    expect(cleanupStaleMcpConfigs(new Set())).toBe(0)
    expect(read(app)).toEqual(body)
    expect(read(named)).toEqual(body)
  })

  // Mutation to prove this can fail: drop the id-shape check.
  it('a name that is not an app session id stays, even with the bridge for that name in it', () => {
    const f = put('work', { statusLine: appStatusLine('work', false) })
    expect(cleanupStaleHookEntries(new Set())).toBe(0)
    expect(cleanupStaleMcpConfigs(new Set())).toBe(0)
    expect(fs.existsSync(f)).toBe(true)
  })

  // Mutation to prove these can fail: match the bridge or the hook mode without the file's id.
  it('the bridge for another session, or another install\'s bridge, is not this file\'s', () => {
    const other = put(SID, { statusLine: appStatusLine(OTHER, true) })
    const elsewhere = put(OTHER, { statusLine: appStatusLine(OTHER, true, path.join(home, 'another-install')) })
    expect(cleanupStaleHookEntries(new Set())).toBe(0)
    expect(cleanupStaleMcpConfigs(new Set())).toBe(0)
    expect(fs.existsSync(other)).toBe(true)
    expect(fs.existsSync(elsewhere)).toBe(true)
  })

  it('the hook mode for another session\'s holder is not this file\'s: its app hooks are taken out, the file kept', () => {
    // A held session's file as a build before 2.1.3-beta.14 wrote it, with
    // PreToolUse still on the gateway: that /hook/ entry is what is taken out.
    const f = put(SID, { hooks: { ...heldHooks(SID, OTHER), PreToolUse: buildHooksBlock(SID, 19334, 'token').PreToolUse } })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(fs.existsSync(f)).toBe(true)
    expect(read(f).hooks).toBeUndefined()
    // From 2.1.3-beta.14 every entry runs the hook mode and none names a
    // /hook/ address, so there is nothing to take out: the file stays as it is.
    const body = { hooks: heldHooks(SID, OTHER) }
    put(SID, body)
    expect(cleanupStaleHookEntries(new Set())).toBe(0)
    expect(read(f)).toEqual(body)
  })

  it('a file an SSH session from another computer wrote here: its hooks are taken out, the file kept', () => {
    const statusLine = { type: 'command', command: `CLAUDE_MULTI_SESSION_ID=${SID} CCC_TMUX_BIN=/usr/bin/tmux node /home/user/.claude/conductor-ssh-statusline.js` }
    const f = put(SID, { theme: 'dark', statusLine, hooks: buildHooksBlock(SID, 19555, 'token') })
    expect(cleanupStaleHookEntries(new Set())).toBe(1)
    expect(cleanupStaleMcpConfigs(new Set())).toBe(0)
    expect(read(f)).toEqual({ theme: 'dark', statusLine })
    expect(h.logs).toEqual([expect.stringContaining('took the app\'s hooks out of 1 other file(s), which stay')])
  })
})
