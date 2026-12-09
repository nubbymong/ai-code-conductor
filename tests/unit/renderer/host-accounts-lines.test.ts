// tests/unit/renderer/host-accounts-lines.test.ts
//
// 2.1.3-beta.20 section 5 (Accounts across machines, the approved mockup
// frames 1 to 4, Claude Code rows only): what a row of a machine's Accounts,
// the Switch Account list and Remove's question say of one account's sign-in
// on one machine, per state of its last read. (Frame 1's account cards and
// their count went with the Account usage page, nubbymong/aicc_planning#499.)
//
// PURE: utils/hostAccounts.ts only, no React, no IPC.
import { describe, it, expect } from 'vitest'
import {
  machineAccountLine, switchMachineMark, sessionMachine, signInConfigFor, sshTarget,
  removeListing, removeNotAnsweringText, machineOwnSignOutText, joinNames, hostLaunchable, signInOnTitle,
  elsewhereStayText, hostElsewhere, hostEarlierInstall, earlierInstallStayText, oldMarkerStayText, adoptConfirmText, adoptButtonTitle,
  hostAccountNamer, recordSignInConfig, targetParts, RECORD_CONFIG_PREFIX, adoptTitleOn, adoptNextText, NAMELESS_ACCOUNT, sentenceStart, ownStaysText, adoptResultText,
  NOT_HELD_ACCOUNT, notHeldName, folderOfStart, listingCount, joinListings, signInHintText, DEFAULT_HOST_SIGN_IN_WORDS, type RemoveListing,
} from '../../../src/renderer/utils/hostAccounts'
import type { HostMachineAccounts, HostSignInFacts, HostSignInWords } from '../../../src/shared/host-accounts'
import type { TerminalConfig } from '../../../src/renderer/stores/configStore'

const facts = (identity: string | null): HostSignInFacts => ({ identity, plan: 'max', tier: null, expiresAt: 1, credentials: true })
const DID = 'a'.repeat(32)
const ROCKY = { did: DID, name: 'Rocky', target: 'dev@rocky.lan:22', label: 'Rocky' }

describe('Sign in on a machine (its hover text)', () => {
  it('names the machine, the sign-in it runs, and where the sign-in is kept', () => {
    expect(signInOnTitle('Rocky')).toBe('Opens a session on Rocky and runs Claude Code\'s own sign-in there. The sign-in is kept on Rocky.')
  })
})

// 2.1.3-beta.23 (aicc_planning#464, the approved mockup's one-line rows):
// the row is on the machine's own card, so its words leave the machine's
// name out ("Signed in", "Unknown"); `sub` is its hover text.
describe('a row of a machine\'s Accounts (frame 4)', () => {
  it('signed in: Sign out; the machine\'s own sign-in says so and offers Sign out too (it asks first)', () => {
    expect(machineAccountLine({ state: 'signed-in-here', facts: facts('w@x.io') }, 'Rocky', 'Work')).toEqual({ tone: 'ok', text: 'Signed in', action: 'sign-out', muted: false })
    expect(machineAccountLine({ state: 'machine-own', facts: facts('w@x.io') }, 'Rocky', 'Work')).toEqual({
      tone: 'ok', text: 'Signed in', sub: 'Rocky was already signed in as Work, so that sign-in is used.', action: 'sign-out', muted: false,
    })
  })
  it('not signed in: Sign in', () => {
    expect(machineAccountLine({ state: 'not-signed-in', facts: null }, 'Rocky', 'Personal')).toEqual({ tone: 'none', text: 'Not signed in', action: 'sign-in', muted: true })
  })
  it('signed in as another account: marked, Sign out offered, and what to do next', () => {
    expect(machineAccountLine({ state: 'someone-else', facts: facts('other@x.io') }, 'Rocky', 'Personal')).toEqual({
      tone: 'warn', text: 'Signed in as another account', sub: 'Its sign-in there is as other@x.io, so it is not used. Sign it out, then sign in again as Personal.', action: 'sign-out', muted: false,
    })
  })
  it('not read: Unknown, no button; says why the last read did not answer, or to press Check', () => {
    expect(machineAccountLine({ state: 'not-read', facts: null }, 'Rocky', 'Work')).toEqual({ tone: 'none', text: 'Unknown', sub: 'Not read yet. Press Check to read it.', muted: true })
    expect(machineAccountLine(undefined, 'Rocky', 'Work').text).toBe('Unknown')
    expect(machineAccountLine({ state: 'not-read', facts: null }, 'Rocky', 'Work', { why: 'rocky.lan could not be reached' }).sub).toBe('Its last read did not answer: rocky.lan could not be reached')
  })
})

describe('the Switch Account list\'s mark on a helper tab (frame 3)', () => {
  it('signed in there (its own folder or the machine\'s own): " · signed in on <machine>", picked as a switch', () => {
    for (const state of ['signed-in-here', 'machine-own'] as const) {
      expect(switchMachineMark({ state }, 'Rocky')).toEqual({ text: 'signed in on Rocky', warn: false, needsSignIn: false })
      expect(hostLaunchable(state)).toBe(true)
    }
  })
  it('not signed in there: warned, and picking it asks how to sign in there', () => {
    expect(switchMachineMark({ state: 'not-signed-in' }, 'Rocky')).toEqual({ text: 'not signed in on Rocky', warn: true, needsSignIn: true, title: 'Not signed in on Rocky. Choosing it asks how to sign in there.' })
    expect(switchMachineMark({ state: 'someone-else' }, 'Rocky')).toMatchObject({ warn: true, needsSignIn: true })
    expect(hostLaunchable('not-signed-in')).toBe(false)
    expect(hostLaunchable('someone-else')).toBe(false)
  })
  it('not read: no mark (the launch reads it)', () => {
    expect(switchMachineMark({ state: 'not-read' }, 'Rocky')).toBeUndefined()
    expect(switchMachineMark(undefined, 'Rocky')).toBeUndefined()
    expect(hostLaunchable(undefined)).toBe(false)
  })
})

