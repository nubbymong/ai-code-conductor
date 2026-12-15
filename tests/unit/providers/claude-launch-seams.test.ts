// 2.1.3-beta.39 (the harness definition, built-in list 10 to 8): Claude Code's
// local start is its package's (providers/claude/local-launch.ts), as the second
// harness's is. This file holds what the conformance table cannot: that the
// session has the group, that the PTY manager names none of the builders the
// start moved with, and that the group refuses a start nobody prepared.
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

  it('the start is the manager\'s branch moved: the builders and the writers are named in the package\'s file', () => {
    const start = text('src/main/providers/claude/local-launch.ts')
    for (const name of ['claudeShellLine', 'claudeDirectStart', 'claudeStartWay', 'writeLocalSessionSettings', 'writeLocalSessionMcpConfig', 'injectHooks', 'startClaudePty']) {
      expect(start.includes(name), `local-launch.ts does not name ${name}`).toBe(true)
    }
  })
})
