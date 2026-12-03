// @vitest-environment jsdom
// Lane 1.2 of nubbymong/aicc_planning#499: where a launch notice's Open
// Accounts goes. A notice about the account (none chosen, none left) opens
// the Accounts page, where accounts are added and fixed; one about the
// provider (not checked, not set up) opens Settings, Accounts, where its
// switch and its install are.
import { describe, it, expect, afterEach } from 'vitest'
import { NO_ACCOUNT, NOT_CHECKED, NOT_SET_UP, openNotice, openAccountsFor } from '../../../src/renderer/utils/launchAccount'

const heard: string[] = []
const onPage = () => { heard.push('page') }
const onSettings = (e: Event) => { heard.push(`settings:${((e as CustomEvent).detail as { tab?: string } | undefined)?.tab}`) }
window.addEventListener('app:openAccounts', onPage)
window.addEventListener('app:openSettings', onSettings)
afterEach(() => { heard.length = 0 })

describe('Open Accounts in a launch notice', () => {
  it('an account notice opens the Accounts page', () => {
    openNotice(NO_ACCOUNT)
    expect(heard).toEqual(['page'])
  })

  it('a provider notice opens Settings, Accounts', () => {
    openNotice(NOT_CHECKED)
    openNotice(NOT_SET_UP)
    expect(heard).toEqual(['settings:accounts', 'settings:accounts'])
  })

  it('openAccountsFor goes where it is told', () => {
    openAccountsFor('page')
    openAccountsFor('settings')
    expect(heard).toEqual(['page', 'settings:accounts'])
  })
})
