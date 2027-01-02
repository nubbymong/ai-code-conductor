// @vitest-environment jsdom
// What the window draws about how a tab is tied to its account, for Claude
// Code, Codex, a tab that names no assistant and an id this version does not
// know: the session header, the status strip, a session card's menu (and what
// its sign-in types), the Switch account list, the reviewer line, the AI usage
// popover, the footer cards of Settings and the footer. The record is
// tests/fixtures/tab-account/drawn.json: a surface that differs from it fails
// here. Every name and id is made up (tests/helpers/tab-account-world).
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import path from 'node:path'
import '../../helpers/window-providers'
import {
  ASSISTANTS, KINDS, ON_TAB, PLACES, PLATFORMS, WORLDS, caseName, drawn, folded, never, profilesOf, recordFile, snapshotOf, standIn, tabOf,
  type TabCase, type World,
} from '../../helpers/tab-account-world'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', useThemeController: () => ({}) }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))
vi.mock('../../../src/renderer/ptyTracker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/ptyTracker')>()),
  killSessionPty: () => {},
}))

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'tab-account', 'drawn.json')
const record = recordFile(RECORD)

const typed: unknown[] = []
;(window as any).electronAPI = standIn(never)

const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { ReviewerLineBlock } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')
const { default: AiUsagePopover } = await import('../../../src/renderer/components/AiUsagePopover')
const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { default: MultiAccountStatusline } = await import('../../../src/renderer/components/MultiAccountStatusline')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useAccountAuthStore, _resetAccountAuthForTest } = await import('../../../src/renderer/stores/accountAuthStore')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')

const DID = 'd'.repeat(32)
const MACHINE = { did: DID, name: 'box', target: 'dev@box.example:22', label: 'box', claudeVersion: '2.1.0', codexVersion: '0.155.0' }
const read = (provider: string, list: unknown[]) => ({
  did: DID, provider, readAt: 1, ok: true, own: { credentials: true, identity: 'alex@home.example' }, accounts: list,
})
const BY_PROVIDER = {
  claude: { [DID]: read('claude', [{ profileId: 'prof-two', state: 'signed-in-here', facts: { identity: 'sam.field@work.example' } }, { profileId: 'prof-three', state: 'not-signed-in' }]) },
  codex: { [DID]: read('codex', [{ profileId: 'acc-home', state: 'signed-in-here' }, { profileId: 'acc-spare', state: 'someone-else', facts: { identity: 'other@mail.example' } }]) },
} as never

let mounted: Array<{ root: Root; host: HTMLDivElement }> = []
async function draw(ui: React.ReactElement): Promise<HTMLDivElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => { root.render(ui) })
  await act(async () => { await Promise.resolve() })
  mounted.push({ root, host })
  return host
}
async function clear(): Promise<void> {
  for (const { root, host } of mounted) { await act(async () => { root.unmount() }); host.remove() }
  mounted = []
  document.body.innerHTML = ''
}
async function press(el: Element, type: 'click' | 'contextmenu'): Promise<void> {
  await act(async () => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })) })
  await act(async () => { await Promise.resolve() })
}

/** The stores as a world has them. */
function world(w: World, over: Record<string, unknown> = {}): void {
  useAccountProfilesStore.setState({ profiles: profilesOf(w) })
  useProviderAccountsStore.setState({ snapshot: snapshotOf(w), loaded: true })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true, codexAnswered: true, ...over } as never, isLoaded: true } as never)
}

const show = (s: Session): void => { useSessionStore.setState({ sessions: [s], activeSessionId: s.id }) }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'))
  typed.length = 0
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = standIn(never, {
    'pty.write': (...args: unknown[]) => { typed.push(args) },
    'accountUsage.knownLabels': () => Promise.resolve(['5h', 'Weekly', 'Fable']),
  })
  _resetAccountAuthForTest()
  resetHostAccountsStore()
  useHostAccountsStore.setState({ machines: [MACHINE] as never, byProvider: BY_PROVIDER, loaded: true, available: true } as never)
  useConfigStore.setState({ groups: [], configs: [] } as never)
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
  useGitHubStore.setState({ aiUsage: null, aiUsageStatus: 'pending', aiUsageCycle: null } as never)
})
afterEach(async () => {
  await clear()
  forgetSwitchListReads()
  useSwitchMenuStore.setState({ open: null })
  clearSpawned('s1')
  vi.useRealTimers()
})
afterAll(() => { record.write() })

/** One section of the record: drawn here, then held to the file. */
function section(name: string, make: () => Promise<Record<string, string>>): void {
  it(name, async () => {
    const rows = folded(await make())
    record.produced[name] = rows
    if (record.recording) return
    expect(Object.keys(rows)).toEqual(Object.keys(record.recorded[name] ?? {}))
    for (const [row, value] of Object.entries(rows)) expect(value, `${name}: ${row}`).toBe(record.recorded[name][row])
  }, 240_000)
}