describe('which machine a tab runs on, and which saved config a sign-in tab starts from', () => {
  const PI = { did: 'b'.repeat(32), name: 'Pi', target: 'tester@pi.lan:22', label: 'Pi' }
  it('the kept session\'s machine first, else the machine its SSH target is', () => {
    expect(sessionMachine({ remoteDid: PI.did, sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } }, [ROCKY, PI])).toBe(PI)
    expect(sessionMachine({ sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } }, [ROCKY, PI])).toBe(ROCKY)
    expect(sessionMachine({ sshConfig: { host: 'other.lan', port: 22, username: 'dev' } }, [ROCKY, PI])).toBeUndefined()
    expect(sessionMachine({}, [ROCKY])).toBeUndefined()
    expect(sshTarget({ host: 'rocky.lan', port: 2222, username: 'dev' })).toBe('dev@rocky.lan:2222')
  })
  it('a config the helper takes, to the machine\'s target, the one it was added from first', () => {
    const base = { workingDirectory: '', color: '#fff', sessionType: 'ssh' as const }
    const cfg = (id: string, label: string, ssh: Partial<NonNullable<TerminalConfig['sshConfig']>>): TerminalConfig => ({ ...base, id, label, sshConfig: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', ...ssh } }) as TerminalConfig
    const password = cfg('p', 'Rocky', { hasPassword: true })
    const post = cfg('q', 'Rocky', { postCommand: 'docker exec -it x bash' })
    const container = cfg('c', 'Rocky', { runtime: { type: 'container', container: 'x' } })
    const windows = cfg('w', 'Rocky', { remoteOs: 'windows' })
    const other = cfg('o', 'Rocky other', {})
    const added = cfg('a', 'Rocky', {})
    const elsewhere = cfg('e', 'Rocky', { host: 'pi.lan' })
    // 2.1.3-beta.32 (plan D41, planning #551): with no saved config that
    // serves, the tab starts from one made from the machine's own record.
    expect(signInConfigFor(ROCKY, [post, container, elsewhere])?.id).toBe('machine:' + DID)
    // 2.1.3-beta.31 (plan step L10.5, planning #543): a config marked Windows
    // by hand is taken too, as a dialog-made one (no Remote OS) always was:
    // the machine, not the config, says it is Windows.
    expect(signInConfigFor(ROCKY, [post, container, windows, elsewhere])?.id).toBe('w')
    expect(signInConfigFor(ROCKY, [post, container, added, elsewhere])?.id).toBe('a')
    expect(signInConfigFor(ROCKY, [cfg('w2', 'Rocky other', { remoteOs: 'windows' }), windows])?.id).toBe('w')
    // 2.1.3-beta.26 (planning #487): a config that keeps a password is taken, after every key one.
    expect(signInConfigFor(ROCKY, [password, post, container, elsewhere])?.id).toBe('p')
    expect(signInConfigFor(ROCKY, [password, post, container, windows, elsewhere])?.id).toBe('w')
    expect(signInConfigFor(ROCKY, [post, cfg('wp', 'Rocky', { remoteOs: 'windows', hasPassword: true })])?.id).toBe('wp')
    expect(signInConfigFor(ROCKY, [password, other, added])?.id).toBe('a')
    expect(signInConfigFor(ROCKY, [password, other])?.id).toBe('o')
    // 2.1.3-beta.26 (planning #486): a post-connect command that is no container is taken (the tab takes the target only).
    const steps = cfg('s', 'Rocky', { postCommand: 'cd /srv && source .venv/bin/activate' })
    expect(signInConfigFor(ROCKY, [password, post, container, steps])?.id).toBe('s')
  })
})

