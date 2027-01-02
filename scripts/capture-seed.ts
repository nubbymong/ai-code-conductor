/**
 * The Codex accounts of the README staging (scripts/readme-shots): a registry
 * built with the app's own transitions, so the staged pictures hold what the
 * app itself would write. The training screenshot tool this once seeded went
 * in 2.1.3-beta.45.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/scripts/capture-seed.test.ts).
 */
import {
  emptyRegistry, createIdentity, beginAccountSetup, commitAccountSetup, setReviewerDefault,
  checkRegistryInvariants, parseRegistryDoc,
} from '../src/shared/providers'
import type { ProviderRegistryDoc, RegistryResult } from '../src/shared/providers'

/** One fictional Codex account to seed: opaque ids (prefix + 16 to 64
 *  lowercase hex, as the app makes them), a palette colour, the address and
 *  plan its row shows. */
export interface CodexSeedAccount {
  identityId: string
  accountId: string
  realmId: string
  name: string
  colourKey: string
  label: string
  plan: string
  reviewer: boolean
  memories: boolean
}

function ok(r: RegistryResult, step: string): ProviderRegistryDoc {
  if (!r.ok) throw new Error(`[capture] seeding the Codex accounts failed at ${step}: ${r.code}: ${r.message}`)
  return r.doc
}

/** A registry holding `accounts` as signed-in Codex accounts, the first the
 *  default and the one marked `reviewer` the reviewer (scripts/readme-shots/
 *  stage/codex-registry.ts). */
export function buildCodexRegistry(accounts: readonly CodexSeedAccount[], now: number): ProviderRegistryDoc {
  let doc = emptyRegistry()
  let t = now
  for (const a of accounts) {
    doc = ok(createIdentity(doc, { id: a.identityId, friendlyName: a.name, colourKey: a.colourKey }, t++), 'createIdentity')
    doc = ok(beginAccountSetup(doc, {
      accountId: a.accountId, realmId: a.realmId, providerId: 'codex', method: 'browser',
      realmKind: 'codex-home', ownership: 'conductor-managed', pathRef: `managed:${a.realmId}`,
    }, t++), 'beginAccountSetup')
    doc = ok(commitAccountSetup(doc, a.accountId, {
      identityId: a.identityId, authMethod: 'browser', lastKnownAuthState: 'signed-in', identityAssurance: 'user-asserted',
      providerLabel: a.label, planLabel: a.plan,
    }, t++), 'commitAccountSetup')
  }
  const reviewer = accounts.find((a) => a.reviewer)
  if (reviewer) doc = ok(setReviewerDefault(doc, 'codex', reviewer.accountId, t++), 'setReviewerDefault')
  const problems = checkRegistryInvariants(doc)
  if (problems.length) throw new Error(`[capture] the seeded registry breaks its invariants: ${problems.join('; ')}`)
  const parsed = parseRegistryDoc(JSON.parse(JSON.stringify(doc)))
  if (!parsed.ok) throw new Error(`[capture] the seeded registry does not parse back: ${JSON.stringify(parsed)}`)
  return doc
}