/** The tabs a surface is drawn for: every assistant, place and account on the
 *  tab with three accounts, then the other worlds, systems and kinds with the
 *  second account on the tab. */
function tabCases(): Array<{ c: TabCase; w: World; platform: (typeof PLATFORMS)[number] }> {
  const out: Array<{ c: TabCase; w: World; platform: (typeof PLATFORMS)[number] }> = []
  for (const assistant of ASSISTANTS) for (const place of PLACES) {
    for (const onTab of ON_TAB) out.push({ c: { assistant, place, onTab }, w: 'three', platform: 'win32' })
    for (const w of WORLDS) if (w !== 'three') out.push({ c: { assistant, place, onTab: 'third' }, w, platform: 'win32' })
    for (const w of ['none', 'one'] as const) out.push({ c: { assistant, place, onTab: 'without' }, w, platform: 'win32' })
    for (const platform of ['darwin', 'linux'] as const) for (const w of ['one', 'three'] as const) out.push({ c: { assistant, place, onTab: 'second' }, w, platform })
    for (const kind of KINDS) if (kind !== 'agent') for (const onTab of ['without', 'second'] as const) out.push({ c: { assistant, place, kind, onTab }, w: 'three', platform: 'win32' })
  }
  return out
}

/** What a tab's record can say beyond its account. */
const TOLD: Record<string, Partial<Session>> = {
  'own sign-in': { accountBinding: 'own' },
  'its folder': { accountBinding: 'folder', accountEmail: 'other@mail.example' },
  'remote address': { sshRemoteAccount: 'spare@mail.example' },
  'not shown': { remoteAccountNotShown: 'own-sign-in' } as Partial<Session>,
  'usage of its own': { remoteUsageNotShown: 'own-sign-in' } as Partial<Session>,
  'usage not read': { remoteUsageNotShown: 'no-reading' } as Partial<Session>,
  token: { tokenSignIn: true } as Partial<Session>,
  'no cost': { costUsd: 0, rateLimitCurrent: undefined, rateLimitWeekly: undefined },
}

async function eachTab(surface: (s: Session) => Promise<string>): Promise<Record<string, string>> {
  const rows: Record<string, string> = {}
  for (const { c, w, platform } of tabCases()) {
    ;(window as any).electronPlatform = platform
    world(w)
    const s = tabOf(c)
    show(s)
    rows[caseName(c, w, platform)] = await surface(s)
    await clear()
  }
  ;(window as any).electronPlatform = 'win32'
  for (const assistant of ASSISTANTS) for (const place of PLACES) for (const [told, extra] of Object.entries(TOLD)) {
    world('three')
    const s = tabOf({ assistant, place, onTab: 'second' }, extra)
    show(s)
    rows[`${caseName({ assistant, place, onTab: 'second' })}/${told}`] = await surface(s)
    await clear()
  }
  return rows
}

