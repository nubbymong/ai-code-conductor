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
import { supportedVersionsOf, testedVersionOf } from '../../src/main/sentinel/supported-range'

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
