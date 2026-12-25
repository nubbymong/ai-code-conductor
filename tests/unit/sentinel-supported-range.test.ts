// @vitest-environment node
//
// HDEF39 PR 2 (the harness definition's sentinel item): the version range a
// harness supports is its package's (`setup.supportedVersions`), declared for
// Claude Code as it is for the second harness, and Sentinel reads every
// harness's range from the registry through one door, never by a harness's
// name. Claude Code declares the oldest version its managed flows are proven
// on and NO tested-up-to version (the app has never declared one: the
// upstream watch uses the same floor as its baseline), so the Version check
// keeps its stand-in, the highest version Sentinel has checked, exactly as
// before: no figure on the Sentinel panel moves.
import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../src/shared/providers'
import { createClaudePackage, CLAUDE_MIN_MANAGED_CLI_VERSION } from '../../src/main/providers/claude'
import { registerProviderPackage, _resetProviderRegistryForTest } from '../../src/main/providers/core'
import type { ProviderPackage } from '../../src/main/providers/core'
import { supportedVersionsOf, testedVersionOf, versionCheckOf } from '../../src/main/sentinel/supported-range'
import { createClaudeVersionCheck } from '../../src/main/providers/claude/version-check'
import type { ManifestEntry } from '../../src/main/providers/claude/version-check'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Cap = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
const second = async (): Promise<ProviderPackage> => {
  const mod = (await import(/* @vite-ignore */ `../../src/main/providers/${SECOND}`)) as Record<string, () => ProviderPackage>
  return mod[`create${Cap}Package`]()
}
const claude = () => createClaudePackage({ review: {} as never })

beforeEach(() => { _resetProviderRegistryForTest() })

describe('each package declares the range it supports', () => {
  it('Claude Code: the oldest version its managed flows are proven on, and no tested-up-to version', () => {
    const range = claude().setup?.supportedVersions
    expect(range).toEqual({ minimum: CLAUDE_MIN_MANAGED_CLI_VERSION })
    expect(range).not.toHaveProperty('maximumTested')
  })

  it('the second harness: both, as before', async () => {
    const range = (await second()).setup?.supportedVersions
    expect(typeof range?.minimum).toBe('string')
    expect(typeof range?.maximumTested).toBe('string')
  })
})

describe('Sentinel reads a harness\'s range from the registry', () => {
  it('a registered harness\'s range, whichever it is; nothing for one that is not registered', async () => {
    registerProviderPackage(claude())
    registerProviderPackage(await second())
    expect(supportedVersionsOf(DEFAULT_PROVIDER_ID)).toEqual({ minimum: CLAUDE_MIN_MANAGED_CLI_VERSION })
    const own = (await second()).setup!.supportedVersions!
    expect(supportedVersionsOf(SECOND)).toEqual({ minimum: own.minimum, maximumTested: own.maximumTested })
    _resetProviderRegistryForTest()
    expect(supportedVersionsOf(SECOND)).toBeNull()
    expect(supportedVersionsOf(DEFAULT_PROVIDER_ID)).toBeNull()
  })

  it('a range that is not two text versions (or one text and none) is no range', async () => {
    const pkg = claude()
    registerProviderPackage({ ...pkg, setup: { ...pkg.setup!, supportedVersions: { minimum: 3 as unknown as string } } })
    expect(supportedVersionsOf(DEFAULT_PROVIDER_ID)).toBeNull()
  })

  it('the tested-up-to version is the package\'s when it declares one, and none when it declares none', async () => {
    registerProviderPackage(claude())
    registerProviderPackage(await second())
    expect(testedVersionOf(DEFAULT_PROVIDER_ID)).toBeNull()
    expect(testedVersionOf(SECOND)).toBe((await second()).setup!.supportedVersions!.maximumTested)
    expect(testedVersionOf('nobody' as never)).toBeNull()
  })
})

