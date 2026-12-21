// 2.1.3-beta.26 release copy (the user-facing surface sweep). The changelog guard
// checks only that CHANGELOG.md is in sync, so this pins what the beta's entry
// and the surfaces beside it must say, and must not keep:
//   - the entry names the page as the app does (Account usage), uses the app's
//     own label After connecting, run command, carries the go-back warning, and
//     drops the sentence that said a lapsed account is checked every few minutes
//     (the app renews no sign-in);
//   - the remote session helper's lines say which shapes still keep the usual
//     SSH path, and a Codex session on a machine whose logind gave no answer
//     goes through the helper, not kept;
//   - the Feature Guide reference, the Machines tour step, the user guide and the
//     README say where the context meter, the cost and the limit bars come from,
//     that a GitHub sign-in ends with its window (#504),
//     that a hidden Agent Canvas hears no keys (#505), and what the helper now
//     carries.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)

const entry = changelog.find((e) => e.version === '2.1.3-beta.26')!
const lines = entry.changes.map((c) => c.description)
const everything = [entry.highlights ?? '', ...(entry.warnings ?? []), ...lines].join('\n')

describe('the 2.1.3-beta.26 changelog entry', () => {
  it('is in the changelog once, dated, with highlights and warnings', () => {
    // It was the top entry when it shipped; beta27-release-copy.test.ts holds the top entry now.
    expect(changelog.indexOf(entry)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.26')).toHaveLength(1)
    expect(entry.date).toBe('2026-12-03')
    expect(entry.highlights).toContain('The Account usage page was reworked')
    expect(entry.highlights).toContain('remote sessions through the session helper now reach the Linux tab shapes')
    expect(entry.warnings!.at(-1)).toBe('To go back to 2.1.3-beta.25, download its installer from the GitHub releases page and run it over this version.')
    expect(entry.warnings!.some((w) => w.startsWith('The app no longer renews a Claude Code account\'s sign-in.'))).toBe(true)
  })

  it('names the page as the app does and keeps to plain public words', () => {
    expect(everything).not.toContain('Usage page')
    expect(everything).not.toContain('Accounts page')
    expect(everything).not.toMatch(/—/)
    expect(everything).not.toMatch(/#\d/)
    expect(everything).not.toMatch(/\bCodex tab\b/)
    expect(everything).not.toMatch(/GHSA|planning|advisory/i)
    expect(everything).not.toMatch(/post-connect/i)
    expect(everything).toContain('After connecting, run command')
  })

  it('drops the sentence that said a lapsed account is checked again every few minutes', () => {
    expect(everything).not.toContain('checked again every few minutes')
    expect(everything).not.toContain('it waits until you sign it in again, or for a few hours')
    expect(lines.filter((l) => l.includes('is not checked: its card says Last reading'))).toHaveLength(1)
  })

  it('says the Anthropic rate limit holds the Claude Code checks, not every check', () => {
    const l = lines.find((x) => x.includes('for the time it names or for a wait that grows from 15 minutes to 4 hours'))!
    expect(l).toContain('the Claude Code checks all wait')
    expect(l).not.toContain('every check waits')
  })

  it('keeps one remote lane: an intro, then its parts, with their exceptions named', () => {
    const intro = lines.findIndex((l) => l.startsWith('Remote sessions through the session helper now reach the Linux tab shapes'))
    expect(intro).toBeGreaterThanOrEqual(0)
    expect(entry.changes[intro].type).toBe('feature')
    // The switch is shown in the Windows app only (SettingsPage.tsx), as beta.25 said.
    expect(lines[intro]).toContain('a preview in the app on Windows, off by default')
    expect(entry.highlights).toContain('(a preview in the app on Windows, off by default)')
    expect(everything).not.toContain('a preview, off by default')
    // The live check reached no Codex session and no machine whose logind gave no answer.
    expect(lines[intro]).toContain('Most of what they say was tried on a Linux x86-64 machine. Tests alone cover the rest, among it Codex sessions, the password and passphrase dialog, Claude Code\'s one-click Update installed offer, a sign-in tab, and a machine whose logind gives the Check no answer.')
    const part = (start: string) => lines.findIndex((l) => l.startsWith(start))
    for (const start of [
      'A Claude Code or Codex session on another machine through the helper has a Restart menu',
      'A config that keeps a password now signs in with it through the helper',
      'A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use',
      'A Terminal only SSH tab, and the partner terminal beside an SSH tab',
      'A config\'s After connecting, run command now goes through the helper too',
      'A sudo that an After connecting, run command calls by name',
      'An SSH Persistent tab now goes through the helper on a Linux machine whose logind ends your processes',
    ]) {
      expect(part(start), start).toBeGreaterThan(intro)
      expect(entry.changes[part(start)].type, start).toBe('feature')
    }
    const shell = lines[part('A Claude Code tab keeps the usual SSH path when its After connecting, run command opens a shell of its own')]
    expect(shell).toContain('where the machine\'s login shell is not bash, zsh, sh, dash, ksh, mksh, ash or yash')
    expect(shell).toContain('In either case a Codex session starts nothing and says what to change')
    const where = lines[part('Where the app cannot answer ssh\'s password prompt')]
    expect(where).toContain('a Codex session starts nothing and says why')
    const sudo = lines[part('A sudo that an After connecting, run command calls by name')]
    expect(sudo).toContain('A Claude Code tab in a container keeps the usual SSH path, and a Codex session in one starts nothing')
  })

  it('says what a machine whose logind gave no answer does for Claude Code and for Codex', () => {
    const l = lines.find((x) => x.startsWith('On a Linux machine whose logind gave the Check no answer'))!
    expect(l).toContain('a Claude Code SSH Persistent tab keeps the usual SSH path, as before')
    expect(l).toContain('a Codex SSH Persistent session there now goes through the helper, not kept, where in 2.1.3-beta.25 it started nothing')
    expect(l).not.toContain('keeps the usual SSH path, as before.')
    // The earlier wording said the machine keeps the usual SSH path for every tab: true for Claude Code only.
    expect(everything).not.toContain('A machine whose logind gave the Check no answer keeps the usual SSH path')
  })

  it('says who the cancelled password question and the typed password are for', () => {
    const l = lines.find((x) => x.startsWith('A key with a passphrase, or a password for a machine none of whose configs'))!
    // Only a password question's cancel ends the connection; a cancelled passphrase loads no key.
    expect(l).toContain('When you cancel a password question, or let it time out, the connection is ended first, so nothing is sent and the machine counts no failed try; a cancelled passphrase loads no key.')
    expect(l).not.toContain('When you cancel the question,')
    expect(l).toContain('It is held in memory only, never written to disk.')
  })

  it('names no fix for a key config blocked by another config: that never shipped (beta.25 refused only a tab\'s own password)', () => {
    expect(everything).not.toContain('A key config is no longer blocked')
    expect(everything).not.toContain('works through its short name')
  })

  it('says every tab with an After connecting, run command keeps the usual path on a login shell outside the sh family', () => {
    const l = lines.find((x) => x.startsWith('A Claude Code tab keeps the usual SSH path when its After connecting, run command opens a shell of its own'))!
    expect(l).toContain('and any tab with an After connecting, run command (or a Terminal only tab in a container) keeps it where the machine\'s login shell is not')
    expect(l).not.toContain('any tab with such a command')
  })

  it('says what a helper tab\'s account figures were in beta.25: asked of Anthropic, not nothing', () => {
    const l = lines.find((x) => x.startsWith('A Claude Code tab through the session helper on another machine now counts its account as in use'))!
    expect(l).toContain('Before, the app asked Anthropic for the account\'s figures for the tab, at most once a minute, and the tab showed Model limits: not available when this computer had no current reading of it.')
    expect(l).not.toContain('it showed nothing for an account no session on this computer was using')
  })

  it('has a fix line for a helper tab carrying on with its own conversation by id, where beta.25 took the newest', () => {
    const at = lines.findIndex((x) => x.startsWith('Restart of a Claude Code tab through the session helper, and its restore when the app starts again, now carry on with that tab\'s own conversation, by its id.'))
    expect(at).toBeGreaterThanOrEqual(0)
    expect(entry.changes[at].type).toBe('fix')
    expect(lines[at]).toContain('Before, a new start there took the newest conversation in its folder, so two tabs in one folder could come back on each other\'s.')
    expect(lines[at]).toContain('A tab with no message sent yet still carries on with the newest one.')
    expect(lines.filter((x) => x.includes('A tab with no message sent yet'))).toHaveLength(1)
  })

  it('says only an idle account whose sign-in has lapsed misses use made elsewhere', () => {
    const w = entry.warnings!.find((x) => x.startsWith('The app no longer renews a Claude Code account\'s sign-in.'))!
    expect(w).toContain('Until then an idle account whose sign-in has lapsed shows its last reading, marked as an estimate, and use made elsewhere on it does not show.')
    expect(w).not.toContain('an account with no session open shows its last reading')
  })

  it('says the sudo-rs fix is on the usual SSH path', () => {
    const l = lines.find((x) => x.startsWith('On a machine whose sudo is sudo-rs'))!
    expect(l).toContain('the usual SSH path now types a config\'s saved sudo password at sudo\'s prompt')
    expect(l).toContain('with the setting on or off')
  })
})

describe('the Feature Guide reference', () => {
  it('says where the context meter, the cost and the limit bars come from, and what the AI usage popover skips', () => {
    const body = section('statusline')
    expect(body).toContain('The context bar, its percentage and the token count beside it come only from the session\'s own status line, one reading at a time')
    expect(body).toContain('a new session shows no context meter until its status line first reports')
    expect(body).toContain('A Claude Code or Codex session\'s cost and its 5-hour and weekly bars come from its own status line too, never from a dollar figure or a 5h percentage in the conversation.')
    expect(body).toContain('The AI usage popover leaves a Terminal only tab out')
  })

  it('says a GitHub sign-in ends with the window that started it', () => {
    expect(section('github')).toContain('A sign-in with a one-time code belongs to the window that started it: if that window reloads, crashes or closes, the sign-in is cancelled')
  })

  it('says a canvas in a session you switched away from hears no keys', () => {
    expect(section('canvas-review-model')).toContain('A canvas in a session you have switched away from does not react to Escape, the arrow keys or the zoom keys you press in the session in front.')
  })

  it('writes none of it with an em dash', () => {
    for (const id of ['statusline', 'github', 'canvas-review-model']) expect(section(id), id).not.toMatch(/—/)
  })
})

describe('the Machines tour step, the user guide and the README', () => {
  it('the Machines step says what a machine card and a session there now have', () => {
    const step = trainingSteps.find((s) => s.id === 'machines')!
    const text = flat(step.highlights.join(' '))
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(text).toContain('Its bar also shows, under **Software**, the Claude Code and Codex versions its last Check found.')
    // 2.1.3-beta.34: the Restart menu is gone; the one Restart does the same, and installs a waiting update first.
    expect(text).toContain('has the same **Restart** as every tab, at the right of its status line: it ends that program there and starts it again on the same conversation, installing a waiting update first')
    expect(text).toContain('a key passphrase, or a password no config of the machine keeps, is asked for in a dialog')
    expect(text).not.toMatch(/—/)
  })

  it('the user guide says where the context meter comes from', () => {
    expect(read('docs/USER_GUIDE.md')).toContain('The meter comes only from the session\'s own status line, so a figure in the conversation (a reply that says 100% used, say) cannot move it')
  })

  it('the README says a machine can be added with a saved password and what the helper now carries', () => {
    const readme = read('README.md')
    expect(readme).toContain('over SSH with a key or a saved password')
    expect(readme).toContain('A Terminal only SSH tab and the partner terminal beside an SSH tab go through the helper too')
    // 2.1.3-beta.34: the Restart menu is gone; the one Restart does the same, and installs a waiting update first.
    expect(readme).toContain('has the same **Restart** as every tab, at the right of its status line: it ends that program there and starts it again on the same conversation')
    expect(readme).not.toMatch(/over SSH with a key \(/)
  })
})

describe('the surfaces beside the entry name the page and the sign-in as the app does', () => {
  // The rail button and the page title read Account usage when beta.26 shipped; since
  // beta.27 they read Accounts (beta27-release-copy.test.ts pins the new name).
  it('never writes the half-name "Usage page" in the Feature Guide, the tips, the tour, the README, PRIVACY.md and the user guide', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toContain('Usage page')
    for (const file of ['src/renderer/tips-library.ts', 'src/renderer/training-steps.ts', 'src/renderer/components/GuidedTour.tsx', 'src/renderer/onboarding/hello-codex.ts', 'src/renderer/onboarding/showcase-pages.ts', 'README.md', 'PRIVACY.md', 'docs/USER_GUIDE.md']) {
      expect(read(file), file).not.toContain('Usage page')
    }
    expect(trainingSteps.some((s) => s.howToTrigger?.some((t) => t.value === 'Click the person icon on the left rail'))).toBe(true)
  })

  it('makes no claim that the app never writes a Claude Code sign-in: it keeps the primary account in step with Claude Code\'s own', () => {
    expect(section('accounts')).toContain('The app never renews a Claude Code sign-in itself, and reading usage never changes the file that holds it:')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toContain('never writes one')
  })

  it('the Machines reference says a helper tab carries on with its own conversation by id, as the fix line does', () => {
    expect(section('machines')).toContain('Restart of a Claude Code tab through the helper, and its restore when the app starts again, carry on with that tab\'s own conversation, by its id, never another tab\'s in the same folder and never just the newest one there; a tab with none of its own begins a new conversation and says Conversation not found, with Pick one, unless the app heard it begin its conversation and it sent no message in it (from 2.1.3-beta.42).')
  })

  it('PRIVACY.md no longer says a closed page avoids the Codex usage check: the background check runs either way', () => {
    const privacy = read('PRIVACY.md')
    expect(privacy).not.toMatch(/leave the (Account usage|Usage) page closed/)
    // The sentence named the Account usage page when beta.26 shipped; beta27-release-copy.test.ts pins it with the Accounts page.
    expect(privacy).toContain('The Codex usage check runs only as part of the app\'s background check of idle accounts, whether or not the ')
  })
})
