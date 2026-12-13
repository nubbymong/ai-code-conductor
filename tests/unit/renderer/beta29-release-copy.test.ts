// 2.1.3-beta.29 release copy (plan section 7.6, lane L6, the user-facing
// surface sweep). The changelog guard checks only that CHANGELOG.md is in
// sync, so this pins what the beta's entry and the surfaces beside it must
// say, and must not say:
//   - the entry is the top one: a Mac on the Machines page (Apple silicon or
//     Intel), its card, SSH Persistent kept there, its LANG; the Machines
//     page's cards (planning #518 step 1); the Accounts page's Resets column,
//     its sort and the hot model; the context meter against the auto-compact
//     level (planning #524, #525); the status line's last figures giving way
//     (planning #526);
//   - its first warning says an update from beta.27 or earlier still asks
//     once; it carries beta.28's standing warnings forward as they were, adds
//     the Mac sign-in warning, and ends with the go-back line for beta.28;
//   - the held 32-bit ARM row is named nowhere as taken;
//   - each Mac known issue offers a workaround only where a run saw it work,
//     and the sign-in one offers none and names no keychain step;
//   - the arm64 review sentences keep their refused form (L6.7);
//   - from the release cut: the private-folder fix line names the tab start,
//     the kept list, a review run and the account read (planning #527); the
//     version package.json and its lockfile carry; the known issue for a
//     missed Ctrl-C on a zsh host, with its workaround.
// beta28-release-copy.test.ts keeps what beta.28's own entry said.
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

const entry = changelog.find((e) => e.version === '2.1.3-beta.29')!
const previous = changelog.find((e) => e.version === '2.1.3-beta.28')!
const lines = entry.changes.map((c) => c.description)
const warnings = entry.warnings ?? []
const everything = [entry.highlights ?? '', ...warnings, ...lines].join('\n')
const line = (start: string): string => lines.find((l) => l.startsWith(start))!
const warning = (start: string): string => warnings.find((w) => w.startsWith(start))!
const section = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
const paragraphs = APP_KNOWLEDGE_SECTIONS.flatMap((s) => s.body.split(/\n\s*\n/))
const issue = (start: string): string => paragraphs.find((p) => p.startsWith(start))!
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!

