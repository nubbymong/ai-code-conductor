// 2.1.3-beta.27 release copy (the user-facing surface sweep). The changelog guard
// checks only that CHANGELOG.md is in sync, so this pins what the beta's entry
// and the surfaces beside it must say, and must not keep:
//   - the entry is the Accounts page (it replaces the Account usage page), says
//     where each old place went in its warnings (the Account usage page, a
//     card's On machines lines, the Settings, Accounts rows, the links that
//     opened Settings, Accounts), carries beta.26's warnings forward, and ends
//     with the go-back line for beta.26;
//   - it names things the way the app does (Room, Weekly, Name; In use, Not in
//     use, Not usable now; In-app browser pane) and claims nothing a page
//     does not do (a Codex account shows its sign-in state, never a date; only
//     claude.ai has Open my artifacts);
//   - the surfaces beside it name the page as the app does: the training step's
//     rail trigger, PRIVACY.md's background-check sentence, the README and the
//     user guide's sign-in and conflict wording.
// beta26-release-copy.test.ts keeps what beta.26's own entry said; the two stale
// texts it held (the training trigger 'Account usage' and PRIVACY.md's "whether or
// not the Account usage page is open") are pinned here with the Accounts page.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))

const entry = changelog.find((e) => e.version === '2.1.3-beta.27')!
const previous = changelog.find((e) => e.version === '2.1.3-beta.26')!
const lines = entry.changes.map((c) => c.description)
const warnings = entry.warnings ?? []
const everything = [entry.highlights ?? '', ...warnings, ...lines].join('\n')
const line = (start: string): string => lines.find((l) => l.startsWith(start))!

