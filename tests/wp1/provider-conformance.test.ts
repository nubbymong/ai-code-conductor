// WP1.56 / WP1.66 / WP1.41: the same conformance suite over both concrete
// provider packages (main) and both renderer descriptors, through their
// PUBLIC entry points only, plus the two composition roots. Slice 1 covers
// declaration conformance (every capability declared and backed, main and
// renderer declarations agree, actions derive from capabilities, roots
// register exactly the two providers, idempotently). Operation conformance
// (discovery/auth/realm) is added by the slices that wire those operations;
// at the candidate phase the WP1-required capabilities must be `supported`.
//
// WP1.41, where a provider's sessions run: the REAL accounts service over the
// packages the composition root registers answers the two questions a launch
// asks before anything is started (may this provider's session run on
// another machine, and may it start on this computer), on every platform the
// app names. An SSH launch of Claude Code depends on the first answer being
// "yes" for the Claude Code package as it is shipped.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Importing the Codex entry point loads its spawn module, which reads the
// live MCP port and the resources directory at call time; keep both inert.
vi.mock('../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '' }))
vi.mock('../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, mcpSessionToken: () => 'tok', issueMcpSessionToken: () => 'tok' }))
// The settings part's launch case builds an account's home. Nothing in it may make a link or start a program on a
// computer that runs the tests: both are made inert here, and every other call is the real one.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const inert = { symlinkSync: (): void => {}, linkSync: (): void => {} }
  return { ...actual, ...inert, default: { ...actual, ...inert } }
})
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const inert = {
    execFileSync: (): string => '',
    execFile: (...args: unknown[]): void => { const done = args[args.length - 1]; if (typeof done === 'function') done(null, '', '') },
  }
  return { ...actual, ...inert, default: { ...actual, ...inert } }
})

import { CAPABILITY_KEYS, CAPABILITY_PLATFORMS, WP1_REQUIRED_CAPABILITIES, PROVIDER_IDS, missingCapabilityKeys, isNeverOwnedLaunchVariable, NEVER_OWNED_LAUNCH_VARIABLES, resolveCapability } from '../../src/shared/providers'
import type { CapabilityPlatform, ProviderCapabilities, ScopedCapabilityKey } from '../../src/shared/providers'
import { createClaudePackage, claudeFullyWiredCapabilities } from '../../src/main/providers/claude'
import { createCodexPackage, codexWiredCapabilities } from '../../src/main/providers/codex'
import { claudeDescriptor } from '../../src/renderer/providers/claude'
import { codexDescriptor } from '../../src/renderer/providers/codex'
import { composeProviders, composedProviderIds } from '../../src/main/providers/compose'
import { _setRootsForTest, getProfileConfigDir, setupProfileLinks } from '../../src/main/account-profiles'
import { listProviderPackages, packageRegistrationProblem, providerMembers, tryGetProviderPackage, _resetProviderRegistryForTest, AccountsService, ConsumerLeaseRegistry, SecretHandleStore } from '../../src/main/providers/core'
import type { ProviderPackage } from '../../src/main/providers/core'
import type { RendererProviderDescriptor } from '../../src/renderer/providers/core'
import { composeRendererProviders, composedRendererProviderIds } from '../../src/renderer/providers'
import { listRendererProviders, getRendererProvider, _resetRendererProviderRegistryForTest, PALETTE_ACCENTS } from '../../src/renderer/providers/core'
import { assistantName, assistantShortName } from '../../src/renderer/provider-names'
import { resolvePhase } from './phase'
import { harness, addCodexAccount } from './accounts-harness'
import { readTomlStatements } from '../../src/main/toml-statements'
import { bringAccountSettings } from '../../src/main/account-settings'
import { _setAccountsServiceForTest } from '../../src/main/provider-accounts'
import type { RemoteAccounts } from '../../src/main/providers/types'
import { HARNESS_ITEMS, HARNESS_PLACES, HARNESS_SEAM_GAP } from '../../src/shared/providers/harness'
import { harnessProblems, claimCells, memberProblem } from '../../src/main/providers/core/harness'
import type { HarnessClaimCell } from '../../src/main/providers/core/harness'

const SEMVER = /^\d+\.\d+\.\d+$/
const PLATFORMS: CapabilityPlatform[] = ['win32', 'darwin', 'linux']
const cases = [
  { id: 'claude' as const, create: createClaudePackage, descriptor: claudeDescriptor, ambientRealmVariable: 'CLAUDE_CONFIG_DIR', ownedRealmVariable: 'USERPROFILE', offeredMethods: ['browser'] },
  { id: 'codex' as const, create: createCodexPackage, descriptor: codexDescriptor, ambientRealmVariable: 'CODEX_HOME', ownedRealmVariable: 'CODEX_HOME', offeredMethods: ['browser', 'device', 'apiKey'] },
]
const SESSION_METHODS = ['resolveBinary', 'buildSpawnCommand', 'detectUiRunning', 'ingestSessionTelemetry', 'listHistorySessions', 'resumeCommand', 'configureMcpServer'] as const
const phase = resolvePhase(undefined, { eager: false })

/** The package whose declaration the candidate judges: the one the main
 *  composition root registers, as the app runs it. A bare factory call has
 *  no registry realms, so Codex declares its unwired table there. */
function judgedPackage(id: 'claude' | 'codex') {
  _resetProviderRegistryForTest()
  try {
    composeProviders()
    const pkg = tryGetProviderPackage(id)
    if (!pkg) throw new Error(`the composition root registered no ${id} package`)
    return pkg
  } finally {
    _resetProviderRegistryForTest()
  }
}

/** The WP1-required capabilities a declaration does not support. */
const candidateGaps = (capabilities: ReturnType<typeof createCodexPackage>['capabilities']) =>
  WP1_REQUIRED_CAPABILITIES.filter((k) => capabilities[k].state !== 'supported')

