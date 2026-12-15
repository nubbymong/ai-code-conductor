// 2.1.3-beta.28 release copy (the user-facing surface sweep). The changelog guard
// checks only that CHANGELOG.md is in sync, so this pins what the beta's entry
// and the surfaces beside it must say, and must not keep:
//   - the entry is the close and update dialogs' lines, the restore after an
//     update with nothing asked, the first tab's start-up checks side by side,
//     a plain SSH tab's usage reaching its account, and the Accounts page's
//     lines (several open, one closed shape, the estimate mark, the rate limit
//     once, isolation changes once);
//   - its first warning says the update ONTO this version still asks once
//     (2.1.3-beta.27 and earlier mark nothing), and the two-minute warning
//     says what holds now;
//   - it carries beta.27's standing warnings forward as they were, drops the
//     four notices of where the Account usage page's parts went (beta.27's own
//     entry keeps them; a start that skips beta.27 reads them there), and ends
//     with the go-back line for beta.27;
//   - what it says of the dialogs, the Accounts page and the SSH tab is the
//     words the app uses, and the surfaces beside it no longer say a line is
//     the only one open;
//   - the surfaces that say an update with Save sessions asks nothing also
//     say an update from beta.27 or earlier still asks once.
// beta27-release-copy.test.ts keeps what beta.27's own entry said.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { closeDialogText, SAVE_SESSIONS_LEAD, type CloseDialogTab } from '../../../src/renderer/utils/closeDialogText'
import { shouldPredetermineRestoredAccount } from '../../../src/renderer/utils/sessionLaunch'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))

const entry = changelog.find((e) => e.version === '2.1.3-beta.28')!
const previous = changelog.find((e) => e.version === '2.1.3-beta.27')!
const lines = entry.changes.map((c) => c.description)
const warnings = entry.warnings ?? []
const everything = [entry.highlights ?? '', ...warnings, ...lines].join('\n')
const line = (start: string): string => lines.find((l) => l.startsWith(start))!
const warning = (start: string): string => warnings.find((w) => w.startsWith(start))!
const section = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

