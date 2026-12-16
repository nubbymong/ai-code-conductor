// @vitest-environment jsdom
/**
 * The rule for a review switch (WP2 commit 6, F8 and the switch states of F9;
 * since 2.1.3-beta.39 the rule alone: its one screen is a row of the Agent
 * tools page, tests/unit/renderer/agent-tools-page.test.tsx, and Settings,
 * General no longer has a Code review group).
 *
 * Verifies, for each review direction: the switch is live only while that
 * review could run, and says why not in the exact words (tools master off,
 * the reviewing provider off by its saved setting OR the live snapshot, the
 * snapshot not here yet, and each reason no account can review); the reason
 * is also one short state word from a closed list, chosen by the cause and
 * never by the message; the reviewer line names the reviewer or the default,
 * never a refused account; Claude review stays usable with a note while Codex
 * is off; the cleared-reviewer notices.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { AccountsSnapshot, AccountView, ProviderInstallationView } from '../../../src/shared/providers'

const { reviewToolView, REVIEW_TOOL_ROWS, REVIEW_REASONS } = await import('../../../src/renderer/components/settings/CodeReviewTools')
type ReviewToolKey = 'codexReview' | 'claudeReview'

// ---------------------------------------------------------------------------
// Fixture

function provider(over: Partial<ProviderInstallationView> & Pick<ProviderInstallationView, 'providerId' | 'displayName'>): ProviderInstallationView {
  const cap = { enabled: true, labelExperimental: false }
  return {
    enabled: true, preference: 'on', discoveryState: 'found', version: '1.0.0', compatibility: 'supported', managedAccounts: over.providerId === 'codex',
    signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
    ...over,
  }
}

function account(over: Partial<AccountView> & Pick<AccountView, 'id' | 'providerId' | 'identityId'>): AccountView {
  return {
    lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false, authMethod: 'browser',
    lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
    external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
    ...over,
  }
}

const personal = account({ id: 'acc-personal', providerId: 'codex', identityId: 'id-personal', providerLabel: 'alex@home.example', isReviewerDefault: true })
const work = account({ id: 'acc-work', providerId: 'codex', identityId: 'id-work', isProviderDefault: true })
const local = account({ id: 'acc-local', providerId: 'codex', identityId: 'id-ext', external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only' })
const claudeMain = account({ id: 'acc-claude-main', providerId: 'claude', identityId: 'id-me', providerLabel: 'me@example.com', legacyId: 'profile-primary', legacyLinked: true, isProviderDefault: true })
const claudeHome = account({ id: 'acc-claude-home', providerId: 'claude', identityId: 'id-home', providerLabel: 'alex@home.example', legacyId: 'profile-home', legacyLinked: true, isReviewerDefault: true })

function snapshot(over: Partial<AccountsSnapshot> = {}, providers?: { claude?: Partial<ProviderInstallationView>; codex?: Partial<ProviderInstallationView> }): AccountsSnapshot {
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [
      provider({ providerId: 'claude', displayName: 'Claude Code', review: { ready: true, accountId: claudeMain.id, source: 'provider-default' }, ...providers?.claude }),
      provider({ providerId: 'codex', displayName: 'Codex', review: { ready: true, accountId: personal.id, source: 'reviewer-default' }, ...providers?.codex }),
    ],
    identities: [
      { id: 'id-personal', friendlyName: 'Personal', colourKey: 'pink' },
      { id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' },
      { id: 'id-ext', friendlyName: 'External Codex sign-in (account unverified)', colourKey: 'slate-blue' },
      { id: 'id-me', friendlyName: 'Me', colourKey: 'mauve' },
      { id: 'id-home', friendlyName: 'Home', colourKey: 'lavender' },
    ],
    groups: [],
    accounts: [personal, work, local, claudeMain, claudeHome],
    pendingSetups: [],
    // As main sends it with no CODEX_HOME set.
    externalDefaults: [{ providerId: 'codex', home: '~/.codex' }],
    conflicts: [],
    reviewerNotices: [],
    ...over,
  }
}

type Ctx = { masterOn?: boolean; platform?: string; loaded?: boolean; settings?: { claudeEnabled?: boolean; codexEnabled?: boolean } }
const view = (tool: ReviewToolKey, snap: AccountsSnapshot | null = snapshot(), ctx: Ctx = {}) =>
  reviewToolView(snap, tool, { masterOn: true, platform: 'win32', loaded: true, settings: {}, ...ctx })

const CODEX_OFF = 'Codex is off. Turn it on in Settings, Accounts.'
const CLAUDE_OFF = 'Claude Code is off. Turn it on in Settings, Accounts.'
const NOT_SET_UP = 'Codex is not set up yet. Set it up in Settings, Accounts.'
const UNAVAILABLE = 'The account list is not available right now.'

// ---------------------------------------------------------------------------

describe('the review rows', () => {
  it('Codex review then Claude review, each named, each led by the harness that reviews', () => {
    expect(REVIEW_TOOL_ROWS.map((r) => [r.key, r.title, r.harness])).toEqual([
      ['codexReview', 'Codex review', 'codex'],
      ['claudeReview', 'Claude review', 'claude'],
    ])
  })
})

describe('reviewToolView: live', () => {
  it('names the Codex reviewer and the Claude default, with the account link', () => {
    expect(view('codexReview').reviewer).toEqual({ text: 'Personal', suffix: 'Codex reviewer', changeable: true })
    // Claude accounts are known by their email.
    expect(view('claudeReview').reviewer).toEqual({ text: 'me@example.com', suffix: 'default', changeable: true })
    for (const tool of ['codexReview', 'claudeReview'] as const) {
      expect(view(tool)).toMatchObject({ disabled: false, message: null, reason: null })
    }
  })

  it('names the chosen Claude reviewer as "(Claude reviewer)" and a Codex default as "(default)"', () => {
    const snap = snapshot({}, {
      claude: { review: { ready: true, accountId: claudeHome.id, source: 'reviewer-default' } },
      codex: { review: { ready: true, accountId: work.id, source: 'provider-default' } },
    })
    expect(view('claudeReview', snap).reviewer).toEqual({ text: 'alex@home.example', suffix: 'Claude reviewer', changeable: true })
    expect(view('codexReview', snap).reviewer).toEqual({ text: 'Work', suffix: 'default', changeable: true })
  })

  it('never names a refused account as the reviewer', () => {
    const refused = { ...claudeHome, reviewRefusal: { reason: 'unknown' as const, message: 'x' } }
    const snap = snapshot({ accounts: [personal, work, claudeMain, refused] }, { claude: { review: { ready: true, accountId: refused.id, source: 'reviewer-default' } } })
    expect(view('claudeReview', snap).reviewer).toBeNull()
  })
})

describe('reviewToolView: off and cannot run', () => {
  it('Codex review is disabled while the snapshot says Codex is off, says so plainly, and has no reviewer', () => {
    expect(view('codexReview', snapshot({}, { codex: { enabled: false } }))).toEqual({
      disabled: true, message: CODEX_OFF, reason: 'Codex off', reviewer: null, notice: null,
    })
  })

  it("Codex review is disabled when the saved setting says off, even while main's snapshot says on", () => {
    expect(view('codexReview', snapshot(), { settings: { codexEnabled: false } })).toMatchObject({ disabled: true, message: CODEX_OFF, reason: 'Codex off' })
  })

  it('keeps Claude review usable while Codex is off, with a note', () => {
    for (const [snap, settings] of [[snapshot(), { codexEnabled: false }], [snapshot({}, { codex: { enabled: false } }), {}]] as const) {
      expect(view('claudeReview', snap, { settings })).toMatchObject({ disabled: false, reason: null, note: 'Only Codex sessions use it; Codex is off.' })
    }
    expect(view('claudeReview').note).toBeNull()
  })

  it('P3.4 (row 14): keeps Codex review usable while Claude Code is off, with the mirror note', () => {
    for (const [snap, settings] of [
      [snapshot(), { claudeEnabled: false, codexEnabled: true }],
      [snapshot({}, { claude: { enabled: false } }), { codexEnabled: true }],
    ] as const) {
      expect(view('codexReview', snap, { settings })).toMatchObject({ disabled: false, reason: null, note: 'Only Claude sessions use it; Claude Code is off.' })
    }
    expect(view('codexReview', snapshot(), { settings: { codexEnabled: true } }).note).toBeNull()
  })

  it('Claude review is disabled while Claude Code is off (snapshot or saved)', () => {
    for (const [snap, settings] of [[snapshot({}, { claude: { enabled: false } }), {}], [snapshot(), { claudeEnabled: false }]] as const) {
      expect(view('claudeReview', snap, { settings })).toMatchObject({ disabled: true, message: CLAUDE_OFF, reason: 'Claude off' })
    }
  })

  it('both are disabled with "Checking accounts..." until the snapshot arrives (a saved off still says off)', () => {
    for (const tool of ['codexReview', 'claudeReview'] as const) {
      expect(view(tool, null, { loaded: false }), tool).toMatchObject({ disabled: true, message: 'Checking accounts...', reason: 'Checking' })
    }
    expect(view('codexReview', null, { loaded: false, settings: { codexEnabled: false } })).toMatchObject({ message: CODEX_OFF, reason: 'Codex off' })
  })

  it('says the account list is unavailable, not "Checking accounts...", once the answer came back empty', () => {
    for (const tool of ['codexReview', 'claudeReview'] as const) {
      expect(view(tool, null, { loaded: true }), tool).toMatchObject({ disabled: true, message: UNAVAILABLE, reason: 'Unavailable' })
    }
  })

  it('says no Codex account exists, as a warning, when there is none', () => {
    // No Codex account listed at all (the state the line is for).
    const v = view('codexReview', snapshot({ accounts: [claudeMain, claudeHome] }, { codex: { review: { ready: false } } }))
    // O5: the sign-in already on this computer is never taken in as an
    // account, so with no account at all the line names it (by the folder main
    // gives) and says it cannot review; the cases below pin the variants.
    expect(v).toMatchObject({ disabled: true, warn: true, reason: 'No account', message: "Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts." })
  })

  it("says no Codex account can review when this computer's own sign-in is the only one (others unverified or blocked do not count)", () => {
    const unvManaged = account({ id: 'acc-unv', providerId: 'codex', identityId: 'id-work', unverified: true, identityAssurance: 'realm-only' })
    const blockedManaged = { ...work, operationalState: 'blocked' as const, isProviderDefault: false }
    for (const accounts of [[local, claudeMain], [local, unvManaged, blockedManaged, claudeMain]]) {
      const snap = snapshot({ accounts }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } })
      expect(view('codexReview', snap), accounts.map((a) => a.id).join()).toMatchObject({ reason: 'No account', message: 'No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).' })
    }
  })

  it("asks for a Codex reviewer when the default is this computer's own sign-in", () => {
    const snap = snapshot({}, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } })
    expect(view('codexReview', snap)).toMatchObject({ reason: 'No account', message: 'Make a Codex account the reviewer in Accounts (a sign-in from ~/.codex cannot review).' })
  })

  it('names the managed account reviews cannot run on, whatever holds it back', () => {
    for (const held of [{}, { lifecycle: 'inactive' as const }, { operationalState: 'blocked' as const }, { lastKnownAuthState: 'signed-out' as const }]) {
      const p = { ...personal, ...held }
      const snap = snapshot({ accounts: [p, work, claudeMain] }, { codex: { review: { ready: false, accountId: p.id, source: 'reviewer-default' } } })
      expect(view('codexReview', snap), JSON.stringify(held)).toMatchObject({ reason: 'Unavailable', message: "Reviews can't run on Personal right now. Check it in Accounts." })
    }
  })

  it('says the account list is unavailable when the registry is not ready', () => {
    const snap = snapshot({ registry: { mode: 'recovery', reason: 'unreadable' }, accounts: [] }, { codex: { review: { ready: false } }, claude: { review: { ready: false } } })
    for (const tool of ['codexReview', 'claudeReview'] as const) {
      expect(view(tool, snap), tool).toMatchObject({ message: UNAVAILABLE, reason: 'Unavailable' })
    }
  })

  it('gives the same reasons for Claude review', () => {
    expect(view('claudeReview', snapshot({}, { claude: { review: { ready: false } } }))).toMatchObject({ reason: 'No account', message: 'No Claude account can run reviews right now.' })

    const blocked = snapshot({}, { claude: { review: { ready: false, accountId: claudeMain.id, source: 'provider-default' } } })
    expect(view('claudeReview', blocked)).toMatchObject({ reason: 'Unavailable', message: "Reviews can't run on me@example.com right now. Check it in Accounts." })

    const unverifiedClaude = { ...claudeHome, unverified: true, identityAssurance: 'realm-only' as const }
    const another = snapshot({ accounts: [personal, claudeMain, unverifiedClaude] }, { claude: { review: { ready: false, accountId: unverifiedClaude.id, source: 'reviewer-default' } } })
    expect(view('claudeReview', another)).toMatchObject({ reason: 'No account', message: 'Make another Claude account the reviewer in Accounts (an unverified sign-in cannot review).' })

    // With no other Claude account to make the reviewer, it says why and what
    // to do, as the Codex line does.
    const only = snapshot({ accounts: [personal, unverifiedClaude] }, { claude: { review: { ready: false, accountId: unverifiedClaude.id, source: 'reviewer-default' } } })
    expect(view('claudeReview', only)).toMatchObject({ reason: 'No account', message: 'No Claude account can run reviews. Add a Claude account (an unverified sign-in cannot review).' })
  })

  it('asks to make another account the reviewer only when a row offers Make reviewer: never for a refused one', () => {
    const refusedWork = { ...work, reviewRefusal: { reason: 'unknown' as const, message: 'm' } }
    const codex = snapshot({ accounts: [local, refusedWork, claudeMain] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } })
    expect(view('codexReview', codex).message).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).')

    const unverifiedClaude = { ...claudeHome, unverified: true, identityAssurance: 'realm-only' as const }
    const refusedMain = { ...claudeMain, reviewRefusal: { reason: 'platform' as const, message: 'm' } }
    const claude = snapshot({ accounts: [personal, refusedMain, unverifiedClaude] }, { claude: { review: { ready: false, accountId: unverifiedClaude.id, source: 'reviewer-default' } } })
    expect(view('claudeReview', claude).message).toBe('No Claude account can run reviews. Add a Claude account (an unverified sign-in cannot review).')
  })
})

describe('reviewToolView: not set up (the user has not said they use the provider)', () => {
  const unanswered = () => snapshot({}, { codex: { preference: 'undecided' } })

  it('Codex review is disabled as not set up, even with a review ready; Claude review stays usable with a note', () => {
    expect(view('codexReview', unanswered())).toEqual({ disabled: true, message: NOT_SET_UP, reason: 'Not set up', reviewer: null, notice: null })
    expect(view('claudeReview', unanswered())).toMatchObject({ disabled: false, message: null, reason: null, note: 'Only Codex sessions use it; Codex is not set up.' })
  })

  it('off wins over not set up: a saved off, or main\'s off, says off', () => {
    for (const [snap, settings] of [[unanswered(), { codexEnabled: false }], [snapshot({}, { codex: { enabled: false, preference: 'off' } }), {}]] as const) {
      expect(view('codexReview', snap, { settings })).toMatchObject({ message: CODEX_OFF, reason: 'Codex off' })
      expect(view('claudeReview', snap, { settings }).note).toBe('Only Codex sessions use it; Codex is off.')
    }
  })

  it('a Claude Code preference main could not read is never "not set up": Claude review follows its review as before', () => {
    expect(view('claudeReview', snapshot({}, { claude: { preference: 'undecided' } }))).toMatchObject({ disabled: false, message: null, reason: null })
  })
})

describe('reviewToolView: this computer\'s sign-in by its folder', () => {
  it('names the folder main reports (CODEX_HOME, when set), not ~/.codex', () => {
    const snap = snapshot({ accounts: [local, claudeMain, claudeHome], externalDefaults: [{ providerId: 'codex', home: '~/codex-alt' }] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } })
    expect(view('codexReview', snap).message).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/codex-alt cannot review).')
  })

  it('walk fix W6: with no folder named by main (a CODEX_HOME it cannot use), names none', () => {
    const snap = snapshot({ accounts: [local, claudeMain, claudeHome], externalDefaults: [{ providerId: 'codex' }] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } })
    expect(view('codexReview', snap).message).toBe("No Codex account can run reviews. Add a Codex account (a sign-in from this computer's Codex folder cannot review).")
  })
})

describe('reviewToolView: no Codex account at all', () => {
  const noAccount = (over: Partial<AccountsSnapshot> = {}) => snapshot({ accounts: [claudeMain, claudeHome], ...over }, { codex: { review: { ready: false } } })

  it("names this computer's own Codex sign-in by the folder main gives, and says it cannot review", () => {
    expect(view('codexReview', noAccount())).toMatchObject({
      disabled: true, warn: true,
      message: "Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in Accounts.",
      messageLink: { before: "Codex's own sign-in on this computer (~/.codex) cannot run reviews. Add a Codex account in ", after: '.' },
    })
  })

  it('uses the folder main names (CODEX_HOME, when set), never a fixed ~/.codex', () => {
    expect(view('codexReview', noAccount({ externalDefaults: [{ providerId: 'codex', home: '~/codex-alt' }] })).message)
      .toBe("Codex's own sign-in on this computer (~/codex-alt) cannot run reviews. Add a Codex account in Accounts.")
  })

  it('with no folder named by main, keeps the short line and the same link', () => {
    for (const externalDefaults of [[{ providerId: 'codex' as const }], []]) {
      const v = view('codexReview', noAccount({ externalDefaults }))
      expect(v.message, JSON.stringify(externalDefaults)).toBe('No Codex account can run reviews. Add a Codex account in Accounts.')
      expect(v.warn).toBe(true)
      expect(v.messageLink).toEqual({ before: 'No Codex account can run reviews. Add a Codex account in ', after: '.' })
    }
  })

  it("does not blame this computer's own sign-in when the app holds a Codex account that is only inactive", () => {
    // An app-added account made inactive, never made the reviewer: main picks
    // no reviewer (the default must be active), so it sends no account id. The
    // cause is that account, not ~/.codex: keep the short line and its link.
    const inactive = account({ id: 'acc-inactive', providerId: 'codex', identityId: 'id-work', lifecycle: 'inactive', isProviderDefault: false, isReviewerDefault: false })
    const v = view('codexReview', noAccount({ accounts: [inactive, claudeMain] }))
    expect(v).toMatchObject({ disabled: true, warn: true, reason: 'No account', message: 'No Codex account can run reviews. Add a Codex account in Accounts.' })
    expect(v.messageLink).toBeTruthy()
  })

  it('carries the whole line as plain text, whatever draws it, link or none', () => {
    const v = view('codexReview', noAccount())
    expect(`${v.messageLink!.before}Accounts${v.messageLink!.after}`).toBe(v.message)
  })

  it('leaves the Claude row alone: the same line as before, no link in it', () => {
    const claude = view('claudeReview', snapshot({}, { claude: { review: { ready: false } } }))
    expect(claude.message).toBe('No Claude account can run reviews right now.')
    expect(claude.messageLink).toBeUndefined()
    // Nor does the Codex row's other states grow a link: this computer's own
    // sign-in as a registered account keeps its own wording.
    const codex = view('codexReview', snapshot({ accounts: [local, claudeMain] }, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }))
    expect(codex.message).toBe('No Codex account can run reviews. Add a Codex account (a sign-in from ~/.codex cannot review).')
    expect(codex.messageLink).toBeUndefined()
  })
})

describe('reviewToolView: cleared reviewers', () => {
  it('on macOS after a cleared Claude reviewer, says reviews use the normal Claude sign-in and gives the notice', () => {
    const snap = snapshot({ reviewerNotices: [{ providerId: 'claude', message: 'On macOS only the normal sign-in can review.' }] })
    const v = view('claudeReview', snap, { platform: 'darwin' })
    expect(v).toMatchObject({ disabled: false, reviewer: { text: 'your normal Claude sign-in', suffix: null, changeable: false } })
    expect(v.notice).toBe('Your earlier Claude reviewer was cleared: on macOS only the normal Claude sign-in can be the Claude reviewer.')
    expect(view('codexReview', snap, { platform: 'darwin' }).notice).toBeNull()
  })

  it('gives a cleared Codex reviewer notice off macOS', () => {
    const snap = snapshot({ reviewerNotices: [{ providerId: 'codex', message: 'That account can no longer review here.' }] })
    expect(view('codexReview', snap).notice).toBe('Your earlier Codex reviewer was cleared. That account can no longer review here.')
    expect(view('claudeReview', snap).notice).toBeNull()
  })
})

// The tools master is the page's own (it dims and makes inert every row, and
// every switch keeps its position), so the rule is never asked about it: the
// only caller passed masterOn: true to get the rule's own answer, which left
// the rule's first branch unreachable and a trap for the next caller.
describe('reviewToolView: the tools master is not the rule\'s concern', () => {
  it('a review that cannot run says why whatever a caller passes for the master: the rule has no master branch', () => {
    const asked = (masterOn: boolean) => view('codexReview', snapshot({}, { codex: { enabled: false } }), { masterOn } as never)
    expect(asked(false)).toEqual(asked(true))
    expect(asked(false)).toMatchObject({ disabled: true, reason: 'Codex off', message: CODEX_OFF })
  })

  it('its context has no master field, and the page does not pass one', () => {
    const rule = readFileSync(resolve(__dirname, '../../../src/renderer/components/settings/CodeReviewTools.tsx'), 'utf8')
    expect(rule).not.toMatch(/masterOn/)
    const page = readFileSync(resolve(__dirname, '../../../src/renderer/components/AgentToolsPage.tsx'), 'utf8')
    expect(page).not.toMatch(/masterOn: true/)
  })
})

// 2.1.3-beta.39 (Agent tools page v2): a review that cannot run draws one short
// state word beside its disabled switch and keeps the full reason as the
// switch's hover title. The word comes from this closed list, chosen by the
// cause (a field of the view), never by reading the message.
describe('reviewToolView: the reason, a closed list', () => {
  it('the list is Checking, Codex off, Claude off, Not set up, No account, Unavailable', () => {
    expect([...REVIEW_REASONS]).toEqual(['Checking', 'Codex off', 'Claude off', 'Not set up', 'No account', 'Unavailable'])
  })

  it('every state a switch can be blocked in has a reason from the list, and a live one has none', () => {
    const blocked: Array<[string, ReturnType<typeof view>]> = [
      ['codex off', view('codexReview', snapshot({}, { codex: { enabled: false } }))],
      ['claude off', view('claudeReview', snapshot({}, { claude: { enabled: false } }))],
      ['checking', view('codexReview', null, { loaded: false })],
      ['unavailable', view('claudeReview', null)],
      ['not set up', view('codexReview', snapshot({}, { codex: { preference: 'undecided' } }))],
      ['no account', view('claudeReview', snapshot({}, { claude: { review: { ready: false } } }))],
      ['registry', view('codexReview', snapshot({ registry: { mode: 'recovery', reason: 'unreadable' }, accounts: [] }, { codex: { review: { ready: false } } }))],
      ['held account', view('codexReview', snapshot({}, { codex: { review: { ready: false, accountId: personal.id, source: 'reviewer-default' } } }))],
    ]
    for (const [name, v] of blocked) {
      expect(v.disabled, name).toBe(true)
      expect(REVIEW_REASONS, name).toContain(v.reason)
    }
    for (const tool of ['codexReview', 'claudeReview'] as const) {
      const live = view(tool)
      expect(live.disabled).toBe(false)
      expect(live.reason).toBeNull()
    }
  })

  it('the word follows the cause, not the words of the message: the same word for different messages, different words for similar ones', () => {
    // Two different messages, one cause (no account can review).
    const none = view('codexReview', snapshot({ accounts: [claudeMain] }, { codex: { review: { ready: false } } }))
    const another = view('codexReview', snapshot({}, { codex: { review: { ready: false, accountId: local.id, source: 'provider-default' } } }))
    expect(none.message).not.toBe(another.message)
    expect(none.reason).toBe(another.reason)
    // Two messages that both say the account list is not available, with
    // different causes' words: waiting for it, and it not coming.
    expect(view('codexReview', null, { loaded: false }).reason).toBe('Checking')
    expect(view('codexReview', null, { loaded: true }).reason).toBe('Unavailable')
  })
})
