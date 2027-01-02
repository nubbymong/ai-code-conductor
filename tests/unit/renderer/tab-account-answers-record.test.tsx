// @vitest-environment jsdom
// What the window answers about how a tab is tied to its account, for Claude
// Code, Codex, a tab that names no assistant and an id this version does not
// know: who may switch and to what, which chip, colour and address, which
// account a start asks for and a footer counts under, the reviewer's words,
// the sign-in's names and commands, and what a Switch account does. The record
// is tests/fixtures/tab-account/answers.json: an answer that differs from it
// fails here. Every name and id is made up (tests/helpers/tab-account-world).
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import path from 'node:path'
import '../../helpers/window-providers'
import {
  ASSISTANTS, ON_TAB, PLACES, PLATFORMS, WORLDS, caseName, folded, never, profilesOf, providerOf, recordFile, snapshotOf, standIn, tabOf,
  type Assistant, type World,
} from '../../helpers/tab-account-world'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ calls: [] as unknown[], resume: null as unknown, moveTo: (_id: string, _to: string | undefined): void => {} }))
vi.mock('../../../src/renderer/hooks/useRestartSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useRestartSession')>()),
  useRestartSession: () => ({ restart: (...args: unknown[]) => { h.calls.push(['restart', ...args]); return true } }),
}))
vi.mock('../../../src/renderer/utils/helperSwitch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/utils/helperSwitch')>()),
  switchHelperTabAccount: (s: { id: string }, to: string | undefined, _restart: unknown, opts: unknown) => { h.calls.push(['helper-switch', s.id, to ?? null, opts ?? null]); h.moveTo(s.id, to); return 'switching' },
  helperSwitchAsks: () => true,
}))

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'tab-account', 'answers.json')
const record = recordFile(RECORD)

const sessionLaunch = await import('../../../src/renderer/utils/sessionLaunch')
const chips = await import('../../../src/renderer/utils/accountChip')
const launch = await import('../../../src/renderer/utils/launchAccount')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')
const host = await import('../../../src/renderer/utils/hostProviderAccounts')
const accounts = await import('../../../src/renderer/stores/providerAccountsStore')
const words = await import('../../../src/renderer/components/accounts/words')
const remoteWords = await import('../../../src/renderer/lib/remoteHelperAccountText')
const footer = await import('../../../src/renderer/components/MultiAccountStatusline')
const switching = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useProviderAccountsStore } = accounts

const DID = 'd'.repeat(32)
const MACHINE = { did: DID, name: 'box', target: 'dev@box.example:22', label: 'box', claudeVersion: '2.1.0', codexVersion: '0.155.0' }
const read = (provider: string, list: unknown[]) => ({
  did: DID, provider, readAt: 1, ok: true, own: { credentials: true, identity: 'alex@home.example' }, accounts: list,
})
const BY_PROVIDER = {
  claude: { [DID]: read('claude', [{ profileId: 'prof-two', state: 'signed-in-here', facts: { identity: 'sam.field@work.example' } }, { profileId: 'prof-three', state: 'not-signed-in' }]) },
  codex: { [DID]: read('codex', [{ profileId: 'acc-home', state: 'signed-in-here' }, { profileId: 'acc-spare', state: 'someone-else', facts: { identity: 'other@mail.example' } }]) },
} as never
const MACHINES = { machines: [MACHINE], byProvider: BY_PROVIDER } as never

const show = (v: unknown): string => JSON.stringify(v === undefined ? '(undefined)' : v) ?? '(undefined)'
const bits = (values: unknown[]): string => values.map((v) => (v === true ? '1' : v === false ? '0' : show(v))).join('')
const setPlatform = (p: string) => { (window as any).electronPlatform = p }

beforeEach(() => {
  h.calls.length = 0
  setPlatform('win32')
  ;(window as any).electronAPI = standIn(never)
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true, codexAnswered: true } as never })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  useAccountProfilesStore.setState({ profiles: [] })
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
  resetHostAccountsStore()
})
afterAll(() => { record.write() })

/** One section of the record: made here, then held to the file. */
function section(name: string, make: () => Record<string, string> | Promise<Record<string, string>>): void {
  it(name, async () => {
    const rows = folded(await make())
    record.produced[name] = rows
    if (record.recording) return
    expect(Object.keys(rows)).toEqual(Object.keys(record.recorded[name] ?? {}))
    for (const [row, value] of Object.entries(rows)) expect(value, `${name}: ${row}`).toBe(record.recorded[name][row])
  }, 60_000)
}

