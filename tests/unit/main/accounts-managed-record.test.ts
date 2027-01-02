// Who the app says manages each registered assistant's accounts, and what every answer of the accounts service that
// asks it says: starting an account, taking a key, signing in, signing in again and the first sign-in. Record:
// tests/fixtures/account-home-record/accounts.json.
import { afterAll, describe, expect, it } from 'vitest'
import { matchesRecord } from '../../helpers/account-home-record'
import { claudeSnapshot, harness, KEY } from '../../wp1/accounts-harness'
import { composeProviders } from '../../../src/main/providers/compose'
import { AccountsService, ConsumerLeaseRegistry, SecretHandleStore, listProviderPackages, _resetProviderRegistryForTest } from '../../../src/main/providers/core'
import { createCodexPackage } from '../../../src/main/providers/codex'
import { createClaudePackage } from '../../../src/main/providers/claude'

afterAll(() => { _resetProviderRegistryForTest() })

/** An answer with its made ids taken out. */
const said = (answer: unknown): unknown => JSON.parse(JSON.stringify(answer ?? null).replace(/[0-9a-f]{32}/g, '<id>')) as unknown

const managed = (packages: () => ReturnType<typeof listProviderPackages>, platform: 'win32' | 'darwin' | 'linux') => new AccountsService({
  store: () => null, leases: new ConsumerLeaseRegistry(), secrets: new SecretHandleStore({ now: () => 0 }), packages,
  preference: () => 'on', experimentalEnabled: () => [], platform, randomHex: () => 'a'.repeat(32), log: () => {},
}).snapshot().providers.map((p) => [p.providerId, p.managedAccounts])

describe('who manages each assistant\'s accounts', () => {
  it('is what the record says, in the snapshot and in every answer that asks it', async () => {
    const got: Record<string, unknown> = {}
    _resetProviderRegistryForTest()
    composeProviders()
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      got[`as the app registers them, on ${platform}`] = managed(listProviderPackages, platform)
    }
    got['as each package comes with nothing handed to it'] = managed(() => [createClaudePackage(), createCodexPackage()], 'win32')

    const h = await harness({ claude: [claudeSnapshot('profile-made-up-1', { isDefault: true })] })
    got['in the service with accounts'] = h.service.snapshot().providers.map((p) => [p.providerId, p.managedAccounts])
    const claudeAccount = h.doc().accounts.find((a) => a.providerId === 'claude')!.id

    got['Claude Code: a new account'] = said(await h.service.beginSetup({ providerId: 'claude', method: 'browser' }))
    got['Claude Code: a key for its account'] = said(h.service.issueSecretHandle({ accountId: claudeAccount }, 1))
    got['Claude Code: signing its account in'] = said(await h.service.signIn({ accountId: claudeAccount, method: 'browser' }, 1))
    got['Claude Code: signing its account in again'] = said(await h.service.signInAgain({ accountId: claudeAccount, method: 'browser', sameAccount: true }, 1))
    got['Claude Code: the first sign-in'] = said(await h.service.firstSignIn({ providerId: 'claude' }, 1))

    const begun = await h.service.beginSetup({ providerId: 'codex', method: 'apiKey' })
    got['Codex: a new account'] = said(begun)
    if (begun.ok) {
      const issued = h.service.issueSecretHandle({ accountId: begun.accountId }, 1)
      got['Codex: a key for it'] = issued.ok ? { ok: true } : said(issued)
      if (issued.ok) {
        h.service.depositSecret(issued.handle, 1, KEY)
        got['Codex: signing it in'] = said(await h.service.signIn({ accountId: begun.accountId, method: 'apiKey', secretHandle: issued.handle }, 1))
        got['Codex: finishing it'] = said(await h.service.completeSetup({ accountId: begun.accountId, identity: { mode: 'new', friendlyName: 'Made up', colourKey: 'violet' } }))
        got['Codex: signing it in again'] = said(await h.service.signInAgain({ accountId: begun.accountId, method: 'browser', sameAccount: true }, 1))
      }
    }
    got['Codex: the first sign-in'] = said(await h.service.firstSignIn({ providerId: 'codex' }, 1))
    got['what the CLI was run with'] = h.args()
    const fresh = await harness()
    got['Codex: the first sign-in with no account held'] = said(await fresh.service.firstSignIn({ providerId: 'codex' }, 1))

    matchesRecord('accounts', got)
    expect(got['Codex: signing it in']).toMatchObject({ ok: true })
  })
})
