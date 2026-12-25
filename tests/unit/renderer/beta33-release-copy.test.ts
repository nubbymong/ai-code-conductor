// 2.1.3-beta.33 release copy (the surface sweep before the cut). The changelog
// guard checks only that CHANGELOG.md is in sync, and the release-copy tests of
// earlier betas pin what each surface must still say; this pins what beta.33
// took away and put in:
//   - the changelog: the top entry, what each lane changed as a user sees it,
//     and its own warnings, the rest of beta.32's carried in one line (the
//     VM review of the candidate, finding 2: 27 restated warnings pushed
//     the update screen two screens down);
//   - the Feature Guide and Ask Conductor: Switch account v3, the status
//     line's account, the tab order and the header's groups, the re-attach
//     lamps, the one-row footer, the GitHub group, the carried journals, and
//     the known issues with their workarounds (a Mac you added takes no
//     picture yet; the canvas cannot open a remote file by its path; a
//     machine not read yet);
//   - the tips: one for Switch account, the Memory search said as it is, the
//     carry question's answers, the Services dot, GitHub's Configure;
//   - the cards, the README, the user guide and the strays: no surface names
//     a part v8 took away (the GitHub button over the terminal, the amber
//     Services pill, the docked Ask Conductor pill), and no tip, card, guide,
//     README or Feature Guide text names the beta.32 Accounts card's usage
//     mark, its rails, its 7-day spark or its 8-day window (one expression,
//     BETA32_ACCOUNTS_CARD, on all five); the Accounts details are said as v2
//     draws them, in the Feature Guide, the Account usage tip and the README;
//     Services is named one way;
//   - the review round of the sweep: the Ungrouped heading's lost Close, the
//     machine bar's Check, and the Electron the entry names, tied to
//     package.json from the cut on.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const tips = TIPS_LIBRARY.map((t) => flat(JSON.stringify(t.variants))).join('\n')
const tipText = (id: string): string => flat(JSON.stringify(TIPS_LIBRARY.find((t) => t.id === id)!.variants))
const cards = trainingSteps.map((s) => flat(JSON.stringify(s))).join('\n')
const card = (id: string): string => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)!))
// What the beta.32 Accounts card had and lane V2's v2 card does not: the usage
// mark, two rails, the 7-day spark and the 8-day window, and the details line
// "each with its dot, how much is used". One expression, used on every surface.
const BETA32_ACCOUNTS_CARD = /usage mark|two rails|last 7 days of use|over the last 8 days|each with its dot, how much is used/

const entry = changelog.find((e) => e.version === '2.1.3-beta.33')
const entryText = (): string => [entry?.highlights ?? '', ...(entry?.warnings ?? []), ...(entry?.changes ?? []).map((c) => c.description)].join('\n')