describe('the tab-account record: drawn', () => {
  section('session header', () => eachTab(async (s) => drawn(await draw(<SessionHeader session={s} />))))

  section('status strip', () => eachTab(async () => drawn(await draw(<SessionStatusStrip sessionId="s1" />))))

  section('session card menu', async () => {
    const rows: Record<string, string> = {}
    const menu = async (name: string, c: TabCase, w: World, over: Record<string, unknown> = {}, signedIn = false) => {
      world(w, over)
      if (signedIn) useAccountAuthStore.setState({ byProfile: Object.fromEntries(['prof-one', 'prof-two', 'prof-three'].map((id) => [id, { cliAuthed: true, web: 'active', loading: false, fetchedAt: Date.now() }])) } as never)
      show(tabOf(c))
      markSpawned('s1')
      const host = await draw(<Sidebar currentView="sessions" onViewChange={() => {}} />)
      await press(host.querySelector('[data-testid="panel-tab-running"]')!, 'click')
      // A tab the Running list does not hold (Ask Conductor's) has no card, so no menu.
      const card = document.querySelector('button.session-card[data-session-id="s1"]')
      if (card) await press(card, 'contextmenu')
      const shown = card ? drawn(document.querySelector('[data-testid="session-ctx-menu"]')) : '(no card)'
      const code = document.querySelector('[data-testid="session-ctx-code"]')
      typed.length = 0
      if (code) await press(code, 'click')
      rows[name] = `${shown}\ntyped ${JSON.stringify(typed)}`
      await clear()
      clearSpawned('s1')
    }
    for (const assistant of ASSISTANTS) for (const place of PLACES) {
      for (const kind of KINDS) await menu(caseName({ assistant, place, kind, onTab: 'second' }, 'three'), { assistant, place, kind, onTab: 'second' }, 'three')
      for (const w of ['none', 'one'] as const) await menu(caseName({ assistant, place, onTab: 'without' }, w), { assistant, place, onTab: 'without' }, w)
      const c: TabCase = { assistant, place, onTab: 'second' }
      await menu(`${caseName(c)}/signed in`, c, 'three', {}, true)
      await menu(`${caseName(c)}/Claude Code off`, c, 'three', { claudeEnabled: false })
    }
    return rows
  })

  section('switch account list', async () => {
    const rows: Record<string, string> = {}
    const cases: Array<[string, TabCase, World, string]> = []
    for (const assistant of ASSISTANTS) for (const place of PLACES) {
      for (const onTab of ON_TAB) cases.push([caseName({ assistant, place, onTab }, 'three'), { assistant, place, onTab }, 'three', 'win32'])
      for (const w of WORLDS) if (w !== 'three') cases.push([caseName({ assistant, place, onTab: 'second' }, w), { assistant, place, onTab: 'second' }, w, 'win32'])
      cases.push([caseName({ assistant, place, onTab: 'second' }, 'three', 'darwin'), { assistant, place, onTab: 'second' }, 'three', 'darwin'])
    }
    for (const [name, c, w, platform] of cases) {
      ;(window as any).electronPlatform = platform
      world(w)
      show(tabOf(c))
      const host = await draw(<><button type="button" data-testid="door">door</button><SwitchMenuHost notice={null} /></>)
      await act(async () => { openSwitchMenu('s1', 'head', host.querySelector('[data-testid="door"]'), false) })
      await act(async () => { await Promise.resolve() })
      rows[name] = drawn(document.querySelector('[data-testid="switch-list"]'))
      await clear()
      forgetSwitchListReads()
      useSwitchMenuStore.setState({ open: null })
    }
    return rows
  })

  section('reviewer line', async () => {
    const rows: Record<string, string> = {}
    const REVIEWS: Record<string, { review: Record<string, unknown>; account?: Record<string, unknown> }> = {
      ready: { review: { ready: true, accountId: 'third', source: 'reviewer-default' } },
      none: { review: { ready: false } },
      external: { review: { ready: false, accountId: 'third', source: 'provider-default' }, account: { external: true } },
      unverified: { review: { ready: false, accountId: 'third', source: 'provider-default' }, account: { unverified: true } },
      refused: { review: { ready: true, accountId: 'third', source: 'reviewer-default' }, account: { reviewRefusal: { message: 'This system will not run a review on it.' } } },
      blocked: { review: { ready: false, accountId: 'third', source: 'provider-default' }, account: { operationalState: 'blocked' } },
    }
    for (const platform of PLATFORMS) for (const providerId of ['claude', 'codex', 'zed']) for (const [name, over] of Object.entries(REVIEWS)) {
      for (const w of ['one', 'three'] as const) {
        if (w === 'one' && name !== 'external' && name !== 'unverified') continue
        ;(window as any).electronPlatform = platform
        world(w)
        const base = snapshotOf(w)
        const mine = base.accounts.filter((a) => a.providerId === providerId || (providerId === 'zed' && a.providerId === 'codex'))
        const third = mine[mine.length - 1]?.id
        const accounts = base.accounts.map((a) => (a.id === third ? { ...a, ...over.account, providerId } : providerId === 'zed' && a.providerId === 'codex' ? { ...a, providerId } : a))
        const review = { ...over.review, ...(over.review.accountId ? { accountId: third } : {}) }
        const providers = [
          ...base.providers.map((p) => (p.providerId === providerId ? { ...p, review } : p)),
          ...(providerId === 'zed' ? [{ ...base.providers[1], providerId: 'zed', displayName: 'Zed CLI', review }] : []),
        ]
        useProviderAccountsStore.setState({ snapshot: { ...base, accounts, providers, reviewerNotices: name === 'none' ? [{ providerId, message: 'It is not set up any more.' }] : [] } as never, loaded: true })
        rows[`${platform}/${providerId}/${name}/${w}`] = drawn(await draw(<ReviewerLineBlock providerId={providerId as never} />))
        await clear()
      }
    }
    return rows
  })

  section('AI usage popover', async () => {
    const rows: Record<string, string> = {}
    const one = (assistant: TabCase['assistant'], n: number, extra: Partial<Session> = {}) =>
      ({ ...tabOf({ assistant, place: 'here' }, extra), id: `t${n}`, createdAt: n, rateLimitCurrent: 10 + n }) as Session
    const sets: Record<string, Session[]> = {
      nothing: [],
      claude: [one('claude', 1)],
      codex: [one('codex', 2)],
      both: [one('claude', 1), one('codex', 2)],
      'no name': [one('none', 3)],
      unknown: [one('zed', 4)],
      terminals: [one('claude', 1, { shellOnly: true }), one('codex', 2, { shellOnly: true })],
      'newest of two': [one('codex', 2), one('codex', 5), one('claude', 6), one('none', 7), one('zed', 8)],
    }
    for (const [name, sessions] of Object.entries(sets)) for (const claudeEnabled of [true, false]) for (const codexEnabled of [true, false]) for (const active of [0, sessions.length - 1]) {
      if (active < 0 || (active !== 0 && sessions.length < 2)) continue
      world('three', { claudeEnabled, codexEnabled })
      useSessionStore.setState({ sessions, activeSessionId: sessions[active]?.id ?? null })
      const host = await draw(<AiUsagePopover open onClose={() => {}} />)
      // It fades in on the next frame: drawn once it has.
      for (let i = 0; i < 2; i++) await act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))) })
      rows[`${name}/claude ${claudeEnabled}/codex ${codexEnabled}/front ${active}`] = drawn(host)
      await clear()
    }
    return rows
  })

  section('footer cards of Settings', async () => {
    const rows: Record<string, string> = {}
    const bucket = (label: string) => ({ key: label.toLowerCase(), label, group: 'session', percent: 12, resetsAt: '', severity: 'normal' })
    const live = (assistant: TabCase['assistant'], n: number, labels: string[]) =>
      ({ ...tabOf({ assistant, place: 'here' }), id: `t${n}`, usageBuckets: labels.map(bucket) }) as Session
    const sets: Record<string, Session[]> = {
      quiet: [],
      each: [live('claude', 1, ['5h', 'Opus week']), live('codex', 2, ['Codex week']), live('none', 3, ['No name week']), live('zed', 4, ['Other week'])],
    }
    const hidden = { footerHiddenUsageBuckets: ['Fable', 'claude:Opus week', 'codex:5h', 'Codex week', 'zed:Weekly'] }
    for (const [name, sessions] of Object.entries(sets)) for (const [claudeEnabled, codexEnabled] of [[true, true], [true, false], [false, true], [false, false]]) for (const marked of [false, true]) {
      world('three', { claudeEnabled, codexEnabled, ...(marked ? hidden : {}) })
      useSessionStore.setState({ sessions, activeSessionId: sessions[0]?.id ?? null })
      const host = await draw(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'statusline' }))
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      rows[`${name}/claude ${claudeEnabled}/codex ${codexEnabled}${marked ? '/hidden' : ''}`] =
        [...host.querySelectorAll('[data-testid^="usage-bars-"]')].map((el) => `[${el.getAttribute('data-testid')}] ${drawn(el)}`).join('\n') || '(no cards)'
      await clear()
    }
    return rows
  })

  section('footer', async () => {
    const rows: Record<string, string> = {}
    const t = (assistant: TabCase['assistant'], place: TabCase['place'], onTab: TabCase['onTab'], n: number, extra: Partial<Session> = {}) =>
      ({ ...tabOf({ assistant, place, onTab }, extra), id: `t${n}` }) as Session
    const silent: Partial<Session> = { rateLimitCurrent: undefined, rateLimitWeekly: undefined }
    const sets: Record<string, Session[]> = {
      nothing: [],
      'two of Claude Code': [t('claude', 'here', 'second', 1), t('none', 'here', 'third', 2, { accountEmail: 'spare@mail.example' })],
      'two of Codex': [t('codex', 'here', 'second', 1), t('codex', 'here', 'third', 2)],
      each: ASSISTANTS.map((a, i) => t(a, 'here', 'second', i)),
      'each on a machine': ASSISTANTS.flatMap((a, i) => [t(a, 'ssh', 'second', i), t(a, 'helper', 'third', 10 + i)]),
      silent: [t('claude', 'here', 'third', 1, { ...silent, accountEmail: 'spare@mail.example', usageUnavailable: 'no-reading' } as Partial<Session>), t('codex', 'here', 'second', 2, { ...silent, allowanceReported: false, usageUnavailable: 'no-reading' } as Partial<Session>), t('codex', 'here', 'third', 3, silent), t('zed', 'here', 'second', 4, silent)],
    }
    for (const w of ['none', 'one', 'three', 'three-key'] as const) for (const [name, sessions] of Object.entries(sets)) for (const codexEnabled of [true, false]) {
      world(w, { codexEnabled })
      useSessionStore.setState({ sessions, activeSessionId: sessions[0]?.id ?? null })
      rows[`${name}/${w}/codex ${codexEnabled}`] = drawn(await draw(<MultiAccountStatusline />))
      await clear()
    }
    return rows
  })
})
