// 2.1.3-beta.34 release copy (the surface sweep before the cut). The changelog
// guard checks only that CHANGELOG.md is in sync, and the release-copy tests of
// earlier betas pin what each surface must still say; this pins what the
// beta.34 sweep put in and took out:
//   - the changelog: the top entry has highlights and its own warnings, the
//     Ask Conductor and installer lines the lanes left for the cut, and the
//     rest of beta.33's carried in one line;
//   - the update screen: the beta.34 lines (the VM check of the candidate,
//     finding 1; their tags are in whatsnew-showcase.test.tsx);
//   - the Feature Guide and Ask Conductor: freeze tracking, the one Restart's
//     caret, and the known issues with their workarounds (Switch account
//     lists one machine's accounts, its Sign in leaves the dialog open, an
//     SSH tab on the usual SSH path closed at its password prompt);
//   - the tips: the freeze report, the notice after an update, the session
//     name, Ask Conductor's band, and the Services tip's Relaunch;
//   - the cards, the onboarding pages, the README and the user guide: nothing
//     names the Restart menu or the update pill as live, nothing says SSH
//     sessions read Not recorded, and the sidebar shot is still marked owed.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const tipText = (id: string): string => flat(JSON.stringify(TIPS_LIBRARY.find((t) => t.id === id)!.variants))
const card = (id: string): string => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)!))

const entry = changelog.find((e) => e.version === '2.1.3-beta.34')
const entryText = (): string => [entry?.highlights ?? '', ...(entry?.warnings ?? []), ...(entry?.changes ?? []).map((c) => c.description)].join('\n')

