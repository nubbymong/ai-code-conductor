// @vitest-environment node
//
// What each package gives the app around a start (SessionProvider.startAtBoot,
// startWaits, startsWithoutShell, signInTabLine), and what the app does with
// them for the work that has no tab (providers/core/start.ts).
//
// The first block builds and registers the REAL packages and reads which
// members each one has; none that would read this computer is run. The others
// run providers/core/start.ts over stand-ins.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createClaudePackage } from '../../../../src/main/providers/claude'
import { claudeSignInTabLine, claudeStartAtBoot, claudeStartWaits, claudeStartsWithoutShell } from '../../../../src/main/providers/claude/start'
import { createCodexPackage } from '../../../../src/main/providers/codex'
import {
  getProvider, providerMembers, registerProvider, registerProviderPackage, startHarnessesAtBoot, _resetProviderRegistryForTest,
} from '../../../../src/main/providers/core'
import type { ProviderStartAtBoot, SessionProvider } from '../../../../src/main/providers/types'

beforeEach(() => { _resetProviderRegistryForTest() })
afterEach(() => { _resetProviderRegistryForTest() })

describe('the two packages\' members around a start', () => {
  // Mutations to prove this can fail: take startAtBoot, or startsWithoutShell,
  // out of Claude Code's package.
  it('Claude Code has all four, its own of providers/claude/start.ts; Codex has only the list of waits', () => {
    registerProviderPackage(createClaudePackage())
    registerProviderPackage(createCodexPackage())
    const had = providerMembers(['startAtBoot', 'startWaits', 'startsWithoutShell', 'signInTabLine']).map((m) => `${m.id}.${m.member}`)
    expect(had).toEqual(['claude.startAtBoot', 'claude.startWaits', 'claude.startsWithoutShell', 'claude.signInTabLine', 'codex.startWaits'])
    const claude = getProvider('claude')
    expect(claude.startAtBoot).toBe(claudeStartAtBoot)
    expect(claude.startWaits).toBe(claudeStartWaits)
    expect(claude.startsWithoutShell).toBe(claudeStartsWithoutShell)
    expect(claude.signInTabLine).toBe(claudeSignInTabLine)
  })

  // Mutation to prove this can fail: list a wait in Codex's package.
  it('a Codex start waits for nothing, with the resume list and without it', () => {
    registerProviderPackage(createCodexPackage())
    const codex = getProvider('codex')
    expect(codex.startWaits!({ resumeList: true })).toEqual([])
    expect(codex.startWaits!({ resumeList: false })).toEqual([])
  })
})

/** A stand-in provider under `id` with only the members given. */
const standIn = (id: 'claude' | 'codex', members: Partial<SessionProvider>): void => {
  registerProvider({ id, ...members } as unknown as SessionProvider)
}
const aBoot = (): ProviderStartAtBoot => ({ env: { PATH: 'C:\\Windows' }, refreshPath: () => Promise.resolve() })

describe('the app\'s start (startHarnessesAtBoot)', () => {
  // Mutation to prove this can fail: call nobody, or stop after the first.
  it('calls every harness\'s own, each once, with what main handed over', () => {
    const first = vi.fn()
    const second = vi.fn()
    standIn('claude', { startAtBoot: first })
    standIn('codex', { startAtBoot: second })
    const boot = aBoot()
    startHarnessesAtBoot(boot)
    for (const call of [first, second]) {
      expect(call).toHaveBeenCalledTimes(1)
      expect((call.mock.calls[0][0] as ProviderStartAtBoot).env).toBe(boot.env)
      expect((call.mock.calls[0][0] as ProviderStartAtBoot).refreshPath).toBe(boot.refreshPath)
    }
  })
})