describe.each(cases)('provider conformance: $id', ({ id, create, descriptor, ambientRealmVariable, ownedRealmVariable, offeredMethods }) => {
  const pkg = create()

  it('main package: id, display name, session surface, and a registrable declaration', () => {
    expect(PROVIDER_IDS).toContain(pkg.id)
    expect(pkg.id).toBe(id)
    expect(pkg.displayName.length).toBeGreaterThan(0)
    expect(pkg.session.id).toBe(pkg.id)
    for (const m of SESSION_METHODS) expect(typeof (pkg.session as unknown as Record<string, unknown>)[m], m).toBe('function')
    expect(packageRegistrationProblem(pkg)).toBeNull()
    expect(create()).not.toBe(pkg) // a factory, not a module-level singleton
  })

  it('main package: every WP1 capability is declared; supported/experimental keys are backed by an operation; versions are semver; every non-supported key says why', () => {
    expect(missingCapabilityKeys(pkg.capabilities)).toEqual([])
    for (const k of CAPABILITY_KEYS) {
      const d = pkg.capabilities[k]
      if (d.minTestedVersion) expect(d.minTestedVersion).toMatch(SEMVER)
      if (d.maxTestedVersion) expect(d.maxTestedVersion).toMatch(SEMVER)
      if (d.state !== 'supported') expect(d.note, `${k} (${d.state}) must carry a note`).toBeTruthy()
    }
    for (const k of WP1_REQUIRED_CAPABILITIES) expect(pkg.capabilities[k].state, k).not.toBe('unsupported')
    if (phase === 'candidate') expect(candidateGaps(judgedPackage(id).capabilities), 'WP1-required capabilities not supported at the candidate, as the composition root registers the package').toEqual([])
  })

  // [host] PR 4 P4.10 review: the candidate judges the declaration the app
  // registers. Each wired table (codexWiredCapabilities, claudeFullyWiredCapabilities)
  // supports every WP1-required key; a bare factory table never can, so a
  // candidate that judged it could never pass. WP2 PR 4 (owner answers
  // 2026-10-04): the Claude adapter's discovery, sign-in status and sign-out
  // are completed, so neither provider has a gap, and no WP1-required key is
  // switched off on any platform (the review fix pass: Claude's macOS sign-out
  // runs on the Mac's one sign-in, with the user's acknowledgement).
  it('main package as the composition root registers it: its declaration supports every WP1-required capability', () => {
    const judged = judgedPackage(id)
    expect(packageRegistrationProblem(judged)).toBeNull()
    expect(missingCapabilityKeys(judged.capabilities)).toEqual([])
    expect(judged.capabilities).toBe(id === 'codex' ? codexWiredCapabilities : claudeFullyWiredCapabilities)
    expect(candidateGaps(judged.capabilities), `${id}: WP1-required capabilities the candidate would refuse`).toEqual([])
    for (const k of WP1_REQUIRED_CAPABILITIES) {
      const overrides = judged.capabilities[k].platformOverrides ?? {}
      const off = (Object.entries(overrides) as Array<[string, string]>).filter(([, s]) => s !== 'supported').map(([p]) => `${k}:${p}`)
      expect(off, `${id}: WP1-required keys switched off on a platform`).toEqual([])
    }
  })

  it('main package: ambient authentication variables include the realm-overriding variable, owned variables include the realm selector (D1/D3)', () => {
    expect(pkg.ambientAuthVariables).toContain(ambientRealmVariable)
    expect(pkg.ownedLaunchVariables).toContain(ownedRealmVariable)
    for (const list of [pkg.ambientAuthVariables, pkg.ownedLaunchVariables]) {
      expect(new Set(list).size).toBe(list.length)
      for (const v of list) expect(v).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
      // The guarantee is asserted over the SHIPPED lists. The contract-level
      // test in provider-core exercises a synthetic policy that satisfies this
      // by construction, which is how Claude came to own PATH unnoticed.
      for (const v of list) expect(isNeverOwnedLaunchVariable(v), `${pkg.id} may not own ${v}`).toBe(false)
    }
    expect(NEVER_OWNED_LAUNCH_VARIABLES).toContain('PATH')
  })

  it('renderer descriptor: identity, copy, steps and auth methods are complete and agree with the main declaration', () => {
    expect(descriptor.id).toBe(pkg.id)
    expect(descriptor.shortName.length).toBeGreaterThan(0)
    expect(PALETTE_ACCENTS as readonly string[]).toContain(descriptor.accentToken)
    // The switch the window reads is the one main reads: the same setting, the same answer, the same meaning of no value.
    expect(descriptor.enablement).toEqual(pkg.enablement)
    for (const v of Object.values(descriptor.copy)) expect(v.length).toBeGreaterThan(0)
    expect(descriptor.setupSteps.map((s) => s.kind)).toEqual(['detect', 'install', 'auth', 'verify'])
    for (const s of descriptor.setupSteps) if (s.capability) expect(CAPABILITY_KEYS).toContain(s.capability)
    expect(descriptor.authMethods.map((m) => m.method)).toEqual(offeredMethods)
    for (const m of descriptor.authMethods) {
      expect(m.capability).toMatch(/^auth\./)
      // A method the renderer offers must be one the main package does not declare unsupported.
      expect(pkg.capabilities[m.capability].state, `${pkg.id} offers ${m.method} but declares ${m.capability} unsupported`).not.toBe('unsupported')
    }
    // And a method the main package declares unsupported is never offered.
    for (const [key, method] of [['auth.browser', 'browser'], ['auth.device', 'device'], ['auth.apiKey', 'apiKey']] as const) {
      if (pkg.capabilities[key].state === 'unsupported') expect(descriptor.authMethods.some((m) => m.method === method), `${pkg.id} must not offer ${method}`).toBe(false)
    }
  })

  // 2.1.3-beta.25 phase 2: the renderer asks the
  // descriptor whether this provider's sessions on another machine run
  // through the session helper only (session-persistence.ts, at restore);
  // main asks the package's remote launch (helperOnly). Both say the same.
  // Mutation to prove this can fail: drop remoteHelperOnly from the Codex
  // descriptor, or set it on the Claude one.
  it("renderer descriptor: runs on another machine through the session helper only exactly when the main package's remote launch does", () => {
    expect(descriptor.remoteHelperOnly === true).toBe(pkg.session.remoteLaunch?.helperOnly === true)
    expect(descriptor.remoteHelperOnly === true).toBe(id === 'codex')
  })

  // 2.1.3-beta.42 (PARI42 PR 4, D28 and D40): the Restart warning offers Pick a conversation on a tab on another machine only for a
  // harness whose descriptor says its launch there can open its own list (never by the harness's name), and main's package says the
  // same: its resume arguments for a pick are not empty. A third assistant says so by naming that member, and by nothing else.
  // Mutation to prove this can fail: drop remoteConversationList from either descriptor, or set it on a package with no resumeArgs.
  it("renderer descriptor: lists conversations on another machine exactly when the main package's remote launch opens its own list there", () => {
    const opensList = (pkg.session.remoteLaunch?.resumeArgs?.({ pickConversation: true, reconnect: true }) ?? []).length > 0
    expect(descriptor.remoteConversationList === true).toBe(opensList)
    expect(opensList, `${id} opens its own list on another machine`).toBe(true)
  })

  it('renderer descriptor: actions derive from the main capabilities on every platform; nothing unwired is enabled; experimental stays off and labelled', () => {
    for (const platform of PLATFORMS) {
      const actions = descriptor.actions({ platform, capabilities: pkg.capabilities, installation: { enabled: true, discoveryState: 'missing', setupState: 'needs-install' } })
      expect(actions.map((a) => a.kind)).toContain('provider.install')
      // Expected values are derived from the raw declaration here. Comparing
      // against resolveCapability() would be tautological: defaultProviderActions
      // computes `enabled` by calling that same function with the same inputs,
      // so both sides move together under any mutation of it.
      const stateOn = (key: string) => {
        const d = pkg.capabilities[key as keyof typeof pkg.capabilities]
        return d.platformOverrides?.[platform] ?? d.state
      }
      for (const m of descriptor.authMethods) {
        const a = actions.find((x) => x.kind === 'account.login' && x.method === m.method)!
        const state = stateOn(m.capability)
        expect(a, `${m.method} action`).toBeDefined()
        // No experimental key is owner-enabled in this context, so only a
        // plainly supported capability may be enabled.
        expect(a.enabled, `${m.method} on ${platform} (${state})`).toBe(state === 'supported')
        expect(a.labelExperimental, `${m.method} on ${platform}`).toBe(state === 'experimental')
      }
      for (const kind of ['provider.recheck', 'provider.install', 'account.logout'] as const) {
        const a = actions.find((x) => x.kind === kind)!
        const key = kind === 'provider.recheck' ? 'cli.discovery' : kind === 'provider.install' ? 'install.recipes' : 'auth.logout'
        expect(a.enabled, `${kind} on ${platform} (${stateOn(key)})`).toBe(stateOn(key) === 'supported')
      }
      for (const a of actions) { expect(a.providerId).toBe(pkg.id); expect(a.label.length).toBeGreaterThan(0) }
    }
  })

  it('renderer descriptor: the owner-enabled experimental list is provider-scoped', () => {
    // Driven from a SYNTHETIC declaration. Neither shipped provider declares
    // auth.device experimental today, so the original form of this test only
    // ever ran its else branch and guarded nothing -- while being named as the
    // regression guard for provider scoping. The descriptor and the resolver
    // are the code under test, not the current declaration.
    const caps = { ...pkg.capabilities, 'auth.device': { state: 'experimental' as const, note: 'beta at the provider' } }
    const other = pkg.id === 'claude' ? 'codex' : 'claude'
    const act = (experimentalEnabled: string[]) => descriptor.actions({ platform: 'linux', capabilities: caps, experimentalEnabled: experimentalEnabled as never })
    const device = (list: ReturnType<typeof descriptor.actions>) => list.find((a) => a.kind === 'account.login' && a.method === 'device')
    if (!descriptor.authMethods.some((m) => m.method === 'device')) {
      // A method the provider does not offer stays absent however the owner
      // flag is set -- the scoped key must not conjure an action.
      expect(device(act([`${pkg.id}:auth.device`]))).toBeUndefined()
      return
    }
    expect(device(act([])), `${pkg.id} device off by default`).toMatchObject({ enabled: false, labelExperimental: true })
    expect(device(act([`${pkg.id}:auth.device`]))).toMatchObject({ enabled: true, labelExperimental: true })
    expect(device(act([`${other}:auth.device`])), `${other} flag must not enable ${pkg.id}`).toMatchObject({ enabled: false })
    expect(device(act(['auth.device'])), 'an unscoped key never enables').toMatchObject({ enabled: false })
    expect(device(act([`${pkg.id}:auth.browser`])), `a different key on ${pkg.id} never enables device`).toMatchObject({ enabled: false })
  })
})

