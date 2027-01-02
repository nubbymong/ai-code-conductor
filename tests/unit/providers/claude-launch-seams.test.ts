// 2.1.3-beta.39 (the harness definition, the launch move, part one): Claude
// Code's local start is its package's (providers/claude/local-launch.ts), as the
// second harness's is. The tab rows of the conformance table stay built in (the
// prologue a tab shares with the start is still the manager's); this file holds
// what that table cannot: that the session has the group, that the PTY manager
// names none of the builders the start moved with, that the group refuses a
// start nobody prepared, and that the start's file imports none of three of
// the manager's modules (sessions/launch-bindings, sessions/process-gone,
// ipc/setup-handlers), whose doors it is handed through its core instead.
import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { composeProviders } from '../../../src/main/providers/compose'
import { listProviderPackages, _resetProviderRegistryForTest } from '../../../src/main/providers/core'
import type { ProviderPackage } from '../../../src/main/providers/core'
import type { LocalLaunchCore, LocalLaunchRequest } from '../../../src/main/providers/types'

const ROOT = path.resolve(__dirname, '..', '..', '..')
const text = (file: string): string => fs.readFileSync(path.join(ROOT, ...file.split('/')), 'utf8')

function registered(): Record<string, ProviderPackage> {
  _resetProviderRegistryForTest()
  composeProviders()
  return Object.fromEntries(listProviderPackages().map((p) => [p.id, p]))
}
afterEach(() => { _resetProviderRegistryForTest() })

describe('Claude Code starts a local tab through its package', () => {
  it('its session has a local launch group, as the second harness does', () => {
    const packages = registered()
    for (const p of Object.values(packages)) expect(typeof p.session.localLaunch?.start, p.id).toBe('function')
    const groups = new Set(Object.values(packages).map((p) => p.session.localLaunch))
    expect(groups.size).toBe(Object.keys(packages).length)
  })

  // LOGS40 PR 3: the Logs page offers Start from this on a harness only when its launch says it carries the opening text.
  // Claude Code's does (the PTY manager keeps the text for a Start from this launch as for Ask), as the second harness's does.
  it('its start declares that it carries the opening text of a Start from this', () => {
    const { claude } = registered()
    expect(claude.session.localLaunch?.carriesStartFrom).toBe(true)
  })

  it('a start the PTY manager prepared nothing for is refused, not guessed at', () => {
    const { claude } = registered()
    const request = { sessionId: 's1', id: 'claude', provider: claude.session, options: undefined, resolvedCwd: '/work', cols: 80, rows: 24 } as unknown as LocalLaunchRequest
    expect(() => claude.session.localLaunch!.start(request, {} as LocalLaunchCore)).toThrow(/prepared/)
  })

  it('the PTY manager names none of the builders and writers the start moved with', () => {
    const manager = text('src/main/pty-manager.ts')
    for (const name of ['claudeShellLine', 'claudeDirectStart', 'claudeStartWay', 'claudeAgentsObject', 'claudeLaunchProgram', 'recoverOrphanResumeLaunch', 'writeLocalSessionSettings', 'writeLocalSessionMcpConfig', 'injectHooks', 'startClaudePty']) {
      expect(manager.includes(name), `pty-manager.ts still names ${name}`).toBe(false)
    }
  })

  it('the start\'s file imports none of sessions/launch-bindings, sessions/process-gone or ipc/setup-handlers', () => {
    const start = text('src/main/providers/claude/local-launch.ts')
    for (const module of ['sessions/launch-bindings', 'sessions/process-gone', 'ipc/setup-handlers']) {
      expect(start.includes(`/${module}'`), `local-launch.ts imports ${module}`).toBe(false)
    }
  })

  it('the start is the manager\'s branch moved: the builders and the writers are named in the package\'s file', () => {
    const start = text('src/main/providers/claude/local-launch.ts')
    for (const name of ['claudeShellLine', 'claudeDirectStart', 'claudeStartWay', 'writeLocalSessionSettings', 'writeLocalSessionMcpConfig', 'injectHooks', 'startClaudePty']) {
      expect(start.includes(name), `local-launch.ts does not name ${name}`).toBe(true)
    }
  })
})