describe('Remove\'s question lists the accounts signed in there (frame 4)', () => {
  const nameOf = (id: string) => ({ p1: 'Work', p2: 'Personal', p3: 'Spare' } as Record<string, string>)[id] ?? id
  const acc = (over: Partial<HostMachineAccounts> = {}): HostMachineAccounts => ({
    did: DID, readAt: 1, ok: true, own: null, others: [],
    accounts: [
      { profileId: 'p1', state: 'signed-in-here', facts: facts('w@x.io'), folder: true },
      { profileId: 'p2', state: 'machine-own', facts: facts('p@x.io'), folder: false },
      { profileId: 'p3', state: 'not-signed-in', facts: null, folder: true },
    ],
    ...over,
  })
  const names = (l: { signedIn: Array<{ name: string }> }) => l.signedIn.map((x) => x.name)
  it('lists each account with a sign-in of its own there, and names the machine\'s own sign-in apart', () => {
    expect(removeListing(acc(), nameOf)).toEqual({ signedIn: [{ key: 'p1', name: 'Work' }], own: 'Personal', read: true, elsewhere: 0, earlier: [], oldMarker: [] })
  })
  it('a folder signed in as another account is signed out too; folders of removed accounts are counted', () => {
    const l = removeListing(acc({ accounts: [{ profileId: 'p3', state: 'someone-else', facts: facts('o@x.io'), folder: true }], others: ['p9', 'p8'] }), nameOf)
    expect(names(l)).toEqual(['Spare', '2 accounts no longer on this computer'])
    expect(names(removeListing(acc({ accounts: [], others: ['p9'] }), nameOf))).toEqual(['an account no longer on this computer'])
  })
  // NIT-7 (round 1): two accounts may share a name; each item keys by its account, not its name.
  it('each item keys by its account, so two accounts of one name are two items', () => {
    const same = (id: string) => (id === 'p1' || id === 'p3' ? 'Work' : id)
    const l = removeListing(acc({ accounts: [
      { profileId: 'p1', state: 'signed-in-here', facts: facts('w@x.io'), folder: true },
      { profileId: 'p3', state: 'signed-in-here', facts: facts('w2@x.io'), folder: true },
    ] }), same)
    expect(l.signedIn).toEqual([{ key: 'p1', name: 'Work' }, { key: 'p3', name: 'Work' }])
    expect(new Set(l.signedIn.map((x) => x.key)).size).toBe(2)
  })
  // MINOR-2 (round 1): folders the app on another computer made there stay, and the question says so.
  it('counts the folders used by the app on another computer, which Remove leaves', () => {
    expect(removeListing(acc({ elsewhere: ['p2', 'x9'] }), nameOf).elsewhere).toBe(2)
    expect(elsewhereStayText(1)).toBe('One account folder there is used by the app on another computer and stays.')
    expect(elsewhereStayText(2)).toBe('2 account folders there are used by the app on another computer and stay.')
  })
  it('never read since the app started: nothing listed, and it says so', () => {
    expect(removeListing(undefined, nameOf)).toEqual({ signedIn: [], own: null, read: false, elsewhere: 0, earlier: [], oldMarker: [] })
    expect(removeListing(acc({ readAt: null }), nameOf).read).toBe(false)
  })
  it('a last read that did not answer: the folders the last answer found are listed', () => {
    const l = removeListing(acc({ ok: false, why: 'no answer', accounts: [
      { profileId: 'p1', state: 'not-read', facts: null, folder: true },
      { profileId: 'p2', state: 'not-read', facts: null, folder: false },
    ] }), nameOf)
    expect(l).toEqual({ signedIn: [{ key: 'p1', name: 'Work' }], own: null, read: true, elsewhere: 0, earlier: [], oldMarker: [] })
  })
  it('the machine did not answer: what stays signed in there, where to end it, and that the folder stays', () => {
    const l = (n: string[], read = true) => ({ signedIn: n.map((name) => ({ key: name, name })), own: null, read, elsewhere: 0, earlier: [], oldMarker: [] })
    expect(removeNotAnsweringText('Pi', l(['Work']))).toBe(
      'Pi did not answer, so nothing can be signed out there now. Work stays signed in on Pi until you sign it out there, or end that sign-in in your Claude account settings on claude.ai. The app forgets Pi; its folder in ~/.aicc stays.')
    expect(removeNotAnsweringText('Pi', l(['Work', 'Personal']))).toContain('Work and Personal stay signed in on Pi until you sign them out there, or end those sign-ins')
    expect(removeNotAnsweringText('Pi', l([]))).toBe('Pi did not answer, so nothing can be signed out there now. The app forgets Pi; its folder in ~/.aicc stays.')
    expect(removeNotAnsweringText('Pi', l([], false))).toContain('The app has not read which accounts are signed in on Pi since it started')
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C')
  })
  // Final review round 3 (F3-1): the counted item for the folders of
  // accounts this computer no longer holds counts each, so "stay" and "these
  // accounts" follow how many accounts it names, as main's answer does.
  it('the folders of accounts no longer on this computer count each account they stand for', () => {
    const two = removeListing(acc({ accounts: [], others: ['p9', 'p8'] }), nameOf)
    expect(two.signedIn).toEqual([{ key: 'others', name: '2 accounts no longer on this computer', count: 2 }])
    expect(listingCount(two)).toBe(2)
    expect(removeNotAnsweringText('Pi', two)).toContain('now. 2 accounts no longer on this computer stay signed in on Pi until you sign them out there, or end those sign-ins')
    const one = removeListing(acc({ accounts: [], others: ['p9'] }), nameOf)
    expect(listingCount(one)).toBe(1)
    expect(removeNotAnsweringText('Pi', one)).toContain('now. An account no longer on this computer stays signed in on Pi until you sign it out there, or end that sign-in')
    expect(listingCount(removeListing(acc({ others: ['p9', 'p8'] }), nameOf))).toBe(3)
  })
})