describe('Sentinel names no harness for it', () => {
  const root = path.resolve(__dirname, '../..')
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

  it('the check reads every harness through the one door: no range lookup of its own, no per-harness table of tested versions', () => {
    const text = read('src/main/sentinel/index.ts')
    // (Its review operations are another item's: a later part moves that lookup.)
    expect(text).not.toMatch(/\.setup\??\.supportedVersions/)
    expect(text).not.toMatch(/PACKAGE_TESTED|SupportedVersions\(\)/)
    expect(text).toMatch(/supportedVersionsOf\(/)
    expect(text).toMatch(/testedVersionOf\(/)
  })
})

// HDEF39 PR 2 fix round (the review's rows 7 and 8): the floors check of the
// installed version is the package's (`setup.versionCheck`), not a function of
// the sentinel folder that the Claude Code check calls by name. Sentinel asks
// the registry for it through one door, `versionCheckOf`.
describe('Sentinel reads a harness\'s version backstop from the registry', () => {
  const gate = (id: string, minCcVersion: string, severity: ManifestEntry['severity'] = 'high'): ManifestEntry =>
    ({ id, area: 'a', contract: 'c', files: [], failureMode: 'f', severity, configFixable: false, affectedFeature: 'logs', minCcVersion })
  const stored = (...ids: string[]) => ids.map((id) => ({ id, kind: 'compat' as const, severity: 'high' as const, title: 't', evidence: 'e', status: 'open' as const, createdAt: 1 }))

  it('each harness states one, and nothing is found for a harness that is not registered', async () => {
    // 2.1.3-beta.44: the second harness states one too, so a machine's version is compared as this computer's is.
    registerProviderPackage(claude())
    registerProviderPackage(await second())
    expect(versionCheckOf(DEFAULT_PROVIDER_ID)).not.toBeNull()
    expect(versionCheckOf(SECOND)).not.toBeNull()
    _resetProviderRegistryForTest()
    expect(versionCheckOf(DEFAULT_PROVIDER_ID)).toBeNull()
    expect(versionCheckOf(SECOND)).toBeNull()
  })

  it('the second harness\'s: the minimum of its own range, and nothing at or above it', async () => {
    registerProviderPackage(await second())
    const check = versionCheckOf(SECOND)!
    const { minimum } = supportedVersionsOf(SECOND)!
    expect(check.raised('0.0.1').map((f) => f.severity)).toEqual(['high'])
    expect(check.raised(minimum)).toEqual([])
    expect(check.retired(check.raised('0.0.1'), minimum)).toEqual(check.raised('0.0.1').map((f) => f.id))
  })

  it('the shipped manifest carries no floors, so the package raises nothing and retires every stored floor finding', () => {
    registerProviderPackage(claude())
    const check = versionCheckOf(DEFAULT_PROVIDER_ID)!
    expect(check.raised('0.0.1')).toEqual([])
    expect(check.retired(stored('minver:x', 'models:missing:a'), '2.1.0')).toEqual(['minver:x'])
  })

  it('a floor above the installed version is a finding of the same words and id as before; one at or below it is none', () => {
    const check = createClaudeVersionCheck([gate('x', '2.5.0'), gate('y', '2.7.0', 'warn')])
    const found = check.raised('2.4.0')
    expect(found.map((f) => f.id)).toEqual(['minver:x'])
    expect(found[0].title).toBe('Claude Code 2.4.0 is older than AI Code Conductor requires for: a')
    expect(found[0].badgeText).toBe('Needs Claude Code 2.5.0+ — currently 2.4.0')
    expect(check.raised('2.5.0')).toEqual([])
  })

  it('a stored floor finding closes once the installed version is past it, and only those', () => {
    const check = createClaudeVersionCheck([gate('x', '2.5.0'), gate('y', '2.7.0')])
    const s = stored('minver:x', 'minver:y', 'minver:gone', 'cc:2.6.0:1')
    expect(check.retired(s, '2.6.0')).toEqual(['minver:x', 'minver:gone'])
    expect(check.retired(s, '2.4.0')).toEqual(['minver:gone'])
  })

  it('the Claude Code check calls the package\'s, never the floors by name', () => {
    const root = path.resolve(__dirname, '../..')
    const text = fs.readFileSync(path.join(root, 'src/main/sentinel/index.ts'), 'utf8')
    expect(text).not.toMatch(/minVersionFindings|staleMinVersionFindingIds/)
    expect(text).not.toMatch(/sentinel-assumption-manifest/)
    expect(text).toMatch(/versionCheckOf\(/)
    const version = fs.readFileSync(path.join(root, 'src/main/sentinel/sentinel-version.ts'), 'utf8')
    expect(version).not.toMatch(/minVersionFindings|staleMinVersionFindingIds/)
  })
})