describe('composition roots (WP1.66)', () => {
  beforeEach(() => { _resetProviderRegistryForTest(); _resetRendererProviderRegistryForTest() })

  it('main: composeProviders registers exactly the two packages, idempotently against the registry itself', () => {
    composeProviders()
    composeProviders()
    expect(composedProviderIds()).toEqual([...PROVIDER_IDS])
    expect(listProviderPackages().map((p) => p.displayName)).toEqual(['Claude Code', 'Codex'])
    _resetProviderRegistryForTest()
    expect(tryGetProviderPackage('claude')).toBeNull()
    composeProviders() // a reset registry is recomposed; no stale flag can make this a silent no-op
    expect(composedProviderIds()).toEqual([...PROVIDER_IDS])
  })

  it('renderer: composeRendererProviders registers exactly the two descriptors, idempotently against the registry itself', () => {
    composeRendererProviders()
    composeRendererProviders()
    expect(composedRendererProviderIds()).toEqual([...PROVIDER_IDS])
    // P4.11 (row 54): the Codex Beta label comes off in the release where parity
    // lands; the maturity field stays, read by the Providers card (WP1.21).
    expect(listRendererProviders().map((d) => d.maturity)).toEqual(['stable', 'stable'])
    expect(getRendererProvider('codex').shortName).toBe('Codex')
    _resetRendererProviderRegistryForTest()
    composeRendererProviders()
    expect(composedRendererProviderIds()).toEqual([...PROVIDER_IDS])
  })

  it('renderer: the name pages give each assistant from its window package is the one its main package gives the provider view (2.1.3-beta.7)', () => {
    composeRendererProviders()
    for (const c of cases) expect(assistantName(c.id), c.id).toBe(c.create().displayName)
    expect(cases.map((c) => assistantShortName(c.id))).toEqual(['Claude', 'Codex'])
  })

  it('renderer: each assistant\'s colour is one of the app palette\'s, defined in the dark and the light theme, peach and mauve', () => {
    const styles = readFileSync(join(__dirname, '../../src/renderer/styles.css'), 'utf8')
    for (const accent of PALETTE_ACCENTS) expect(styles.match(new RegExp(`^\\s*--color-${accent}:`, 'gm'))?.length, accent).toBe(2)
    expect([claudeDescriptor.accentToken, codexDescriptor.accentToken]).toEqual(['peach', 'mauve'])
  })
})

// What pty:spawn and the saved tabs read of a tab's own package (no name is compared there). The values are written out:
// a package that loses one starts without its wait for the first profile steps, its token folders or Ask Conductor's mod.
describe('what a start on this computer is told by the packages the composition root registers', () => {
  beforeEach(() => { _resetProviderRegistryForTest() })

  it('Claude Code: the primary account with none named, token files, Ask Conductor\'s mod, its conversations bound from its transcripts, and no session launch of the accounts service', () => {
    composeProviders()
    const claude = tryGetProviderPackage('claude')!
    expect({ ...claude.session }).toMatchObject({ primaryAccountByDefault: true, writesTokenFiles: true, takesAskMod: true, recordedByTranscriptBinder: true })
    expect(claude.session.recordedByRolloutBinder).toBeUndefined()
    expect(claude.launch?.kinds).toEqual(['review'])
  })

  // So the hook folders are prepared for Codex exactly while it is on (codex-hook-folders.ts hookFolderPreparation).
  it('Codex\'s package alone wants folders for its hooks', () => {
    composeProviders()
    expect(providerMembers(['prepareHookFolders']).map(({ id }) => id)).toEqual(['codex'])
  })

  it('Codex: its session launches are the accounts service\'s to prepare, its conversations bound from its session files, and none of those three facts', () => {
    composeProviders()
    const codex = tryGetProviderPackage('codex')!
    expect(codex.launch?.kinds).toEqual(['session', 'review', 'background'])
    expect(codex.session.recordedByRolloutBinder).toBe(true)
    expect(codex.session.primaryAccountByDefault).toBeUndefined()
    expect(codex.session.writesTokenFiles).toBeUndefined()
    expect(codex.session.takesAskMod).toBeUndefined()
    expect(codex.session.recordedByTranscriptBinder).toBeUndefined()
  })
})

// Every package that claims reviews answers a text-only analysis
// (ProviderReviewOperations.run, purpose 'analysis'), with its own form, or says
// it cannot: Ask Conductor's answer in place runs through it, for any assistant.
describe('a text-only analysis, as each package that claims reviews answers it', () => {
  it('takes no model or effort of the caller\'s, and runs no review in its place', async () => {
    composeProviders()
    const reviewers = listProviderPackages().filter((p) => p.review)
    expect(reviewers.length).toBeGreaterThan(0)
    for (const p of reviewers) {
      const out = await p.review!.run({ executable: join(tmpdir(), 'no-such-dir', 'no-such-program'), env: {}, cwd: tmpdir(), prompt: 'x', timeoutMs: 1000, purpose: 'analysis', model: 'x' })
      expect(out.ok, p.displayName).toBe(false)
      expect(!out.ok && out.code, p.displayName).toBe('not-started')
      expect(!out.ok && out.message, p.displayName).toMatch(/model and effort/)
    }
  })
})