describe('the 2.1.3-beta.34 changelog entry', () => {
  it('is above beta.33, with highlights and warnings (under a later beta)', () => {
    // 2.1.3-beta.36 (lane SVB): a later beta's entry is on top now, with this
    // one under it; this pins the order, not the place, as beta.33's test
    // does since beta.34.
    expect(entry).toBeDefined()
    expect(changelog.filter((e) => e.version === '2.1.3-beta.34')).toHaveLength(1)
    expect(changelog.indexOf(entry!)).toBeGreaterThanOrEqual(0)
    expect(changelog[changelog.indexOf(entry!) + 1]?.version).toBe('2.1.3-beta.33')
    expect(entry!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(entry!.highlights?.length ?? 0).toBeGreaterThan(200)
    expect(entry!.warnings?.length ?? 0).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('is the version package.json and its lockfile carry, or an earlier one until a later cut moves them', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })

  it('has highlights that say the release as a user sees it, in the words of its features', () => {
    const h = entry!.highlights ?? ''
    expect(h).toContain('The Memory page is one tree')
    expect(h).toContain('One Restart, at the right of every session\'s status line')
    expect(h).toContain('the separate update pill and the Restart menu are gone')
    expect(h).toContain('a notice says what came back')
    expect(h).toContain('/rename in it renames the tab')
    expect(h).toContain('On a beta, a freeze of 5 s or more shows Froze on your tab, with Copy report.')
    expect(h).toContain('Ask Conductor on Claude Code 2.1.337 or later has a band of your machines and accounts')
  })

  it('has its own warnings, the rest of beta.33\'s in one line, and the way back to beta.33', () => {
    const w = entry!.warnings ?? []
    const joined = w.join('\n')
    expect(joined).toContain('Restart is now the one control for restarting a session: the separate update pill and the Restart menu are gone')
    expect(joined).toContain('Nothing restarts by itself.')
    // The VM check closed an SSH tab on the usual SSH path only; no other kind
    // of tab is ruled out, so the warning names none.
    expect(joined).toContain('Closing an SSH tab on the usual SSH path while it waits at its password prompt can hold the window for about 5 seconds')
    expect(joined).not.toContain('not an SSH Persistent one')
    expect(joined).toContain('Switch account lists only the accounts signed in on the tab\'s machine. For another account, press Other accounts, at the end of the list.')
    expect(joined).toContain('Pressing Sign in there leaves the dialog open over the tab: close it to reach the sign-in prompt.')
    expect(w).toContain('The other warnings of 2.1.3-beta.33 still apply.')
    expect(w.at(-1)).toBe('To go back to 2.1.3-beta.33, download its installer from the GitHub releases page and run it over this version.')
    // Each is a plain sentence: no Markdown.
    for (const x of w) expect(x, x).not.toMatch(/[*`#]/)
  })

  it('has the lines the lanes left for the cut: Ask Conductor with mods, and the installer', () => {
    const t = entryText()
    expect(t).toContain('Ask Conductor has a look of its own on Claude Code 2.1.337 or later')
    expect(t).toContain('/machines and /accounts show the same figures as a pane; Esc, or the same command again, closes it.')
    expect(t).toContain('An older Claude Code, or Ask Conductor on the other assistant, starts as before.')
    expect(t).toContain('Installing or updating no longer ends a running copy of the app without first asking it to close when another program opens or closes a window at that moment.')
    // The installer line is a fix, and Ask Conductor's a feature.
    const kind = (s: string) => entry!.changes.find((c) => c.description.startsWith(s))?.type
    expect(kind('Installing or updating no longer ends')).toBe('fix')
    expect(kind('Ask Conductor has a look of its own')).toBe('feature')
  })

  it('keeps the lines the lanes already wrote', () => {
    const t = entryText()
    expect(t).toContain('The Memory page is new: one tree of Claude Code\'s memory and rules on each machine.')
    expect(t).toContain('The app records each freeze')
    expect(t).toContain('One Restart, at the right of every session\'s status line')
    expect(t).toContain('After an update where you chose Keep running, a notice at the top right of the tabs says what came of them')
  })
})

describe('the Feature Guide and what Ask Conductor knows (beta.34)', () => {
  it('Services says Advanced counts the freezes, and points at the freeze entry', () => {
    const s = section('services')
    // Moved (STAT40, 2.1.3-beta.40): on every build. (Services v2, 2.1.3-beta.43: the week's line in place of the list.)
    expect(s).toContain('ends with one line, This week: Times, the freezes of the last seven days')
    expect(s).toContain('The line is on every build.')
    expect(s).toContain('Window when the window itself stopped answering, Not tracked when nothing could be named')
    expect(s).toContain('See A freeze, under Troubleshooting basics.')
  })

  it('Troubleshooting says what a freeze is, what is recorded, the Froze toast, Copy report and the log', () => {
    const t = section('troubleshooting')
    expect(t).toContain('A freeze, when the app stops answering for a moment.')
    expect(t).toContain('when its main process is held for 2 s or more, or its window stops answering')
    expect(t).toContain('freezes.jsonl in the logs folder, beside app.log')
    expect(t).toContain('A sleep of the PC is not a freeze and is not recorded.')
    expect(t).toContain('On every build, Services, Advanced ends with This week, the freezes of the last seven days')
    // Moved (STAT40, 2.1.3-beta.40): a slow freeze says Slow on the title bar, on every build, in place of the beta Froze toast.
    expect(t).toContain('a slow freeze (20 s or more, or three of 5 s or more within 10 minutes) makes Services in the title bar say Slow, not a toast')
    expect(t).not.toContain('shows Froze N s')
    // 2.1.3-beta.37 (crash recovery phase 1): a stable build now says the
    // last run's hang at the next start, and an error box is no freeze.
    // Moved (Services v2, 2.1.3-beta.43): a stable build has This week too.
    expect(t).toContain('A stable build also shows the next start\'s Not responding.')
    expect(t).toContain('Nor is the time an error box waits for you.')
    expect(t).toContain('Not responding 9 min from 01:54')
    // Every reason the record can give (freeze-watchdog.ts, freeze-record.ts):
    // a stable build, a test run, no shared memory or the worker did not start
    // (could not start), and not started.
    expect(t).toContain('Where the line\'s stack says off, it says why: a stable build, a test run, or that the stack watchdog could not start or had not started yet.')
  })

  it('the status line says there is one Restart, and where the conversation picker went', () => {
    const t = section('statusline')
    expect(t).toContain('There is no separate update pill or Restart menu: Restart is the one control.')
    // CXF38 part 2 (2.1.3-beta.38): the header's caret is gone; Pick a
    // conversation is a choice inside the Restart warning.
    expect(t).toContain('warning also offers Pick a conversation: with it on, Restart opens')
    expect(t).not.toContain('a caret with Pick a conversation')
    expect(t).not.toContain('Restart and pick a conversation')
  })

  it('the known issues give each live workaround', () => {
    const k = section('known-issues')
    // (a) the list is one machine's accounts
    expect(k).toContain('Switch account lists only the accounts signed in on the tab\'s machine')
    expect(k).toContain('Workaround: press Other accounts, at the end of the list (or the account on the status line): it lists every account, and Sign in beside one signs it in on that machine.')
    // (b) Sign in leaves the dialog open
    expect(k).toContain('Pressing Sign in in the Other accounts dialog leaves the dialog open over the tab')
    expect(k).toContain('Workaround: close the dialog to reach the sign-in prompt in the tab')
    // (c) 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so the entry about one closed at its password prompt is gone.
    expect(k).not.toContain('Closing an SSH tab on the usual SSH path')
  })

  it('has no em dash', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain('\u2014')
  })
})

describe('the tips (beta.34)', () => {
  it('the freeze tip says Slow, This week and Copy', () => {
    const t = tipText('tip.freeze-report')
    // Moved (STAT40, 2.1.3-beta.40): Slow in place of the Froze toast. 2.1.3-beta.43 (the tips): the log, the report of a freeze
    // the app had to be ended in, and the beta's repeat rule are the guide's to say.
    expect(t).toContain('says Slow when it is slow now; press it to open that line')
    expect(t).not.toContain('Froze 8 s')
    expect(t).toContain('press **Copy** on the This week line in Services, Advanced')
  })

  // 2.1.3-beta.42 (#825): the notice names only what stopped; every other tab comes back behind the Restoring cover, so Start the rest is gone.
  it('the notice tip says the stopped session in amber, and Dismiss; no Start the rest; the same tip says Resume, the kept ones and No answer', () => {
    const t = tipText('tip.restore-notice')
    expect(t).toContain('Keep running')
    expect(t).toContain('Restoring')
    expect(t).toContain('Dismiss')
    expect(t).toContain('in amber')
    expect(t).not.toContain('Start the rest')
    // 2.1.3-beta.43 (the tips): the password question, a machine that does not answer and the release notes are the guide's.
    for (const w of ['Resume', 'Restoring', 'is kept and starts when you open its tab']) expect(t, w).toContain(w)
  })

  it('the session name tip says /rename and the next start', () => {
    const t = tipText('tip.session-name')
    expect(t).toContain('/rename')
    expect(t).toContain('reaches Claude Code at its next start')
  })

  it('the Ask Conductor tip says the version, the band and the two panes', () => {
    const t = tipText('tip.ask-conductor-band')
    expect(t).toContain('2.1.337')
    expect(t).toContain('band above its prompt')
    expect(t).toContain('/machines')
    expect(t).toContain('/accounts')
    expect(TIPS_LIBRARY.find((x) => x.id === 'tip.ask-conductor-band')!.variants.primary.actionTarget).toBe('ask-conductor')
  })

  it('the Services tip says Relaunch, the Restart tip says the one Restart, and no tip names the old menu or pill', () => {
    expect(tipText('tip.services-panel')).toContain('Relaunch, which starts it again without restarting the app')
    expect(tipText('tip.restart-on-machine')).toContain('Reconnect only attaches to a session the machine kept.')
    const tips = TIPS_LIBRARY.map((t) => flat(JSON.stringify(t.variants))).join('\n')
    expect(tips.replace(/\*\*|\*|`/g, '')).not.toMatch(/Restart\W*menu|update pill|Restart and pick a conversation|Restart Claude Code on/i)
  })

  it('each new tip is short enough for its header pill and has no em dash', () => {
    for (const id of ['tip.freeze-report', 'tip.restore-notice', 'tip.session-name', 'tip.ask-conductor-band']) {
      const p = TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
      expect(p.shortText.length, id).toBeLessThan(60)
      expect(JSON.stringify(p), id).not.toContain('\u2014')
    }
  })
})

describe('the cards, the onboarding pages, the README and the user guide (beta.34)', () => {
  // The words the sweep allows: the places that say the old control is gone.
  const GONE = /no separate update pill or Restart menu|replaces its update pill and Restart menu|the separate update pill and the Restart menu are gone|the update pill and the Restart menu are gone|no Restart menu/gi
  // Read through the Markdown first: a card writes "**Restart** menu", which
  // the plain words would pass over (the review of this sweep found one).
  const plain = (text: string): string => text.replace(/\*\*|\*|`/g, '')
  const sweep = (text: string): string => plain(text).replace(GONE, '')
  // The old controls, as any surface could name them: the menu (with or
  // without Markdown between the words), its Restart-the-program item, the
  // pill, and the menu's conversation picker.
  const OLD = /Restart\W*menu|update pill|Restart and pick a conversation|Restart Claude Code on/i

  it('the sweep reads through Markdown: the line the first pass missed is caught', () => {
    expect(sweep('a session there has a **Restart** menu in its status strip')).toMatch(OLD)
    expect(sweep('**Restart Claude Code on** the machine')).toMatch(OLD)
    expect(sweep('There is no separate update pill or Restart menu: Restart is the one control.')).not.toMatch(OLD)
  })

  it('no onboarding page, card or guide names the Restart menu or the update pill as there, or Restart and pick a conversation', () => {
    const onboarding = readdirSync(resolve(ROOT, 'src/renderer/onboarding'))
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => ['src/renderer/onboarding/' + f, read('src/renderer/onboarding/' + f)] as const)
    const surfaces: Array<readonly [string, string]> = [
      ...onboarding,
      ['training-steps', flat(JSON.stringify(trainingSteps))],
      ['README.md', read('README.md')],
      ['docs/USER_GUIDE.md', read('docs/USER_GUIDE.md')],
      ['app-knowledge', APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')],
    ]
    expect(onboarding.length).toBeGreaterThan(5)
    for (const [name, text] of surfaces) {
      expect(sweep(text), name).not.toMatch(OLD)
    }
  })

  it('the Machines card says a session on another machine has the same one Restart', () => {
    const m = plain(card('machines'))
    expect(m).toContain('has the same Restart as every tab, at the right of its status line: it ends that program there and starts it again on the same conversation, installing a waiting update first')
    expect(m).not.toMatch(OLD)
  })

  it('the Ask Conductor card names its band and the two panes, for Claude Code only', () => {
    const s = trainingSteps.find((x) => x.id === 'ask-conductor')!
    const main = flat([...s.highlights, ...(s.bullets ?? [])].join('\n'))
    expect(flat(s.highlights.join('\n'))).toContain('On Claude Code 2.1.337 or later, a **band** above its prompt shows your machines, their helpers and your accounts by their week, live')
    expect(flat(s.highlights.join('\n'))).toContain('**/machines** and **/accounts** open the same figures as a pane')
    expect(flat((s.bullets ?? []).join('\n'))).toContain('a **band** of your machines and accounts above its prompt, and **/machines** and **/accounts** panes')
    expect(main).toContain('2.1.337')
    // Without Claude Code the card has its own lists, with neither.
    expect(s.withoutClaude?.highlights).toBeDefined()
    expect(s.withoutClaude?.bullets).toBeDefined()
    const without = flat(JSON.stringify(s.withoutClaude))
    expect(without).not.toContain('/machines')
    expect(without).not.toContain('band')
    // Its other bullets are the same as before.
    expect(s.withoutClaude!.bullets).toEqual((s.bullets ?? []).filter((b) => !b.includes('2.1.337')))
  })

  // 2.1.3-beta.44 (UNI44 PR 4): the tabs on the machines the user added are counted too, so these three say so.
  it('the Tokenomics card counts this computer and the tabs on the machines added', () => {
    const s = trainingSteps.find((x) => x.id === 'tokenomics')!
    expect(flat(s.summary)).toContain('cost you on this computer and in tabs on your machines, as its header says (**This computer**, or **This computer and machines**)')
    expect(flat(s.summary)).not.toContain('across every session')
    expect(flat((s.bullets ?? []).join('\n'))).toContain('sessions on this computer')
  })

  it('the cards say the one Restart, and its warning\'s Pick a conversation (the caret went in 2.1.3-beta.38)', () => {
    const c = flat(JSON.stringify(trainingSteps))
    expect(c).toContain('**Restart**, at the right of the status line, carries on with the same conversation, after a short warning')
    expect(c).toContain('**Pick a conversation** in that warning resumes a recent one instead')
    expect(c).toContain('**Pick a conversation**, in the Restart warning')
    expect(c).not.toContain('caret in the session header')
  })

  it('the Session Configuration card says the one Restart, the notice after an update and the session name', () => {
    const c = card('session-options')
    expect(c).toContain('**Restart**, at the right of every session\'s status line, ends the assistant where it runs')
    expect(c).toContain('**Tell session** for a busy one')
    expect(c).toContain('come back together behind one **Restoring** cover')
    expect(c).not.toContain('Start the rest')
    expect(c).toContain('**/rename** in Claude Code renames the tab')
    // The card for a user without Claude Code says the same Restart and notice, and no /rename.
    const without = flat(JSON.stringify(trainingSteps.find((s) => s.id === 'session-options')!.withoutClaude))
    expect(without).toContain('**Restart**, at the right of every session\'s status line')
    expect(without).toContain('come back together behind one **Restoring** cover')
    expect(without).not.toContain('/rename')
  })

  it('the Settings card says Advanced counts the freezes, and Slow', () => {
    const s = card('settings')
    // Moved (STAT40, 2.1.3-beta.40): on every build, and Slow replaces the Froze toast. (Services v2: the week's line.)
    expect(s).toContain('Advanced ends This computer\'s card with **This week**, how many freezes and for how long, and a freeze that is slow now makes the part say **Slow**')
    expect(s).not.toContain('**Froze**')
  })

  it('a card names the Memory page, and the Memory tips are about the tree', () => {
    expect(card('memory-visualiser')).toContain('One tree of Claude Code')
    expect(tipText('tip.memory-visualiser')).toContain('one tree')
  })

  it('the README says what Tokenomics counts, and no longer says SSH sessions read Not recorded', () => {
    const r = read('README.md')
    expect(r).toContain('Tokenomics counts this computer and the Claude Code and Codex tabs on the machines you added, as its header says (*This computer*, or *This computer and machines*)')
    expect(r).toContain('older usage and sessions with no account profile read *Not recorded*')
    expect(r).not.toContain('older usage, SSH sessions and sessions with no account profile read *Not recorded*')
  })

  it('the README says the one Restart, Ask Conductor\'s look and the freeze record', () => {
    const r = read('README.md')
    expect(r).toContain('has the same **Restart** as every tab, at the right of its status line')
    expect(r).toContain('On Claude Code 2.1.337 or later it has a look of its own: a band above its prompt')
    expect(r).toContain('is recorded in `freezes.jsonl` beside `app.log`')
  })

  it('the README still marks the sidebar shot as owed to the owner, and the shot is not replaced', () => {
    const raw = readFileSync(resolve(ROOT, 'README.md'), 'utf8')
    expect(flat(raw)).toContain('<!-- Screenshot owed (2.1.3-beta.33 surface sweep): shot-sidebar.png shows the beta.32 sidebar. Still owed to the owner at the 2.1.3-beta.34 surface sweep')
    expect(raw).toContain('docs/screenshots/shot-sidebar.png')
  })

  it('the user guide says the one Restart, the freeze record, /rename and what Tokenomics counts', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('**Restart**, at the right of every session\'s status line, ends Claude Code or')
    expect(g).toContain('**Tell session** asks a busy session to stop its background agents and commands, then write a resume prompt')
    expect(g).toContain('**Freezes.** The app records each freeze')
    expect(g).toContain('**A server that could not start** says why')
    expect(g).toContain('**`/rename`** in Claude Code: the tab takes the new name too')
    expect(g).toContain('Tokenomics counts this computer and the Claude Code and Codex tabs on the machines you added, as its header says (*This computer*, or *This computer and machines*)')
    expect(g).toContain('Older usage, sessions run outside the app and sessions with no account profile read *Not recorded*')
    expect(g).not.toContain('Older usage, SSH sessions, sessions run outside the app')
  })
})
