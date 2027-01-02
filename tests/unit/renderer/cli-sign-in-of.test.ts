// Who is signed in, where the session runs (2.1.3-beta.42, PARI42 PR 5, D7, D16, D38).
//
// cliSignInOf(session, this computer's state, the machines' state) is the one rule the header's CLI part and the session menu
// read, for both assistants, for a session here and for one on another machine. A session here says what this computer's own
// state says. A session on a machine says what that MACHINE's last read says, whatever this computer's state is: signed in
// there reads signed in, signed out there reads signed out, an account signed in there as someone else reads Other account,
// and a machine that was not read, or is not known, reads Not read. Nothing of this computer's state is ever the answer for a
// session that runs elsewhere.
//
// PURE: utils/accountChip.ts only; the renderer descriptors are composed because the account a tab runs on is named by the
// provider's own word (its descriptor's accountProfiles), never by its name.
import { describe, it, expect } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { claudeCodeMenuState } from '../../../src/renderer/utils/cliSignIn'
import { cliSignInOf, cliSignInPart, type CliSignInKind, type CliSignInMachines } from '../../../src/renderer/utils/accountChip'
import type { HostAccountSignIn, HostMachineAccounts, HostSignInFacts, HostSignInState } from '../../../src/shared/host-accounts'

composeRendererProviders()