// Final review round 3 (F3-1): the words main's answers and these lines share.
describe('the shared words for accounts (F3-1)', () => {
  it('an account this computer does not hold, one or several', () => {
    expect(NOT_HELD_ACCOUNT).toBe('an account no longer on this computer')
    expect(notHeldName(1)).toBe(NOT_HELD_ACCOUNT)
    expect(notHeldName(3)).toBe('3 accounts no longer on this computer')
  })
  it('a folder where it starts a sentence: a possessive for a name, none for the app\'s own words', () => {
    expect(folderOfStart('Work')).toBe("Work's folder")
    expect(folderOfStart(NAMELESS_ACCOUNT)).toBe('The folder of an account with no name')
    expect(folderOfStart(NOT_HELD_ACCOUNT)).toBe('The folder of an account no longer on this computer')
  })
  it('lists join with "and", or with "or"', () => {
    expect(joinNames([])).toBe('')
    expect(joinNames(['A'])).toBe('A')
    expect(joinNames(['A', 'B'])).toBe('A and B')
    expect(joinNames(['A', 'B', 'C'], 'or')).toBe('A, B or C')
  })
})

// MINOR-2 (round 1): an account of this computer whose folder on that machine
// the app on another computer made (phase 3's `elsewhere`): main never reads,
// signs in or signs out that folder, so no surface offers Sign in there.
describe('an account whose folder there is the app on another computer\'s', () => {
  it('the Machines row and the Switch Account list say so, and offer no Sign in', () => {
    const here = machineAccountLine({ state: 'not-signed-in', facts: null }, 'Rocky', 'Personal', { elsewhere: true })
    expect(here).toEqual({ tone: 'none', text: 'Used by the app on another computer', sub: 'Its folder on Rocky was made by the app on another computer, which signs it in and out there.', muted: true })
    expect(here.action).toBeUndefined()
    expect(switchMachineMark({ state: 'not-signed-in' }, 'Rocky', { elsewhere: true })).toEqual({
      text: 'used by the app on another computer on Rocky', warn: true, needsSignIn: true,
      title: 'Its folder on Rocky is used by the app on another computer. Choosing it asks how this session goes on.',
    })
  })
  it('the machine\'s own sign-in as that account still starts it, and says so', () => {
    expect(machineAccountLine({ state: 'machine-own', facts: facts('p@x.io') }, 'Rocky', 'Personal', { elsewhere: true }).action).toBe('sign-out')
    expect(switchMachineMark({ state: 'machine-own' }, 'Rocky', { elsewhere: true })?.needsSignIn).toBe(false)
  })
  it('hostElsewhere reads the machine\'s list', () => {
    const acc = { did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [], elsewhere: ['p2'] } as HostMachineAccounts
    expect(hostElsewhere(acc, 'p2')).toBe(true)
    expect(hostElsewhere(acc, 'p1')).toBe(false)
    expect(hostElsewhere({ ...acc, elsewhere: undefined }, 'p2')).toBe(false)
    expect(hostElsewhere(undefined, 'p2')).toBe(false)
  })
})