describe('Codex declares what it implements (WP1.17, WP1.18)', () => {
  it('discovery and install recipes are supported on every package; realm isolation stays unknown while no realms operation backs it', () => {
    const bare = createCodexPackage()
    const wired = createCodexPackage({ realms: { lookup: async () => ({ ok: false }), mkdirSecure: () => {} } })
    for (const pkg of [bare, wired]) {
      expect(typeof pkg.setup?.discover).toBe('function')
      expect(typeof pkg.setup?.installRecipes).toBe('function')
      expect(pkg.capabilities['cli.discovery'].state).toBe('supported')
      expect(pkg.capabilities['install.recipes'].state).toBe('supported')
      // Isolation runs through the prepared launch and the realm folders; the
      // contract backs the key with realms.realmEnvPatch, which Codex lacks.
      expect(pkg.realms).toBeUndefined()
      expect(pkg.capabilities['realm.isolated'].state).toBe('unknown')
      expect(packageRegistrationProblem(pkg)).toBeNull()
    }
    expect(bare.realmFolders).toBeUndefined()
    expect(wired.realmFolders).toBeDefined()
    // WP2 PR 4, P4.5 (row 57): a Cloud Agent's run is a launch of its own kind.
    expect(wired.launch?.kinds).toEqual(['session', 'review', 'background'])
    expect(typeof wired.background?.run).toBe('function')
    // WP2 PR 4, P4.7 (row 68) fix pass 1: an Insights report's model run is
    // the package's own port, which the runner reaches through the registry.
    for (const pkg of [bare, wired]) expect(typeof pkg.insights?.run).toBe('function')
  })

  it('account usage is supported exactly when the usage port exists (usage track MP3); Claude keeps its own and declares unknown', () => {
    const bare = createCodexPackage()
    const wired = createCodexPackage({ realms: { lookup: async () => ({ ok: false }), mkdirSecure: () => {} } })
    expect(bare.usage).toBeUndefined()
    expect(bare.capabilities['account.usage'].state).toBe('unknown')
    expect(typeof wired.usage?.live).toBe('function')
    expect(typeof wired.usage?.lastSeen).toBe('function')
    expect(wired.capabilities['account.usage'].state).toBe('supported')
    const claude = createClaudePackage()
    expect(claude.usage).toBeUndefined()
    expect(claude.capabilities['account.usage'].state).toBe('unknown')
    for (const pkg of [bare, wired, claude]) expect(packageRegistrationProblem(pkg)).toBeNull()
  })

  it('the usage port refuses a realm it cannot locate, reading nothing', async () => {
    const wired = createCodexPackage({ realms: { lookup: async () => ({ ok: false }), mkdirSecure: () => {} } })
    const realm = { authRealmId: 'realm-' + '1'.repeat(32) }
    expect(await wired.usage!.live(realm)).toEqual({ ok: false })
    expect(await wired.usage!.lastSeen(realm)).toEqual({ ok: false })
  })
})

describe('where a provider\'s sessions run, as the accounts service answers from the packages the app registers (WP1.41)', () => {
  /** The real accounts service on `platform` over `packages`, with
   *  `experimental` as the declarations the owner enabled. It has no registry
   *  and starts nothing: only its capability answers are asked. */
  const serviceOn = (platform: CapabilityPlatform, packages: readonly ProviderPackage[], experimental: ScopedCapabilityKey[] = []) => new AccountsService({
    store: () => null,
    leases: new ConsumerLeaseRegistry(),
    secrets: new SecretHandleStore({ now: () => 0 }),
    packages: () => packages,
    preference: () => 'on',
    experimentalEnabled: () => experimental,
    platform,
    randomHex: () => '0'.repeat(32),
  })
  const shipped = (): ProviderPackage[] => [judgedPackage('claude'), judgedPackage('codex')]
  const declaring = (pkg: ProviderPackage, over: Partial<ProviderCapabilities>): ProviderPackage => ({ ...pkg, capabilities: { ...pkg.capabilities, ...over } as ProviderCapabilities })

  it('the platforms asked about here are every platform the app names', () => {
    expect([...PLATFORMS].sort()).toEqual([...CAPABILITY_PLATFORMS].sort())
  })

  // Mutation to prove this can fail: declare `session.ssh` unsupported in the
  // Claude Code package (every SSH launch of Claude Code is then refused).
  it.each(PLATFORMS)('on %s: Claude Code declares sessions on another machine, and an SSH launch of it is not refused', (platform) => {
    const [claude] = shipped()
    expect(resolveCapability(claude.capabilities, 'session.ssh', { providerId: 'claude', platform })).toMatchObject({ state: 'supported', enabled: true })
    expect(serviceOn(platform, shipped()).remoteLaunchRefusal('claude')).toBeNull()
  })

  // 2.1.3-beta.25 plan phase 2: Codex declares them too,
  // through the session helper only (its remote launch is helper-only), so an
  // SSH launch of it is no longer refused here; where the helper cannot take
  // it, nothing starts (remote-helper/route.ts). Mutation to prove this can
  // fail: declare `session.ssh` unsupported in the Codex package again.
  it.each(PLATFORMS)('on %s: Codex declares sessions on another machine, through the session helper only, and an SSH launch of it is not refused here', (platform) => {
    const [, codex] = shipped()
    expect(resolveCapability(codex.capabilities, 'session.ssh', { providerId: 'codex', platform })).toMatchObject({ state: 'supported', enabled: true })
    expect(serviceOn(platform, shipped()).remoteLaunchRefusal('codex')).toBeNull()
    expect(codex.session.remoteLaunch?.helperOnly).toBe(true)
  })

  // Mutation to prove this can fail: answer "not refused" for every provider.
  it.each(PLATFORMS)('on %s: a provider that declares none is refused by name', (platform) => {
    const [claude, codex] = shipped()
    const packages = [claude, declaring(codex, { 'session.ssh': { state: 'unsupported' } })]
    const refused = serviceOn(platform, packages).remoteLaunchRefusal('codex')
    expect(refused).toMatchObject({ ok: false, code: 'unsupported' })
    expect(refused?.message).toBe('Codex runs on this computer only in this release; it is not available in SSH sessions.')
  })

  it.each(PLATFORMS)('on %s: both declare session launches, and a local launch of either is not refused', (platform) => {
    const service = serviceOn(platform, shipped())
    for (const id of PROVIDER_IDS) expect(service.localLaunchRefusal(id), id).toBeNull()
  })

  it('a provider the service holds no package for is refused both ways', () => {
    const service = serviceOn('win32', [judgedPackage('claude')])
    expect(service.remoteLaunchRefusal('codex')).toMatchObject({ ok: false, code: 'unsupported' })
    expect(service.localLaunchRefusal('codex')).toMatchObject({ ok: false, code: 'unsupported' })
    expect(service.remoteLaunchRefusal('claude')).toBeNull()
    expect(service.localLaunchRefusal('claude')).toBeNull()
  })

  // The local answer is the capability registry's, as every other capability
  // the service gates: experimental is off until the owner enables it for
  // that provider. Mutation to prove this can fail: resolve `session.launch`
  // without the owner's list.
  it('a session-launch declaration marked experimental starts sessions only once the owner enabled it for that provider', () => {
    const [claude, codex] = shipped()
    const packages = [declaring(claude, { 'session.launch': { state: 'experimental' } }), codex]
    expect(serviceOn('win32', packages).localLaunchRefusal('claude')).toMatchObject({ ok: false, code: 'capability-disabled' })
    expect(serviceOn('win32', packages, ['codex:session.launch']).localLaunchRefusal('claude')).toMatchObject({ ok: false, code: 'capability-disabled' })
    expect(serviceOn('win32', packages, ['claude:session.launch']).localLaunchRefusal('claude')).toBeNull()
    // The other provider's own declaration is untouched throughout.
    expect(serviceOn('win32', packages).localLaunchRefusal('codex')).toBeNull()
  })

  it('declared unsupported or unknown, or supported on another platform only: a local launch is refused', () => {
    const [claude, codex] = shipped()
    for (const state of ['unsupported', 'unknown'] as const) {
      expect(serviceOn('linux', [declaring(claude, { 'session.launch': { state } }), codex]).localLaunchRefusal('claude'), state).toMatchObject({ ok: false, code: 'capability-disabled' })
    }
    const elsewhere = [claude, declaring(codex, { 'session.launch': { state: 'unsupported', platformOverrides: { darwin: 'supported' } } })]
    expect(serviceOn('darwin', elsewhere).localLaunchRefusal('codex')).toBeNull()
    expect(serviceOn('win32', elsewhere).localLaunchRefusal('codex')).toMatchObject({ ok: false, code: 'capability-disabled' })
  })
})