const DID = 'd'.repeat(32)
const OTHER_DID = 'e'.repeat(32)
const ROCKY = { did: DID, name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', label: 'Rocky' }
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/proj' }
const WORK = 'acct-00000000000000a1'

const facts = (identity: string | null, credentials = true): HostSignInFacts => ({ identity, plan: 'max', tier: null, expiresAt: 1, credentials })
const account = (profileId: string, state: HostSignInState, identity: string | null = null): HostAccountSignIn => ({ profileId, state, facts: identity ? facts(identity) : null, folder: state !== 'not-read' })
const read = (accounts: HostAccountSignIn[], over: Partial<HostMachineAccounts> = {}): HostMachineAccounts => ({
  did: DID, readAt: 1, ok: true, own: null, others: [], accounts, ...over,
})
const claudeRead = (accounts: HostAccountSignIn[], over: Partial<HostMachineAccounts> = {}) => ({ [DID]: read(accounts, over) })
const machinesOf = (byProvider: CliSignInMachines['byProvider'], machines = [ROCKY]): CliSignInMachines => ({ machines, byProvider })

const onMachine = (over: Record<string, unknown> = {}) => ({ provider: 'claude' as const, sessionType: 'ssh' as const, sshConfig: SSH, profileId: 'p1', ...over })

describe('a session here says what this computer says', () => {
  const HERE: CliSignInKind[] = ['signed-in', 'signed-out', 'expired', 'error', 'unknown', 'pending', 'not-checked']
  it.each(HERE)('%s here is %s, drawn as this computer\'s', (kind) => {
    expect(cliSignInOf({ provider: 'claude', sessionType: 'local', profileId: 'p1' }, kind, machinesOf({}))).toEqual({ kind, place: 'here' })
    expect(cliSignInOf({ provider: 'codex', sessionType: 'local', providerAccountId: WORK }, kind, machinesOf({}))).toEqual({ kind, place: 'here' })
  })
  it('a session with no type is a session here', () => {
    expect(cliSignInOf({ provider: 'claude' }, 'signed-out', machinesOf({}))).toEqual({ kind: 'signed-out', place: 'here' })
  })
})

describe('a session on a machine says what that machine\'s last read says, whatever this computer says (D7)', () => {
  const STATES: Array<[HostSignInState, CliSignInKind]> = [
    ['signed-in-here', 'signed-in'], ['machine-own', 'signed-in'], ['not-signed-in', 'signed-out'], ['someone-else', 'other-account'], ['not-read', 'not-read'],
  ]
  it.each(STATES)('Claude Code: %s there reads %s, with this computer signed out', (state, kind) => {
    const m = machinesOf({ claude: claudeRead([account('p1', state, state === 'someone-else' ? 'who@else.io' : null)]) })
    expect(cliSignInOf(onMachine(), 'signed-out', m)).toEqual({ kind, place: 'machine', machine: 'Rocky' })
  })
  it.each(STATES)('Claude Code: %s there reads %s, with this computer signed in', (state, kind) => {
    const m = machinesOf({ claude: claudeRead([account('p1', state)]) })
    expect(cliSignInOf(onMachine(), 'signed-in', m)).toMatchObject({ kind, place: 'machine' })
  })
  it('signed out here and signed in there draws as signed in; the reverse draws as signed out', () => {
    const signedInThere = machinesOf({ claude: claudeRead([account('p1', 'signed-in-here')]) })
    const signedOutThere = machinesOf({ claude: claudeRead([account('p1', 'not-signed-in')]) })
    expect(cliSignInOf(onMachine(), 'signed-out', signedInThere).kind).toBe('signed-in')
    expect(cliSignInOf(onMachine(), 'signed-in', signedOutThere).kind).toBe('signed-out')
  })
  it('a state of this computer that says nothing (pending, unknown, not checked) says nothing there either', () => {
    const m = machinesOf({ claude: claudeRead([account('p1', 'signed-in-here')]) })
    for (const here of ['pending', 'unknown', 'not-checked', 'error', 'expired'] as const) expect(cliSignInOf(onMachine(), here, m).kind).toBe('signed-in')
  })
  it('the other accounts on the machine do not answer for the tab\'s own', () => {
    const m = machinesOf({ claude: claudeRead([account('p2', 'signed-in-here'), account('p1', 'not-signed-in')]) })
    expect(cliSignInOf(onMachine(), 'signed-in', m).kind).toBe('signed-out')
  })
})

describe('Not read: a machine that was not read, a read that did not answer, an unknown machine (D7)', () => {
  it('a machine this computer does not know says Not read, and names none', () => {
    const m = machinesOf({ claude: claudeRead([account('p1', 'signed-in-here')]) }, [])
    expect(cliSignInOf(onMachine(), 'signed-in', m)).toEqual({ kind: 'not-read', place: 'machine' })
  })
  it('a session whose address is no added machine says Not read', () => {
    const m = machinesOf({ claude: claudeRead([account('p1', 'signed-in-here')]) })
    expect(cliSignInOf(onMachine({ sshConfig: { ...SSH, host: 'elsewhere.lan' } }), 'signed-in', m)).toEqual({ kind: 'not-read', place: 'machine' })
  })
  it('a machine with no read of that assistant\'s accounts yet says nothing until it was read', () => {
    expect(cliSignInOf(onMachine(), 'signed-in', machinesOf({}))).toEqual({ kind: 'pending', place: 'machine', machine: 'Rocky' })
    expect(cliSignInOf(onMachine(), 'signed-in', machinesOf({ codex: claudeRead([account('p1', 'signed-in-here')]) })).kind).toBe('pending')
  })
  it('before the machines themselves were read, it says nothing', () => {
    expect(cliSignInOf(onMachine(), 'signed-in', { ...machinesOf({}, []), loaded: false })).toEqual({ kind: 'pending', place: 'machine' })
    expect(cliSignInOf(onMachine(), 'signed-in', { ...machinesOf({}, []), loaded: true }).kind).toBe('not-read')
  })
  it('a read that did not answer says Not read for every account', () => {
    const m = machinesOf({ claude: claudeRead([account('p1', 'not-read')], { ok: false, why: 'no answer', readAt: 5 }) })
    expect(cliSignInOf(onMachine(), 'signed-in', m).kind).toBe('not-read')
  })
  it('an account the read does not list says Not read', () => {
    const m = machinesOf({ claude: claudeRead([account('p2', 'signed-in-here')]) })
    expect(cliSignInOf(onMachine(), 'signed-in', m).kind).toBe('not-read')
  })
  it('the machine is found by the kept session\'s device id first', () => {
    const m = machinesOf({ claude: { [OTHER_DID]: read([account('p1', 'not-signed-in')], { did: OTHER_DID }) } }, [ROCKY, { ...ROCKY, did: OTHER_DID, target: 'dev@other.lan:22', label: 'Other' }])
    expect(cliSignInOf(onMachine({ remoteDid: OTHER_DID }), 'signed-in', m)).toEqual({ kind: 'signed-out', place: 'machine', machine: 'Other' })
  })
})

describe('the account a tab is on is named by its provider\'s own word (D16)', () => {
  const codexRead = (accounts: HostAccountSignIn[], over: Partial<HostMachineAccounts> = {}) => ({ [DID]: read(accounts, { provider: 'codex', ...over }) })
  it('a registry provider\'s tab is keyed by providerAccountId, never by a profile id it may carry', () => {
    const m = machinesOf({ codex: codexRead([account(WORK, 'not-signed-in'), account('p1', 'signed-in-here')]) })
    expect(cliSignInOf({ provider: 'codex', sessionType: 'ssh', sshConfig: SSH, providerAccountId: WORK, profileId: 'p1' }, 'signed-in', m).kind).toBe('signed-out')
  })
  it('a Claude Code tab is keyed by profileId, never by a providerAccountId it may carry', () => {
    const m = machinesOf({ claude: claudeRead([account('p1', 'signed-in-here'), account(WORK, 'not-signed-in')]) })
    expect(cliSignInOf(onMachine({ providerAccountId: WORK }), 'signed-out', m).kind).toBe('signed-in')
  })
  it('Codex signed in there as its own account reads signed in, signed out there reads signed out', () => {
    const base = { provider: 'codex' as const, sessionType: 'ssh' as const, sshConfig: SSH, providerAccountId: WORK }
    expect(cliSignInOf(base, 'signed-out', machinesOf({ codex: codexRead([account(WORK, 'signed-in-here', 'w@x.io')]) })).kind).toBe('signed-in')
    expect(cliSignInOf(base, 'signed-in', machinesOf({ codex: codexRead([account(WORK, 'not-signed-in')]) })).kind).toBe('signed-out')
  })
})

describe('a tab on the machine\'s own sign-in (no account named): the machine\'s own read (D16)', () => {
  const own = (o: Partial<HostMachineAccounts>) => machinesOf({ claude: claudeRead([account('p1', 'signed-in-here')], o) })
  const codexOwn = (o: Partial<HostMachineAccounts>) => machinesOf({ codex: { [DID]: read([], { provider: 'codex', ...o }) } })
  const tab = { provider: 'claude' as const, sessionType: 'ssh' as const, sshConfig: SSH }
  const codexTab = { provider: 'codex' as const, sessionType: 'ssh' as const, sshConfig: SSH }
  it('a sign-in with credentials there is signed in', () => {
    expect(cliSignInOf(tab, 'signed-out', own({ own: facts('me@x.io') })).kind).toBe('signed-in')
    expect(cliSignInOf(codexTab, 'pending', codexOwn({ own: facts('me@x.io') })).kind).toBe('signed-in')
  })
  it('a folder that names an account but holds no credentials is signed out', () => {
    expect(cliSignInOf(tab, 'signed-in', own({ own: facts('me@x.io', false) })).kind).toBe('signed-out')
  })
  it('nothing found of the machine\'s own sign-in is not proof of a sign-out (an API key names no one): Not read', () => {
    expect(cliSignInOf(codexTab, 'pending', codexOwn({ own: null })).kind).toBe('not-read')
  })
  it('a machine that answered no read is Not read', () => {
    expect(cliSignInOf(tab, 'signed-in', own({ ok: false, own: null })).kind).toBe('not-read')
  })
  it('signed in there as someone other than the account the tab named is Other account; the same address in another case is not', () => {
    expect(cliSignInOf({ ...tab, accountEmail: 'Me@X.io' }, 'signed-in', own({ own: facts('me@x.io') })).kind).toBe('signed-in')
    expect(cliSignInOf({ ...tab, accountEmail: 'first@x.io' }, 'signed-in', own({ own: facts('second@x.io') })).kind).toBe('other-account')
    expect(cliSignInOf({ ...tab, accountEmail: 'first@x.io' }, 'signed-in', own({ own: facts(null) })).kind).toBe('signed-in')
  })
})

// A tab on an ACCOUNT whose session runs on the machine's own sign-in (the account reads machine-own there, and after a /login in
// the session the machine's own sign-in is someone else's, so the account reads not-signed-in): the CLI there is signed in, as
// whoever the machine's own sign-in is, and the tab says so; it never says signed out while the CLI there works.
describe('an account tab that runs on the machine\'s own sign-in (D8)', () => {
  const ownOf = (o: Partial<HostMachineAccounts>) => machinesOf({ claude: claudeRead([account('p1', 'not-signed-in')], o) })
  it('the account reads not signed in there, and the tab named the address it now runs on, which the machine\'s own sign-in is: signed in', () => {
    expect(cliSignInOf(onMachine({ accountEmail: 'home@x.io' }), 'signed-out', ownOf({ own: facts('home@x.io') })).kind).toBe('signed-in')
    expect(cliSignInOf(onMachine({ accountEmail: 'Home@X.io' }), 'signed-in', ownOf({ own: facts('home@x.io') })).kind).toBe('signed-in')
  })
  it('the machine\'s own sign-in is another address than the one the tab named: Other account, never signed out', () => {
    expect(cliSignInOf(onMachine({ accountEmail: 'work@x.io' }), 'signed-in', ownOf({ own: facts('home@x.io') })).kind).toBe('other-account')
  })
  it('the machine\'s own sign-in holds none, or nothing of it is found: the account\'s own state, signed out', () => {
    expect(cliSignInOf(onMachine({ accountEmail: 'home@x.io' }), 'signed-in', ownOf({ own: facts('home@x.io', false) })).kind).toBe('signed-out')
    expect(cliSignInOf(onMachine({ accountEmail: 'home@x.io' }), 'signed-in', ownOf({ own: null })).kind).toBe('signed-out')
  })
  it('a tab that read no address there started nothing on the machine\'s own sign-in: the account\'s own state, signed out', () => {
    expect(cliSignInOf(onMachine(), 'signed-in', ownOf({ own: facts('home@x.io') })).kind).toBe('signed-out')
  })
  it('a provider whose accounts never take the machine\'s own sign-in (its registry accounts) stays on its own folder\'s state', () => {
    const codex = machinesOf({ codex: { [DID]: read([account(WORK, 'not-signed-in')], { provider: 'codex', own: facts('home@x.io') }) } })
    const tab = { provider: 'codex' as const, sessionType: 'ssh' as const, sshConfig: SSH, providerAccountId: WORK, accountEmail: 'home@x.io' }
    expect(cliSignInOf(tab, 'signed-in', codex).kind).toBe('signed-out')
  })
  it('machine-own and a folder signed in are as they were', () => {
    expect(cliSignInOf(onMachine({ accountEmail: 'home@x.io' }), 'signed-out', machinesOf({ claude: claudeRead([account('p1', 'machine-own', 'home@x.io')], { own: facts('home@x.io') }) })).kind).toBe('signed-in')
    expect(cliSignInOf(onMachine({ accountEmail: 'home@x.io' }), 'signed-out', machinesOf({ claude: claudeRead([account('p1', 'signed-in-here', 'home@x.io')], { own: facts('else@x.io') }) })).kind).toBe('signed-in')
  })
})

describe('how a kind is drawn in the header (the one mapping for both assistants)', () => {
  it('each kind has one dot and at most one word', () => {
    expect(cliSignInPart('signed-in')).toEqual({ s: 'ok' })
    expect(cliSignInPart('signed-out')).toEqual({ s: 'off', word: 'signed out' })
    expect(cliSignInPart('expired')).toEqual({ s: 'warn', tone: 'warn', word: 'expired' })
    expect(cliSignInPart('error')).toEqual({ s: 'down', tone: 'down', word: 'error' })
    expect(cliSignInPart('unknown')).toEqual({ s: 'wait', word: 'unknown' })
    expect(cliSignInPart('pending')).toEqual({ s: 'wait' })
    expect(cliSignInPart('not-checked')).toEqual({ s: 'off' })
    expect(cliSignInPart('other-account')).toEqual({ s: 'warn', tone: 'warn', word: 'other account' })
    expect(cliSignInPart('not-read')).toEqual({ s: 'off', word: 'not read' })
  })
})

// 2.1.3-beta.42 (PARI42 PR 8): main tells the header the start's binding (the account's own folder, or the machine's own
// sign-in), so the header judges by it as main does and says what a local tab says.
describe('with the start\'s binding, a tab on a machine says what a local tab says (PARI42 PR 8)', () => {
  const after = (state: HostSignInState, identity: string | null, own: HostSignInFacts | null) => machinesOf({ claude: claudeRead([account('p1', state, identity)], { own }) })
  const tab = (accountEmail: string, accountBinding: 'own' | 'folder') => onMachine({ accountEmail, accountBinding })

  it('on its account\'s own folder after /login as another account, which the tab took: signed in', () => {
    expect(cliSignInOf(tab('b@x.io', 'folder'), 'signed-in', after('someone-else', 'B@x.io', null)).kind).toBe('signed-in')
  })
  it('on its own folder, signed in there as someone the tab did not name: Other account', () => {
    expect(cliSignInOf(tab('a@x.io', 'folder'), 'signed-in', after('someone-else', 'b@x.io', null)).kind).toBe('other-account')
  })
  it('on its own folder, which lost its sign-in outside the app: signed out, whatever the machine\'s own sign-in is', () => {
    expect(cliSignInOf(tab('home@x.io', 'folder'), 'signed-in', after('not-signed-in', null, facts('home@x.io'))).kind).toBe('signed-out')
  })
  it('bound to the machine\'s own sign-in, it is judged by that one, whatever its folder says', () => {
    expect(cliSignInOf(tab('home@x.io', 'own'), 'signed-out', after('signed-in-here', 'work@x.io', facts('home@x.io'))).kind).toBe('signed-in')
    expect(cliSignInOf(tab('home@x.io', 'own'), 'signed-in', after('signed-in-here', 'work@x.io', facts('else@x.io'))).kind).toBe('other-account')
    expect(cliSignInOf(tab('home@x.io', 'own'), 'signed-in', after('signed-in-here', 'work@x.io', facts('home@x.io', false))).kind).toBe('signed-out')
  })
})

// 2.1.3-beta.44: a session main started on a setup token is signed in where it runs, whatever the machine's folder holds. Main
// says so of the start (the launch, and an attach by the launch's record).
describe('a session on a setup token', () => {
  const notSignedIn = machinesOf({ claude: claudeRead([account('p1', 'not-signed-in')]) })
  it('reads signed in on its machine, whatever the last read there says', () => {
    expect(cliSignInOf(onMachine({ tokenSignIn: true }), 'signed-out', notSignedIn)).toMatchObject({ kind: 'signed-in', place: 'machine' })
    expect(cliSignInOf(onMachine({ tokenSignIn: true }), 'signed-out', machinesOf({}))).toMatchObject({ kind: 'signed-in', place: 'machine' })
  })
  it('the menu offers no sign-in to it', () => {
    expect(claudeCodeMenuState(onMachine({ tokenSignIn: true }), null, false, notSignedIn).codeSignedIn).toBe(true)
  })
  it('a session not on one reads as before', () => {
    expect(cliSignInOf(onMachine(), 'signed-in', notSignedIn)).toMatchObject({ kind: 'signed-out' })
    expect(cliSignInOf({ provider: 'claude', sessionType: 'local', tokenSignIn: true }, 'signed-out', notSignedIn)).toEqual({ kind: 'signed-out', place: 'here' })
  })
})