describe('the tab-account record: answers', () => {
  section('launch gate', () => {
    const rows: Record<string, string> = {}
    for (const a of ASSISTANTS) {
      const out: unknown[] = []
      for (const shellOnly of [false, true]) for (const hasSession of [false, true]) for (const isSsh of [false, true])
        for (const profileCount of [0, 1, 2, 3]) for (const machineAccounts of [undefined, 1, 2])
          out.push(sessionLaunch.shouldGateAccountChoice({ shellOnly, hasSession, isSsh, profileCount, provider: providerOf(a), machineAccounts }))
      rows[a] = bits(out)
    }
    return rows
  })

  section('who may switch', () => {
    const rows: Record<string, string> = {}
    const [one, two] = [profilesOf('one')[0], profilesOf('three')[1]]
    const lists = [undefined, [], [one], [two], profilesOf('three')]
    for (const platform of PLATFORMS) {
      for (const a of ASSISTANTS) for (const isSsh of [false, true]) for (const viaHelper of [false, true]) {
        setPlatform(platform)
        const out: unknown[] = []
        for (const shellOnly of [false, true]) for (const isAsk of [false, true]) for (const profiles of lists)
          for (const profileId of [undefined, 'prof-one', 'prof-two']) for (const providerAccountCount of [undefined, 1, 2])
            out.push(sessionLaunch.canSwitchAccountForSession({ provider: providerOf(a), isSsh, viaHelper, shellOnly, isAsk, profiles, profileId, providerAccountCount, profileCount: profiles?.length ?? 0 }))
        rows[`${platform}/${a}/${isSsh ? 'ssh' : 'here'}${viaHelper ? '/helper' : ''}`] = bits(out)
      }
    }
    return rows
  })

  section('launch helpers', () => {
    const rows: Record<string, string> = {}
    for (const a of ASSISTANTS) rows[`name/${a}`] = show(sessionLaunch.sessionAgentName(providerOf(a)))
    const tabs: unknown[] = []
    for (const sessionType of ['local', 'ssh']) for (const shellOnly of [false, true]) for (const remoteAccountSignIn of [false, true])
      for (const remoteVia of [undefined, 'helper']) for (const detachable of [undefined, false]) for (const through of [false, true])
        tabs.push(sessionLaunch.isHelperTab({ sessionType, shellOnly, remoteAccountSignIn, remoteVia: remoteVia as 'helper' | undefined, sshConfig: { detachable } }, through))
    rows['helper tab'] = bits(tabs)
    const profiles = profilesOf('three')
    for (const a of ASSISTANTS) for (const sessionType of ['local', 'ssh']) for (const shellOnly of [false, true]) {
      const out: unknown[] = []
      for (const accountEmail of [undefined, 'rowan@mail.example', 'nobody@mail.example']) for (const sshRemoteAccount of [undefined, 'spare@mail.example'])
        for (const remoteAccountNotShown of [undefined, 'own-sign-in']) for (const profileId of [undefined, 'prof-two', 'prof-gone'])
          out.push(sessionLaunch.sshMappedProfileId({ provider: providerOf(a), sessionType, shellOnly, accountEmail, sshRemoteAccount, profileId, remoteAccountNotShown: remoteAccountNotShown as never }, profiles) ?? '-')
      rows[`mapped/${a}/${sessionType}${shellOnly ? '/shell' : ''}`] = show(out.join(' '))
    }
    rows['resume mode'] = show([undefined, 'ask', 'auto-last', 'x'].map((v) => sessionLaunch.resolveResumeAccountMode(v)))
    rows['restored account'] = show([undefined, 'ask', 'auto-last'].flatMap((v) => [sessionLaunch.shouldPredetermineRestoredAccount(v), sessionLaunch.shouldPredetermineRestoredAccount(v, { afterUpdate: true })]))
    rows['resumed account'] = show([undefined, 'prof-two', 'prof-gone'].map((p) => sessionLaunch.resumedSessionOwnAccount(p, profiles)))
    rows['spawn error'] = show([new Error("Error invoking remote method 'pty:spawn': Error: Codex CLI not found"), 'plain', undefined].map((e) => sessionLaunch.formatSpawnError(e)))
    return rows
  })

  section('which chip, colour and address', () => {
    const rows: Record<string, string> = {}
    for (const world of WORLDS) {
      const snapshot = snapshotOf(world)
      const profiles = profilesOf(world)
      for (const a of ASSISTANTS) for (const place of PLACES) for (const onTab of ON_TAB) for (const kind of ['agent', 'shell'] as const) {
        if (kind === 'shell' && world !== 'three') continue
        const session = tabOf({ assistant: a, place, onTab, kind })
        const chip = chips.providerAccountChip(session, snapshot, accounts.accountDisplayName)
        rows[caseName({ assistant: a, place, onTab, kind }, world)] = show([
          chip,
          chips.sessionProviderAccount(session, snapshot)?.id ?? null,
          chips.sessionCountedAccount(session, snapshot)?.id ?? null,
          chips.sessionAccountAddress(session, { profiles, snapshot }),
          chips.machineOwnAccountName(session, chip, (email) => chips.nameByEmail(email, profiles, { 'sam.field@work.example': 'Sam at work' })),
        ])
      }
    }
    return rows
  })

  section('colours and names by email', () => {
    const rows: Record<string, string> = {}
    for (const world of WORLDS) {
      const snapshot = snapshotOf(world)
      const profiles = profilesOf(world)
      const overrides = { 'sam.field@work.example': 'rose' } as never
      rows[world] = show([
        ['rowan@mail.example', 'sam.field@work.example', 'spare@mail.example', 'nobody@mail.example', undefined].map((e) => chips.chipColourKeyForEmail(e, { profiles, snapshot, overrides }, 'plum')),
        [...profiles, undefined].map((p) => chips.chipColourKeyForProfile(p, { snapshot, overrides })),
        ['prof-one', 'prof-two', 'prof-three', 'prof-gone'].map((id) => chips.claudeProfileIdentityColour(id, snapshot) ?? null),
        ['prof-one', 'prof-gone'].flatMap((profileId) => (['claude', 'codex'] as const).map((p) => chips.sessionServedModels(p, { profileId }, snapshot) ?? null)),
        snapshot.accounts.map((x) => chips.identityColourOf(snapshot, x) ?? null),
        ['rowan@mail.example', 'nobody@mail.example'].map((e) => chips.uniqueProfileForEmail(e, profiles)?.id ?? null),
        ['rowan@mail.example', 'nobody@mail.example'].map((e) => [chips.nameByEmail(e, profiles, undefined), chips.switchHover(e)]),
        chips.switchHover(''),
      ])
    }
    return rows
  })

  section('signed in where the tab runs', () => {
    const rows: Record<string, string> = {}
    for (const a of ASSISTANTS) for (const place of PLACES) for (const onTab of ON_TAB) {
      const base = tabOf({ assistant: a, place, onTab })
      rows[caseName({ assistant: a, place, onTab })] = show([
        chips.cliSignInOf(base, 'signed-out', MACHINES),
        chips.cliSignInOf({ ...base, accountBinding: 'own' }, 'signed-in', MACHINES),
        chips.cliSignInOf({ ...base, accountBinding: 'folder', accountEmail: 'other@mail.example' }, 'signed-in', MACHINES),
        chips.cliSignInOf(base, 'expired', { machines: [], byProvider: {}, loaded: false } as never),
        chips.cliSignInOf({ ...base, tokenSignIn: true }, 'unknown', MACHINES),
      ])
    }
    rows.parts = show((['signed-in', 'signed-out', 'expired', 'error', 'unknown', 'pending', 'not-checked', 'other-account', 'not-read'] as const).map((k) => chips.cliSignInPart(k)))
    return rows
  })

  section('what a switch lists', () => {
    const rows: Record<string, string> = {}
    for (const world of WORLDS) {
      const sources = { profiles: profilesOf(world), aliases: { 'rowan@mail.example': 'Row' }, snapshot: snapshotOf(world) }
      for (const a of ASSISTANTS) for (const place of PLACES) for (const onTab of ON_TAB) {
        const session = tabOf({ assistant: a, place, onTab })
        const plain = switchAccountItems(session, sources)
        const there = place === 'helper'
          ? switchAccountItems(session, sources, { machineName: 'box', accounts: (BY_PROVIDER as any)[a === 'codex' ? 'codex' : 'claude'][DID] })
          : undefined
        rows[caseName({ assistant: a, place, onTab }, world)] = show([plain, there])
      }
    }
    return rows
  })

  section('on a machine', () => {
    const rows: Record<string, string> = {}
    for (const a of ASSISTANTS) {
      const p = providerOf(a)
      rows[a] = show([
        host.hostSignInWords(p),
        host.signsInByRegistry(p),
        ON_TAB.map((onTab) => host.sessionHostAccountId(tabOf({ assistant: a, place: 'helper', onTab })) ?? null),
        [true, false].flatMap((ssh) => ON_TAB.map((onTab) => host.remoteSpawnAccount(tabOf({ assistant: a, place: 'ssh', onTab }), p, ssh))),
        host.machineCliVersion(MACHINE as never, p) ?? null,
        host.machineCliVersion({} as never, p) ?? null,
      ])
    }
    rows['by the list'] = show(host.registryHostProviders())
    for (const world of WORLDS) for (const a of ['claude', 'codex', 'zed'] as const) {
      const list = host.registryHostAccounts(snapshotOf(world), a as never)
      const name = host.registryHostNamer(list, 'an account')
      rows[`${a}/${world}`] = show([list, ['acc-work', 'acc-spare', 'gone'].map((id) => name(id))])
    }
    return rows
  })

  section('a start and its account', () => {
    const rows: Record<string, string> = {}
    for (const a of ASSISTANTS) rows[`restart picks/${a}`] = show(launch.restartPicksConversation(providerOf(a)))
    rows.flags = show([
      [true, false].flatMap((shellOnly) => [true, false].map((isSsh) => launch.launchStepRunsHere({ shellOnly, isSsh }))),
      [{ detachable: true }, { detachable: false }, {}, null].map((c) => launch.machineTabMayAttach(c)),
    ])
    for (const world of WORLDS) for (const a of ['claude', 'codex', 'zed'] as const) {
      const snapshot = snapshotOf(world)
      const p = a as never
      useProviderAccountsStore.setState({ snapshot, loaded: true })
      rows[`${a}/${world}`] = show([
        launch.providerOffForLaunch(p, snapshot),
        launch.sessionAccountOptions(snapshot, p),
        launch.defaultAccountId(snapshot, p) ?? null,
        ['acc-work', 'acc-spare', 'gone', undefined].map((id) => {
          const plan = launch.resolveLaunchAccount(snapshot, p, id)
          const state = launch.accountFieldState(snapshot, p, id)
          return [plan.accountId ?? null, plan.needsAck, launch.launchStep(snapshot, plan, false), state.needsAck, state.unlisted ?? null, state.notice ?? null,
            launch.machineAccountNotice(snapshot, p, id), launch.machineAccountLaunchRefusal(snapshot, p, id)]
        }),
        [launch.providerTooOldText(snapshot, p), launch.providerCliMissingText(snapshot, p)],
      ])
    }
    return rows
  })

  section('the account list', () => {
    const rows: Record<string, string> = {}
    const tabs = ASSISTANTS.flatMap((a) => PLACES.flatMap((place) => (['agent', 'shell'] as const).map((kind) => (
      { ...tabOf({ assistant: a, place, kind, onTab: 'second' }), id: `${a}-${place}-${kind}` }))))
      .concat(ASSISTANTS.map((a) => ({ ...tabOf({ assistant: a, place: 'here' }), id: `${a}-unnamed` })))
    for (const a of ASSISTANTS) {
      const p = providerOf(a) as never
      rows[`switches/${a}`] = show([
        accounts.enabledSettingOf(p) ?? null, accounts.answeredSettingOf(p) ?? null,
        accounts.savedOff({ claudeEnabled: false, codexEnabled: false }, p), accounts.savedOff({}, p),
      ])
    }
    for (const world of WORLDS) {
      const snapshot = snapshotOf(world)
      const ids = (list: readonly { id: string }[]) => list.map((x) => x.id)
      rows[world] = show([
        accounts.claudeCodeOn({ claudeEnabled: true } as never, snapshot), accounts.claudeCodeOn({ claudeEnabled: false } as never, snapshot),
        accounts.managedListProviders(snapshot).map((x) => x.providerId),
        ['claude', 'codex', 'zed'].map((p) => [ids(accounts.selectProviderAccounts(snapshot, p as never)), ids(accounts.selectAccountsInAddedOrder(snapshot, p as never)), ids(accounts.selectArchivedAccounts(snapshot, p as never))]),
        ['prof-two', 'prof-one'].map((id) => ids(accounts.claudeSessionsOnProfile(tabs, id, 'prof-one'))),
        ids(accounts.blockerSessions(tabs, ['claude-here-agent', 'gone'])),
        accounts.unnamedHolders(['claude-here-agent', 'gone'], [{ id: 'claude-here-agent' }], 2),
        ids(accounts.sentinelCodexAccountChoices(snapshot)),
        snapshot.accounts.map((x) => {
          const own = { providerId: x.providerId, displayName: accounts.providerView(snapshot, x.providerId)?.displayName ?? x.providerId }
          return [
            x.id, accounts.accountDisplayName(snapshot, x), accounts.accountNameInSentence(snapshot, x),
            accounts.signInMethodLabel(x, own), accounts.externalSignInHint(x, own), accounts.externalSignInHint({ ...x, lastKnownAuthState: 'expired', external: true, operationalState: 'ready' }, own),
            accounts.accountState(x).text, accounts.confirmEachLaunchWhy(x), accounts.reviewerBlockKind(snapshot, x),
            accounts.canOfferMakeReviewer(snapshot, x), accounts.canOfferRestore(x), accounts.canOfferSignInAgain(x),
            accounts.canOfferMakeInactive(snapshot, x), accounts.canOfferMakeActive(x), accounts.canOfferArchive(x), accounts.canOfferCheckSignIn(x, accounts.providerView(snapshot, x.providerId)!),
            accounts.signInAgainMethods(accounts.providerView(snapshot, x.providerId)!, x), accounts.showsReviewerBadge(x), accounts.externalSignInRetiring(own, x),
            accounts.accountForLegacyId(snapshot, x.providerId, x.legacyId ?? 'none')?.id ?? null,
          ]
        }),
        ['claude', 'codex', 'zed'].map((p) => accounts.reviewerLine(snapshot, p as never)),
      ])
    }
    const named = (id: string) => show(['browser', 'device', 'apiKey', 'external'].map((authMethod) => [
      accounts.signInMethodLabel({ authMethod: authMethod as never }, { providerId: id as never, displayName: id }),
      accounts.externalSignInHint({ external: true, lastKnownAuthState: 'signed-out', operationalState: 'ready' }, { providerId: id as never }),
    ]))
    for (const a of ['claude', 'codex', 'zed']) rows[`sign-in names/${a}`] = named(a)
    for (const platform of PLATFORMS) for (const p of ['claude', 'codex', 'zed']) {
      const snapshot = snapshotOf('three', { reviewerNotices: [{ providerId: p as never, message: 'It is not set up any more.' }] })
      rows[`reviewer notice/${platform}/${p}`] = show([
        accounts.reviewerNotice(snapshot, p as never, platform),
        accounts.reviewerNotice(snapshotOf('three'), p as never, platform),
        accounts.reviewerNotice(snapshotOf('three', { providers: [], reviewerNotices: [{ providerId: p as never, message: '' }] }), p as never, platform),
      ])
    }
    return rows
  })

  section('the sign-in words', () => {
    const rows: Record<string, string> = {}
    for (const a of ['claude', 'codex', 'zed']) {
      rows[a] = show((['browser', 'device', 'apiKey'] as const).map((m) => [words.signInWayWords(a as never, m), words.signInWayTitle(a as never, m)]))
    }
    for (const a of ASSISTANTS) {
      rows[`remote usage/${a}`] = show((['own-sign-in', 'no-reading'] as const).map((why) => remoteWords.remoteUsageNotShownText(why, providerOf(a)) ?? null))
    }
    return rows
  })

  section('who the footer counts', () => {
    const rows: Record<string, string> = {}
    const sets: Record<string, ReturnType<typeof tabOf>[]> = {
      one: ASSISTANTS.map((a, i) => ({ ...tabOf({ assistant: a, place: 'here', onTab: 'second' }), id: `t${i}` })),
      mixed: ASSISTANTS.flatMap((a, i) => PLACES.map((place, j) => ({ ...tabOf({ assistant: a, place, onTab: ON_TAB[(i + j) % 3] }), id: `${a}-${place}` }))),
      bare: ASSISTANTS.map((a) => ({ ...tabOf({ assistant: a, place: 'here' }), id: a })),
      silent: ASSISTANTS.map((a) => ({
        ...tabOf({ assistant: a, place: 'here', onTab: 'third' }, { rateLimitCurrent: undefined, rateLimitWeekly: undefined, usageUnavailable: 'no-reading' }), id: a,
      })),
      reported: ASSISTANTS.map((a) => ({
        ...tabOf({ assistant: a, place: 'here', onTab: 'third' }, { rateLimitCurrent: undefined, rateLimitWeekly: undefined }), id: a,
      })),
    }
    for (const world of WORLDS) {
      const snapshot = snapshotOf(world)
      const profiles = profilesOf(world)
      for (const [name, tabs] of Object.entries(sets)) {
        rows[`${name}/${world}`] = show([
          footer.liveIdentityUsage(tabs, profiles, { 'rowan@mail.example': 'Row' }, undefined, snapshot, 5_000),
          footer.liveAccountUsage(tabs, profiles, {}, undefined),
        ])
      }
    }
    return rows
  })

  section('what a switch does', async () => {
    h.moveTo = (id, to) => { useSessionStore.getState().updateSession(id, { profileId: to }) }
    const rows: Record<string, string> = {}
    const snapshot = snapshotOf('three')
    const profiles = profilesOf('three')
    ;(window as any).electronAPI = standIn(() => Promise.resolve(undefined), {
      'logsdb.getResumeTarget': () => Promise.resolve(h.resume),
    })
    const flush = async () => { for (let i = 0; i < 12; i++) await act(async () => { await Promise.resolve() }) }
    const state = () => {
      const s = useSessionStore.getState().getSession('s1')
      return [s?.profileId ?? null, s?.providerAccountId ?? null]
    }
    for (const a of ASSISTANTS) for (const place of PLACES) for (const kind of ['agent', 'shell', 'ask'] as const) {
      if (kind !== 'agent' && place !== 'here') continue
      for (const target of ['prof-one', 'prof-two', 'prof-three', 'acc-home', 'acc-spare', undefined]) {
        for (const conversation of ['carried', 'new', 'quiet'] as const) {
          h.calls.length = 0
          h.resume = conversation !== 'quiet' ? { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: '/srv/web' } : null
          useProviderAccountsStore.setState({ snapshot, loaded: true })
          useAccountProfilesStore.setState({ profiles })
          const session = tabOf({ assistant: a, place, kind, onTab: 'second' })
          useSessionStore.setState({ sessions: [session], activeSessionId: 's1' })
          useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true, codexAnswered: true } as never })
          let pick: ((id: string, to: string | undefined) => void) | null = null
          const Probe = () => { pick = switching.useSwitchAccount(session); return null }
          const box = document.createElement('div')
          const root = createRoot(box)
          await act(async () => { root.render(<Probe />) })
          await act(async () => { pick!('s1', target) })
          await flush()
          const asked = switching.useSwitchChoiceStore.getState().request
          const before = [switching.isClaudeCodeTab(session), asked ? [asked.toId ?? null] : null, [...h.calls], state()]
          if (asked) await act(async () => { switching.answerSwitchChoice(conversation === 'new' ? 'new' : 'carry') })
          await flush()
          const live = useSessionStore.getState().getSession('s1')
          const back = switching.claudeSwitchBackTarget(live)
          rows[`${caseName({ assistant: a, place, kind, onTab: 'second' })}/to ${target ?? 'default'}/${conversation}`] = show([before, asked ? [[...h.calls], state()] : null, back])
          switching.endTabSwitch('s1')
          switching.forgetSwitchBack('s1')
          await act(async () => { root.unmount() })
        }
      }
    }
    // The one door every helper tab's switch with its conversation goes through: whether it offers the way back.
    for (const a of ASSISTANTS) for (const kind of ['agent', 'shell'] as const) {
      h.calls.length = 0
      useAccountProfilesStore.setState({ profiles })
      const session = tabOf({ assistant: a, place: 'helper', kind, onTab: 'second' })
      useSessionStore.setState({ sessions: [session], activeSessionId: 's1' })
      const went = switching.switchHelperTabNoted(session, 'prof-one', () => true)
      rows[`noted/${caseName({ assistant: a, place: 'helper', kind, onTab: 'second' })}`] = show([went, [...h.calls], switching.claudeSwitchBackTarget(useSessionStore.getState().getSession('s1'))])
      switching.forgetSwitchBack('s1')
    }
    for (const [id, name] of [['prof-one', 'Rowan'], ['prof-two', ''], ['gone', ''], [undefined, '']] as const) {
      useAccountProfilesStore.setState({ profiles })
      rows[`name of ${id ?? 'default'}`] = show([switching.claudeAccountName(id), name])
    }
    rows['should switch'] = show([undefined, 'a', 'b'].flatMap((x) => [undefined, 'a'].map((y) => switching.shouldSwitch(x, y))))
    return rows
  })
})
