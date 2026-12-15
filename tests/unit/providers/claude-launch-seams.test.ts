// 2.1.3-beta.39 (the harness definition, built-in list 10 to 0): Claude Code
// reaches the app only through its package, as the second harness does. This
// file holds what the conformance table cannot: that each member a cell names
// does the item (not only that it exists), that the launch's modules live in
// the package, and that the app's own files no longer hold what moved.
import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { composeProviders } from '../../../src/main/providers/compose'
import { listProviderPackages, _resetProviderRegistryForTest } from '../../../src/main/providers/core'
import type { ProviderPackage } from '../../../src/main/providers/core'
import type { HookEvent } from '../../../src/shared/hook-types'

const ROOT = path.resolve(__dirname, '..', '..', '..')
const text = (file: string): string => fs.readFileSync(path.join(ROOT, ...file.split('/')), 'utf8')
const exists = (file: string): boolean => fs.existsSync(path.join(ROOT, ...file.split('/')))

function registered(): Record<string, ProviderPackage> {
  _resetProviderRegistryForTest()
  composeProviders()
  return Object.fromEntries(listProviderPackages().map((p) => [p.id, p]))
}
afterEach(() => { _resetProviderRegistryForTest() })

const event = (name: string, payload: Record<string, unknown> = {}, extra: Partial<HookEvent> = {}): HookEvent => ({ sessionId: 's1', event: name, payload, ts: 1_700_000_000_000, ...extra } as HookEvent)

describe('the launch line, the direct start, the launch walk and the start lookup are Claude Code\'s package files', () => {
  const MOVED: ReadonlyArray<readonly [string, string]> = [
    ['src/main/spawn-claude-command.ts', 'src/main/providers/claude/launch-line.ts'],
    ['src/main/claude-direct-launch.ts', 'src/main/providers/claude/direct-launch.ts'],
    ['src/main/claude-launch-walk.ts', 'src/main/providers/claude/launch-walk.ts'],
    ['src/main/claude-start-lookup.ts', 'src/main/providers/claude/start-lookup.ts'],
  ]
  it.each(MOVED)('%s is %s', (from, to) => {
    expect(exists(from), `${from} is still in the app`).toBe(false)
    expect(exists(to), `${to} is not in the package`).toBe(true)
  })
})

describe('Claude Code starts a local tab, a held one and its hooks through its package', () => {
  it('its session has a local launch, a held tool launch and the hook members the second harness has', () => {
    const claude = registered().claude.session as unknown as Record<string, unknown>
    expect(typeof (claude.localLaunch as { start?: unknown } | undefined)?.start).toBe('function')
    expect(typeof claude.heldToolLaunch).toBe('function')
    expect(typeof claude.prepareSessionHooks).toBe('function')
    expect(typeof claude.rewriteSessionHooks).toBe('function')
  })

  it('its account folders are prepared by its package, over the profile store, and are not the managed accounts flow', () => {
    const claude = registered().claude as unknown as { realmFolders?: { prepare?: unknown; managedAccounts?: unknown } }
    expect(typeof claude.realmFolders?.prepare).toBe('function')
    // The accounts service keys its managed flows on a realm folder operation set that does not say otherwise.
    expect(claude.realmFolders?.managedAccounts).toBe(false)
  })

  it('the PTY manager names none of Claude Code\'s launch builders', () => {
    const manager = text('src/main/pty-manager.ts')
    for (const name of ['claudeShellLine', 'claudeDirectStart', 'claudeStartWay', 'buildClaudeLaunchCommand', 'claudeAgentsObject', 'resolveResumeLaunch']) {
      expect(manager.includes(name), `pty-manager.ts still names ${name}`).toBe(false)
    }
  })
})

describe('a session\'s hook event is read as working, needs you or done by its own package (lifecycle.attentionOf)', () => {
  it('Claude Code: each blocking notification needs you; the user or agent acting is working; anything else is ignored', () => {
    const of = registered().claude.session.lifecycle?.attentionOf
    expect(typeof of).toBe('function')
    for (const t of ['permission_prompt', 'idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog']) {
      expect(of!(event('Notification', { notification_type: t })), t).toBe('needs-you')
    }
    expect(of!(event('Notification', { notification_type: 'auth_success' }))).toBeNull()
    expect(of!(event('Notification', {}))).toBeNull()
    for (const name of ['UserPromptSubmit', 'PreToolUse', 'PostToolUse']) expect(of!(event(name)), name).toBe('working')
    for (const name of ['Stop', 'SessionStart', 'SubagentStop', 'PermissionRequest']) expect(of!(event(name)), name).toBeNull()
  })

  it('the second harness: its approval request needs you, its turn\'s end is done, the user or agent acting is working', () => {
    const of = registered().codex.session.lifecycle?.attentionOf
    expect(typeof of).toBe('function')
    expect(of!(event('PermissionRequest', { turn_id: 't1' }, { toolName: 'shell' } as never))).toBe('needs-you')
    expect(of!(event('Stop'))).toBe('done')
    expect(of!(event('UserPromptSubmit'))).toBe('working')
    expect(of!(event('SessionStart'))).toBeNull()
  })

  it('the attention source asks the session\'s package and keeps no harness\'s own mapping or idle record', () => {
    const source = text('src/main/attention-source.ts')
    expect(source.includes('codexAttentionForEvent')).toBe(false)
    expect(source.includes('REMOTE_ATTENTION_NOTIFICATIONS')).toBe(false)
    expect(exists('src/main/codex-idle-attention.ts'), 'the second harness\'s idle record is still in the app').toBe(false)
  })
})
