// @vitest-environment node
//
// What each package gives the app around a start (SessionProvider.startAtBoot,
// startWaits, startsWithoutShell, signInTabLine), and what the app does with
// them for the work that has no tab (providers/start.ts).
//
// The first block builds and registers the REAL packages and reads which
// members each one has; none that would read this computer is run. The others
// run providers/start.ts over stand-ins.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createClaudePackage } from '../../../../src/main/providers/claude'
import { claudeSignInTabLine, claudeStartAtBoot, claudeStartWaits, claudeStartsWithoutShell } from '../../../../src/main/providers/claude/start'
import { createCodexPackage } from '../../../../src/main/providers/codex'
import { getProvider, packageRegistrationProblem, providerMembers, registerProvider, registerProviderPackage, _resetProviderRegistryForTest } from '../../../../src/main/providers/core'
import { discoverAfterStarts, everyStartWait, startHarnessesAtBoot } from '../../../../src/main/providers/start'
import type { ProviderStartAtBoot, SessionProvider } from '../../../../src/main/providers/types'

/** The warnings the log was given. */
const warned = vi.hoisted(() => [] as string[])
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: (line: string) => { warned.push(line) }, logError: vi.fn() }))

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

const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)) }

describe('one package that throws at the app\'s start', () => {
  beforeEach(() => { warned.length = 0 })

  // Mutation to prove this can fail: call each start with no try of its own.
  it('stops neither the other\'s start nor main\'s, and is said in the log by its id', () => {
    const good = vi.fn()
    standIn('claude', { startAtBoot: () => { throw new Error('no such program') } })
    standIn('codex', { startAtBoot: good })
    expect(() => startHarnessesAtBoot(aBoot())).not.toThrow()
    expect(good).toHaveBeenCalledTimes(1)
    expect(warned).toEqual(["[start] The work at the app's start of claude failed (no such program); the app goes on without it"])
  })

  // Mutation to prove this can fail: gather every package's list in one step.
  it('whose list of waits throws keeps the look for each CLI neither from the other\'s look nor from running, once', async () => {
    let end!: () => void
    const brought = new Promise<void>((resolve) => { end = resolve })
    standIn('claude', { startWaits: () => { throw new Error('no list') } })
    standIn('codex', { startWaits: () => [{ hold: 'its look', pending: () => true, wait: () => brought, settled: () => brought }] })
    const discover = vi.fn()
    discoverAfterStarts(Promise.resolve(), discover)
    await settle()
    expect(discover, 'not before the other\'s look has ended').not.toHaveBeenCalled()
    end()
    await settle()
    expect(discover).toHaveBeenCalledTimes(1)
    expect(warned).toEqual(['[start] The wait for the look at start of claude failed (no list); the app goes on without it'])
  })

  // Mutation to prove this can fail: wait for each package's look with no try of its own.
  it('whose wait fails does not keep the look for each CLI from running', async () => {
    standIn('claude', { startWaits: () => [{ hold: 'its look', pending: () => true, wait: () => Promise.resolve(), settled: () => Promise.reject(new Error('gone')) }] })
    const discover = vi.fn()
    discoverAfterStarts(Promise.resolve(), discover)
    await settle()
    expect(discover).toHaveBeenCalledTimes(1)
    expect(warned).toHaveLength(1)
  })
})

describe('the waits asked of every package (everyStartWait)', () => {
  beforeEach(() => { warned.length = 0 })

  // Mutation to prove this can fail: gather every package's list in one step.
  it('holds the other package\'s waits when one package\'s list throws, and says so by its id', () => {
    const wait = { hold: 'its look', pending: () => true, wait: () => Promise.resolve() }
    standIn('claude', { startWaits: () => { throw new Error('no list') } })
    standIn('codex', { startWaits: () => [wait] })
    expect(everyStartWait()).toEqual([wait])
    expect(warned).toEqual(['[start] The list of waits of claude failed (no list); the app goes on without it'])
  })
})

describe('a package that says its accounts sign in in a tab', () => {
  // Mutation to prove this can fail: register it without asking for the line.
  it('is refused without the line that tab types, and accepted with it', () => {
    const claude = createClaudePackage()
    expect(packageRegistrationProblem(claude)).toBeNull()
    const without = { ...claude, session: Object.assign(Object.create(claude.session) as SessionProvider, { signInTabLine: undefined }) }
    const why = 'session.signInTabLine() must be a function when localSignInTab is declared'
    expect(packageRegistrationProblem(without)).toBe(why)
    expect(() => registerProviderPackage(without)).toThrow(why)
  })
})