// R2-1 (round 2): phase 3's round 2 says, by `mayBeEarlierInstall`, that every
// folder there carrying another install's mark is named by one of this
// computer's accounts, so they may be its own from an earlier install. Then
// the lines say so and offer Adopt (the user's own choice), in main's words;
// only when it is false do they say "another computer" with nothing offered.
describe('a folder that may be this computer\'s own from an earlier install', () => {
  const read = (may: boolean) => ({ did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [], elsewhere: ['p2'], mayBeEarlierInstall: may }) as HostMachineAccounts
  it('hostEarlierInstall: its folder is another install\'s and the machine may be this computer\'s own', () => {
    expect(hostEarlierInstall(read(true), 'p2')).toBe(true)
    expect(hostEarlierInstall(read(false), 'p2')).toBe(false)
    expect(hostEarlierInstall(read(true), 'p1')).toBe(false)
    expect(hostEarlierInstall(undefined, 'p2')).toBe(false)
  })
  it('the Machines row and the Switch Account list say so, with Adopt', () => {
    const o = { elsewhere: true, earlierInstall: true }
    expect(machineAccountLine({ state: 'not-signed-in', facts: null }, 'Rocky', 'Personal', o)).toEqual({
      tone: 'warn', text: 'May be this computer\'s own from an earlier install',
      sub: 'Its folder on Rocky carries another install\'s mark. If it is this computer\'s own, Adopt makes it so again; if it is the app\'s on another computer, leave it.',
      action: 'adopt', muted: false,
    })
    expect(switchMachineMark({ state: 'not-signed-in' }, 'Rocky', o)).toEqual({
      text: 'may be this computer\'s own on Rocky', warn: true, needsSignIn: true,
      title: 'Its folder on Rocky carries another install\'s mark, and may be this computer\'s own from an earlier install. Choosing it asks how this session goes on.',
    })
    // Not adoptable: the plain "another computer" words, with nothing offered.
    expect(machineAccountLine({ state: 'not-signed-in', facts: null }, 'Rocky', 'Personal', { elsewhere: true, earlierInstall: false }).action).toBeUndefined()
    expect(machineAccountLine({ state: 'not-signed-in', facts: null }, 'Rocky', 'Personal', { elsewhere: true }).text).toBe('Used by the app on another computer')
  })
  it('Remove names them as main does, and the old-marker folders main leaves', () => {
    const nameOf = (id: string) => ({ p2: 'Personal', p3: 'Spare' } as Record<string, string>)[id] ?? id
    const l = removeListing({ ...read(true), elsewhere: ['p2', 'p3'], oldMarker: ['zz9'] }, nameOf)
    expect(l.earlier).toEqual(['Personal', 'Spare'])
    expect(l.elsewhere).toBe(0)
    expect(l.oldMarker).toEqual(['zz9'])
    expect(removeListing({ ...read(false), elsewhere: ['p2', 'x8'] }, nameOf)).toMatchObject({ earlier: [], elsewhere: 2 })
    expect(earlierInstallStayText(['Personal'])).toBe('Personal: its folder there carries another install\'s mark, and may be this computer\'s own from an earlier install of the app; Remove leaves it as it is. To sign it out from here, choose Adopt on this card first.')
    expect(earlierInstallStayText(['Personal', 'Spare'])).toBe('Personal and Spare: their folders there carry another install\'s mark, and may be this computer\'s own from an earlier install of the app; Remove leaves them as they are. To sign them out from here, choose Adopt on this card first.')
    // Final review round 3 (F3-1): counted as main counts them, never by profile id.
    expect(oldMarkerStayText(1)).toBe('The folder an earlier build of the app made there for an account no longer on this computer stays signed in there as it is.')
    expect(oldMarkerStayText(2)).toBe('The folders an earlier build of the app made there for 2 accounts no longer on this computer stay signed in there as they are.')
  })
  it('Adopt asks first, naming the accounts and what it does and does not do', () => {
    expect(adoptConfirmText('Rocky', ['Personal'])).toBe('Adopt Personal on Rocky? Its folder there carries another install\'s mark. If it is this computer\'s own from an earlier install of the app, Adopt makes it this computer\'s again; nothing is signed in, out or removed. If it is the app\'s on another computer, do not adopt it.')
    expect(adoptConfirmText('Rocky', ['Personal', 'Spare'])).toContain('Adopt Personal and Spare on Rocky? Their folders there carry')
  })
  // R3-3 (round 3): the Adopt button's hover text names every folder it adopts on that machine.
  // R4-6 (round 4): and says what Adopt does with them, not only the button's label again.
  it('the Adopt button names what it adopts, and what Adopt does', () => {
    expect(adoptButtonTitle('Rocky', ['Personal'])).toBe("Asks first, then makes the folder for Personal on Rocky this computer's again. It carries another install's mark and may be this computer's own from an earlier install.")
    expect(adoptButtonTitle('Rocky', ['Personal', 'Spare'])).toBe("Asks first, then makes the folders for Personal and Spare on Rocky this computer's again. They carry another install's mark and may be this computer's own from an earlier install.")
  })
  // R4-5 (round 4): the hover text names the accounts as Adopt's confirm
  // names them (the profile's name, else its alias, else its email), so the
  // two always match. R4-7, R5-3 (rounds 4 and 5): adoptTitleOn is the one
  // helper the account card's and a machine's Accounts row's hover text both
  // call (the row's own test: remote-machines-accounts.test.tsx). R5-2
  // (round 5): hostAccountNamer is the one naming rule, the sign-in tab's
  // too. Final review round 3 (F3-1): an account with no name reads
  // NAMELESS_ACCOUNT (or a row's own word, 'Account'), and one this computer
  // does not hold NOT_HELD_ACCOUNT whatever that word is; (F3-3) an email of
  // spaces only counts as none.
  it('the hover text names the accounts as the confirm does', () => {
    const profiles = [
      { id: 'p2', name: 'Personal', accountEmail: 'p@x.io' },
      { id: 'p3', name: '', accountEmail: 's@x.io' },
      { id: 'p4', name: '', accountEmail: 'n@x.io' },
    ]
    const nameOf = hostAccountNamer(profiles, { 's@x.io': 'Spare' })
    expect(['p2', 'p3', 'p4', 'p9'].map(nameOf)).toEqual(['Personal', 'Spare', 'n@x.io', NOT_HELD_ACCOUNT])
    expect(['p2', 'p3', 'p4', 'p9'].map(hostAccountNamer(profiles, { 's@x.io': 'Spare' }, 'Account'))).toEqual(['Personal', 'Spare', 'n@x.io', NOT_HELD_ACCOUNT])
    expect(hostAccountNamer([{ id: 'p5', name: '', accountEmail: '' }], undefined)('p5')).toBe(NAMELESS_ACCOUNT)
    expect(hostAccountNamer([{ id: 'p5', name: '', accountEmail: '' }], undefined, 'Account')('p5')).toBe('Account')
    expect(hostAccountNamer([{ id: 'p6', name: '', accountEmail: '  ' }], undefined)('p6')).toBe(NAMELESS_ACCOUNT)
    expect(hostAccountNamer([{ id: 'p6', name: '', accountEmail: '  ' }], undefined, 'Account')('p6')).toBe('Account')
    const acc = { ...read(true), elsewhere: ['p2', 'p3', 'zz9'] }
    expect(adoptTitleOn('Rocky', acc, profiles, { 's@x.io': 'Spare' })).toBe("Asks first, then makes the folders for Personal and Spare on Rocky this computer's again. They carry another install's mark and may be this computer's own from an earlier install.")
  })
  // R4-1, R4-3, R4-4 (round 4): Adopt's next step names the tab only when its
  // own account was adopted, by why it asked (a start: Restart it; a switch:
  // Switch it again); else a tab on the account adopted, or on one of them.
  // The accounts are named: main's answer may name one it did not adopt.
  it('Adopt\'s next step', () => {
    const nameOf = (id: string) => ({ p2: 'Personal', p3: 'Spare', p4: 'Work' } as Record<string, string>)[id] ?? id
    const launch = { label: 'web-app', profileId: 'p2', kind: 'launch' as const }
    const sw = { ...launch, kind: 'switch' as const }
    expect(adoptNextText([], nameOf, launch)).toBe('')
    expect(adoptNextText([], nameOf)).toBe('')
    expect(adoptNextText(['p2'], nameOf, launch)).toBe('Restart web-app to start it there.')
    expect(adoptNextText(['p2', 'p3'], nameOf, launch)).toBe('Restart web-app to start it there.')
    expect(adoptNextText(['p2'], nameOf, sw)).toBe('Switch web-app to Personal again to move it there.')
    expect(adoptNextText(['p3'], nameOf, launch)).toBe('Restart a tab on Spare to start it there.')
    expect(adoptNextText(['p3'], nameOf, sw)).toBe('Restart a tab on Spare to start it there.')
    expect(adoptNextText(['p3', 'p4'], nameOf, launch)).toBe('Restart a tab on one of those accounts, Spare or Work, to start it there.')
    expect(adoptNextText(['p2'], nameOf)).toBe('Restart a tab on Personal to start it there.')
    expect(adoptNextText(['p2', 'p3', 'p4'], nameOf)).toBe('Restart a tab on one of those accounts, Personal, Spare or Work, to start it there.')
  })
})

