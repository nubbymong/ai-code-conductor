// @vitest-environment jsdom
/**
 * The Account field (2.1.3-beta.39, lane CFG39 PR 1): one Switch account v3
 * row with a caret, opening the Account menu (menu 41), drawn only for a
 * harness that takes an account (its configForm says so). On this computer it
 * lists the accounts a new session may use with the default first; a new
 * config's launch is held back by what is wrong with the account (the CLI too
 * old, no account, one that needs attention, one that needs a confirmation
 * ticked for this launch); an edit launches nothing, so none of those hold
 * it, and a save the user did not re-point keeps the stored account. On a
 * machine it lists the accounts signed in there, or the machine's own sign-in.
 * Ported from the old dialog's account tests (the select and checkbox are
 * now the row and the menu); the rules are the same.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { takesAccount, tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useRegistryStore } from '../../../src/renderer/stores/registryStore'
import { withServedRows } from '../../../src/shared/model-registry'
import servedJson from '../../../resources/model-registry-where-served.json'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, BUILD_BOX, type Mounted } from '../../helpers/config-editor'
import { snapshot, work, personal, local, old, parked, gone } from './accounts-snapshot-harness'

composeRendererProviders()
const ACC = PROVIDER_IDS.find((id) => takesAccount(tryGetRendererProvider(id)?.configForm))!
const OTHERS = PROVIDER_IDS.filter((id) => id !== ACC)
const as = <T extends { providerId: string }>(a: T): T => ({ ...a, providerId: ACC })
let m: Mounted | null = null

const open = (accounts = [work, personal, local, old, parked, gone].map(as)) => {
  useProviderAccountsStore.setState({ snapshot: snapshot({ accounts, externalDefaults: [{ providerId: ACC, home: '~/.agent' }] }), loaded: true })
}
/** The editor. A new config is moved to the account harness's tab, as a user opens one. */
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => {
  m = await mountEditor(p)
  if (!p.initial) m.press(`tab-${ACC}`)
  return m
}
const menuRows = () => [...document.querySelectorAll('[data-testid^="account-launch-row-"]')].map((n) => n.getAttribute('data-testid')!.replace('account-launch-row-', ''))
const pick = (id: string) => act(() => { (document.querySelector(`[data-testid="account-launch-row-${id}"]`) as HTMLElement).click() })

beforeEach(() => { stubBridge(); resetStores(); open() })
afterEach(() => { m?.unmount(); m = null; document.body.innerHTML = '' })

describe('ACCOUNT: where the row is drawn', () => {
  it('is drawn for the harness that takes an account, on this computer', async () => {
    const n = await mount({ initial: savedConfig({ provider: ACC }) })
    expect(n.ux('field-account')).not.toBeNull()
  })
  it('is not drawn for Terminal, nor for a harness that takes no account', async () => {
    for (const id of OTHERS) { const n = await mount({ initial: savedConfig({ provider: id }) }); expect(n.ux('field-account'), id).toBeNull(); n.unmount() }
    const t = await mount({ initial: savedConfig({ shellOnly: true }) })
    expect(t.ux('field-account')).toBeNull()
  })
})

