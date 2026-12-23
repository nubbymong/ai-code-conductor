/**
 * 2.1.3-beta.42 (lane PARI42, PR 6; D17, D18, D44): the settings file of a Claude Code session on another machine is built by the
 * one function a local session's is (hooks/session-settings.ts sessionSettings), so the three things the app sets over the user's
 * own settings reach both:
 *   - workflows off (the app's setting disableClaudeWorkflows), D17;
 *   - the app's status line, which the app's setting statusLineEnabled switches off, when the user's own status line stays, D18;
 *   - the three canvas read tools allowed without a question, only while the app serves its tools to the session, D44.
 * Pure: the provider's launch from the helper commands core gives a machine's record.
 */
import { describe, it, expect } from 'vitest'
import { claudeRemoteLaunch, claudeRemoteSettings } from '../../../src/main/providers/claude/remote-launch'
import { ASK_TOOL_PERMISSIONS, CANVAS_TOOL_PERMISSIONS, sessionSettings } from '../../../src/main/hooks/session-settings'
import { remoteHelperCommands } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { RemoteLaunchOptions } from '../../../src/main/providers/types'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SID = `rm${'1'.repeat(30)}`
const HELPER = remoteHelperCommands(MACHINE, SID)
const CANVAS_THREE = ['mcp__conductor__canvas_snapshot', 'mcp__conductor__canvas_review', 'mcp__conductor__canvas_inbox']

/** The settings file of the launch, parsed, for the app settings and the user's own settings given. */
function settingsFile(app: Record<string, unknown> | null, user: Record<string, unknown> | null, over: Partial<RemoteLaunchOptions> = {}): Record<string, any> {
  const o: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev/work', settings: app, tools: true, ...over }
  const reads = [{ from: 'home' as const, path: '.claude/settings.json', content: user === null ? null : JSON.stringify(user) }]
  const launch = claudeRemoteLaunch.launch(o, MACHINE, HELPER, reads)
  const file = launch.files.find((f) => f.name === 'settings.json')
  expect(file).toBeDefined()
  return JSON.parse(file!.content) as Record<string, any>
}

describe('D17: the app\'s setting that turns workflows off reaches a session on a machine', () => {
  it('on: disableWorkflows is true in the machine\'s session settings, over the user\'s own value', () => {
    expect(settingsFile({ disableClaudeWorkflows: true }, null).disableWorkflows).toBe(true)
    expect(settingsFile({ disableClaudeWorkflows: true }, { disableWorkflows: false }).disableWorkflows).toBe(true)
  })
  it('off or unset: the user\'s own value stays, and none is written when the user has none', () => {
    expect(settingsFile({ disableClaudeWorkflows: false }, { disableWorkflows: false }).disableWorkflows).toBe(false)
    expect('disableWorkflows' in settingsFile({}, null)).toBe(false)
    expect('disableWorkflows' in settingsFile(null, null)).toBe(false)
  })
})

describe('D18: the app\'s setting that turns its status line off keeps the user\'s own on a machine', () => {
  const mine = { type: 'command', command: 'my-own-status-line' }
  it('on (the default): the helper\'s status mode replaces the user\'s own status line', () => {
    for (const app of [null, {}, { statusLineEnabled: true }]) {
      const s = settingsFile(app, { statusLine: mine })
      expect(s.statusLine.type, JSON.stringify(app)).toBe('command')
      expect(s.statusLine.command, JSON.stringify(app)).toContain(' status --store ')
    }
  })
  it('off: the user\'s own status line stays, and none is written when the user has none', () => {
    expect(settingsFile({ statusLineEnabled: false }, { statusLine: mine }).statusLine).toEqual(mine)
    expect('statusLine' in settingsFile({ statusLineEnabled: false }, {})).toBe(false)
    // The hooks are the app's own and still go: the session's conversation comes from them.
    expect(Object.keys(settingsFile({ statusLineEnabled: false }, {}).hooks).length).toBeGreaterThan(0)
  })
})

describe('D44: the three canvas read tools are allowed without a question, while the tools are served', () => {
  it('exactly the three reads: never canvas_render, never Ask Conductor\'s own', () => {
    const allow = settingsFile({}, null).permissions.allow as string[]
    expect(allow).toEqual(CANVAS_THREE)
    expect(allow).toEqual([...CANVAS_TOOL_PERMISSIONS])
    expect(allow).not.toContain('mcp__conductor__canvas_render')
    for (const t of ASK_TOOL_PERMISSIONS) expect(allow).not.toContain(t)
  })
  it('added to the user\'s own allow list, none twice; their deny and ask lists are not touched', () => {
    const user = { permissions: { allow: ['Bash(ls)', CANVAS_THREE[1]], deny: ['Bash(rm *)', 'mcp__conductor__canvas_snapshot'], ask: ['Edit'], defaultMode: 'plan' } }
    const p = settingsFile({}, user).permissions
    expect(p.allow).toEqual(['Bash(ls)', CANVAS_THREE[1], CANVAS_THREE[0], CANVAS_THREE[2]])
    expect(p.deny).toEqual(user.permissions.deny)
    expect(p.ask).toEqual(user.permissions.ask)
    expect(p.defaultMode).toBe('plan')
  })
  it('a malformed permissions value is left exactly as it is', () => {
    for (const permissions of ['yes', ['x'], 7, null, { allow: 'x' }, { allow: { a: 1 } }]) {
      expect(settingsFile({}, { permissions }).permissions, JSON.stringify(permissions)).toEqual(permissions)
    }
  })
  it('none while the app serves no tools to the session', () => {
    expect('permissions' in settingsFile({}, null, { tools: false })).toBe(false)
    expect(settingsFile({}, { permissions: { allow: ['Bash(ls)'] } }, { tools: false }).permissions).toEqual({ allow: ['Bash(ls)'] })
  })
  it('a session in an account\'s own folder takes them too, over the user\'s settings as that folder keeps them', () => {
    const s = settingsFile({ disableClaudeWorkflows: true }, { permissions: { allow: ['Bash(ls)'] } }, { configDir: '/home/dev/.aicc/accounts/p1' })
    expect(s.permissions.allow).toEqual(['Bash(ls)', ...CANVAS_THREE])
    expect(s.disableWorkflows).toBe(true)
  })
})

describe('one function for both launches: the same input gives the same settings but for the closed list of differing keys', () => {
  it('the machine\'s file is sessionSettings of the user\'s own settings less mcpServers, with the helper\'s status line and the hooks', () => {
    const user = { outputStyle: 'x', env: { A: '1' }, mcpServers: { s: {} }, permissions: { allow: ['Bash(ls)'], deny: ['Bash(rm *)'] }, disableWorkflows: false, effortLevel: 'high' }
    const remote = settingsFile({ disableClaudeWorkflows: true }, user)
    const { mcpServers: _gone, ...rest } = user
    const local = sessionSettings(rest, { workflowsOff: true, statusLine: remote.statusLine, allowTools: CANVAS_TOOL_PERMISSIONS })
    // The closed list of keys that differ: the hooks (each launch overlays its own, as the helper's hook mode here).
    const { hooks: _h, ...remoteRest } = remote
    expect(remoteRest).toEqual(local)
  })
  it('claudeRemoteSettings called as before (no app settings) still gives the status line and hooks alone over the user\'s settings', () => {
    const s = claudeRemoteSettings(HELPER, [], false, null) as Record<string, any>
    expect(Object.keys(s).sort()).toEqual(['hooks', 'statusLine'])
  })
})