// 2.1.3-beta.45 (the setup): the first sign-in on this computer. A package with a way of its own offers
// setup.firstSignIn; a package without one is signed in by the app, an account of its own through auth.login. auth.browser
// says which: `supported` only with auth.login behind it, which a package's own first sign-in is not.
describe('the first sign-in on this computer, as the composition root registers the packages', () => {
  it.each(cases)('$id: auth.browser says how its first sign-in is done', ({ id }) => {
    const judged = judgedPackage(id)
    const declared = judged.capabilities['auth.browser']
    expect(typeof judged.setup?.firstSignIn === 'function', 'a way of its own').toBe(id === 'claude')
    if (judged.setup?.firstSignIn) {
      expect(declared.state).not.toBe('unsupported')
      expect(declared.note).toContain('setup.firstSignIn')
    } else {
      expect(declared.state, 'with no way of its own, the app signs an account in through auth.login').toBe('supported')
    }
  })
})

// S2.7.3, the harness contract (owner change 1 of the one-session-record plan):
// each registered package claims one of three levels against the one checklist
// (src/shared/providers/harness.ts: 21 items), and this block holds it to the
// claim. Both shipped harnesses claim Full; a Full item one of them does not do
// today is a known gap listed by name below, an unlisted gap fails, and that
// list is where S2.11 starts. An item a harness does today through the app's own
// code, with no member yet, is a SEAM gap (doneInAppCode): a list of its own
// below, with a ceiling that only goes down. The block holds the seam (a member
// named resolves on the package or on the window's descriptor for the same id; a
// built-in row's file exports its name), not the quality of what a member does.
describe('the harness contract: each registered package claims a level, and is held to it (S2.7.3)', () => {
  const ROOT = resolve(__dirname, '..', '..')
  type Place = (typeof HARNESS_PLACES)[number] | null
  /** The packages the main composition root registers, as the app runs them. */
  const registered = (): ProviderPackage[] => {
    _resetProviderRegistryForTest()
    try {
      composeProviders()
      return listProviderPackages()
    } finally {
      _resetProviderRegistryForTest()
    }
  }
  /** The window descriptors the renderer composition root registers, as the app runs them. */
  const registeredWindow = (): readonly RendererProviderDescriptor[] => {
    _resetRendererProviderRegistryForTest()
    try {
      composeRendererProviders()
      return listRendererProviders()
    } finally {
      _resetRendererProviderRegistryForTest()
    }
  }
  /** The window descriptor handed to the judge for a package: the one registered under the same id. */
  const windowOf = (id: string): RendererProviderDescriptor | undefined => registeredWindow().find((d) => d.id === id)
  const claimOf = (pkg: ProviderPackage): unknown => (pkg as unknown as { harness?: unknown }).harness
  const cellsOf = (pkg: ProviderPackage): HarnessClaimCell[] => claimCells(claimOf(pkg))
  const at = (c: { item: string; place: Place }) => `${c.item}${c.place ? ` at ${c.place}` : ''}`

  /** THE FIRST-PARTY HARNESSES: the only claims that may carry a built-in row,
   *  and the ones that declare it (`firstParty: true` in the claim; the judge
   *  refuses a built-in row in any other claim). A package that declares it is
   *  a step backwards that needs an owner decision, so the set is pinned here. */
  const FIRST_PARTY: readonly string[] = ['claude', 'codex']

  /** THE CLOSED BUILT-IN LIST: each row a part of the app's own code that does
   *  an item for a first-party harness today (harness, item, place, file,
   *  export). It only shrinks, and a row added here is a step backwards that
   *  needs an owner decision. The ceiling below is the count today and must
   *  equal it, as the provider-name ceilings do: a row taken out lowers it in
   *  the same change, so a freed row can never be added back without a changed
   *  number in review. The tab and the launch line have no row: Claude Code's
   *  start, what comes before it and what is waited for are asked of its
   *  package (providers/claude/prepare.ts, local-launch.ts, start.ts). */
  const BUILT_IN_CEILING = 7
  const BUILT_IN: ReadonlyArray<readonly [string, string, Place, string, string]> = [
    ['claude', 'status', 'local', 'src/main/attention-source.ts', 'attentionForEvent'],
    ['claude', 'status', 'helperHere', 'src/main/attention-source.ts', 'attentionForEvent'],
    ['claude', 'status', 'helperThere', 'src/main/attention-source.ts', 'attentionForEvent'],
    ['claude', 'events', 'local', 'src/main/hooks/session-hooks-writer.ts', 'injectHooks'],
    ['claude', 'events', 'helperHere', 'src/main/hooks/session-hooks-writer.ts', 'injectHooks'],
    ['claude', 'accountIsolation', 'local', 'src/main/account-profiles.ts', 'withProfileHome'],
    ['claude', 'accountIsolation', 'helperHere', 'src/main/account-profiles.ts', 'withProfileHome'],
  ]

  /** THE PINNED KNOWN GAPS (harness, item, place, name): a Full item a
   *  harness does not do today. Each one's evidence is in the lane's CONTEXT.d
   *  fragment (2026-12-13-b38-s2-7-3-harness-contract.md). An unlisted gap
   *  fails; a listed one that is closed fails until it is taken out. S2.11
   *  starts here: first it extends this list by surface, then it empties it.
   *  A gap may sit on a cell where the package HAS the members the other Full
   *  harness names: see SAME_MEMBER_GAPS.
   *  Image paste on a machine (both harnesses): lane MACP41 (2.1.3-beta.42,
   *  issue 813) closed the gap this list held for it (`pictureOnMacMachine`):
   *  one request serves every machine the app adds, a Mac's too, so the cells
   *  at helperThere name the members that do it (the remote launch, and the
   *  run screen's clipboard member that presses the key). The harness
   *  definition's fragment (2026-12-15-b39-harness-definition-pr1.md) records
   *  how the gap was first named. */
  const KNOWN_GAPS: ReadonlyArray<readonly [string, string, Place, string]> = [
    // Claude Code shows and changes its mode in its own screen (Shift+Tab, /plan); no command names one, so the app has no
    // control for it (#847).
    ['claude', 'mode', 'local', 'modeFromTheApp'],
    ['claude', 'mode', 'helperHere', 'modeFromTheApp'],
    ['claude', 'mode', 'helperThere', 'modeFromTheApp'],
  ]

  /** THE ITEMS THE CHECKLIST GAINED when it went from 13 items to 19 (the harness
   *  definition): none of them was ever done through a built-in row, so none may
   *  carry one. An item the app's own code does for a harness today, with no
   *  member on its package yet, is a SEAM gap below, never a built-in row. */
  const NEW_ITEMS: readonly string[] = ['options', 'modelEffort', 'imagePaste', 'agentTools', 'signIn', 'tokenomics']

  /** THE GAP NAME OF A SEAM GAP: the app's own code still does the item, and the
   *  package has no member that does. Pinned here, and the same word is the
   *  definition's (HARNESS_SEAM_GAP). */
  const SEAM = 'doneInAppCode'

  /** THE SEAM GAPS (harness, item, place, name): each an item one harness does
   *  today through the app's own code. Not a parity gap: nothing is missing for
   *  the user, so the stale rule does not read it, and it is never a KNOWN_GAPS
   *  row. It only shrinks, to 0: a cell that has a member and is listed here is
   *  a stale row, and a gap added to a claim without a row here is an unlisted
   *  one. The ceiling is the count on the base of the harness-definition lane
   *  and must equal it, as BUILT_IN's does.
   *  - options, both harnesses: the config editor's rows are the harness's
   *    own (its window descriptor), and a config's and a tab's options its
   *    own too; the option fields of a start are still built in the window by
   *    each harness's name (components/TerminalView.tsx).
   *  - agentTools, Claude Code at the held place: the tool relay a held tab gets
   *    is the app's (session-helper/app-wiring.ts useRelayConfig; this package
   *    has no heldToolLaunch, which only Codex gives). At the local place its
   *    tool config is written by its own start (providers/claude/local-launch.ts). */
  const SEAM_GAP_CEILING = 3
  const SEAM_GAPS: ReadonlyArray<readonly [string, string, Place, string]> = [
    ['claude', 'options', null, SEAM],
    ['claude', 'agentTools', 'helperHere', SEAM],
    ['codex', 'options', null, SEAM],
  ]

  /** THE SAME-MEMBER GAPS (harness, item, place): a pinned gap whose item and
   *  place the other Full harness does with members this package has too, so the
   *  stale rule below would call it closed. It is not: the member exists, and
   *  what it reports is short of the item. The test holds the seam, not what a
   *  member reports, so each such row is named here; each must be a pinned gap,
   *  and one the stale rule would not call stale fails as unneeded. None today. */
  const SAME_MEMBER_GAPS: ReadonlyArray<readonly [string, string, Place]> = []

  const builtInRows = (pkg: ProviderPackage) => cellsOf(pkg).flatMap((c) => ('builtIn' in c.cell ? [[pkg.id, c.item, c.place, c.cell.builtIn.file, c.cell.builtIn.export] as const] : []))
  const allGapRows = (pkg: ProviderPackage) => cellsOf(pkg).flatMap((c) => ('gap' in c.cell ? [[pkg.id, c.item, c.place, c.cell.gap] as const] : []))
  /** The parity gaps: every gap that is not a seam gap. */
  const gapRows = (pkg: ProviderPackage) => allGapRows(pkg).filter((r) => r[3] !== SEAM)
  const seamRows = (pkg: ProviderPackage) => allGapRows(pkg).filter((r) => r[3] === SEAM)
  /** Whether `file` (from the repository root) exports `name`: a declaration, or a name in an export list. */
  const exportsName = (file: string, name: string): boolean => {
    const text = readFileSync(resolve(ROOT, ...file.split('/')), 'utf8')
    return new RegExp(`^export\\s+(?:declare\\s+)?(?:async\\s+)?(?:function\\*?|const|let|var|class|interface|type|enum)\\s+${name}\\b`, 'm').test(text)
      || new RegExp(`^export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`, 'm').test(text)
  }

  /** The gaps the stale rule calls closed: a gap whose item and place the other Full harness does with members this package has too:
   *  its own, and its window's (`descriptor.<path>`, read on the window registered under this package's id). */
  const staleGaps = (own: ProviderPackage) => {
    const ownWindow = windowOf(own.id)
    const out: Array<{ item: string; place: Place; other: string; members: readonly string[] }> = []
    for (const other of registered().filter((p) => p.id !== own.id && (claimOf(p) as { level?: unknown } | undefined)?.level === 'full')) {
      const theirs = cellsOf(other)
      for (const gap of cellsOf(own).filter((c) => 'gap' in c.cell && c.cell.gap !== SEAM)) {
        const there = theirs.find((c) => c.item === gap.item && c.place === gap.place)
        if (!there || !('members' in there.cell)) continue
        if (there.cell.members.every((m) => memberProblem(own, m, ownWindow) === null)) out.push({ item: gap.item, place: gap.place, other: other.id, members: there.cell.members })
      }
    }
    return out
  }

  it('the first-party harnesses, the only claims that may carry a built-in row, are the two the app ships, and each declares it', () => {
    // A claim that does not declare it may carry no built-in row: the judge refuses one (harness-claim.test.ts), and it
    // finds no problem in either shipped claim (below).
    expect(registered().filter((p) => (claimOf(p) as { firstParty?: unknown } | undefined)?.firstParty === true).map((p) => p.id)).toEqual([...FIRST_PARTY])
  })

  it('every registered package is a case of this suite', () => {
    expect(registered().map((p) => p.id)).toEqual(cases.map((c) => c.id))
  })

  describe.each(cases)('$id', ({ id }) => {
    const pkg = (): ProviderPackage => registered().find((p) => p.id === id)!

    // Pinned: lowering a claim is a red test here, not a way out of an item.
    it('claims Full', () => {
      expect((claimOf(pkg()) as { level?: unknown } | undefined)?.level).toBe('full')
    })

    it('the judge finds no problem in its claim: every item of every level, at every place, is its own members, a built-in row or a gap by name', () => {
      const problems = harnessProblems(pkg(), windowOf(id))
      expect(problems, problems.join('\n')).toEqual([])
    })

    it('the judge is handed its window descriptor, the one registered under its id: without it, the members that name the window do not resolve', () => {
      const window = windowOf(id)
      expect(window, `no window descriptor is registered for ${id}`).toBeDefined()
      expect(window!.id).toBe(id)
      const named = cellsOf(pkg()).flatMap((c) => ('members' in c.cell ? c.cell.members : [])).filter((m) => m.startsWith('descriptor.'))
      expect(named.length, `${id}'s claim names no member of its window`).toBeGreaterThan(0)
      expect(harnessProblems(pkg()).filter((p) => p.includes('names the window descriptor, and none was handed')).length).toBeGreaterThan(0)
    })

    it('no new item carries a built-in row: the six the checklist gained are members, a seam gap or a known gap', () => {
      expect(builtInRows(pkg()).filter((r) => NEW_ITEMS.includes(r[1])).map((r) => `${r[0]} ${at({ item: r[1], place: r[2] })}`)).toEqual([])
    })

    it('each built-in row is on the closed list, and its file exists and exports its name', () => {
      for (const row of builtInRows(pkg())) {
        const [, item, place, file, name] = row
        expect(BUILT_IN.some((b) => b.join('|') === row.join('|')), `${id} ${at({ item, place })}: ${file} ${name} is not on the closed built-in list`).toBe(true)
        expect(existsSync(resolve(ROOT, ...file.split('/'))), `${file} does not exist`).toBe(true)
        expect(exportsName(file, name), `${file} does not export ${name}`).toBe(true)
      }
    })

    it('its known gaps are the pinned list, by item, place and name', () => {
      expect(gapRows(pkg()).map((r) => r.join('|')).sort()).toEqual(KNOWN_GAPS.filter((g) => g[0] === id).map((g) => g.join('|')).sort())
    })

    it('its seam gaps are the pinned list, by item, place and name', () => {
      expect(seamRows(pkg()).map((r) => r.join('|')).sort()).toEqual(SEAM_GAPS.filter((g) => g[0] === id).map((g) => g.join('|')).sort())
    })

    it('no gap is stale: no gap\'s item and place is done by the members the other Full harness names there, each of which this package has too (bar the named same-member gaps)', () => {
      const stale = staleGaps(pkg()).filter((g) => !SAME_MEMBER_GAPS.some((e) => e[0] === id && e[1] === g.item && e[2] === g.place))
      expect(stale.map((g) => `${id} ${at(g)}: the gap is stale: ${g.other} does it with ${g.members.join(', ')}, which ${id} has too`)).toEqual([])
    })
  })

  it('each same-member gap is a pinned gap, and one the stale rule would call stale (an exemption the rule does not need is taken out)', () => {
    for (const [id, item, place] of SAME_MEMBER_GAPS) {
      expect(KNOWN_GAPS.some((g) => g[0] === id && g[1] === item && g[2] === place), `${id} ${item} ${place} is not a pinned gap`).toBe(true)
      const own = registered().find((p) => p.id === id)!
      expect(staleGaps(own).some((g) => g.item === item && g.place === place), `${id} ${item} ${place}: the stale rule does not call it stale, so it needs no exemption`).toBe(true)
    }
  })

  it('the stale rule reads the window\'s members too: a gap on a cell the other harness does with members of its window, which this harness\'s window has as well, is stale', () => {
    const own = registered().find((p) => p.id === FIRST_PARTY[0])!
    const items = (claimOf(own) as { items: Record<string, unknown> }).items
    const gap = { gap: 'syntheticGap' }
    // This harness with its model and effort cell lowered to a gap: the other harness does that item with
    // descriptor.modelControl, and this harness's window has it too.
    const lowered = { ...own, harness: { ...(claimOf(own) as object), items: { ...items, modelEffort: { local: gap, helperHere: gap, helperThere: gap } } } } as unknown as ProviderPackage
    expect(staleGaps(lowered).filter((g) => g.item === 'modelEffort').map((g) => `${g.item} ${g.place}`)).toEqual(['modelEffort local', 'modelEffort helperHere', 'modelEffort helperThere'])
    // The same package with no window registered under its id has no window member to compare: nothing is called stale.
    expect(staleGaps({ ...lowered, id: 'nowindow' } as unknown as ProviderPackage).filter((g) => g.item === 'modelEffort')).toEqual([])
  })

  it('the closed built-in list holds exactly the rows the claims use (it only shrinks)', () => {
    const used = registered().flatMap((p) => builtInRows(p).map((r) => r.join('|'))).sort()
    expect(used).toEqual(BUILT_IN.map((b) => b.join('|')).sort())
  })

  it('the closed built-in list is at its ceiling: a row added or taken out is a changed number, not a quiet line', () => {
    expect(BUILT_IN.length).toBe(BUILT_IN_CEILING)
  })

  it('the seam gaps are all named doneInAppCode, the definition\'s word, and no known gap is one', () => {
    expect(HARNESS_SEAM_GAP).toBe(SEAM)
    expect(SEAM_GAPS.filter((g) => g[3] !== SEAM)).toEqual([])
    expect(KNOWN_GAPS.filter((g) => g[3] === SEAM)).toEqual([])
    expect(SEAM_GAPS.filter((g) => !HARNESS_ITEMS.some((i) => i.id === g[1] && (g[2] === null) === !i.places)).map((g) => g.join('|'))).toEqual([])
  })

  it('the seam list holds exactly the rows the claims use (it only shrinks, to 0)', () => {
    const used = registered().flatMap((p) => seamRows(p).map((r) => r.join('|'))).sort()
    expect(used).toEqual(SEAM_GAPS.map((g) => g.join('|')).sort())
  })

  it('the seam list is at its ceiling: a row added or taken out is a changed number, not a quiet line', () => {
    expect(SEAM_GAPS.length).toBe(SEAM_GAP_CEILING)
  })

  it('the checklist holds 21 items, and every harness has a cell for every item at every place the item is owed', () => {
    expect(HARNESS_ITEMS.length).toBe(21)
    for (const pkg of registered()) {
      const cells = cellsOf(pkg)
      for (const item of HARNESS_ITEMS) expect(cells.filter((c) => c.item === item.id).length, `${pkg.id} ${item.id}`).toBe(item.places ? HARNESS_PLACES.length : 1)
    }
  })

  it('the table: harness by item by place, each cell its members, built in or a gap', () => {
    const packages = registered()
    const cell = (pkg: ProviderPackage, item: string, place: Place): string => {
      const c = cellsOf(pkg).find((x) => x.item === item && x.place === place)?.cell
      if (!c) return '(none)'
      if ('members' in c) return c.members.join(' + ')
      if ('builtIn' in c) return `built in: ${c.builtIn.file} ${c.builtIn.export}`
      return `GAP ${c.gap}`
    }
    const lines: string[] = []
    for (const pkg of packages) {
      lines.push(`${pkg.displayName} (${pkg.id}), claims ${(claimOf(pkg) as { level?: unknown } | undefined)?.level ?? 'nothing'}`)
      for (const item of HARNESS_ITEMS) {
        if (!item.places) { lines.push(`  ${item.level.padEnd(6)} ${item.id.padEnd(30)} ${cell(pkg, item.id, null)}`); continue }
        for (const place of HARNESS_PLACES) lines.push(`  ${item.level.padEnd(6)} ${`${item.id} @${place}`.padEnd(30)} ${cell(pkg, item.id, place)}`)
      }
    }
    process.stdout.write(`HARNESS TABLE\n${lines.join('\n')}\n`)
    expect(lines.length).toBe(packages.length * (1 + HARNESS_ITEMS.reduce((n, i) => n + (i.places ? HARNESS_PLACES.length : 1), 0)))
  })

  // The settings part (ADR-068, #846). A package that has it says how the user's own settings of the program reach an
  // account the app added. The rules hold every package that has the part, and the last one starts an account.
  describe('the settings part: the user\'s own settings reach an account the app added', () => {
    interface SettingsCase {
      /** A stand-in of the user's own file, with one harmless key; a broken file; the key's value, and what a file of
       *  this program's format holds under that key. */
      readonly user: string
      readonly broken: string
      readonly value: string
      readonly read: (written: string) => unknown
      /** A start of an added account over a temporary copy of the user's file: what the account's file then holds. */
      readonly start: (part: { file: string; accountFolder: string }, userText: string) => Promise<string | null>
      /** For a part with choices: what the package's accounts for a machine list as turned off for an account that has
       *  `choice` off on this computer. */
      readonly listedOff?: (accounts: RemoteAccounts, choice: string) => Promise<readonly string[] | undefined>
    }
    /** One row for each package that has the part. A package without one fails: a new assistant cannot be added
     *  without saying how its settings are handled. */
    const CASES: Readonly<Record<string, SettingsCase>> = {
      // Claude Code's sessions keep their own start: the account's home is built by setupProfileLinks.
      claude: {
        user: '{"model":"opus"}',
        broken: '{ "standInKey": "standInValue",\n  oops',
        value: 'opus',
        read: (written) => (JSON.parse(written) as { model?: unknown }).model,
        start: async (part, userText) => {
          const tmp = mkdtempSync(join(tmpdir(), 'settings-part-'))
          try {
            _setRootsForTest({ resourcesDir: join(tmp, 'resources'), sharedRoot: join(tmp, 'shared') })
            mkdirSync(join(tmp, 'shared'), { recursive: true })
            writeFileSync(join(tmp, 'shared', part.file), userText)
            composeProviders()
            const home = getProfileConfigDir('p1')
            mkdirSync(home, { recursive: true })
            setupProfileLinks('p1')
            // The links the build makes are inert here: one in the account would mean a real one was made.
            expect(existsSync(join(home, '.claude', 'projects'))).toBe(false)
            const account = join(home, part.accountFolder, part.file)
            return existsSync(account) ? readFileSync(account, 'utf8') : null
          } finally {
            _resetProviderRegistryForTest()
            _setRootsForTest(null)
            rmSync(tmp, { recursive: true, force: true })
          }
        },
      },
      // Codex's sessions start through the accounts service, which brings the settings before the launch.
      codex: {
        user: 'model = "o3"',
        broken: 'standInKey = "standInValue"\n  oops',
        value: 'o3',
        read: (written) => {
          const r = readTomlStatements(written)
          const found = r.ok ? r.statements.find((s) => s.kind === 'key' && s.path.join('.') === 'model') : undefined
          return found?.kind === 'key' ? found.value.value : undefined
        },
        start: async (part, userText) => {
          const tmp = mkdtempSync(join(tmpdir(), 'settings-part-'))
          try {
            // The harness's folders are made up and in memory; each stands for one of its own on this disk.
            const onDisk = (folder: string): string => join(tmp, folder.replace(/[^A-Za-z0-9-]+/g, '_'))
            const h = await harness({
              bringSettings: (o) => {
                for (const folder of [o.userHome, o.home]) mkdirSync(onDisk(folder), { recursive: true })
                writeFileSync(join(onDisk(o.userHome), o.part.file), userText)
                bringAccountSettings(o.part, onDisk(o.userHome), onDisk(o.home), o.leftOut)
              },
            })
            const id = await addCodexAccount(h)
            const launch = await h.service.prepareLaunch({ kind: 'session', providerId: 'codex', providerAccountId: id, ownerId: 'tab-1', sessionId: 'tab-1' })
            if (!launch.ok) throw new Error(`launch: ${launch.code}`)
            const account = join(onDisk(launch.env.CODEX_HOME), part.accountFolder, part.file)
            return existsSync(account) ? readFileSync(account, 'utf8') : null
          } finally {
            _resetProviderRegistryForTest()
            rmSync(tmp, { recursive: true, force: true })
          }
        },
        listedOff: async (accounts, choice) => {
          try {
            const h = await harness()
            const id = await addCodexAccount(h)
            const set = await h.service.setSettingsChoice({ accountId: id, choice, on: false })
            if (!set.ok) throw new Error(`switch: ${set.code}`)
            _setAccountsServiceForTest(h.service)
            return (await accounts.profiles()).find((p) => p.id === id)?.settingsLeftOut
          } finally {
            _setAccountsServiceForTest(null)
            _resetProviderRegistryForTest()
          }
        },
      },
    }
    const withPart = (): ProviderPackage[] => registered().filter((p) => p.settings !== undefined)

    it('every package that has the part has its case here', () => {
      expect(withPart().map((p) => p.id).sort()).toEqual(Object.keys(CASES).sort())
    })

    it('a package that claims the item here has the part, and one that has the part claims it', () => {
      for (const pkg of registered()) {
        const here = cellsOf(pkg).filter((c) => c.item === 'settings' && c.place !== 'helperThere' && 'members' in c.cell)
        expect(here.length > 0, pkg.id).toBe(pkg.settings !== undefined)
      }
    })

    it('where a package claims it on a machine its remote launch holds the same part, and none where it names a gap', () => {
      for (const pkg of registered()) {
        const there = cellsOf(pkg).find((c) => c.item === 'settings' && c.place === 'helperThere')
        expect(there, `${pkg.id} has no settings cell at the machine`).toBeDefined()
        const accounts = pkg.session.remoteLaunch?.accounts?.()
        if ('members' in there!.cell) {
          expect(pkg.settings, pkg.id).toBeDefined()
          expect(accounts?.settings, pkg.id).toBe(pkg.settings)
        } else {
          expect(accounts?.settings, pkg.id).toBeUndefined()
        }
      }
    })

    it('a part with choices, held on a machine: the package lists there the ones an account has turned off', async () => {
      // One that lists none has them all on for a machine, whatever the user switched off.
      const offering = withPart().filter((p) => p.settings!.choices.length > 0 && p.session.remoteLaunch?.accounts?.().settings !== undefined)
      expect(offering.length).toBeGreaterThan(0)
      for (const pkg of offering) {
        const choice = pkg.settings!.choices[0].id
        const listedOff = CASES[pkg.id].listedOff
        expect(listedOff, `${pkg.id}: a part with choices says here how its accounts list them`).toBeDefined()
        expect(await listedOff!(pkg.session.remoteLaunch!.accounts!(), choice), pkg.id).toEqual([choice])
      }
    })

    it('composes the same answer twice, and the same text when the account already holds what it gave', () => {
      expect(withPart().length).toBeGreaterThan(0)
      for (const pkg of withPart()) {
        const part = pkg.settings!
        const { user, broken } = CASES[pkg.id]
        for (const input of [null, user, broken]) {
          const first = part.compose(input, null)
          expect(part.compose(input, null), pkg.id).toEqual(first)
          expect(part.compose(input, first.text).text, pkg.id).toBe(first.text)
        }
      }
    })

    it('a refusal takes nothing and repeats nothing of the file', () => {
      expect(withPart().length).toBeGreaterThan(0)
      for (const pkg of withPart()) {
        const r = pkg.settings!.compose(CASES[pkg.id].broken, null)
        expect(r.text, pkg.id).toBeNull()
        expect(r.refused, pkg.id).toBeTruthy()
        expect(r.refused, pkg.id).not.toContain('standIn')
      }
    })

    it('a key set once in the user\'s own file is in the account\'s file after a start', async () => {
      expect(withPart().length).toBeGreaterThan(0)
      for (const pkg of withPart()) {
        const c = CASES[pkg.id]
        const written = await c.start(pkg.settings!, c.user)
        expect(written, `${pkg.id}: no settings file in the account`).not.toBeNull()
        expect(c.read(written!), pkg.id).toBe(c.value)
      }
    })
  })
})
