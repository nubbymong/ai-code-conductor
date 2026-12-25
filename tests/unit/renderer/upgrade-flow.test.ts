// The deterministic first-run / what's-new rule.
//
// The rule it replaces was `lastSeen !== changelog[0].version`, which could not
// distinguish a fresh install from an upgrade and only ever showed the single
// newest entry — so someone going 2.0.0 → 2.1.0 saw one release's notes and not
// the fourteen in between.

import { describe, it, expect } from 'vitest'
import * as UF from '../../../src/renderer/onboarding/upgrade-flow'
import * as VO from '../../../src/shared/version-order'
import * as WN from '../../../src/renderer/onboarding/WhatsNewV2Step'

const { decideUpgradeFlow, entriesSince, bootWhatsNewSurface, seenVersionFor, lastRunVersionOf } = UF
const { compareVersions, crossedReleaseLine, releaseLine } = VO
// Read off the module object, so a run against a build without them fails on
// the assertion rather than on the import.
const { sectionsFor } = WN as any
const { whatsNewAnchorFor, lastFinalBefore, newSince } = UF as any
const { finalRelease } = VO as any
const ALL_SECTIONS: any[] = (WN as any).WHATS_NEW_SECTIONS ?? []

describe('compareVersions', () => {
  it('orders the release tuple', () => {
    expect(compareVersions('2.1.0', '2.0.0')).toBeGreaterThan(0)
    expect(compareVersions('2.0.9', '2.1.0')).toBeLessThan(0)
    expect(compareVersions('1.5.45', '1.5.44')).toBeGreaterThan(0)
    expect(compareVersions('2.1.0', '2.1.0')).toBe(0)
  })

  it('orders prereleases numerically, not as text', () => {
    // The bug a naive string compare produces: '2' > '14'.
    expect(compareVersions('2.1.0-beta.14', '2.1.0-beta.2')).toBeGreaterThan(0)
    expect(compareVersions('2.1.0-beta.9', '2.1.0-beta.10')).toBeLessThan(0)
  })

  it('ranks rc above beta, and a final release above both', () => {
    // docs/versioning.md: both ride the beta channel, rc outranks beta, final
    // outranks rc.
    expect(compareVersions('2.1.0-rc.1', '2.1.0-beta.14')).toBeGreaterThan(0)
    expect(compareVersions('2.1.0', '2.1.0-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('2.1.0', '2.1.0-beta.1')).toBeGreaterThan(0)
  })

  it('tolerates a v prefix and surrounding whitespace', () => {
    expect(compareVersions('v2.1.0', '2.1.0')).toBe(0)
    expect(compareVersions(' 2.1.0 ', '2.1.0')).toBe(0)
  })

  it('treats an unparseable version as the oldest thing there is', () => {
    // Fail toward showing too much rather than silently showing nothing.
    expect(compareVersions('garbage', '2.1.0')).toBeLessThan(0)
    expect(compareVersions('2.1.0', '')).toBeGreaterThan(0)
    expect(compareVersions('garbage', 'nonsense')).toBe(0)
  })
})

describe('releaseLine / crossedReleaseLine', () => {
  it('reads the major.minor line', () => {
    expect(releaseLine('2.1.0-beta.14')).toBe('2.1')
    expect(releaseLine('2.0.0')).toBe('2.0')
  })

  it('crosses on a minor bump but not within one', () => {
    expect(crossedReleaseLine('2.0.5', '2.1.0')).toBe(true)
    expect(crossedReleaseLine('2.1.0-beta.13', '2.1.0-beta.14')).toBe(false)
    expect(crossedReleaseLine('2.1.0-rc.1', '2.1.0')).toBe(false)
    expect(crossedReleaseLine('1.5.45', '2.0.0')).toBe(true)
  })

  it('counts an unreadable origin as a crossing', () => {
    expect(crossedReleaseLine('', '2.1.0')).toBe(true)
  })
})

describe('decideUpgradeFlow', () => {
  it('a fresh install gets the tour and NO what is new', () => {
    const d = decideUpgradeFlow({ currentVersion: '2.1.0' })
    expect(d).toMatchObject({ kind: 'first-install', showTour: true, showWhatsNew: false })
    expect(d.reason).toBe('no-stored-version')
  })

  it('an unchanged version shows nothing at all', () => {
    const d = decideUpgradeFlow({ lastSeenVersion: '2.1.0', currentVersion: '2.1.0' })
    expect(d).toMatchObject({ kind: 'nothing', showTour: false, showWhatsNew: false })
  })

  it('does not re-fire on a formatting difference alone', () => {
    // A stored 'v2.1.0' is the same release as '2.1.0'; a string compare would
    // show the modal on every single launch.
    expect(decideUpgradeFlow({ lastSeenVersion: 'v2.1.0', currentVersion: '2.1.0' }).kind).toBe('nothing')
  })

  it('crossing a release line shows what is new AND re-runs the tour', () => {
    // The owner's ask in one case: 2.0 users must walk the tour again on 2.1.
    const d = decideUpgradeFlow({ lastSeenVersion: '2.0.0', currentVersion: '2.1.0' })
    expect(d).toMatchObject({ kind: 'upgrade', showTour: true, showWhatsNew: true })
    expect(d.reason).toBe('crossed-line')
  })

  it('moving within a line shows what is new only', () => {
    const d = decideUpgradeFlow({ lastSeenVersion: '2.1.0', currentVersion: '2.1.1' })
    expect(d).toMatchObject({ kind: 'upgrade', showTour: false, showWhatsNew: true })
    expect(d.reason).toBe('within-line')
  })

  it('beta testers re-walk the tour on every version', () => {
    const d = decideUpgradeFlow({
      lastSeenVersion: '2.1.0-beta.13',
      currentVersion: '2.1.0-beta.14',
      channel: 'beta',
    })
    expect(d).toMatchObject({ showTour: true, showWhatsNew: true })
    expect(d.reason).toBe('beta-channel')
  })

  it('a stable user moving between patches does NOT get the tour', () => {
    const d = decideUpgradeFlow({
      lastSeenVersion: '2.1.0-beta.13',
      currentVersion: '2.1.0-beta.14',
      channel: 'stable',
    })
    expect(d.showTour).toBe(false)
  })

  it('still shows notes after a downgrade', () => {
    // A tester dropping back a build changed what they are running; showing the
    // notes for it beats showing nothing.
    const d = decideUpgradeFlow({ lastSeenVersion: '2.1.0', currentVersion: '2.0.0' })
    expect(d.showWhatsNew).toBe(true)
  })
})

describe('entriesSince', () => {
  // Deliberately in the real changelog's DATE order, which is not semver order:
  // 2.0.0 shipped before its own -beta.5 and -rc.2 entries and therefore sits
  // BELOW them in the array while ranking ABOVE them by version.
  const log = [
    { version: '2.1.0-beta.14' },
    { version: '2.1.0-beta.13' },
    { version: '2.1.0-beta.1' },
    { version: '2.0.0-rc.2' },
    { version: '2.0.0-beta.5' },
    { version: '2.0.0' },
    { version: '1.5.45' },
  ]

  it('returns everything newer than what was last seen', () => {
    expect(entriesSince(log, '2.1.0-beta.13', '2.1.0-beta.14').map((e) => e.version)).toEqual([
      '2.1.0-beta.14',
    ])
  })

  it('spans many releases, not just the newest one', () => {
    const got = entriesSince(log, '2.0.0', '2.1.0-beta.14').map((e) => e.version)
    expect(got).toEqual(['2.1.0-beta.14', '2.1.0-beta.13', '2.1.0-beta.1'])
  })

  it('never hands a 2.0.0 user the notes for 2.0.0 own prereleases', () => {
    // The whole reason this filters instead of slicing by index. Those two
    // entries sit ABOVE 2.0.0 in the array but BELOW it by version.
    const got = entriesSince(log, '2.0.0', '2.1.0-beta.14').map((e) => e.version)
    expect(got).not.toContain('2.0.0-rc.2')
    expect(got).not.toContain('2.0.0-beta.5')
  })

  it('is sorted newest first even though the source array is not', () => {
    const got = entriesSince(log, '1.5.45', '2.1.0-beta.14').map((e) => e.version)
    expect(got).toEqual([
      '2.1.0-beta.14',
      '2.1.0-beta.13',
      '2.1.0-beta.1',
      '2.0.0',
      '2.0.0-rc.2',
      '2.0.0-beta.5',
    ])
  })

  it('excludes anything newer than the running build', () => {
    // A downgraded tester must not be shown notes for a build they no longer
    // have installed.
    const got = entriesSince(log, '2.0.0', '2.1.0-beta.13').map((e) => e.version)
    expect(got).not.toContain('2.1.0-beta.14')
  })

  it('returns nothing for a first install', () => {
    expect(entriesSince(log, undefined, '2.1.0-beta.14')).toEqual([])
  })
})

describe('sectionsFor — which highlights the upgrade page shows, by anchor', () => {
  // Was keyed on the release LINE (O1): every 2.0 or 2.1 arrival got the whole
  // 2.1 set, and a 2.1.x build named only "2.1". Now each line carries the
  // first build that shipped it and shows when it is newer than the anchor
  // (whatsNewAnchorFor). Cohort (fresh / upgrade-only) and provider filters
  // are the page's (summarySections); these are the raw sets.
  const titlesFor = (anchor: string | undefined) =>
    sectionsFor(anchor).flatMap((s: any) => s.items.map((i: any) => i.title))

  it('shows the 2.1 story and the 2.1.1 one to someone coming from 2.0', () => {
    const titles = titlesFor('2.0.4')
    expect(titles).toContain('New name.')
    expect(titles).toContain('Agent Canvas.')
    expect(titles).toContain('Codex, no longer Beta.')
    // They lived through 2.0; re-announcing it is noise.
    expect(titles).not.toContain('Guided setup.')
  })

  it('shows everything to someone arriving from 1.x; the raw sets are held oldest first', () => {
    const titles = titlesFor('1.5.45')
    expect(titles).toContain('Guided setup.')
    expect(titles).toContain('New name.')
    // Held in the order the app changed; the page turns each section about.
    expect(titles.indexOf('Guided setup.')).toBeLessThan(titles.indexOf('New name.'))
    expect(titles.indexOf('New name.')).toBeLessThan(titles.indexOf('Codex, no longer Beta.'))
  })

  it('shows everything when the stored version cannot be read', () => {
    expect(titlesFor(undefined)).toContain('Guided setup.')
    expect(titlesFor('garbage')).toContain('New name.')
  })

  it('O1: a 2.1.0 user gets the 2.1.1 set, and none of the 2.1 set', () => {
    const titles = titlesFor('2.1.0')
    expect(titles).toContain('Codex, no longer Beta.')
    expect(titles).toContain('Codex asks once.')
    for (const old of ['New name.', 'Agent Canvas.', 'SSH Persistent.', 'Insights.']) expect(titles, old).not.toContain(old)
  })

  it('shows exactly the 2.1.3 lines to someone coming from 2.1.2', () => {
    // The 2.1.3-beta.18 release smoke added the line's own features (each
    // tagged with its first build) beside the two beta.1 lines.
    // 2.1.3-beta.19's text smoke (#2) added its own line, and section 1.2's
    // join a second: someone going from beta.18 to beta.19 read only
    // beta.18's six lines. 2.1.3-beta.21 adds three: the clipboard paste, the
    // right-click send to all, and pictures and reviews on a helper machine.
    // 2.1.3-beta.23 adds one: the Machines page's kinds, filter and sort.
    // 2.1.3-beta.33 adds four (the VM review of the candidate, finding 1):
    // Switch Account by week, the pie, the sidebar's Search and Compact view,
    // and the tabs in the sidebar's order. 2.1.3-beta.34 adds five (the VM
    // review of that candidate, finding 1): the Memory page and the freeze
    // record (Across the app), then the one Restart, the notice after an
    // update and the tab's name as the session's (Sessions). 2.1.3-beta.36
    // adds four (the release sweep before the cut): the Services usage read
    // and Sentinel beside Services (Across the app), then the partner on This
    // computer and where a button runs (Sessions). 2.1.3-beta.37 adds five
    // (the release sweep before the cut): the tray icon on Windows (Across
    // the app), No reading since reset and the private-window sign-in
    // (Accounts & usage), then the group drag and the command bar's Compact
    // view (Sessions). 2.1.3-beta.38 adds five (the release sweep before the
    // cut): Agent tools and the one menu (Across the app), Codex credits
    // (Accounts & usage), then sessions through the helper and the Model and
    // Effort menus (Sessions). 2.1.3-beta.39 adds four (the release sweep
    // before the cut): the Orchestration preview and Logs (Across the app),
    // then the one config editor and containers on the helper (Sessions).
    // 2.1.3-beta.40 adds four (the release sweep before the cut): the
    // Statuses button, the one page tab and Transcripts by conversation (Across
    // the app), then the list before a close (Sessions). 2.1.3-beta.42 adds two
    // (Sessions): sessions come back after an update, and a Codex session takes
    // what is sent while it works. beta.43 adds five: one card for each machine
    // (beta.36's Services usage line, told as it is now) and the browser's
    // sign-ins (Across the app), then the Resume sessions window, the shorter
    // terminal and Persistent in Codex (Sessions).
    // beta.44 adds eight: the left panel and the machines' transcripts (Across the app), then Switch account,
    // the MCP servers and the setup token (Accounts & usage), then New conversation each time, the running
    // count and the terminals the helper holds (Sessions).
    expect(titlesFor('2.1.2')).toEqual(['New models, no update.', 'Fable 5.2.', 'A Machines page.', 'Snap, its own overlay.', 'Pictures through the clipboard.', 'Machines show their kind.', 'Memory, as one tree.', 'Freezes are recorded.', 'Sentinel beside Services.', 'A tray icon on Windows.', 'Agent tools.', 'One menu.', 'Orchestration preview.', 'Transcripts open at once.', 'One Statuses button.', 'One page tab.', 'Transcripts by conversation.', 'One card per machine.', 'Browser sign-ins.', 'No more scrollbar.', 'Transcripts from your machines.', 'Switch Account by week.', 'One pie per account.', 'No reading since reset.', 'Sign-in in a private window.', 'Codex credits.', 'Switch account, one list.', 'Your MCP servers come along.', 'A setup token for machines.', 'Send a prompt to every session.', 'Remote sessions preview.', 'Raspberry Pi and arm64 machines.', 'Persistent tabs on the helper.', 'Broadcast.', 'Pictures, reviews on a machine.', 'Search and Compact view.', 'Tabs follow the sidebar.', 'One Restart.', 'A notice after an update.', 'Tab name, session name.', 'A partner on This computer.', 'Buttons run where they say.', 'Drag a whole group.', 'A compact command bar.', 'Sessions through the helper.', 'Model and Effort menus.', 'One config editor.', 'Containers on the helper.', 'A list before you close.', 'Sessions come back.', 'Send while Codex works.', 'Resume sessions window.', 'Earlier lines, on scroll.', 'Persistent in Codex.', 'A new conversation each time.', 'What a session is running.', 'Plain terminals, kept too.'])
  })

  it('nothing curated since the anchor gives nothing: the page then shows its fixes line, never an older set', () => {
    // The beta.2 rule fell back to the NEWEST set on a line with none of its
    // own, which is the owner's complaint again on the next patch (O1 verdict).
    // The anchor is the newest curated tag (2.1.3-beta.44 since its eight; 2.1.3-beta.43 before it, since its five
    // lines; 2.1.3-beta.42 before it, since its two; 2.1.3-beta.40 before it,
    // since its four; 2.1.3-beta.39 before it, since its four; 2.1.3-beta.38 before it, since its five; 2.1.3-beta.37 before
    // it, since its five; 2.1.3-beta.36 before
    // it, since its four; 2.1.3-beta.34 before it, since its five;
    // 2.1.3-beta.33 before
    // it, since its four; 2.1.3-beta.23 before it, since its one line, the
    // Machines kinds; 2.1.3-beta.21 before it, since its three lines;
    // 2.1.3-beta.19 before it, since its text smoke's line).
    const B33_ACCOUNTS = ['Switch Account by week.', 'One pie per account.']
    const B33_SESSIONS = ['Search and Compact view.', 'Tabs follow the sidebar.']
    // beta.34's and beta.36's to beta.40's lines sit in the sets' own
    // order: in Across the app (before beta.33's Accounts & usage lines),
    // beta.37's and beta.38's Accounts & usage lines after beta.33's, and at
    // the end of Sessions, the older release's first each time.
    const B43_ACROSS = ['One card per machine.', 'Browser sign-ins.']
    const B42_SESSIONS = ['Sessions come back.', 'Send while Codex works.']
    const B43_SESSIONS = ['Resume sessions window.', 'Earlier lines, on scroll.', 'Persistent in Codex.']
    const B44_ACROSS = ['No more scrollbar.', 'Transcripts from your machines.']
    const B44_ACCOUNTS = ['Switch account, one list.', 'Your MCP servers come along.', 'A setup token for machines.']
    const B44_SESSIONS = ['A new conversation each time.', 'What a session is running.', 'Plain terminals, kept too.']
    const B40_ACROSS = ['One Statuses button.', 'One page tab.', 'Transcripts by conversation.']
    const B40_SESSIONS = ['A list before you close.']
    const B39_ACROSS = ['Orchestration preview.', 'Transcripts open at once.']
    const B39_SESSIONS = ['One config editor.', 'Containers on the helper.']
    const B38_ACROSS = ['Agent tools.', 'One menu.']
    const B38_ACCOUNTS = ['Codex credits.']
    const B38_SESSIONS = ['Sessions through the helper.', 'Model and Effort menus.']
    const B37_ACROSS = ['A tray icon on Windows.']
    const B37_ACCOUNTS = ['No reading since reset.', 'Sign-in in a private window.']
    const B37_SESSIONS = ['Drag a whole group.', 'A compact command bar.']
    const B36_ACROSS = ['Sentinel beside Services.']
    const B36_SESSIONS = ['A partner on This computer.', 'Buttons run where they say.']
    const B34_ACROSS = ['Memory, as one tree.', 'Freezes are recorded.']
    const B34_SESSIONS = ['One Restart.', 'A notice after an update.', 'Tab name, session name.']
    const SINCE33_ACROSS = [...B34_ACROSS, ...B36_ACROSS, ...B37_ACROSS, ...B38_ACROSS, ...B39_ACROSS, ...B40_ACROSS, ...B43_ACROSS, ...B44_ACROSS]
    const SINCE33_ACCOUNTS = [...B37_ACCOUNTS, ...B38_ACCOUNTS, ...B44_ACCOUNTS]
    const SINCE33_SESSIONS = [...B34_SESSIONS, ...B36_SESSIONS, ...B37_SESSIONS, ...B38_SESSIONS, ...B39_SESSIONS, ...B40_SESSIONS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS]
    const SINCE34 = [...B36_ACROSS, ...B37_ACROSS, ...B38_ACROSS, ...B39_ACROSS, ...B40_ACROSS, ...B43_ACROSS, ...B44_ACROSS, ...SINCE33_ACCOUNTS, ...B36_SESSIONS, ...B37_SESSIONS, ...B38_SESSIONS, ...B39_SESSIONS, ...B40_SESSIONS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS]
    const AFTER40 = [...B43_ACROSS, ...B44_ACROSS, ...B44_ACCOUNTS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS]
    expect(titlesFor('2.1.3-beta.44')).toEqual([])
    expect(titlesFor('2.1.3-beta.43')).toEqual([...B44_ACROSS, ...B44_ACCOUNTS, ...B44_SESSIONS])
    expect(titlesFor('2.1.3-beta.42')).toEqual([...B43_ACROSS, ...B44_ACROSS, ...B44_ACCOUNTS, ...B43_SESSIONS, ...B44_SESSIONS])
    expect(titlesFor('2.1.3-beta.40')).toEqual(AFTER40)
    expect(titlesFor('2.1.3-beta.39')).toEqual([...B40_ACROSS, ...B43_ACROSS, ...B44_ACROSS, ...B44_ACCOUNTS, ...B40_SESSIONS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS])
    expect(titlesFor('2.1.3-beta.38')).toEqual([...B39_ACROSS, ...B40_ACROSS, ...B43_ACROSS, ...B44_ACROSS, ...B44_ACCOUNTS, ...B39_SESSIONS, ...B40_SESSIONS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS])
    expect(titlesFor('2.1.3-beta.37')).toEqual([...B38_ACROSS, ...B39_ACROSS, ...B40_ACROSS, ...B43_ACROSS, ...B44_ACROSS, ...B38_ACCOUNTS, ...B44_ACCOUNTS, ...B38_SESSIONS, ...B39_SESSIONS, ...B40_SESSIONS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS])
    expect(titlesFor('2.1.3-beta.36')).toEqual([...B37_ACROSS, ...B38_ACROSS, ...B39_ACROSS, ...B40_ACROSS, ...B43_ACROSS, ...B44_ACROSS, ...SINCE33_ACCOUNTS, ...B37_SESSIONS, ...B38_SESSIONS, ...B39_SESSIONS, ...B40_SESSIONS, ...B42_SESSIONS, ...B43_SESSIONS, ...B44_SESSIONS])
    expect(titlesFor('2.1.3-beta.35')).toEqual(SINCE34)
    expect(titlesFor('2.1.3-beta.34')).toEqual(SINCE34)
    expect(titlesFor('2.1.3-beta.33')).toEqual([...SINCE33_ACROSS, ...SINCE33_ACCOUNTS, ...SINCE33_SESSIONS])
    expect(titlesFor('2.1.3-beta.23')).toEqual([...SINCE33_ACROSS, ...B33_ACCOUNTS, ...SINCE33_ACCOUNTS, ...B33_SESSIONS, ...SINCE33_SESSIONS])
    expect(titlesFor('2.1.3-beta.21')).toEqual(['Machines show their kind.', ...SINCE33_ACROSS, ...B33_ACCOUNTS, ...SINCE33_ACCOUNTS, ...B33_SESSIONS, ...SINCE33_SESSIONS])
    expect(titlesFor('2.1.3-beta.19')).toEqual(['Pictures through the clipboard.', 'Machines show their kind.', ...SINCE33_ACROSS, ...B33_ACCOUNTS, ...SINCE33_ACCOUNTS, 'Broadcast.', 'Pictures, reviews on a machine.', ...B33_SESSIONS, ...SINCE33_SESSIONS])
    expect(titlesFor('2.1.3-beta.17')).toEqual(['Pictures through the clipboard.', 'Machines show their kind.', ...SINCE33_ACROSS, ...B33_ACCOUNTS, ...SINCE33_ACCOUNTS, 'Raspberry Pi and arm64 machines.', 'Persistent tabs on the helper.', 'Broadcast.', 'Pictures, reviews on a machine.', ...B33_SESSIONS, ...SINCE33_SESSIONS])
    expect(titlesFor('2.2.0')).toEqual([])
  })

  it('every line stays ONE line — the whole point of the rewrite', () => {
    // The rejected version had 3-4 sentence descriptions per card. A cap that
    // no input can trip is worse than none, so this is deliberately tight
    // enough to fail if someone pastes a paragraph back in. Every set,
    // the 2.1.1 one included.
    expect(ALL_SECTIONS.length).toBeGreaterThan(0)
    for (const s of ALL_SECTIONS) {
      for (const it of s.items) {
        expect(it.desc.length, `${it.title} is too long for one line`).toBeLessThanOrEqual(110)
        expect(it.title.length, `${it.title} is not a short lead-in`).toBeLessThanOrEqual(32)
      }
    }
  })
})

describe('finalRelease / lastFinalBefore', () => {
  it('finalRelease drops the prerelease and keeps a final as itself', () => {
    expect(finalRelease('2.1.1-beta.2')).toBe('2.1.1')
    expect(finalRelease('2.1.0-rc.17')).toBe('2.1.0')
    expect(finalRelease('v2.1.0')).toBe('2.1.0')
    expect(finalRelease('garbage')).toBeNull()
  })

  it('lastFinalBefore is the newest FINAL release below a version, skipping prereleases', () => {
    const log = [{ version: '2.1.1-beta.2' }, { version: '2.1.0' }, { version: '2.1.0-rc.17' }, { version: '2.0.5' }, { version: 'junk' }]
    expect(lastFinalBefore('2.1.1', log)).toBe('2.1.0')
    expect(lastFinalBefore('2.1.0', log)).toBe('2.0.5')
    expect(lastFinalBefore('2.0.5', log)).toBeUndefined()
  })
})

describe("whatsNewAnchorFor: where What's New diffs from (owner rule 2026-10-11)", () => {
  // Content is keyed to the FINAL release: prereleases of a release never
  // count as having seen it; a prerelease of an OLDER release counts as that
  // release; a fresh install has no anchor.
  const releases = [
    { version: '2.1.1-beta.2' }, { version: '2.1.1-beta.1' }, { version: '2.1.0' }, { version: '2.1.0-rc.17' },
    { version: '2.0.5' }, { version: '2.0.0' }, { version: '1.5.45' },
  ]
  const a = (seenVersion: string | undefined, currentVersion: string) => whatsNewAnchorFor({ seenVersion, currentVersion, releases })

  it('a fresh install has none', () => {
    expect(a(undefined, '2.1.1-beta.3')).toBeUndefined()
  })

  it('a stable 2.1.0 user diffs from 2.1.0, on every 2.1.1 build', () => {
    expect(a('2.1.0', '2.1.1-beta.3')).toBe('2.1.0')
    expect(a('2.1.0', '2.1.1')).toBe('2.1.0')
  })

  it('a prerelease never counts as having seen its own release: beta.1 -> beta.2 -> beta.3 -> 2.1.1 all diff from 2.1.0', () => {
    expect(a('2.1.1-beta.1', '2.1.1-beta.2')).toBe('2.1.0')
    expect(a('2.1.1-beta.2', '2.1.1-beta.3')).toBe('2.1.0')
    expect(a('2.1.1-beta.3', '2.1.1')).toBe('2.1.0')
  })

  it('a prerelease of an OLDER release counts as that release (2.1.0-rc.17 = 2.1.0)', () => {
    expect(a('2.1.0-rc.17', '2.1.1-beta.3')).toBe('2.1.0')
    expect(a('2.1.0-rc.17', '2.1.1')).toBe('2.1.0')
  })

  it('older finals stay where they are', () => {
    expect(a('2.0.4', '2.1.1')).toBe('2.0.4')
    expect(a('1.5.45', '2.1.1-beta.3')).toBe('1.5.45')
  })

  it('the next patch diffs from the last final: 2.1.1 -> 2.1.2 (and its prereleases) from 2.1.1', () => {
    // The seen final counts even with no 2.1.1 entry in the list.
    expect(a('2.1.1', '2.1.2-beta.1')).toBe('2.1.1')
    expect(a('2.1.1', '2.1.2')).toBe('2.1.1')
  })

  it("a downgrade onto a prerelease still shows that release's whole story", () => {
    expect(a('2.1.1', '2.1.1-beta.3')).toBe('2.1.0')
  })

  it('a pre-rename 2.1.0 beta tester arriving at the 2.1.0 final diffs from the last 2.0 final', () => {
    expect(a('2.1.0-beta.5', '2.1.0')).toBe('2.0.5')
  })

  it('an unreadable stamp is kept (it ranks oldest, so everything shows)', () => {
    expect(a('garbage', '2.1.1-beta.3')).toBe('garbage')
  })

  it('composes with the #369 clamp: a stamp written ahead of its build diffs from what ran', () => {
    // Values that do not floor to 2.1.0, so the clamp decides them: a run of
    // 2.0.5 under a stamp of the running prerelease, and a final build
    // stamped ahead of the 2.1.0 that ran (no prerelease floor there).
    const seen = seenVersionFor({ lastSeenVersion: '2.1.1-beta.3', lastRunVersion: '2.0.5' })
    expect(a(seen, '2.1.1-beta.3')).toBe('2.0.5')
    const seenFinal = seenVersionFor({ lastSeenVersion: '2.1.1', lastRunVersion: '2.1.0' })
    expect(a(seenFinal, '2.1.1')).toBe('2.1.0')
  })
})

describe('newSince: one rule for every line and page', () => {
  it('newer than the anchor shows; at or below it does not; no anchor shows everything', () => {
    expect(newSince('2.1.1-beta.2', '2.1.0')).toBe(true)
    expect(newSince('2.1.0-rc.1', '2.1.0')).toBe(false)
    expect(newSince('2.1.0', '2.1.0')).toBe(false)
    expect(newSince('2.0.0', undefined)).toBe(true)
  })

  it("has NO upper bound: a line tagged with its final shows on that release's prereleases", () => {
    // O2 verdict: with a "since <= current" bound, a tag of 2.1.1 would hide
    // on every 2.1.1 prerelease, the tester's view included.
    expect(newSince('2.1.1', '2.1.0')).toBe(true)
  })
})

describe('bootWhatsNewSurface — which surface carries the notes this launch', () => {
  it('the harness is the surface whenever it is going to run', () => {
    expect(bootWhatsNewSurface({ tourWillRun: true, whatsNewDue: true })).toBe('tour')
    expect(bootWhatsNewSurface({ tourWillRun: true, whatsNewDue: false })).toBe('tour')
  })

  it('the harness is ALSO the surface for a version change with no tour due', () => {
    // Reversed from the original on 2026-08-21. This case used to return
    // 'modal' — and it is the case that actually shipped, because the pending
    // changelog entry is authored ahead of the version bump, so every dev and
    // preview build read as a within-line upgrade with no tour. That is how a
    // wall-of-text modal was what an upgrader saw. There is no modal arm now:
    // the harness opens in what's-new-only mode.
    expect(bootWhatsNewSurface({ tourWillRun: false, whatsNewDue: true })).toBe('tour')
  })

  it('nothing shows when nothing changed', () => {
    expect(bootWhatsNewSurface({ tourWillRun: false, whatsNewDue: false })).toBe('none')
  })
})

describe('decideUpgradeFlow — a "seen" stamp no build of that version ever wrote (#369)', () => {
  // The beta.16 incident. A beta.15-era build stamped `lastSeenVersion` from
  // the changelog head (beta.16, pending) rather than from the version it was
  // running. The real beta.16 then compared the stamp to itself, read
  // `same-version`, and never showed the page. Nothing corrected it: the
  // "corrects itself on the next launch" claim held only for a stamp two or
  // more releases ahead, and the stamp that actually gets written is always
  // exactly one ahead.
  //
  // The witness is the version that actually RAN last (`lastRunVersion`, or
  // `setupVersion` on a meta written before that field existed — every build
  // since 1.x has stamped it with its own version). A stamp newer than any
  // build that ran cannot have been written on the build it names.
  it('shows the page when the stamp equals the running build but is NEWER than the last build that ran', () => {
    const d = decideUpgradeFlow({
      lastSeenVersion: '2.1.0-beta.16',   // stamped by a beta.15 build, from the changelog head
      lastRunVersion: '2.1.0-beta.15',    // the last build that actually ran
      currentVersion: '2.1.0-beta.16',
      channel: 'beta',
    })
    expect(d.showWhatsNew).toBe(true)
    expect(d.reason).toBe('stamped-ahead')
  })

  it('still shows nothing when the stamp was written by the running build itself', () => {
    // The ordinary relaunch: seen on beta.16, ran beta.16, running beta.16.
    const d = decideUpgradeFlow({
      lastSeenVersion: '2.1.0-beta.16',
      lastRunVersion: '2.1.0-beta.16',
      currentVersion: '2.1.0-beta.16',
    })
    expect(d).toMatchObject({ kind: 'nothing', showWhatsNew: false, reason: 'same-version' })
  })

  it('does not re-show after a downgrade once the notes for that build were acknowledged', () => {
    // Ran beta.17 without acknowledging, dropped back to beta.16 whose notes
    // WERE acknowledged on beta.16: the stamp (beta.16) is older than the last
    // run (beta.17), so it is trusted, and it matches the running build.
    const d = decideUpgradeFlow({
      lastSeenVersion: '2.1.0-beta.16',
      lastRunVersion: '2.1.0-beta.17',
      currentVersion: '2.1.0-beta.16',
    })
    expect(d.showWhatsNew).toBe(false)
  })

  it('without any witness, trusts the stamp as before', () => {
    // A meta with no record of what ran (neither field) is the pre-existing
    // behaviour, and every other test in this file: the stamp decides.
    const d = decideUpgradeFlow({ lastSeenVersion: '2.1.0-beta.16', currentVersion: '2.1.0-beta.16' })
    expect(d.reason).toBe('same-version')
  })

  it('a stamp ahead by MORE than one release already showed (the one case the old rule caught)', () => {
    const d = decideUpgradeFlow({
      lastSeenVersion: '2.1.0-beta.17',
      lastRunVersion: '2.1.0-beta.15',
      currentVersion: '2.1.0-beta.16',
    })
    expect(d.showWhatsNew).toBe(true)
  })

  it('a fresh install stays a fresh install even if some build ran before', () => {
    // No stamp at all means the tour never finished; the tour, not the notes,
    // is what that user gets (deriveOnboarding has them). lastRunVersion must
    // not turn that into an upgrade.
    const d = decideUpgradeFlow({ lastRunVersion: '2.1.0-beta.15', currentVersion: '2.1.0-beta.16' })
    expect(d.kind).toBe('first-install')
    expect(d.showWhatsNew).toBe(false)
  })
})

describe('seenVersionFor — the version the user can actually have seen', () => {
  it('clamps a stamp that is ahead of the last build that ran', () => {
    expect(seenVersionFor({ lastSeenVersion: '2.1.0-beta.16', lastRunVersion: '2.1.0-beta.15' })).toBe('2.1.0-beta.15')
  })
  it('leaves a stamp at or behind the last run alone', () => {
    expect(seenVersionFor({ lastSeenVersion: '2.1.0-beta.16', lastRunVersion: '2.1.0-beta.16' })).toBe('2.1.0-beta.16')
    expect(seenVersionFor({ lastSeenVersion: '2.1.0-beta.15', lastRunVersion: '2.1.0-beta.17' })).toBe('2.1.0-beta.15')
  })
  it('passes through when there is no witness, or no stamp', () => {
    expect(seenVersionFor({ lastSeenVersion: '2.1.0-beta.16' })).toBe('2.1.0-beta.16')
    expect(seenVersionFor({ lastRunVersion: '2.1.0-beta.16' })).toBeUndefined()
    expect(seenVersionFor({})).toBeUndefined()
  })
})

describe('lastRunVersionOf — which meta field witnesses the last run', () => {
  it('prefers lastRunVersion, falls back to setupVersion, else undefined', () => {
    expect(lastRunVersionOf({ lastRunVersion: '2.1.0-beta.16', setupVersion: '2.1.0-beta.15' })).toBe('2.1.0-beta.16')
    expect(lastRunVersionOf({ setupVersion: '2.1.0-beta.15' })).toBe('2.1.0-beta.15')
    expect(lastRunVersionOf({})).toBeUndefined()
  })
})
