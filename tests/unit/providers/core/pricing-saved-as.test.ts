// @vitest-environment node
//
// HDEF39 PR 2 fix round (the review's savedAs finding): a package names the file
// its live prices are saved in (`pricing.savedAs`), and Tokenomics joins that
// name onto the app's config folder to read and to write it. A name that is
// not a plain file name would write outside that folder, and two packages that
// give the same name would overwrite each other's copy. The registry refuses
// both, so the field is safe to hand a package that is not one of the two the
// app ships.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../../src/shared/providers'
import { createClaudePackage } from '../../../../src/main/providers/claude'
import { registerProviderPackage, packageRegistrationProblem, _resetProviderRegistryForTest } from '../../../../src/main/providers/core'
import type { ProviderPackage, ProviderPricingOperations } from '../../../../src/main/providers/core'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Cap = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
const secondPackage = async (): Promise<ProviderPackage> => {
  const mod = (await import(/* @vite-ignore */ `../../../../src/main/providers/${SECOND}`)) as Record<string, () => ProviderPackage>
  return mod[`create${Cap}Package`]()
}
const claude = () => createClaudePackage()
const withSavedAs = (pkg: ProviderPackage, savedAs: unknown): ProviderPackage =>
  ({ ...pkg, pricing: { ...(pkg.pricing as ProviderPricingOperations), savedAs: savedAs as string } })

beforeEach(() => { _resetProviderRegistryForTest() })
afterEach(() => { _resetProviderRegistryForTest() })

describe('a package\'s saved-prices file name is a plain name', () => {
  it('the two names the shipped packages have are accepted', async () => {
    expect(packageRegistrationProblem(claude())).toBeNull()
    expect(packageRegistrationProblem(await secondPackage())).toBeNull()
  })

  it.each([
    '', '..', '../model-pricing.json', 'sub/model-pricing.json', 'sub\\model-pricing.json', '/abs.json', 'C:\\x.json',
    'model-pricing', 'model-pricing.txt', '.hidden.json', 'UPPER.json', 'a b.json', 'a\u0000b.json', 'x'.repeat(80) + '.json',
  ])('%j is refused', (name) => {
    expect(packageRegistrationProblem(withSavedAs(claude(), name))).toMatch(/pricing\.savedAs/)
  })

  it('a name that is not text is refused', () => {
    expect(packageRegistrationProblem(withSavedAs(claude(), 7))).toMatch(/pricing\.savedAs/)
    expect(packageRegistrationProblem(withSavedAs(claude(), undefined))).toMatch(/pricing\.savedAs/)
  })

  it('registering a package with a name outside the config folder throws, and registers nothing', () => {
    expect(() => registerProviderPackage(withSavedAs(claude(), '../escape.json'))).toThrow(/pricing\.savedAs/)
  })
})

describe('two packages never share a saved-prices file', () => {
  it('the second package to give a name already taken is refused, naming the first', async () => {
    const first = claude()
    registerProviderPackage(first)
    const clash = withSavedAs(await secondPackage(), first.pricing!.savedAs)
    expect(() => registerProviderPackage(clash)).toThrow(new RegExp(`pricing\\.savedAs.*${DEFAULT_PROVIDER_ID}`))
  })

  it('their own two names are different, so both register', async () => {
    registerProviderPackage(claude())
    registerProviderPackage(await secondPackage())
  })
})