describe('the 2.1.3-beta.28 changelog entry', () => {
  it('is in the changelog once, dated, with highlights and warnings, just above beta.27', () => {
    // It was the top entry when it shipped; beta29-release-copy.test.ts holds the top entry now.
    expect(changelog.indexOf(entry)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.28')).toHaveLength(1)
    expect(changelog.indexOf(previous)).toBe(changelog.indexOf(entry) + 1)
    expect(entry.date).toBe('2026-12-04')
    expect(entry.highlights).toContain('The close and update dialogs now say what Save sessions and Close sessions do to each kind of tab you have open, with a count for each.')
    expect(entry.highlights).toContain('starting with the update you make from this version')
    expect(warnings.at(-1)).toBe('To go back to 2.1.3-beta.27, download its installer from the GitHub releases page and run it over this version.')
    expect(warnings.filter((w) => w.startsWith('To go back to '))).toHaveLength(1)
    for (const c of entry.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('says the update onto this version still asks once, and what to do on Windows with kept sessions', () => {
    const w = warning('The update onto this version still asks you to resume your sessions, once')
    expect(w).toContain('because 2.1.3-beta.27 and earlier do not mark the tabs they save for an update')
    expect(w).toContain('the resume prompt and, with Settings, Accounts, Resuming sessions set to Ask each time, the account question for each tab')
    expect(w).toContain('answer the resume prompt within five minutes of this version opening, and each tab\'s account question within five minutes of that tab first showing, or those sessions are ended')
    expect(w).toContain('From the update you make from this version on, Save sessions reopens your tabs by itself, with nothing asked.')
    // The same words the Feature Guide holds, and the five minutes the session helper keeps.
    expect(flat(section('machines'))).toContain('(an update made while the resume prompt was still unanswered, or an update from 2.1.3-beta.27 or earlier), a kept session whose tab is not restored within five minutes of the new version opening is ended')
    expect(read('src/main/session-helper/manager.ts')).toContain('const KEPT_TAKE_OVER_WAIT_MS = 5 * 60_000')
    // The limit starts again when the tab is first shown, while its launch may
    // wait at its account question (manager.ts tabShown), and the Feature Guide says so.
    expect(read('src/main/session-helper/manager.ts')).toContain("e.timer = this.keptWait(sid, e.record, ' of being shown')")
    expect(flat(section('machines'))).toContain('So is one whose tab, once shown, waits at its account question (Settings, Accounts, Resuming sessions set to Ask each time) for more than five minutes.')
    // The setting's own words, and the rule: an update's restore carries each tab on its own account, whatever the setting says.
    expect(read('src/renderer/components/SettingsPage.tsx')).toContain('<option value="ask">Ask each time, with that account already chosen</option>')
    expect(shouldPredetermineRestoredAccount('ask', { afterUpdate: true })).toBe(true)
    expect(shouldPredetermineRestoredAccount('ask')).toBe(false)
  })

  it('says what holds now in the two-minute warning: Windows, the terminals and the sessions the helper holds, the dialog\'s count', () => {
    const w = warning('On Windows, choosing Save sessions at an update keeps')
    expect(w).toContain('keeps the terminals and the Claude Code and Codex sessions the session helper holds running only if the new version opens within two minutes of the old one closing')
    expect(w).toContain('The installer\'s pages count toward those two minutes, so finish the installer promptly.')
    expect(w).toContain('The update dialog says how many of your tabs it keeps running.')
    // An agent session is let go of the same way as a terminal, on Windows only (manager.ts releaseForUpdate, keptThroughUpdate).
    const manager = read('src/main/session-helper/manager.ts')
    expect(manager).toContain("if (this.os !== 'windows' || this.quitting) return out")
    expect(flat(section('known-issues'))).toContain('waits two minutes for the new version, counted from when the old version closes')
    // 2.1.3-beta.38 (RECP3): a Claude Code or Codex session the helper keeps
    // through an update waits 30 minutes on Windows (manager.ts
    // AGENT_AWAY_SECS); only one a version before 2.1.3-beta.38 started still
    // has the terminals' two minutes, and its tab resumes if it ends.
    expect(flat(section('known-issues'))).toContain('With Claude Code and Codex sessions through the session helper on, a Claude Code or Codex session the helper keeps through an app update waits 30 minutes; one that a version before 2.1.3-beta.38 started waits the same two minutes, and if it ends, its tab resumes its conversation in a new session.')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (planning #566, lane L15)
    expect(flat(section('machines'))).toContain('you choose Keep running on the update dialog and the new version opens within 30 minutes of the old one closing (two minutes for a session that a version before 2.1.3-beta.38 started)')
  })

  it('warns about a CLAUDE_CONFIG_DIR on the host, with the workaround the Feature Guide gives', () => {
    const w = warning('A Claude Code tab over SSH is matched to one of your accounts')
    expect(w).toContain('by the email in the .claude.json file in your home folder on that machine')
    // It names the account whose line gets the figures: the one in that file, not the one the tab runs on.
    expect(w).toContain('signed in as another account, the tab\'s status line still names the account in that .claude.json file, so the Accounts page shows the tab\'s figures on that account\'s line and counts it In use.')
    expect(w).toContain('Leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.')
    const knowledge = flat(section('known-issues'))
    expect(knowledge).toContain('the tab\'s status line names the account in that file, and the Accounts page shows the tab\'s figures on that account\'s line')
    expect(knowledge).toContain('Accounts page and SSH tabs: a Claude Code tab over SSH is matched to one of your accounts by the email in the .claude.json file in your home folder on that machine.')
    expect(knowledge).toContain('Workaround: leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.')
  })

  it('carries beta.27\'s standing warnings forward, each as it was, and drops only the four notices of where the page\'s parts went', () => {
    const standing = (previous.warnings ?? []).filter((x) => !x.startsWith('To go back to '))
    const moved = (previous.warnings ?? []).filter((x) => x.startsWith('The Account usage page is now') || x.startsWith('A card\'s On machines lines') || x.startsWith('Settings, Accounts no longer lists') || x.startsWith('Machines\' Manage button'))
    expect(moved).toHaveLength(4)
    const carried = standing.filter((x) => !moved.includes(x) && !x.startsWith('On Windows, choosing Save sessions at an update keeps'))
    expect(carried).toHaveLength(6)
    for (const x of carried) expect(warnings, x).toContain(x)
    for (const x of moved) expect(warnings, x).not.toContain(x)
    expect(warnings.some((x) => x.includes('2.1.3-beta.26'))).toBe(false)
    // Nothing carried names the page that went.
    for (const x of warnings) expect(x).not.toContain('Account usage')
  })

  it('names the dialogs\' lines as the app words them, for each kind of tab', () => {
    let n = 0
    const id = () => `tab-${++n}`
    const tabs: CloseDialogTab[] = [
      { id: id(), sessionType: 'local' },
      { id: id(), sessionType: 'local' },
      { id: id(), sessionType: 'local', shellOnly: true },
      { id: id(), sessionType: 'ssh', sshConfig: {} },
      { id: id(), sessionType: 'ssh', sshConfig: { detachable: false } },
      { id: id(), sessionType: 'local', neverStarted: true },
      { id: id(), sessionType: 'local', shellOnly: true, transient: true },
    ]
    const update = closeDialogText('update', tabs, { agents: 1, terminals: 0 })
    expect(update.lead).toBe(SAVE_SESSIONS_LEAD)
    expect(SAVE_SESSIONS_LEAD).toBe('With Save sessions:')
    expect(update.lines).toEqual([
      '1 keeps running through the update and comes back in its tab.',
      '1 SSH session keeps running on its host and reconnects.',
      '1 restarts and picks up its conversation.',
      '1 SSH session restarts.',
      '1 terminal restarts as a new terminal.',
      '1 tab that has not started comes back as it is.',
      '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
    ])
    // Seven tabs: Close sessions ends all but the SSH Persistent one (it keeps running on its host) and the one that has not started.
    expect(update.close).toBe('Close sessions ends 5 and closes every tab; the SSH session keeps running on its host.')
    const dialogs = line('The close and update dialogs now say what each button does')
    expect(dialogs).toContain('Under With Save sessions, the update dialog says how many keep running through the update and come back in the same tabs, how many SSH sessions keep running on their hosts and reconnect, how many restart and pick up their conversations, how many SSH sessions restart, and how many terminals restart as new terminals.')
    expect(dialogs).toContain('A tab that has not started (it reads Not started) comes back as it is')
    expect(dialogs).toContain('a tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back')
    // The quit dialog has no line for sessions that keep running through an update, and says the next launch.
    const quit = closeDialogText('close', tabs, { agents: 0, terminals: 0 })
    expect(quit.lines).toContain('2 stop now and pick up their conversations at the next launch.')
    expect(quit.lines.some((l) => l.includes('keep running through the update'))).toBe(false)
    expect(dialogs).toContain('The quit dialog does the same for the next launch.')
    // The old words are gone, and the fix line says what Close sessions leaves.
    expect(read('src/renderer/components/CloseDialog.tsx')).not.toContain('close them and they are gone')
    expect(line('The close and update dialogs said that sessions you close are gone.')).toContain('An SSH Persistent session keeps running on its host when you choose Close sessions, and the dialog now says so.')
    expect(entry.changes.find((c) => c.description.startsWith('The close and update dialogs said'))!.type).toBe('fix')
  })

  it('claims no more than the first-tab fix does', () => {
    const first = line('On a slow PC, a session that starts while the app is still starting')
    expect(first).toContain('the start-up checks it waits for now run side by side instead of one after another')
    expect(first).toContain('It still waits up to 5 seconds for the check that brings its status line and resume list.')
    expect(first).toContain('restart the tab once the app has started')
    expect(read('src/main/script-folders.ts')).toContain('export const SCRIPT_FOLDERS_LAUNCH_WAIT_MS = 5000')
    expect(read('src/main/ipc/pty-handlers.ts')).toContain('if (holds.length > 0) await Promise.all(holds)')
    // The Feature Guide's known issue says the same wait, and the same workaround.
    expect(flat(section('known-issues'))).toContain('a session that starts meanwhile waits up to 5 seconds for that check')
  })

  it('says a Claude Code tab over SSH counts toward its account, as the page and the sink do', () => {
    const ssh = line('A Claude Code tab over SSH, on the usual SSH path rather than through the session helper, now counts toward its account')
    expect(ssh).toContain('the account shows In use with the tab\'s live figures')
    expect(entry.changes.find((c) => c.description === ssh)!.type).toBe('fix')
    const sink = read('src/main/usage/account-usage.ts')
    // No transcript path is asked for (the shim sends none); the email is.
    expect(sink).toContain("if (typeof accountEmail !== 'string' || !accountEmail) { noteRemoteNotFiled(sessionId, 'its status line names no account email'); return }")
    expect(sink).not.toMatch(/typeof transcriptPath !== 'string' \|\| !transcriptPath\) return\s+if \(typeof accountEmail/)
    expect(flat(section('accounts'))).toContain('a session on another machine over SSH counts too, matched by the account its status line names')
  })

  it('says the Accounts page\'s lines as the page draws them', () => {
    const open = line('On the Accounts page, lines open and close on their own')
    expect(open).toContain('any number can be open at once, and Escape closes the open line you are in')
    // The ledger's open lines, its 64 px shape, its Running row and its
    // per-model caption went with the 2.1.3-beta.31 dashboard (#534: one 40 px
    // line, the right bar): the released lines are held to their own words.

    const shape = line('Every closed line on the Accounts page has one shape')
    expect(shape).toContain('the name and plan, then the email and the account\'s roles, with the email shortened first when there is not room')
    expect(shape).toContain('How many tabs run on an account is on its open line, in a Running row.')
    expect(shape).toContain('A per-model limit at 90% or more is named in place of a reset time, for example Opus 92% used.')
    // planning #518: the rule is the Machines page's too, so it moved to the shared row parts.
    expect(read('src/renderer/components/rows/layout.ts')).toContain("export const ROW_RULE = 'var(--border-strong)'")

    const estimate = line('A figure on the Accounts page that is an estimate is marked ~')
    expect(estimate).toContain('The open line\'s Readings row is now called Usage read.')
    expect(estimate).toContain('How readings work says what ~ means.')
    // 2.1.3-beta.32 (the approved "Accounts page" mockup v1) merged the Usage
    // read row into the Usage heading ("Last reading 4 min ago"; its source
    // the tooltip). The beta.28 entry stays as it shipped.
    expect(read('src/renderer/components/accounts/UsageCell.tsx')).not.toContain("label: 'Usage read'")
    expect(read('src/renderer/components/accounts/UsageCell.tsx')).toContain('export function usageAside(')
    expect(read('src/renderer/components/accounts/UsageCell.tsx')).toContain("`${approx ? '~' : ''}${used}% used`")
    // How readings work (RENEWAL_BODY) was drawn nowhere once beta.31 took its
    // panel away, and lane L7's review (F6) removed it; what ~ means is the
    // estimate's own words, the Usage heading's tooltip (estimateLine).
    expect(read('src/renderer/components/accounts/usage-parts.tsx')).not.toContain('RENEWAL_BODY')
    expect(read('src/renderer/components/accounts/usage-parts.tsx')).toContain("`Last reading ${ago} · estimate`")

    const limited = line('When Anthropic\'s rate limit makes the app\'s background check wait')
    expect(limited).toContain('the Usage heading now says so once for the page: Background check rate limited, with a countdown to when it retries. An open line says Rate limited and the countdown on its Usage read row.')
    // 2.1.3-beta.32 (planning #565, no sentence): the page says the state, and
    // whose check waits is its tooltip. The beta.28 entry stays as it shipped.
    // Lane L7's review (F7): the page's words live in words.ts.
    expect(read('src/renderer/components/accounts/words.ts')).toContain("export const RATE_LIMITED_PAGE_LEAD = 'Rate limited · retries in'")
    expect(read('src/renderer/components/accounts/words.ts')).toContain("export const RATE_LIMITED_PAGE_TITLE = 'Background check rate limited'")
    expect(read('src/renderer/components/accounts/usage-parts.tsx')).toContain("export const RATE_LIMITED_LEAD = 'Rate limited · next check in'")

    const isolation = line('What account isolation changed for your sessions is now said once')
    expect(isolation).toContain('at the foot of the Accounts page behind What account isolation changed')
    // The source it described is gone: 2.1.3-beta.31 took the Accounts page's
    // foot away (owner, 2026-12-08), and the list with it. The beta.28 entry
    // stays as it shipped.
    expect(read('src/renderer/components/settings/AccountIsolationNotice.tsx')).not.toContain('What account isolation changed</button>')
  })

  it('keeps to plain public words', () => {
    expect(everything).not.toMatch(/—/)
    expect(everything).not.toMatch(/#\d/)
    expect(everything).not.toMatch(/\bCodex tab\b/)
    expect(everything).not.toMatch(/GHSA|planning|advisory/i)
    expect(everything).not.toMatch(/Usage page/)
  })
})

describe('the surfaces beside the entry say what the merged beta does', () => {
  it('no surface says one account line is the only one open', () => {
    for (const t of TIPS_LIBRARY) expect(JSON.stringify(t.variants), t.id).not.toMatch(/One line is open at a time/i)
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.accounts-page-line')!
    // 2.1.3-beta.31 (planning #534): lines no longer open; a line opens the
    // account's details in the right bar, and Escape closes them.
    expect(JSON.stringify(tip.variants)).not.toContain('Several lines can be open at once')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toMatch(/one line is open at a time/i)
    for (const file of ['src/renderer/training-steps.ts', 'README.md', 'docs/USER_GUIDE.md']) expect(read(file), file).not.toMatch(/one line is open at a time/i)
    expect(read('docs/USER_GUIDE.md')).not.toContain('Lines open and close on their own')
    expect(read('docs/USER_GUIDE.md')).toContain('Escape closes the details.')
  })

  it('the tip on Resuming sessions says an update with Save sessions asks nothing, as the setting\'s own help does', () => {
    const tip = TIPS_LIBRARY.find((t) => JSON.stringify(t.variants).includes('Resuming sessions'))!
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (planning #566, lane L15)
    expect(JSON.stringify(tip.variants)).toContain('After an app update where you chose **Keep running**, nothing is asked: each session keeps the account it was on.')
    expect(read('src/renderer/components/SettingsPage.tsx')).toContain('After an app update where you chose Save sessions, you are not asked: each session keeps the account it was on.')
  })

  it('every surface that says an update with Save sessions asks nothing says an update from beta.27 or earlier still asks once', () => {
    const once = 'An update from 2.1.3-beta.27 or earlier still asks, once, as opening the app again does.'
    const accountsTip = TIPS_LIBRARY.find((t) => JSON.stringify(t.variants).includes('Resuming sessions'))!
    expect(accountsTip.variants.primary.body).toContain(`each session keeps the account it was on. ${once}`)
    const updateTip = TIPS_LIBRARY.find((t) => t.id === 'tip.update-keeps-terminals')!
    expect(updateTip.variants.primary.body).toContain(`however long those pages stay open. ${once}`)
    expect(read('src/renderer/training-steps.ts')).toContain(`the tab shows the same session again, however long those pages stay open. ${once.slice(0, -1)}',`)
    expect(read('README.md')).toContain(`even a tab you open later. ${once}`)
    expect(flat(section('accounts'))).toContain('An update from 2.1.3-beta.27 or earlier still asks, once, as opening the app again does.')
  })

  it('the README keeps both hand-merged lines: the update restore and the rate limit countdown', () => {
    const readme = read('README.md')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (planning #566, lane L15)
    expect(readme).toContain('On Windows they do survive an app update when you choose Keep running: the new version reopens your tabs with nothing asked (no resume prompt, no account picker), and each restored tab takes over the same running session, with no resume, even a tab you open later.')
    // 2.1.3-beta.31 (lane L11 fix round 1): the dashboard has no Usage
    // heading; the countdown is a line under the page's contexts.
    // beta31-release-copy.test.ts pins the new sentence.
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover (planning #565)
    expect(readme).toContain('while Anthropic rate-limits those checks, the page says so under its contexts, with a countdown to the next one, once for the whole page.')
  })

  it('the Feature Guide says an update from beta.27 or earlier still asks once, and what each dialog line means', () => {
    const closing = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
    expect(closing).toContain('So does the start after an update from 2.1.3-beta.27 or earlier, once: the version you update from marks the tabs it saves, and those versions do not.')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (planning #566, lane L15)
    expect(closing).toContain('A tab that reads Not started (its provider is off, or its start was refused) runs nothing: it comes back as it is, at an update and at a quit alike, and Close all has nothing to end in it.')
    expect(closing).toContain('Close all ends every session and closes its tab, except that an SSH Persistent session keeps running on its host while its tab closes.')
  })
})