describe('the 2.1.3-beta.33 changelog entry', () => {
  it('is dated, with highlights and warnings, above beta.32 (under beta.34)', () => {
    // 2.1.3-beta.34 (freeze tracking): the beta.34 entry is on top now, with
    // this one under it; this pins the order, not the place, as beta.32's
    // test does since beta.33.
    expect(entry).toBeDefined()
    expect(changelog.indexOf(entry!)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.33')).toHaveLength(1)
    expect(changelog[changelog.indexOf(entry!) + 1]?.version).toBe('2.1.3-beta.32')
    expect(entry!.date).toBe('2026-12-10')
    expect(entry!.highlights).toContain('Built on Electron 45 (Chromium 156, Node 24).')
    expect(entry!.warnings?.length ?? 0).toBeGreaterThan(0)
    expect(entry!.changes.length).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('package.json and its lockfile carry a version the changelog has', () => {
    // 2.1.3-beta.34's version commit moved package.json on: as beta.32's test did at
    // beta.33's cut, this one now asks only for a version the changelog has.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })

  it('keeps the Electron it shipped with, and the README and a later entry name the one package.json pins now', () => {
    // 2.1.3-beta.40 (lane ELEC40, issue #816) went back from 45 to 44: this entry is
    // what beta.33 shipped and stays; the README says what the app is built on now,
    // and a later entry tells a reader of the move.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string, devDependencies: Record<string, string> }
    const pinned = /^\D*(\d+)\./.exec(pkg.devDependencies.electron ?? '')?.[1]
    const said = /Built on Electron (\d+) \(/.exec(entry?.highlights ?? '')?.[1]
    expect(said).toBe('45')
    expect(pinned).toBeDefined()
    expect(/Electron (\d+) with a frameless/.exec(read('README.md'))?.[1]).toBe(pinned)
    const later = changelog.slice(0, changelog.indexOf(entry!))
    const moved = later.filter((e) => e.changes.some((c) => new RegExp(`Electron ${pinned}\\b`).test(c.description)))
    if (pinned !== said) expect(moved.map((e) => e.version)).toContain('2.1.3-beta.40')
  })

  it('says each lane\'s change as a user sees it', () => {
    const t = entryText()
    // L8 and V1: Switch account v3, opened from the status line too
    expect(t).toContain('Not in use first and then In use, each with the least used of its week at the top')
    expect(t).toContain('Carry conversation, New conversation and Cancel')
    expect(t).toContain('Pressing the account at the far left of a session\'s status line opens that dialog too.')
    // V2: the Accounts page v2 and the one band rule
    expect(t).toContain('The Accounts page shows each account as one pie of its week')
    expect(t).toContain('green under 50%, amber from 50%, red from 90%')
    // SB: the sidebar v8, the overflow search and the compact view
    expect(t).toContain('Search is there only while the list is longer than the panel')
    expect(t).toContain('Compact view, ticked in the sidebar\'s right-click menu or switched on as Compact sidebar in Settings, General')
    // V3: the title bar, the tab header, the order, the footer, the overlay's Escape
    expect(t).toContain('Services and Sentinel together under the app\'s logo')
    expect(t).toContain('The GitHub button over the corner of the terminal is gone.')
    expect(t).toContain('Ctrl+1 to 9 and Ctrl+Tab follow the same order.')
    expect(t).toContain('what does not fit folds into +N')
    expect(t).toContain('so Escape closes it however you opened it')
    // V1: the re-attach lamps
    expect(t).toContain('Restart on the status line reads Restarting until then.')
    // V4, V5 and DB
    expect(t).toContain('Copy buttons on claude.ai now work in an account\'s browser pane and its Artifacts window.')
    expect(t).toContain('keeps background workflows resumable')
    expect(t).toContain('Built on Electron 45 (Chromium 156, Node 24). Dependency updates include this round\'s security fixes.')
  })

  it('keeps its own warnings, with the carry question\'s new answers and the way back to beta.32', () => {
    const w = (entry?.warnings ?? []).join('\n')
    expect(w).toContain('Switch Account asks first: Carry conversation, or New conversation; if you carry it, choose Copy to the account and continue')
    expect(w).not.toContain('Switch Account now asks first whether to carry the conversation or start a new one')
    expect(w).toContain('To go back to 2.1.3-beta.32, download its installer from the GitHub releases page and run it over this version.')
    expect(w).not.toContain('To go back to 2.1.3-beta.31')
    expect(w).toContain('Image paste and Snap into a tab through the session helper on a Mac you added are not available yet')
    expect(w).toContain('The Agent Canvas cannot open a page by its file path for a session on another machine')
    expect(entry!.warnings!.at(-1)).toMatch(/^To go back to 2\.1\.3-beta\.32, /)
  })

  it('carries the rest of beta.32\'s warnings in one line, repeats none of them, and beta.32 keeps them all (VM review, finding 2)', () => {
    const own = entry?.warnings ?? []
    const previous = changelog.find((e) => e.version === '2.1.3-beta.32')!
    const before = previous.warnings ?? []
    // One line names the release whose warnings still apply, just before the way back.
    expect(own.at(-2)).toBe('The other warnings of 2.1.3-beta.32 still apply.')
    // Not one of beta.32's sentences again: the box is this release's own.
    for (const x of before) expect(own, x.slice(0, 60)).not.toContain(x)
    expect(own.length).toBeLessThanOrEqual(10)
    // Nothing is lost: beta.32's entry still has all 22, the PowerShell one among them.
    expect(before).toHaveLength(22)
    expect(before.join('\n')).toContain('On Windows, a Claude Code tab now starts without PowerShell when Claude Code is the native install.')
  })

  // The review of the VM review's fixes: the tab chords now belong to the app
  // from a terminal, so a program there no longer gets those keys, and the
  // first-open focus of a restored tab changes where the keys go.
  it('says the tab chords switch tab from inside a terminal, what the terminal no longer gets, and the restored tab\'s keyboard', () => {
    const own = entry?.warnings ?? []
    expect(own[0]).toContain('They also switch tab from inside a terminal, so a program in a terminal no longer receives Ctrl+3 to Ctrl+8 (the Escape and other control keys they type) or Ctrl+Tab.')
    const fix = (entry?.changes ?? []).filter((c) => c.type === 'fix').map((c) => c.description).join('\n')
    expect(fix).toContain('Ctrl+1 to 9 and Ctrl+Tab switch tab from inside a terminal too')
    expect(fix).toContain('After a restart and Resume, the first time you open a restored tab its terminal has the keyboard.')
  })

  it('warns that the Ungrouped heading in Running lost its Close, with the ways that are left', () => {
    // Lane SB (mockup v8) drew the heading plain: UngroupedSessionsHeader.tsx passes no Close.
    const w = (entry?.warnings ?? []).join('\n')
    expect(w).toContain('The Ungrouped heading in Running no longer has Close.')
    expect(w).toContain('Close session in a card\'s right-click menu or the tab\'s close button, or Ctrl+click several cards (Cmd+click on a Mac) and press Close All.')
  })

  it('has no em dash and no Markdown', () => {
    expect(entryText()).not.toContain(String.fromCharCode(0x2014))
    expect(entryText()).not.toMatch(/\*\*|`/)
  })
})

describe('the Feature Guide and what Ask Conductor knows', () => {
  it('says Switch account: one list, the two groups, least used first, and Sign in, opened from the status line too', () => {
    // 2.1.3-beta.44: the menu's list and the dialog behind it are one list,
    // and the two questions are one.
    const a = section('accounts')
    expect(a).toContain('Switch account is one list, opened at what you pressed: the account at the far left of a session\'s status line')
    expect(a).toContain('in two groups, Not in use first and then In use, each with the least used of its week at the top')
    expect(a).toContain('Carry conversation (Claude Code then asks whether to copy it')
    expect(a).not.toContain('Other accounts')
    expect(a).not.toContain('from the account pill, which sits at the far left')
    expect(section('statusline')).toContain('the account, kept at the far left (press it for Switch account)')
    expect(knowledge).not.toContain('Carry this conversation')
    expect(knowledge).not.toContain('one that is not signed in opens the same notice')
    // 2.1.3-beta.44: a start on an account not signed in on the machine opens
    // that same list, with no button of the old notice's.
    const m = section('machines')
    expect(m).toContain('If that account is not signed in on the machine, nothing starts and the Switch account list opens: Sign in beside that account (the tab starts once it is signed in;')
    expect(m).toContain('a press on another account that is signed in there starts the tab on it, and closing the list starts nothing.')
    expect(knowledge).not.toContain('Use this account')
    // The known issue of the update's Machines page says that list too, and
    // Adopt is offered from the Accounts page only, with its one next step.
    const k = section('known-issues')
    expect(k).toContain('its tab says so, and the Switch account list opens, with Sign in beside that account (the tab starts once it is signed in there).')
    expect(k).not.toContain('a notice asks how to go on, with Sign in on that machine')
    expect(k).not.toContain('press Sign in on that notice')
    expect(k).not.toContain('sign the account in from its machine\'s Accounts on the Machines page')
    expect(m).toContain('After Adopt, restart a tab on that account.')
    expect(knowledge).not.toContain('From a refused start, Restart the tab')
    expect(knowledge).not.toContain('From a Switch Account notice')
  })

  it('says the Accounts card and its details as v2 draws them, with no part v2 took away', () => {
    const a = section('accounts')
    expect(a).toContain('A card has the account\'s name with its role (Primary, or a provider\'s Default), its sessions, one pie of its week with the share used beside it (a red 5h mark follows it only while the 5-hour window is used up and the week is not)')
    expect(a).toContain('Usage, with each limit it reports as a pie with its share used and the hours to its reset as one number (the 5-hour one only while it is used up and the week is not)')
    expect(knowledge).not.toMatch(BETA32_ACCOUNTS_CARD)
    // The details hide the 5-hour limit unless it is the blocker (UsageCell.tsx
    // barBuckets), so no sentence says they show every limit.
    expect(a).toContain('Its details show each limit the account reports (the 5-hour one only while it is used up and the week is not), each as a pie')
    expect(a).not.toContain('show every limit')
  })

  it('says the carried conversation keeps its workflow journals, in the section and in the known issue', () => {
    expect(section('accounts')).toContain('the app copies the conversation\'s workflow journals there, so a workflow started before the switch still resumes by its run id')
    expect(section('known-issues')).toContain('the app copies the conversation\'s workflow journals there, so a workflow started before the switch still resumes by its run id')
  })

  it('says the tab order, the header\'s groups, the re-attach lamps and the one-row footer', () => {
    const s = section('sessions')
    expect(s).toContain('The tabs follow the sidebar\'s order, as it changes')
    expect(s).toContain('Ctrl+1 to 9 and Ctrl+Tab follow the same order')
    expect(s).toContain('A tab\'s header is one row of groups, each led by its logo')
    expect(s).toContain('its tab and its header show its lamp as a ring and its card shows grey dots')
    expect(section('statusline')).toContain('The strip is one row that never wraps: what does not fit folds into +N')
  })

  it('says the title bar\'s groups and GitHub\'s group in the header', () => {
    expect(section('services')).toContain('Services and Sentinel together under the app\'s logo')
    expect(section('services')).toContain('The bar is not tinted during an outage')
    expect(section('github')).toContain('GitHub is the last group in each tab\'s header')
    expect(section('github')).toContain('Configure GitHub for this session')
  })

  it('has the known issues with their workarounds: a Mac tried whole on an Apple silicon Mac with macOS 26 only (it took no picture in beta.33), the canvas and a remote file path, a machine not read yet', () => {
    const k = section('known-issues')
    // Lane MACP41 (2.1.3-beta.42): a Mac takes pictures now; the issue is how far a whole paste there was tried (an Apple silicon Mac with macOS 26, in CI).
    expect(k).toContain('Image paste into a tab on a Mac you added was tried whole on an Apple silicon Mac with macOS 26 only.')
    expect(k).not.toContain('Image paste into a tab on a Mac you added is not available yet.')
    expect(k).toContain('Workaround: restart the tab; if a paste still does not work, copy the picture to that Mac another way (a shared folder, AirDrop or scp), then type its path in the prompt')
    expect(k).not.toContain('For a Mac there is no workaround yet')
    expect(k).toContain('The Agent Canvas cannot open a page by its file path for a session on another machine')
    expect(k).toContain('Workaround: ask the agent to send the page itself, as the html of canvas_render (the whole document inline) instead of its htmlPath.')
    expect(k).toContain('its rows say Not read when you point at them')
    // The card has Check only while it reads Needs Check (machines/Cards.tsx);
    // the bar's Check, beside Last seen, is always there (machines/Bars.tsx).
    expect(k).toContain('Workaround: on the Machines page, click that machine\'s card to open its bar and press Check beside Last seen (or Check on the card itself while it reads Needs Check), then open Switch account again.')
    expect(k).not.toContain('press Check on that machine\'s card on the Machines page')
  })

  it('keeps the guide\'s rules: no em dash', () => {
    expect(knowledge).not.toContain(String.fromCharCode(0x2014))
  })
})

describe('the tips', () => {
  it('has a tip for Switch account from the status line, and the v8 sidebar\'s two', () => {
    // 2.1.3-beta.43 (the tips): the two tips on switching an account are one.
    expect(tipText('tip.multi-account')).toContain('Click the **account** at the left of a session\'s status line or in its header')
    // 2.1.3-beta.44: one list, so a tab on a machine has no second list behind it.
    expect(tipText('tip.switch-account-helper-tab')).toContain('One not signed in on that machine has Sign in')
    expect(tipText('tip.switch-account-helper-tab')).not.toContain('Other accounts')
    // 2.1.3-beta.44: the list holds every account, so the tip on a remote
    // session's account tools no longer says it lists the signed in ones.
    expect(tipText('tip.ssh-account-tools')).toContain('Switch account, which lists every account, with Sign in beside one that is not signed in on that machine.')
    expect(tips).not.toContain('lists the accounts signed in on that machine')
    expect(tipText('tip.sidebar-search')).toContain('press **Search** and type part of a name')
    expect(tipText('tip.sidebar-compact')).toContain('Right-click the sidebar and tick **Compact view**')
  })

  it('says the Accounts card as v2 draws it, with no usage mark in any tip', () => {
    expect(tipText('tip.accounts-page-line')).toContain('A card\'s pie shows how much of the week is used, and a red 5h mark means the 5-hour limit is used up.')
    expect(tips).not.toMatch(BETA32_ACCOUNTS_CARD)
    expect(tipText('tip.account-usage-reuse')).not.toContain('show every limit')
  })

  it('says the Memory search as it is: file names, not the text', () => {
    // 2.1.3-beta.34 (lane MB): the Memory page v2's search finds a file by its name only.
    expect(tipText('tip.memory-visualiser')).toContain('Search finds any file by name.')
    expect(tips).not.toContain('Full-text search spans the whole store')
  })

  it('says the carry question\'s answers, the dialog for a machine, the Services dot and GitHub\'s Configure', () => {
    expect(tipText('tip.switch-account-carry')).toContain('**Carry conversation**')
    expect(tipText('tip.switch-account-carry')).toContain('New conversation')
    expect(tipText('tip.switch-account-helper-tab')).not.toContain('a notice offers')
    expect(tipText('tip.services-panel')).not.toContain('point at it for which')
    expect(tipText('tip.github.session-enable')).not.toContain('collapsed rail')
    expect(tipText('tip.github.session-enable')).toContain('**GitHub** group in its tab header')
  })
})

describe('the cards, the README and the strays', () => {
  it('no card names the GitHub button over the terminal, the amber Services pill, the old carry answers or the beta.32 usage mark', () => {
    expect(card('github-sidebar')).not.toContain('GitHub button on the session')
    expect(card('settings')).not.toContain('The pill turns amber')
    expect(card('machines')).toContain('**Carry conversation** or start a **New conversation**')
    expect(card('machines')).not.toContain('a notice offers a way on')
    expect(card('accounts')).toContain('one pie of its week and the share used beside it')
    expect(cards).not.toMatch(BETA32_ACCOUNTS_CARD)
    expect(card('multi-account')).toContain('**Switch account** moves a running session to another account')
  })

  it('the README says the Services dot, GitHub\'s group, the Memory search, and marks the owed sidebar shot', () => {
    const r = read('README.md')
    // The Electron it names is package.json's (the case above reads both).
    expect(r).toMatch(/Electron \d+ with a frameless, sandboxed renderer/)
    expect(r).not.toContain('The pill turns amber')
    // Moved (STAT40, 2.1.3-beta.40): the README says the lost-machine part of the title bar in place of an amber dot.
    expect(r).toContain('A machine you added that is unreachable shows in the title bar, with its session, only while a tab is open on it or a session you left running waits for it.')
    expect(r).toContain('opened from the GitHub group in each tab\'s header')
    expect(r).not.toContain('Full-text search runs across everything.')
    // The Accounts details as v2 draws them: a pie and whole hours, the 5-hour
    // limit only while it is the blocker; no "in 2h 14m", no "every limit".
    expect(r).toContain('Click a card for its details in the right bar: each limit it reports as a pie with its share and the hours to its reset as one number (the 5-hour one only while it is used up and the week is not), with the exact day and time when you point at it')
    expect(r).not.toContain('in 2h 14m')
    expect(r).not.toContain('every limit the account reports')
    expect(r).not.toMatch(BETA32_ACCOUNTS_CARD)
    expect(r).toContain('<!-- Screenshot owed (2.1.3-beta.33 surface sweep): shot-sidebar.png shows the beta.32 sidebar.')
  })

  it('names Services one way: no Services pill in a tip, a card, the Feature Guide, the README or the user guide', () => {
    const p = TIPS_LIBRARY.find((t) => t.id === 'tip.services-panel')!.variants.primary
    expect(p.shortText).toBe('Services shows what runs in the background')
    expect(p.shortText.length).toBeLessThan(60)
    expect(card('machines')).toContain('Title bar -> Services (first group) -> the machine\'s card')
    expect(card('settings')).toContain('Services (first group)')
    expect(section('services')).toContain('Services is a dot, with a word such as Down when one is needed')
    const surfaces: ReadonlyArray<readonly [string, string]> = [['tips', tips], ['cards', cards], ['Feature Guide', knowledge], ['README', read('README.md')], ['user guide', read('docs/USER_GUIDE.md')]]
    for (const [name, text] of surfaces) expect(text, name).not.toContain('Services pill')
  })

  it('the user guide says the Services dot, the v2 Accounts card and the carry question\'s answers', () => {
    const g = read('docs/USER_GUIDE.md')
    // Moved (STAT40, 2.1.3-beta.40): the guide says the title bar's machine part in place of an amber dot.
    expect(g).toContain('and Services in the title bar reads **Down** in red; a machine that needs you has **Reconnect**. While a tab is open on it, the title bar also shows the machine')
    expect(g).not.toContain('point at it for which card')
    expect(g).toContain('in its harness pill, one pie of its week with the share used beside it (a red **5h** mark only while the 5-hour window is used up and the week is not)')
    expect(g).not.toMatch(BETA32_ACCOUNTS_CARD)
    expect(g).toContain('asks first: **Carry conversation** (Claude Code then asks whether to copy it to the other account')
    expect(g).toContain('or **New conversation**. **Cancel** changes nothing.')
    expect(g).not.toContain('**Carry this conversation**')
  })

  it('the Ask Conductor card is not called a pill, in the showcase or in the bottom bar\'s comment', () => {
    expect(read('src/renderer/onboarding/showcase-pages.ts')).toContain("em: 'Ask Conductor', post: ' card at the foot of the sidebar.'")
    expect(read('src/renderer/components/BottomBar.tsx')).not.toContain('docked pill')
  })
})
