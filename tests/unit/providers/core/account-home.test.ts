// @vitest-environment node
//
// A package that keeps its accounts' homes itself (ProviderPackage.accountHome): what registration takes of it, and
// that a harness claim may name its members. And who manages a package's accounts, as the package states it
// (ProviderPackage.accountsManagedBy).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createCodexPackage } from '../../../../src/main/providers/codex'
import { createClaudePackage } from '../../../../src/main/providers/claude'
import { composeProviders } from '../../../../src/main/providers/compose'
import { AccountsService, ConsumerLeaseRegistry, SecretHandleStore, listProviderPackages, memberProblem, packageRegistrationProblem, registerProviderPackage, _resetProviderRegistryForTest } from '../../../../src/main/providers/core'
import type { ProviderAccountHomeOperations, ProviderPackage } from '../../../../src/main/providers/core'

vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

beforeEach(() => { _resetProviderRegistryForTest() })
afterEach(() => { _resetProviderRegistryForTest() })

const operations: ProviderAccountHomeOperations = { keeps: () => true, startEnv: (env) => env }
const withHomes = (accountHome: unknown): ProviderPackage => ({ ...createCodexPackage(), accountsManagedBy: 'package', accountHome }) as ProviderPackage

describe('a package that keeps its accounts\' homes', () => {
  // Mutation to prove this can fail: register whatever the member holds.
  it.each([
    ['nothing at all', null],
    ['a word', 'yes'],
    ['no keeps', { startEnv: operations.startEnv }],
    ['no startEnv', { keeps: operations.keeps }],
    ['a word for keeps', { ...operations, keeps: 'yes' }],
  ])('is refused when the member is %s', (_name, accountHome) => {
    expect(packageRegistrationProblem(withHomes(accountHome))).toMatch(/^accountHome/)
    expect(() => registerProviderPackage(withHomes(accountHome))).toThrow(/accountHome/)
  })

  it('registers with the two functions, and a claim may name each', () => {
    const pkg = withHomes(operations)
    expect(() => registerProviderPackage(pkg)).not.toThrow()
    for (const member of ['accountHome.keeps', 'accountHome.startEnv']) {
      expect(memberProblem(pkg, member)).toBeNull()
      expect(memberProblem(createCodexPackage(), member)).toBe(`member ${member} does not resolve on the package`)
    }
  })
})

/** Whether the accounts service says it manages each package's accounts. */
const managedAccounts = (packages: readonly ProviderPackage[]) => new AccountsService({
  store: () => null, leases: new ConsumerLeaseRegistry(), secrets: new SecretHandleStore({ now: () => 0 }), packages: () => packages,
  preference: () => 'on', experimentalEnabled: () => [], platform: 'win32', randomHex: () => 'a'.repeat(32), log: () => {},
}).snapshot().providers.map((p) => [p.providerId, p.managedAccounts])

describe('who manages a package\'s accounts', () => {
  it('is stated by each package the app ships: Claude Code keeps its own homes, Codex\'s accounts are the registry\'s', () => {
    expect(createClaudePackage().accountsManagedBy).toBe('package')
    expect(createCodexPackage().accountsManagedBy).toBe('registry')
  })

  // Mutation to prove this can fail: drop one of the registration's rules on the statement.
  it.each<[string, Record<string, unknown>]>([
    ['a third word', { accountsManagedBy: 'both' }],
    ['account folders and no statement', { accountsManagedBy: undefined, realmFolders: { prepare: async () => ({ ok: true }), remove: async () => ({ ok: true }) } }],
    ['account folders stated as the package\'s', { accountsManagedBy: 'package', realmFolders: { prepare: async () => ({ ok: true }), remove: async () => ({ ok: true }) } }],
    ['kept homes and no statement', { accountsManagedBy: undefined, accountHome: operations }],
    ['kept homes stated as the registry\'s', { accountsManagedBy: 'registry', accountHome: operations }],
    ['\'package\' with no homes kept', { accountsManagedBy: 'package' }],
  ])('is refused at registration: %s', (_name, members) => {
    const pkg = { ...createCodexPackage(), ...members } as ProviderPackage
    expect(packageRegistrationProblem(pkg)).toContain('accountsManagedBy')
    expect(() => registerProviderPackage(pkg)).toThrow(/accountsManagedBy/)
  })

  // Mutations to prove this can fail: read the members alone in the accounts service's managesAccounts, or drop one of
  // the members it needs beside the statement.
  it('is what the accounts service manages by: without the statement, or without a member, managed by nobody', () => {
    composeProviders()
    const codex = listProviderPackages().find((p) => p.id === 'codex')!
    expect(codex.auth && codex.realmFolders, 'the composed package has what the registry needs').toBeTruthy()
    expect(managedAccounts([codex])).toEqual([['codex', true]])
    expect(managedAccounts([{ ...codex, accountsManagedBy: undefined }])).toEqual([['codex', false]])
    expect(managedAccounts([{ ...codex, accountsManagedBy: 'package' }])).toEqual([['codex', false]])
    expect(managedAccounts([{ ...codex, realmFolders: undefined }])).toEqual([['codex', false]])
    expect(managedAccounts([{ ...codex, auth: undefined }])).toEqual([['codex', false]])
  })
})