describe('ACCOUNT: the list on this computer', () => {
  it('preselects the default and lists the accounts a new session may use: the default first, parked and archived ones absent', async () => {
    const n = await mount({ initial: undefined })
    n.type('field-name', 'api-server'); n.type('field-folder', 'C:\\proj')
    expect(n.ux('field-account')!.textContent).toContain('Work')
    n.press('field-account')
    expect(menuRows()).toEqual(expect.arrayContaining(['acc-work', 'acc-personal', 'acc-local']))
    expect(menuRows()).not.toContain('acc-parked')
    expect(menuRows()).not.toContain('acc-gone')
    expect(menuRows()[0]).toBe('acc-work')
  })

  it('saves the account picked as the config\'s providerAccountId', async () => {
    const n = await mount()
    n.type('field-name', 'api-server'); n.type('field-folder', 'C:\\proj')
    n.press('field-account'); pick('acc-personal')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBe('acc-personal')
  })

  it('an edit the user did not re-point keeps what is stored, even a stored account the list no longer offers', async () => {
    const n = await mount({ initial: savedConfig({ provider: ACC, providerAccountId: 'acc-parked' }) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBe('acc-parked')
    expect(n.state('field-account')).toBe('Needs attention')
  })
})

describe('ACCOUNT: what holds a new config\'s launch', () => {
  const ready = async () => { const n = await mount(); n.type('field-name', 'api-server'); n.type('field-folder', 'C:\\proj'); return n }

  it('no account at all holds Create, under the row', async () => {
    open([])
    const n = await ready()
    expect(n.state('field-account')).toBe('Sign in first')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('an account that needs attention holds Create, and does not hold an edit', async () => {
    open([{ ...as(old), isProviderDefault: true }, as(personal)])
    const n = await ready()
    expect(n.state('field-account')).toBe('Needs attention')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
    n.unmount()
    const e = await mount({ initial: savedConfig({ provider: ACC, providerAccountId: 'acc-old' }) })
    await e.save()
    expect(e.onConfirm).toHaveBeenCalledOnce()
  })

  it('the sign-in already on this computer needs its confirmation ticked for this launch, which is handed over and never saved', async () => {
    const n = await ready()
    n.press('field-account'); pick('acc-local')
    expect(n.state('field-account')).toBe('Confirm sign-in')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
    n.press('account-confirm')
    await n.save()
    const [config, , , , ack] = n.onConfirm.mock.calls[0]
    expect(ack).toEqual({ accountId: 'acc-local' })
    expect(JSON.stringify(config)).not.toContain('"ack')
  })

  it('the confirm row says on its hover that this sign-in is being retired; an account added in the app asks nothing', async () => {
    const n = await ready()
    expect(n.ux('account-confirm')).toBeNull()
    n.press('field-account'); pick('acc-local')
    const hover = n.ux('account-confirm')!.getAttribute('title')!
    expect(hover).toContain('This sign-in is being retired: ')
    expect(hover).toContain('make this one inactive and archive it') // the default of this computer is not a row yet
    n.press('account-confirm')
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
    n.press('field-account'); pick('acc-personal')
    expect(n.ux('account-confirm')).toBeNull()
  })

  it('a snapshot that moves the default never carries the tick to the new default', async () => {
    const other = { ...as(local), id: 'acc-local-2', identityId: 'id-ext' }
    open([{ ...as(work), isProviderDefault: false }, { ...as(local), isProviderDefault: true }, other].map((a) => a))
    const n = await ready()
    n.press('account-confirm')
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
    n.onConfirm.mockClear()
    act(() => { open([{ ...as(work), isProviderDefault: false }, { ...as(local), isProviderDefault: false }, { ...other, isProviderDefault: true }]) })
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
    expect(n.state('field-account')).toBe('Confirm sign-in')
  })

  it('a tick is for the account it was ticked on: moving to another asks nothing', async () => {
    const n = await ready()
    n.press('field-account'); pick('acc-local'); n.press('account-confirm')
    n.press('field-account'); pick('acc-personal')
    expect(n.ux('account-confirm')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][4]).toBeUndefined()
  })

  it('an edit asks for no confirmation: it launches nothing', async () => {
    const n = await mount({ initial: savedConfig({ provider: ACC, providerAccountId: 'acc-local' }) })
    expect(n.ux('account-confirm')).toBeNull()
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
  })
})

describe('ACCOUNT: on a machine', () => {
  const onMachine = (over: Record<string, unknown> = {}) => savedConfig({
    provider: ACC, sessionType: 'ssh', workingDirectory: '~', machineName: 'Build box',
    sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~' }, ...over,
  } as never)

  it('lists the machine\'s own sign-in first; a pick of it saves no account', async () => {
    const n = await mount({ machines: [buildBox()], initial: onMachine({ providerAccountId: 'acc-work' }) })
    n.press('field-account')
    expect(document.querySelector('[data-testid="account-launch-row-machine-own"]')).not.toBeNull()
    pick('machine-own')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBeUndefined()
  })

  it('asks for no launch confirmation and no local sign-in check on a machine', async () => {
    open([])
    const n = await mount({ machines: [buildBox()], initial: undefined })
    n.type('field-name', 'ops'); n.press(`machine-${BUILD_BOX.did}`)
    expect(n.ux('account-confirm')).toBeNull()
    expect(n.state('field-account')).toBeNull()
  })
})

// 2.1.3-beta.44: the Model menu offers what the account chosen here is served.
describe('ACCOUNT: the models of the account', () => {
  const MARKED = servedJson.models[0]
  const only = { provider: 'claude' as const, ids: [MARKED.id], whole: false }
  const HERE = PROVIDER_IDS.find((id) => !takesAccount(tryGetRendererProvider(id)?.configForm))!
  const before = useRegistryStore.getState().registry
  beforeEach(() => { useRegistryStore.setState({ registry: withServedRows(before, servedJson as never) }) })
  afterEach(() => { act(() => { useRegistryStore.setState({ registry: before }) }) })
  /** Whether the Model menu, its fold opened, holds the marked model. */
  const offers = (n: Mounted) => {
    n.press('field-model')
    const more = document.querySelector<HTMLButtonElement>('[data-testid="model-menu-more"]')
    if (more && !document.querySelector('[data-testid="model-menu-more-list"]')) act(() => { more.click() })
    const seen = (document.querySelector('[data-testid="model-menu"]')?.textContent ?? '').includes(MARKED.label)
    n.press('field-model')
    return seen
  }

  it('with an account field, offers the models of the account chosen: one its whole list lacks is left out until another account is chosen', async () => {
    open([as({ ...work, servedModels: { provider: 'codex', ids: ['gpt-5.5'], whole: true } }), as(personal)])
    const n = await mount()
    n.type('field-name', 'api-server'); n.type('field-folder', 'C:\\proj')
    const lacked = () => { n.press('field-model'); const more = document.querySelector<HTMLButtonElement>('[data-testid="model-menu-more"]'); if (more && !document.querySelector('[data-testid="model-menu-more-list"]')) act(() => { more.click() }); const t = document.querySelector('[data-testid="model-menu"]')!.textContent ?? ''; n.press('field-model'); return t.includes('GPT-5.2') }
    expect(lacked()).toBe(false)
    n.press('field-account'); pick('acc-personal')
    expect(lacked()).toBe(true)
  })

  it('a new config starts on a model its default account is served', async () => {
    open([as({ ...work, servedModels: { provider: 'codex', ids: ['gpt-5.5'], whole: true } }), as(personal)])
    const n = await mount()
    n.type('field-name', 'api-server'); n.type('field-folder', 'C:\\proj')
    expect(n.ux('field-model')!.textContent).toContain('GPT-5.5')
  })

  it('with no account field, offers a model offered only where served when the account the config last ran on is served it', async () => {
    const holder = (servedModels: typeof only | undefined) => ({ ...work, providerId: HERE, legacyId: 'profile-1', servedModels })
    for (const [served, seen] of [[only, true], [undefined, false]] as const) {
      useProviderAccountsStore.setState({ snapshot: snapshot({ accounts: [holder(served)], externalDefaults: [] }), loaded: true })
      const n = await mountEditor({ initial: savedConfig({ provider: HERE, profileId: 'profile-1' }) })
      expect(offers(n), String(seen)).toBe(seen)
      n.unmount()
    }
  })
})