describe('the 2.1.3-beta.29 changelog entry', () => {
  it('is in the changelog once, dated, with highlights and warnings, just above beta.28', () => {
    // It was the top entry when it shipped; beta30-release-copy.test.ts holds the top entry now.
    expect(changelog.indexOf(entry)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.29')).toHaveLength(1)
    expect(changelog.indexOf(previous)).toBe(changelog.indexOf(entry) + 1)
    expect(entry.date).toBe('2026-12-04')
    expect(entry.highlights).toContain('On Windows, the Machines page now adds a Mac, Apple silicon or Intel')
    expect(warnings.at(-1)).toBe('To go back to 2.1.3-beta.28, download its installer from the GitHub releases page and run it over this version.')
    expect(warnings.filter((w) => w.startsWith('To go back to '))).toHaveLength(1)
    for (const c of entry.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('says an update from beta.27 or earlier still asks once, and one from beta.28 asks nothing', () => {
    const w = warnings[0]
    expect(w.startsWith('An update onto this version from 2.1.3-beta.27 or earlier still asks you to resume your sessions, once')).toBe(true)
    expect(w).toContain('because those versions do not mark the tabs they save for an update')
    expect(w).toContain('An update from 2.1.3-beta.28 reopens your tabs by itself, with nothing asked.')
  })

  it('carries beta.28\'s standing warnings forward, each as it was, between its own two and the go-back line', () => {
    const standing = (previous.warnings ?? []).slice(1, -1)
    expect(standing).toHaveLength(8)
    expect(warnings.slice(2, -1)).toEqual(standing)
    expect(warnings).toHaveLength(11)
  })

  it('warns that a Claude Code sign-in on a Mac is untried, with no workaround and no keychain step', () => {
    const w = warning('Signing a Claude Code account in on a Mac you added')
    expect(w).toContain('has not been tried with a real account')
    expect(w).toContain('the account reads as not signed in on that Mac')
    expect(w).not.toMatch(/workaround|unlock|security /i)
  })

  it('adds a Mac on the Machines page, names what is not there yet, and never names the held 32-bit ARM row', () => {
    const mac = line('On Windows, the Machines page now adds a Mac, Apple silicon or Intel')
    expect(mac).toContain('Settings, General, Remote sessions through the session helper on (a preview, off by default)')
    expect(mac).toContain('Add picks the file by the machine\'s system and its architecture')
    expect(mac).toContain('Image paste and code reviews are not available on a Mac yet')
    expect(mac).toContain('a Mac of your own has not been tried yet')
    expect(line('A Mac\'s card on the Machines page shows a plain laptop outline')).toContain('macOS 15.1, for example')
    expect(line('An SSH Persistent tab to a Mac you added is kept until you end it')).toContain('a Mac has no logind')
    expect(line('On a Mac you added, a session through the session helper gets LANG en_US.UTF-8')).toContain('A LANG your login sets is kept.')
    expect(everything).not.toMatch(/32-bit|armv7|Raspberry Pi 2/i)
  })

  it('describes the Machines page cards, the Resets column, its sort and the hot model in the app\'s own words', () => {
    const cards = line('The Machines page shows This computer and each machine you added as one full-width card')
    const held = read('src/renderer/utils/heldRows.ts')
    for (const word of ['In a tab', 'No tab']) {
      expect(cards, word).toContain(word)
      expect(held, word).toContain(`'${word}'`)
    }
    expect(cards).toContain('Go to tab')
    expect(cards).toContain('This computer\'s card no longer lists your accounts')
    expect(line('The Accounts page has a Resets column.')).toContain('rounded up, so it never reads sooner than the reset')
    // The released line, as shipped: the Sort control it names went with the
    // 2.1.3-beta.31 dashboard (#534), so it is held to its own words only.
    expect(line('The Accounts page sorts by Resets soonest too')).toContain('Resets soonest')
    expect(line('A per-model weekly limit at 90% or more is named over the bar')).toContain('Opus 92% used')
  })

  it('says why the context meter changed, and what the status line drops first on a narrow strip', () => {
    const meter = line('From Claude Code 2.1.336, the share of the context window')
    expect(meter).toContain('258k / 400k (1.0m)')
    expect(meter).toContain('its percentage, bar and colour follow that level')
    expect(meter).toContain('The session\'s card in the side panel shows the same percentage.')
    expect(line('On a narrow status line, the end of a working session\'s row was cut.')).toContain('the duration gives way whole, then the lines changed, then the API-equivalent cost')
  })

  it('is plain ASCII, with no em dash', () => {
    expect(everything).toMatch(/^[\x20-\x7e\n]*$/)
  })
})

describe('the surfaces beside it', () => {
  it('the Feature Guide adds a Mac beside Linux (and, from beta.30, a Windows machine)', () => {
    const machines = section('machines')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine is added there too.
    expect(machines).toContain('Add a machine there (a Linux machine, a Mac or a Windows machine, x86-64 or arm64)')
    expect(machines).toContain('A Mac shows a plain laptop outline')
    expect(machines).toContain('so an SSH Persistent tab is kept there until you end it')
    expect(machines).not.toMatch(/apple/i)
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain('and macOS and Windows hosts.')
    expect(all).not.toMatch(/32-bit (ARM|Arm) (machine|Linux machine)s? (can be|is|are) added/)
  })

  it('the Mac known issues name a workaround only where a run saw it work', () => {
    const signIn = issue('Remote sessions through the session helper (preview): on a Mac you added, signing a Claude Code account in')
    expect(signIn).toContain('There is no workaround yet.')
    expect(signIn).not.toMatch(/unlock|security unlock-keychain/i)
    const folders = issue('Remote sessions through the session helper (preview): on a Mac you added, a session whose folder is in Documents, Desktop or Downloads')
    expect(folders).toContain('Workaround: keep the project in a folder outside those')
    expect(folders).toContain('which the app\'s tests have not tried')
    const path = issue('Remote sessions through the session helper (preview): on a Mac you added, a Check can find neither Claude Code nor')
    expect(path).toContain('Workaround: add the line export PATH="$HOME/.local/bin:$PATH" to the .zprofile file in your home folder on the Mac')
    expect(path).toContain('on a test Mac')
  })

  it('the arm64 review sentences keep their refused form (L6.7), and a Mac is refused in a sentence of its own', () => {
    const review = issue('Code review (preview): a review asked for from a Claude Code tab through the session helper runs on that tab')
    expect(review).toContain('On a Linux arm64 machine, such as a Raspberry Pi, the review is refused, the reply says that reviews there have not been proven yet, and nothing runs there or on this computer.')
    expect(review).toContain('On a Mac you added, Apple silicon or Intel, a review is refused too')
  })

  it('a tip says how to add a Mac (on Windows until beta.30, on every system since), and points at the Machines page', () => {
    const t = tip('tip.remote-add-mac')
    // 2.1.3-beta.30 (plan section 7, L9), planning #491: the preview's switch shows on every system, so its tips do too.
    expect(t.platforms).toBeUndefined()
    expect(t.variants.primary.actionTarget).toBe('machines')
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.body).toContain('Turn on **Remote Login** on the Mac')
    expect(t.variants.primary.body).toContain('`export PATH="$HOME/.local/bin:$PATH"` to `.zprofile`')
    expect(t.variants.primary.body).toContain('Image paste and code reviews are not available on a Mac yet')
    const tour = trainingSteps.find((s) => s.id === 'machines')!.highlights.join('\n')
    // 2.1.3-beta.30 (plan section 7, L9): the Windows machines you added are listed beside them.
    expect(tour).toContain('the Macs and the Windows machines (x86-64 or arm64) you added')
  })

  it('README and the helper README name the Mac rows, and README no sort the dashboard does not have', () => {
    const readme = read('README.md')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine joins the list, with the Windows mark.
    expect(readme).toContain('the Machines page adds a Linux machine (x86-64 or arm64), a Mac (Apple silicon or Intel) or a Windows machine (x64 or Arm64;')
    expect(readme).toContain('a plain laptop outline for a Mac, or the Windows mark')
    // 2.1.3-beta.31 (lane L11 fix round 1): the Accounts dashboard has no
    // sort (the tiles and the contexts took its place), so README names none.
    expect(readme).not.toContain('you sort by Room, Weekly, Name or Resets soonest')
    expect(readme).not.toContain('you sort by Room, Weekly or Name,')
    const helper = read('helper/README.md')
    expect(helper).toContain('`resources/helper/darwin-arm64/aicc-helper` for Apple silicon and `resources/helper/darwin-x64/aicc-helper` for Intel')
    expect(helper).toContain('The app picks the file by the machine\'s `uname -s` and `uname -m`, each compared by equality')
    expect(helper).not.toMatch(/linux-armv7|32-bit ARM/)
  })

  it('the user guide says a Mac is taken, and no longer that macOS machines are not', () => {
    const g = read('docs/USER_GUIDE.md')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine is taken too.
    expect(g).toContain('to a Linux machine, a Mac or a Windows machine you added and checked on the Machines page')
    expect(g).toContain('a Mac has no logind, and the app reads it as such a machine')
    expect(g).not.toContain('macOS machines are not taken')
  })
})

// The review round on lane L6: what the first review found, each pinned so a
// later edit cannot put the inexact sentence back.
describe('the review round on lane L6', () => {
  it('says which state adds detached, and which adds attached, as heldRows.ts reads them', () => {
    const held = read('src/renderer/utils/heldRows.ts')
    for (const state of ['In a tab, detached', 'No tab, attached']) expect(held, state).toContain(`'${state}'`)
    const machines = section('machines')
    expect(machines).toContain('In a tab, detached when a tab shows it and it is waiting for the app; No tab, attached when the app is attached to it and no tab shows it.')
    expect(machines).toContain('A terminal that reads only No tab is waiting for the app and no tab shows it: an earlier run of the app left it behind.')
    expect(machines).not.toContain('adds detached when it is waiting for the app')
    const tour = trainingSteps.find((s) => s.id === 'machines')!.highlights.join('\n')
    expect(tour).toContain('**In a tab, detached** is one a tab shows that waits for the app')
    expect(tip('tip.machines-page').variants.primary.body).toContain('plain **No tab** is one an earlier run left behind')
  })

  it('does not say the account sign-in is for a Linux machine only, and points a Mac at what is untried', () => {
    expect(section('accounts')).toContain('on a Linux machine or a Mac you added, where each account signs in once on that machine')
    expect(section('accounts')).toContain('for what has not been tried on a Mac, see Known issues, Remote sessions through the session helper')
    const readme = read('README.md')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine's card lists accounts too, and README names it.
    expect(readme).toContain('can sign in once on a Linux machine, a Mac or a Windows machine you added (on a Mac or a Windows machine, signing in has not been tried with a real account yet;')
    expect(readme).not.toContain('can sign in once on a Linux machine you added')
  })

  it('did not let a Mac reader assume a saved password was tried there, until a beta.30 leg tried one', () => {
    expect(line('On Windows, the Machines page now adds a Mac, Apple silicon or Intel')).toContain('neither has a saved password on a Mac')
    // 2.1.3-beta.30 (plan section 7, L9; lane L7 parts 2a and 2c): the macos-arm64 leg signs in
    // to a Mac by its saved password, read back from a keychain, so the surfaces no longer say it
    // was not tried; beta30-release-copy.test.ts pins what they say now. The sudo caveat stays.
    expect(tip('tip.remote-add-mac').variants.primary.body).not.toContain('a saved password has not been tried on a Mac yet')
    expect(section('machines')).toContain('On a Mac, the app\'s tests signed in with a key and with a saved password; a saved sudo password has not been tried there yet.')
  })

  // Round 2: every other place that offers the saved-password route, or the
  // saved sudo password, says what no macOS leg showed (every macOS leg signed
  // in by key, and none of them ran a sudo check). From 2.1.3-beta.30 a macOS
  // leg signs in by a saved password, so only the sudo caveat stays.
  it('says in README, the tips, the tour and the user guide that a Mac has not tried a saved sudo password', () => {
    expect(read('README.md')).toContain('and a saved sudo password has not been tried there yet')
    expect(read('README.md')).not.toContain('a saved password and a saved sudo password have not been tried there yet')
    expect(tip('tip.remote-sessions-helper').variants.primary.body).not.toContain('a saved password has not been tried on a Mac yet')
    expect(tip('tip.remote-sudo-and-containers').variants.primary.body).toContain('On a Mac, a saved sudo password has not been tried yet.')
    expect(trainingSteps.find((s) => s.id === 'machines')!.highlights.join('\n')).not.toContain('a saved password has not been tried on a Mac yet')
    const guide = read('docs/USER_GUIDE.md')
    expect(guide).toContain('Mac, the app\'s tests signed in with a key and with a saved password.')
    expect(guide).toContain('On a Mac, a saved sudo password has not been tried yet.')
    expect(section('sessions')).toContain('on a Mac, a saved sudo password has not been tried yet')
  })

  it('gives the image paste workaround to a Linux machine only, and a Mac none', () => {
    const paste = issue('Image paste (preview): Alt+V and Snap into a Claude Code tab through the session helper')
    // 2.1.3-beta.38 (the remote cutover, ADR-046; its recheck, NIT 1): the workaround is Check, and the usual SSH path only for the shapes that still take it, on a Linux machine.
    expect(paste).toContain('Workaround: press Check on the Machines page after an update')
    expect(paste).toContain('On a Linux machine, a tab that still starts on the usual SSH path (one of the shapes under Remote sessions on the usual SSH path) takes a picture too')
    // 2.1.3-beta.33 (the surface sweep): a Mac has its own entry now, with a workaround that does not go through the app (a picture by its path).
    expect(paste).toContain('For a Mac, no test has shown that the usual SSH path takes a picture to a Mac: see the next entry for its workaround.')
    expect(paste).not.toContain('Workaround: a tab on the usual SSH path')
    expect(paste).toMatch(/Workaround: /)
  })

  it('has a fix line for the private-folder Check, said as fixed and true of Linux as well as a Mac', () => {
    const fix = entry.changes.find((c) => c.description.startsWith('A Check on a machine whose .aicc folder'))!
    expect(fix.type).toBe('fix')
    expect(fix.description).toContain('is not private to your user now says that, instead of saying the helper file there did not pass its hash check')
    expect(fix.description).toContain('A Linux machine and a Mac are alike in this.')
  })

  it('says the Intel file is cross-built on the Apple silicon runner, and only the end-to-end leg builds it natively', () => {
    const adr = read('architecture/decisions/2026-11-15-adr-030-one-session-helper-on-every-machine.md')
    expect(adr).toContain('The shipped Intel file is cross-built on the Apple silicon runner and run there once under Rosetta')
    expect(adr).toContain('the macos-x64 end-to-end leg builds the same target natively on `macos-15-intel`')
    expect(adr).not.toContain('The Intel file is built, run and tested natively')
  })

  // The switch's label and a Windows host's Add refusal named the Mac (the lead's call at plan step L7.2, after
  // round 2 took round 1's change back out as outside lane L6's files). From 2.1.3-beta.30 (planning #491,
  // screen S1) the switch shows on every system and its label names no host system at all, and a Windows host
  // is now added (beta.30, lane L5, planning #492), so the beta.29 refusal for a Windows host no longer exists.
  it('keeps the remote switch\'s label off a Linux-only reading, no longer refuses a Windows host\'s Add (beta.30, lane L5), and keeps a Mac out of the logind no-answer sentences', () => {
    // 2.1.3-beta.38 (the remote cutover, ADR-046): the switch and its label are gone from Settings.
    expect(read('src/renderer/components/SettingsPage.tsx')).not.toContain('Remote sessions through the session helper (preview)')
    expect(read('src/renderer/components/SettingsPage.tsx')).not.toContain('(Linux, preview)')
    expect(read('src/main/remote-helper/machines.ts')).not.toContain('Its remote OS is set to Windows. This preview adds Linux and Mac machines only.')
    expect(read('src/main/remote-helper/machines.ts')).not.toContain('This preview adds Linux machines only.')
    expect(section('machines')).toContain('On a Linux machine whose logind gave the Check no answer')
    expect(read('docs/USER_GUIDE.md')).toContain('On a Linux machine where the Check got no answer from logind')
  })

  it('says a macOS test machine, not a real Mac, for the probes run on the test VM', () => {
    expect(read('docs/remote/helper-threat-model.md')).not.toContain('probe on a real Mac')
    expect(tip('tip.remote-add-mac').variants.primary.body).toContain('Their own installers can put them in')
  })
})

// The release cut for 2.1.3-beta.29, after lane L6 and step L7.2.
describe('the 2.1.3-beta.29 release cut', () => {
  it('was the version package.json and its lockfile carried, and the two still agree with the top entry', () => {
    // 2.1.3-beta.29 when it shipped; from the 2.1.3-beta.30 cut, beta30-release-copy.test.ts pins the version.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    // 2.1.3-beta.31 (lane L11): the beta.31 entry is written before the cut
    // bumps package.json, so the version is pinned by
    // beta31-release-copy.test.ts; here only the two files still agree.
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })

  // Planning #527, after step L4.10: the launcher's refusal is named at a tab's start, the kept list, a
  // review run and the account read too, where each said the machine did not answer.
  it('says the tab start, the kept list, a review run and the account read name a refusal too', () => {
    const fix = line('A Check on a machine whose .aicc folder')
    expect(fix).toContain('Starting a tab on such a machine, the list of kept sessions on its card and a code review run there now say so too, instead of saying the machine did not answer')
    expect(fix).toContain('and so does the app\'s log when it reads a tab\'s account there.')
    expect(fix).toContain('Each of them names any other reason the machine gave for not starting the session helper in the same way.')
    expect(issue('Remote sessions through the session helper (preview): a tab\'s header says Account not available'))
      .toContain('did not answer the account read or the machine refused to start it (a Check on the Machines page then says why)')
  })

  // The missed Ctrl-C ships with a live workaround (AGENTS.md: a known issue for it).
  // 2.1.3-beta.37 release sweep: it is said as seen (on a Mac, whose login
  // shell is zsh), not with a mechanism: that zsh holds the Ctrl-C back was
  // an inference, and the device check read bash machines the same way.
  it('names the missed Ctrl-C seen on a zsh host as a known issue, with pressing it again as the workaround', () => {
    const ctrlC = issue('Remote sessions through the session helper (preview): a Ctrl-C you press just as')
    expect(ctrlC).toContain('a Ctrl-C you press just as a config\'s After connecting, run command starts a program can be missed (seen on a Mac, whose login shell is zsh), so the program runs on as if no Ctrl-C was pressed.')
    expect(ctrlC).not.toContain('zsh holds it back')
    expect(ctrlC).toContain('A Ctrl-C pressed once the program is running stops it as usual.')
    expect(ctrlC.endsWith('Workaround: press Ctrl-C again.')).toBe(true)
    expect(ctrlC).not.toMatch(/#\d|planning/)
    expect(ctrlC).not.toContain(String.fromCharCode(0x2014))
  })
})