describe('signing out a machine\'s own sign-in asks first, naming it so (Q5)', () => {
  it('names it as the machine\'s own sign-in and what signing it out does', () => {
    expect(machineOwnSignOutText('Rocky', 'Work')).toBe('Work is signed in on Rocky by that machine\'s own sign-in (its ~/.claude), not one the app made. Signing it out signs Claude Code out on Rocky for everything that uses that sign-in.')
  })
})

// Final review, round 1 (F-3): a sentence on a Machines card names an account
// with no name as Adopt's hover does (NAMELESS_ACCOUNT). Where the app's own
// words for an account start a sentence they take a capital (sentenceStart):
// "an account with no name", and Remove's "an account no longer on this
// computer". A user's own name or email is never changed.
describe('the app\'s words for an account, at the start of a sentence (F-3)', () => {
  const l = (n: string[]) => ({ signedIn: n.map((name) => ({ key: name, name })), own: null, read: true, elsewhere: 0, earlier: [], oldMarker: [] })
  it('take a capital; a user\'s name or email is left as it is', () => {
    expect(sentenceStart(NAMELESS_ACCOUNT)).toBe('An account with no name')
    expect(sentenceStart('an account no longer on this computer')).toBe('An account no longer on this computer')
    expect(sentenceStart('w@x.io')).toBe('w@x.io')
    expect(sentenceStart('anna')).toBe('anna')
  })
  it('Remove\'s sentences and the machine\'s own sign-out name it so', () => {
    expect(earlierInstallStayText([NAMELESS_ACCOUNT])).toMatch(/^An account with no name: its folder there carries another install's mark/)
    expect(earlierInstallStayText(['Personal', NAMELESS_ACCOUNT])).toMatch(/^Personal and an account with no name: their folders there carry another install's mark/)
    expect(removeNotAnsweringText('Pi', l([NAMELESS_ACCOUNT]))).toContain('now. An account with no name stays signed in on Pi until you sign it out there')
    expect(removeNotAnsweringText('Pi', l(['an account no longer on this computer']))).toContain('now. An account no longer on this computer stays signed in on Pi')
    expect(removeNotAnsweringText('Pi', l(['Work', NAMELESS_ACCOUNT]))).toContain('now. Work and an account with no name stay signed in on Pi')
    expect(machineOwnSignOutText('Rocky', NAMELESS_ACCOUNT)).toMatch(/^An account with no name is signed in on Rocky by that machine's own sign-in/)
    expect(ownStaysText(NAMELESS_ACCOUNT, 'Rocky')).toBe('An account with no name is signed in there by Rocky\'s own sign-in, which Remove leaves as it is.')
    expect(ownStaysText('Shared', 'Rocky')).toBe('Shared is signed in there by Rocky\'s own sign-in, which Remove leaves as it is.')
  })
})

// Final review, round 1 (F-4): Adopt's result names the accounts by this
// computer's rule (hostAccountNamer), from the ids main's answer gives (those
// adopted and, for each one it did not adopt, its reason), not from main's
// sentence; a refusal before anything ran is main's own sentence. The mocks
// put a profile id in main's sentence on purpose, as sentinels, so each test
// proves the dialog writes its own sentence from adopted and notAdopted;
// since round 2 (F2-1) main names such an account "an account with no name"
// as well.
describe('Adopt\'s result (F-4)', () => {
  const nameOf = hostAccountNamer([{ id: 'p1', name: 'Work', accountEmail: 'w@x.io' }, { id: 'p9', name: '', accountEmail: '' }], undefined, NAMELESS_ACCOUNT)
  const gone = "the account's folder on rocky.lan is not there any more"
  it('says what was adopted, and what was not with main\'s reason, in this computer\'s names', () => {
    expect(adoptResultText({ ok: true, message: "Adopted p9: its folder there is this computer's now.", adopted: ['p9'] }, nameOf)).toBe("Adopted an account with no name: its folder there is this computer's now.")
    expect(adoptResultText({ ok: true, message: "Adopted Work, p9: their folders there are this computer's now.", adopted: ['p1', 'p9'] }, nameOf)).toBe("Adopted Work and an account with no name: their folders there are this computer's now.")
    expect(adoptResultText({ ok: false, message: `Adopted Work: its folder there is this computer's now. Not adopted: p9: ${gone}.`, adopted: ['p1'], notAdopted: [{ profileId: 'p9', why: gone }] }, nameOf))
      .toBe(`Adopted Work: its folder there is this computer's now. Not adopted: an account with no name: ${gone}.`)
    expect(adoptResultText({ ok: false, message: `Not adopted: Work: ${gone}; p9: ${gone}.`, adopted: [], notAdopted: [{ profileId: 'p1', why: gone }, { profileId: 'p9', why: gone }] }, nameOf))
      .toBe(`Not adopted: Work: ${gone}; an account with no name: ${gone}.`)
  })
  it('nothing was tried: main\'s own sentence', () => {
    expect(adoptResultText({ ok: false, message: 'Nothing was adopted: not every folder there with another install\'s mark is for one of this computer\'s accounts.', adopted: [] }, nameOf))
      .toBe('Nothing was adopted: not every folder there with another install\'s mark is for one of this computer\'s accounts.')
    expect(adoptResultText({ ok: true, message: '', adopted: [] }, nameOf)).toBe('Adopted.')
    expect(adoptResultText({ ok: false, message: '', adopted: [] }, nameOf)).toBe('Nothing was adopted.')
  })
})

// 2.1.3-beta.25 plan phase 4, fix round 1: a sentence that names the
// assistant, its sign-in or where to end one takes that provider's words.
describe('each provider\'s own words for its sign-in on a machine', () => {
  const CODEX: HostSignInWords = { cli: 'Codex', signIn: 'Codex\'s own device sign-in', approve: 'approve its code in a browser', home: '~/.codex', endItThere: 'in your ChatGPT account settings on chatgpt.com' }
  const listing = (over: Partial<RemoveListing> = {}): RemoveListing => ({ signedIn: [], own: null, read: true, elsewhere: 0, earlier: [], oldMarker: [], ...over })

  it('Sign in\'s hover text and the notice\'s line: Codex\'s device sign-in and its code, no Remote Control', () => {
    expect(signInOnTitle('Rocky', CODEX)).toBe('Opens a session on Rocky and runs Codex\'s own device sign-in there: approve its code in a browser. The sign-in is kept on Rocky.')
    expect(signInHintText('Rocky', 'This session starts once it is signed in.', CODEX)).toBe('Runs Codex\'s own device sign-in in a session on Rocky: approve its code in a browser. It stays signed in there. This session starts once it is signed in.')
    expect(signInHintText('Rocky', 'This session starts once it is signed in.')).toBe('Runs Claude Code\'s own sign-in in a session on Rocky. It stays signed in there, so Remote Control works on Rocky. This session starts once it is signed in.')
    expect(signInOnTitle('Rocky', DEFAULT_HOST_SIGN_IN_WORDS)).toBe(signInOnTitle('Rocky'))
  })

  it('the machine\'s own Codex sign-in is its ~/.codex, and signing it out signs Codex out there', () => {
    expect(machineOwnSignOutText('Rocky', 'Work', CODEX)).toBe('Work is signed in on Rocky by that machine\'s own sign-in (its ~/.codex), not one the app made. Signing it out signs Codex out on Rocky for everything that uses that sign-in.')
  })

  it('Remove\'s not-answering question: each provider\'s part in its own words, in their order', () => {
    const claude = { listing: listing({ signedIn: [{ key: 'p1', name: 'Work' }] }), words: DEFAULT_HOST_SIGN_IN_WORDS }
    const codex = { listing: listing({ signedIn: [{ key: 'acct-1', name: 'Spare' }, { key: 'acct-2', name: 'Home' }] }), words: CODEX, named: true }
    expect(removeNotAnsweringText('Pi', [claude, codex])).toBe('Pi did not answer, so nothing can be signed out there now. Work stays signed in on Pi until you sign it out there, or end that sign-in in your Claude account settings on claude.ai. Spare and Home stay signed in on Pi until you sign them out there, or end those sign-ins in your ChatGPT account settings on chatgpt.com. The app forgets Pi; its folder in ~/.aicc stays.')
    // One provider read and the other not: each says its own, the unread one that it was not read.
    const unread = { ...codex, listing: listing({ read: false }) }
    expect(removeNotAnsweringText('Pi', [claude, unread])).toContain('Work stays signed in on Pi until you sign it out there, or end that sign-in in your Claude account settings on claude.ai. The app has not read which Codex accounts are signed in on Pi since it started; any signed in there stay signed in until you sign them out there, or end those sign-ins in your ChatGPT account settings on chatgpt.com.')
    expect(removeNotAnsweringText('Pi', [{ ...claude, listing: listing({ read: false }) }, codex])).toContain('now. The app has not read which accounts are signed in on Pi since it started; any signed in there stay signed in until you sign them out there, or end those sign-ins in your Claude account settings on claude.ai. Spare and Home stay')
    // A provider this computer holds no account of, never read, says nothing, as main's does not.
    expect(removeNotAnsweringText('Pi', [claude, { ...unread, holdsNone: true }])).not.toContain('Codex')
  })

  it('two listings joined keep the first one\'s read (each provider\'s not-read sentence comes from its own part), never join one not read, and name each machine\'s own sign-in', () => {
    expect(joinListings(listing({ read: false }), listing({ signedIn: [{ key: 'acct-1', name: 'Spare' }] })).read).toBe(false)
    expect(joinListings(listing(), listing({ signedIn: [{ key: 'acct-1', name: 'Spare' }] })).read).toBe(true)
    const first = listing({ signedIn: [{ key: 'p1', name: 'Work' }] })
    expect(joinListings(first, listing({ read: false, signedIn: [{ key: 'acct-1', name: 'Spare' }] }))).toBe(first)
    const both = joinListings(listing({ own: 'Work' }), listing({ own: 'Spare' }))
    expect(both).toMatchObject({ own: 'Work and Spare', ownCount: 2 })
    expect(ownStaysText(both.own as string, 'Rocky', both.ownCount)).toBe('Work and Spare are signed in there by Rocky\'s own sign-ins, which Remove leaves as they are.')
    const one = joinListings(listing(), listing({ own: 'Spare' }))
    expect(one.own).toBe('Spare')
    expect(one.ownCount).toBeUndefined()
  })
})

describe('a sign-in tab for a machine with no saved config (2.1.3-beta.32, plan D41, planning #551)', () => {
  it('takes user@host:port apart, and refuses what is not one', () => {
    expect(targetParts('dev@build-box.lan:2222')).toEqual({ user: 'dev', host: 'build-box.lan', port: 2222 })
    expect(targetParts('dev@[fe80::1]:22')).toEqual({ user: 'dev', host: '[fe80::1]', port: 22 })
    for (const bad of ['build-box.lan:22', '@build-box.lan:22', 'dev@:22', 'dev@build-box.lan:', 'dev@build-box.lan:0', 'dev@build-box.lan:65536', 'dev@build-box.lan:2x', 'dev@build-box.lan']) {
      expect(targetParts(bad), bad).toBeNull()
    }
  })

  it('refuses a user or host ssh could read as an option, or one with a space or a control character, so no sign-in config is made from it', () => {
    const nl = String.fromCharCode(10)
    for (const bad of ['-oProxyCommand=x@build-box.lan:22', 'dev@-oProxyCommand=x:22', 'dev@build box:22', 'de v@build-box.lan:22', `dev@build-box.lan${nl}:22`, `dev${String.fromCharCode(0)}@build-box.lan:22`]) {
      expect(targetParts(bad), JSON.stringify(bad)).toBeNull()
      expect(recordSignInConfig({ did: DID, target: bad, label: 'Build box' }), JSON.stringify(bad)).toBeNull()
    }
    // A dash inside a name is a name.
    expect(targetParts('dev-ops@build-1.lan:22')).toEqual({ user: 'dev-ops', host: 'build-1.lan', port: 22 })
  })

  it("makes the config from the record: its address, user and port, the user's keys, the home folder, Claude Code; never a saved config's id", () => {
    const c = recordSignInConfig({ did: DID, target: 'dev@build-box.lan:2222', label: 'Build box' })
    expect(c).toEqual({
      id: RECORD_CONFIG_PREFIX + DID, label: 'Build box', workingDirectory: '', color: '', sessionType: 'ssh', provider: 'claude',
      sshConfig: { host: 'build-box.lan', port: 2222, username: 'dev', remotePath: '~' },
    })
    expect(c?.sshConfig?.hasPassword).toBeUndefined()
    // A record from 2.1.3-beta.31 or the last stable has no name yet: its address names it.
    expect(recordSignInConfig({ target: 'dev@build-box.lan:22', label: '' })).toMatchObject({ id: RECORD_CONFIG_PREFIX + 'dev@build-box.lan:22', label: 'dev@build-box.lan:22' })
  })

  // 2.1.3-beta.32 step L5.5 (planning #551): a machine that signs in with
  // its saved password has one too, the same as a key machine's: no
  // password in it and no saved config named (main's askpass gives its ssh
  // the password kept under the machine's id). Only a target that is not
  // user@host:port has none.
  it('one for a machine that signs in with its saved password too, the same as a key machine\'s; none for a target that is not user@host:port', () => {
    const pw = recordSignInConfig({ did: DID, target: 'dev@build-box.lan:22', label: 'Build box', signIn: 'password' })
    const key = recordSignInConfig({ did: DID, target: 'dev@build-box.lan:22', label: 'Build box', signIn: 'key' })
    expect(pw?.id).toBe(RECORD_CONFIG_PREFIX + DID)
    expect(pw).toEqual(key)
    expect(pw?.sshConfig).toEqual({ host: 'build-box.lan', port: 22, username: 'dev', remotePath: '~' })
    expect(pw?.sshConfig?.hasPassword).toBeUndefined()
    expect(recordSignInConfig({ did: DID, target: 'build-box.lan', label: 'Build box', signIn: 'password' })).toBeNull()
    expect(recordSignInConfig({ did: DID, target: 'build-box.lan', label: 'Build box' })).toBeNull()
    expect(signInConfigFor({ ...ROCKY, signIn: 'password' }, [])?.id).toBe(recordSignInConfig({ ...ROCKY, signIn: 'password' })?.id)
    expect(signInConfigFor({ ...ROCKY, signIn: 'password' }, [])).not.toBeNull()
  })
})