describe('the 2.1.3-beta.27 changelog entry', () => {
  it('is in the changelog once, dated, with highlights and warnings, just above beta.26', () => {
    // It was the top entry when it shipped; beta28-release-copy.test.ts holds the top entry now.
    expect(changelog.indexOf(entry)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.27')).toHaveLength(1)
    expect(changelog.indexOf(previous)).toBe(changelog.indexOf(entry) + 1)
    expect(entry.date).toBe('2026-12-03')
    expect(entry.highlights).toContain('The Accounts page replaces the Account usage page.')
    expect(entry.highlights).toContain('Settings, Accounts no longer lists your accounts.')
    expect(warnings.at(-1)).toBe('To go back to 2.1.3-beta.26, download its installer from the GitHub releases page and run it over this version.')
  })

  it('has one feature for the page and one for the open line, and only the three change types', () => {
    expect(entry.changes[0].type).toBe('feature')
    expect(entry.changes[0].description.startsWith('A new Accounts page replaces the Account usage page.')).toBe(true)
    expect(entry.changes[1].type).toBe('feature')
    expect(entry.changes[1].description.startsWith('Open a line to see and change everything about that account in one place')).toBe(true)
    for (const c of entry.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('says where each old place went, in warnings', () => {
    const w = (start: string) => warnings.find((x) => x.startsWith(start))!
    // The Account usage page.
    expect(w('The Account usage page is now the Accounts page.')).toContain('the person icon on the left rail, now sits after Machines and is always shown, even with one account or none')
    expect(w('The Account usage page is now the Accounts page.')).toContain('the Rate limited countdown, the Most room line and the link to Tokenomics are on the new page')
    // Its cards' On machines lines.
    expect(w('A card\'s On machines lines')).toContain('are on the Machines page: open that machine\'s card and its Accounts list')
    // The Settings, Accounts rows.
    const rows = w('Settings, Accounts no longer lists your accounts.')
    expect(rows).toContain('its All, Active and Inactive filter and its Add account buttons are gone')
    expect(rows).toContain('Add account is at the top of that page')
    expect(rows).toContain('keeps the Providers card, Code reviews, where claude.ai sign-in and artifacts open, archived accounts with Restore, unfinished setups with Resume and Discard, and Resuming sessions')
    expect(rows).toContain('Its first line opens the Accounts page.')
    // The links that opened Settings, Accounts for an account.
    const links = w('Machines\' Manage button')
    expect(links).toContain('Insights\' Sign in again for a Codex account')
    // Code review's Accounts links (Settings, General, Built-in Tools) opened
    // Settings, Accounts at beta.26 and now dispatch app:openAccounts.
    expect(links).toContain('the Accounts links in Code review (Settings, General, Built-in Tools)')
    expect(read('src/renderer/components/SettingsPage.tsx')).toContain("<BuiltinToolsSection settings={settings} save={save} onOpenAccounts={() => window.dispatchEvent(new CustomEvent('app:openAccounts'))} />")
    expect(links).toContain('A notice about Codex itself, not set up or not checked, still opens Settings, Accounts.')
  })

  it('names the Code review link among the changes, and keeps the change lines off their warnings\' words', () => {
    expect(line('A launch notice about an account opens the Accounts page')).toContain('In Code review (Settings, General, Built-in Tools), Change in Accounts beside the account reviews use now opens the Accounts page')
    expect(read('src/renderer/components/settings/CodeReviewTools.tsx')).toContain('. Change in{\' \'}')
    expect(lines.some((l) => l.startsWith('Settings, Accounts now holds the Providers card'))).toBe(false)
    expect(lines.some((l) => l.startsWith('Open Accounts in a launch notice'))).toBe(false)
  })

  it('says Add account adds only Codex accounts on macOS', () => {
    expect(line('Add account is at the top of the Accounts page')).toContain('It is a menu when you can add both a Claude Code and a Codex account. On macOS, where Claude Code keeps one account, it adds Codex accounts only')
    expect(read('src/renderer/components/accounts/AccountsPage.tsx')).toContain("...(data.profiles.on && data.platform !== 'darwin' ? [PROFILES_PROVIDER] : []),")
  })

  it('lists the re-pointed messages as some of them, the Sentinel\'s as from the Account usage page', () => {
    const messages = line('Messages that sent you to Settings, Accounts')
    expect(messages).toContain('Messages that sent you to Settings, Accounts, or to a card on the Account usage page, for an account now name the Accounts page. Among them:')
    for (const m of ['a tab on another machine whose account needs attention on this computer', 'the Sentinel\'s messages about its analysis account', 'the refusal to restore or sign in again the Codex sign-in already on this computer']) expect(messages, m).toContain(m)
    expect(messages).not.toContain('the Sentinel\'s signed-out message')
    expect(read('src/main/remote-helper/host-accounts.ts')).toContain('needs attention on this computer, so this tab started nothing. Open the Accounts page')
    expect(read('src/main/sentinel/index.ts')).toContain('or add a Codex account on the Accounts page with Add account')
    expect(read('src/main/providers/core/accounts-service.ts')).toContain('Add a ${name} account on the Accounts page instead.')
  })

  it('names every surface the sweep moved, the page tab included', () => {
    const sweep = line('The Feature Guide has an Accounts card')
    expect(sweep).toContain('the page\'s tab reads Accounts')
    for (const s of ['Hello Codex', 'the What\'s New feature pages', 'PRIVACY.md']) expect(sweep, s).toContain(s)
    expect(read('src/renderer/page-tab-meta.tsx')).toContain("accounts: { label: 'Accounts'")
  })

  it('carries beta.26\'s warnings forward, each as it was, and drops only its go-back line', () => {
    const carried = (previous.warnings ?? []).filter((x) => !x.startsWith('To go back to '))
    expect(carried.length).toBeGreaterThanOrEqual(7)
    for (const x of carried) expect(warnings, x).toContain(x)
    expect(warnings.filter((x) => x.startsWith('To go back to '))).toHaveLength(1)
    expect(warnings.some((x) => x.includes('2.1.3-beta.25'))).toBe(false)
    // None of the carried warnings names the page that went.
    for (const x of carried) expect(x).not.toContain('Account usage')
  })

  it('keeps to plain public words', () => {
    expect(everything).not.toMatch(/—/)
    expect(everything).not.toMatch(/#\d/)
    expect(everything).not.toMatch(/\bCodex tab\b/)
    expect(everything).not.toMatch(/GHSA|planning|advisory/i)
    expect(everything).not.toMatch(/Usage page/)
  })

  it('names the sort, the groups, the rail button and the browser pane as the app does', () => {
    const page = line('A new Accounts page replaces the Account usage page.')
    // The three sorts beta.27 shipped, by their labels then; the Sort control
    // went with the 2.1.3-beta.31 dashboard (#534), so the released line is
    // held to its own words.
    for (const label of ['Room', 'Weekly', 'Name']) expect(page, label).toContain(label)
    expect(page).toContain('sort by Room, Weekly or Name')
    expect(page).toContain('Lines are grouped In use, Not in use and Not usable now.')
    const grid = read('src/renderer/utils/accountUsageGrid.ts')
    // "Not in use" is "Available" since the 2.1.3-beta.31 dashboard (#534).
    for (const title of ['In use', 'Available', 'Not usable now']) expect(grid, title).toContain(`'${title}'`)
    // The rail: Accounts sits after Machines (SidebarNav.tsx), whatever the platform or the account count.
    const nav = read('src/renderer/components/sidebar/SidebarNav.tsx')
    expect(nav.indexOf("label: 'Machines'")).toBeGreaterThan(-1)
    expect(nav.indexOf("label: 'Accounts'")).toBeGreaterThan(nav.indexOf("label: 'Machines'"))
    expect(page).toContain('after Machines, is always there: with one account, with none, and on macOS')
    const pane = line('An account that chose the in-app browser pane for its claude.ai sign-in')
    expect(pane).toContain('The choice is now called In-app browser pane, where it read Internal browser pane.')
    expect(read('src/shared/account-web-session.ts')).toContain("'internal-pane': 'In-app browser pane'")
  })

  it('claims no more than the page does', () => {
    const page = line('A new Accounts page replaces the Account usage page.')
    // A Codex account's sign-in is a state, never a date (ledger.ts codexSignInCell).
    expect(page).toContain('its sign-in (for Claude Code, the date it must be signed in again by)')
    expect(page).not.toContain('when it must be signed in again')
    // Only a claude.ai session has Open my artifacts (SignInLayers.tsx).
    const open = line('Open a line to see and change everything about that account in one place')
    expect(open).toContain('and, for claude.ai, Open my artifacts for its web session')
    expect(open).toContain('One line is open at a time, a single account\'s line is open already, and Escape closes it.')
    // Each menu item is offered only when it applies.
    expect(line('Each line\'s menu')).toContain('each only when it applies')
    // The claude.ai Sign in waits with a hover note, not a line of its own.
    expect(line('While one account\'s claude.ai sign-in runs')).toContain('its hover text says another sign-in is in progress')
    // Only Codex has This is still my account on its line.
    expect(line('Everything an account row in Settings, Accounts did')).toContain('A Codex account\'s holds Check sign-in, and This is still my account once Codex has blocked a sign-in.')
  })
})

describe('the surfaces beside the entry name the Accounts page', () => {
  it('the guided tour step for the rail trigger names the page as the rail does', () => {
    const step = trainingSteps.find((s) => s.howToTrigger?.some((t) => t.value === 'Click the person icon on the left rail'))!
    expect(step.howToTrigger!.find((t) => t.value === 'Click the person icon on the left rail')!.label).toBe('Accounts')
    // The Providers step's first trigger says what Settings, Accounts is for now.
    const providers = trainingSteps.find((s) => s.id === 'provider-accounts')!
    expect(providers.howToTrigger!.find((t) => t.value === 'Settings -> Accounts (the Providers card)')!.label).toBe('Providers')
    expect(providers.howToTrigger!.some((t) => t.label === 'Open' && t.value === 'Settings -> Accounts')).toBe(false)
  })

  it('has an Accounts card in the Feature Guide, and every surface names the page Accounts', () => {
    const card = trainingSteps.find((s) => s.id === 'accounts')!
    expect(card.title).toBe('Accounts')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toContain('Account usage page')
    for (const t of TIPS_LIBRARY) expect(JSON.stringify(t.variants), t.id).not.toContain('Account usage page')
    for (const file of ['src/renderer/training-steps.ts', 'src/renderer/components/GuidedTour.tsx', 'src/renderer/onboarding/hello-codex.ts', 'src/renderer/onboarding/showcase-pages.ts', 'src/renderer/onboarding/WhatsNewV2Step.tsx', 'README.md', 'PRIVACY.md', 'docs/USER_GUIDE.md']) {
      expect(read(file), file).not.toContain('Account usage page')
    }
  })

  it('PRIVACY.md names the Accounts page in the background-check sentence and the network table', () => {
    const privacy = read('PRIVACY.md')
    expect(privacy).toContain('The Codex usage check runs only as part of the app\'s background check of idle accounts, whether or not the Accounts page is open, and an account with a session open or an API key is never checked.')
    expect(privacy).not.toContain('whether or not the Account usage page is open')
    expect(privacy).toContain('Opening the Accounts page sends nothing.')
    expect(privacy).toContain('For the Accounts page: only in the app\'s slow background check')
    expect(privacy).not.toMatch(/Account usage page/)
  })

  it('the README says a Codex account\'s sign-in has no date, and the user guide says where the name and colour conflict shows', () => {
    const readme = read('README.md')
    // 2.1.3-beta.31 (planning #534): the dashboard's line has no web sign-in
    // column; the claude.ai or chatgpt.com sign-in is in the details.
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    expect(readme).toContain('with its usage, the hours to its reset and its sign-in, grouped In use, Available and Not usable now, and in each group in the order of its week.')
    expect(readme).not.toContain('with its usage, when it must sign in again and its claude.ai')
    const guide = read('docs/USER_GUIDE.md')
    expect(guide).toContain('the top of the Accounts page shows both and lets you pick one')
    expect(guide).not.toContain('its line on the Accounts page shows both')
  })
})
