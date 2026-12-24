// 2.1.3-beta.35 release copy (the release sweep before the cut). The changelog
// guard checks only that CHANGELOG.md is in sync, and the release-copy tests of
// earlier betas pin what each surface must still say; this pins what the
// beta.35 sweep put in the top entry, which the lanes left with no warnings and
// no highlights:
//   - the highlights: a fixes-only release, in two sentences;
//   - the warnings: the sandbox the app now chooses on Windows, what the
//     non-admin one costs and what to do, the Restart on the new toasts
//     (beta.34's Restart warning as it stands now), the Claude Code folder the
//     app no longer locks at each start, going back to beta.34 and the kept
//     sessions, then beta.34's other warnings carried in one line, then the
//     way back;
//   - the facts those warnings state, tied to the surfaces and the source that
//     say them, so a later change that falsifies one fails here.
// No word of the second assistant is in this file, for the WP1 gate (the
// legacy-assistant manifest lists every file that names it): the warnings are
// pinned by the words around it, and its code is read through no path that
// names it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')

const entry = changelog.find((e) => e.version === '2.1.3-beta.35')
const prior = changelog.find((e) => e.version === '2.1.3-beta.34')
const warnings = (): string[] => entry?.warnings ?? []
const joined = (): string => warnings().join('\n')

describe('the 2.1.3-beta.35 changelog entry', () => {
  it('is above beta.34, dated, with highlights and warnings', () => {
    expect(entry).toBeDefined()
    expect(changelog.filter((e) => e.version === '2.1.3-beta.35')).toHaveLength(1)
    // Pins the order, not the place: a later cut puts its own entry on top.
    expect(changelog[changelog.indexOf(entry!) + 1]?.version).toBe('2.1.3-beta.34')
    expect(entry!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(entry!.highlights?.length ?? 0).toBeGreaterThan(200)
    expect(warnings().length).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('is the version package.json carries, or an earlier one until a later cut moves it', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
  })

  it('has highlights that say a fixes-only release as a user sees it, in two sentences', () => {
    const h = entry!.highlights ?? ''
    expect(h).toContain('A fixes-only release')
    expect(h).toContain('starting a session no longer freezes the app when another program has given itself access to your Claude Code folder')
    expect(h).toContain('the sessions an update kept running are no longer ended by the start after one that did not finish')
    expect(h).toContain('On Windows the app now chooses')
    expect(h).toContain('session no longer stops at')
    // The session takes the prompts, not the status line, and not for every wrap
    // (the change line names the ones still not read).
    expect(h).toContain('0.172.0 session whose status line wraps onto two rows takes the app\'s prompts again in most cases.')
    expect(h).not.toContain('0.172.0 status line that wraps')
    // The brief for a fixes-only release: one or two sentences, no more.
    expect(h.split(/\.\s+/).filter((x) => x.trim() !== '')).toHaveLength(2)
    expect(h).not.toMatch(/[*`#—]/)
  })

  it('has its own warnings, beta.34\'s others carried in one line, and the way back to beta.34, in that order', () => {
    const w = warnings()
    expect(w).toHaveLength(7)
    expect(w[0]).toContain('On Windows the app now chooses the sandbox for each')
    expect(w[1]).toContain('On the non-admin sandbox, the')
    expect(w[2]).toContain('Restart on a session\'s status line opens a short warning first')
    expect(w[3]).toContain('The app no longer locks your Claude Code folder')
    expect(w[4]).toContain('Going back to 2.1.3-beta.34 ends')
    expect(w[5]).toBe('The other warnings of 2.1.3-beta.34 still apply.')
    expect(w[6]).toBe('To go back to 2.1.3-beta.34, download its installer from the GitHub releases page and run it over this version.')
    // Each is a plain sentence or a short run: no Markdown, no em dash, and
    // none as long as the one warning the first draft packed all of the
    // sandbox into (713 characters).
    for (const x of w) {
      expect(x, x).not.toMatch(/[*`#—]/)
      expect(x.length, x).toBeLessThan(620)
    }
  })

  it('says which sandbox the app chooses, with Unrestricted having none and MXC named as the sandbox', () => {
    const s = warnings()[0]
    expect(s).toContain('and it can differ from the one you chose in')
    expect(s).toContain('(Unrestricted has none)')
    // The rule's order (the MXC sandbox, then an administrator sandbox already
    // set up, then the non-admin one) and the one case that always gets the last.
    expect(s).toContain('gets neither the MXC sandbox (')
    expect(s).toContain('older than 0.162.0')
    // Not "did not pass": a check that had not answered yet is the same to a
    // session that started then.
    expect(s).toContain('the app\'s check of MXC on this computer had not passed when the session started')
    expect(s).not.toContain('did not pass')
    expect(s).toContain('nor the administrator sandbox, which the app gives only where one is already set up for its')
    expect(s).toContain('on another Windows machine always gets it')
  })

  it('says what the non-admin sandbox costs (edits and commands), what to do, and the session that started before the check answered', () => {
    const s = warnings()[1]
    // What it costs, as read on the versions read so far: the edits, then the commands.
    expect(s).toContain('versions read so far (0.153.4 and 0.155.1) ask before every edit on Standard (answer yes and the edit is made) and fail every edit on Auto')
    expect(s).toContain('and PowerShell, ')
    expect(s).toContain('usual shell on Windows, does not start in it, so commands can fail too')
    // The ways out: Standard, or an update that can be given the MXC sandbox.
    expect(s).toContain('So use Standard, or update ')
    expect(s).toContain('to 0.162.0 or later to be given the MXC sandbox where the app\'s check of it passes')
    // The check answers in the background, so a session started just after an
    // update can start before it: restart it.
    expect(s).toContain('That check answers in the background: a session started just after the app, ')
    expect(s).toContain(' or Windows was updated can start before it has, so restart that session to be given MXC where the check passes.')
    // The same facts, in the surfaces that say them: the cloud agent note and
    // the Feature Guide say PowerShell does not start there, and the Feature
    // Guide says when the check answers and what a session that started
    // before it keeps.
    expect(source('src/renderer/stores/cloudAgentStore.ts')).toContain('edits and commands can fail (PowerShell does not start there)')
    expect(knowledge).toContain('does not start inside it either (nor does whoami), so a command can fail too; simple cmd.exe commands still run')
    expect(knowledge).toContain('The check runs in the background once')
    expect(knowledge).toContain('is found, never while a session starts')
    // The parenthetical says when: a kept answer is restored at a start, so a
    // session starts before the check answers only at the first start of this
    // version, just after the program or Windows was updated, or at a start
    // while a check that did not pass is asked again (not at any start just
    // after the app is updated).
    expect(knowledge).toContain('(at the first start of this version, just after ')
    expect(knowledge).toContain(' or Windows was updated, or at a start while a check that did not pass runs again) is given the sandbox the rule gives without it, and keeps that sandbox until it is restarted.')
    expect(knowledge).not.toContain('(just after the app, ')
  })

  it('says the Restart on the new toasts is not the status line\'s, in the words those toasts show', () => {
    const r = warnings()[2]
    // beta.34's Restart warning as it stands now: the status line's Restart
    // still opens the warning first (it is not "never one click" any more
    // for the four new toasts). It says nothing about what restarts by itself
    // or what installs an update: a tab whose held terminal was lost starts
    // again on its own, a tab starts again after a helper update, and Settings,
    // Accounts and the Set up page install an update on a press too, so no
    // absolute claim about either is true.
    expect(r).toBe('Restart on a session\'s status line opens a short warning first, and there is no separate update pill or Restart menu. Restart on the Sandbox setup failed, Sandbox setup asked, Sandbox unavailable and Started without app tools toasts restarts the session at once, without that warning.')
    expect(r).not.toContain('never one click')
    expect(r).not.toContain('by itself')
    expect(r).not.toContain('installs')
    // True at this tip: the install step (program-update:run) is reached from
    // one place, the run behind the warning's Restart, which the Update failed
    // toast's Retry runs again. The two restarts that need no press, and the
    // toasts' Restart, call restartSessionNow, which installs nothing. (The
    // install tabs of Settings, Accounts and the Set up page open a terminal tab
    // on a press; they are not this step, and the warning claims nothing
    // about them.)
    expect(source('src/renderer/lib/restartRun.ts')).toContain('const run = window.electronAPI?.programUpdate?.run')
    // The run behind the warning's Restart is in the hook every Restart with a warning draws from.
    expect(source('src/renderer/hooks/useRestartInput.ts')).toContain('void runRestart({')
    expect(source('src/renderer/lib/restartRun.ts')).toContain('action: { label: RESTART_WORDS.retry, run: retry }')
    expect(source('src/renderer/lib/restartControl.ts')).toContain('updateFailed: \'Update failed\'')
    expect(source('src/renderer/lib/restartControl.ts')).toContain('retry: \'Retry\'')
    for (const file of ['src/renderer/hooks/useRestartSession.ts', 'src/renderer/utils/heldTerminalLost.ts', 'src/renderer/utils/helperUpdate.ts', 'src/renderer/hooks/useSandboxNotice.ts', 'src/renderer/utils/startedWithoutAppTools.ts']) {
      const t = source(file)
      expect(t, file).not.toContain('programUpdate')
      expect(t, file).not.toContain('runRestart(')
    }
    // The toast words are the app's own, from the source that draws them.
    const words = source('src/renderer/lib/tab-toast-words.ts')
    expect(words).toContain('sandboxSetupFailed: \'Sandbox setup failed\'')
    expect(words).toContain('sandboxSetupAsked: \'Sandbox setup asked\'')
    expect(words).toContain('sandboxUnavailable: \'Sandbox unavailable\'')
    expect(words).toContain('restart: \'Restart\'')
    expect(source('src/renderer/utils/startedWithoutAppTools.ts')).toContain('state: \'Started without app tools\'')
    // And each toast\'s Restart is the tab\'s own, with no warning in front of it.
    for (const file of ['src/renderer/hooks/useSandboxNotice.ts', 'src/renderer/utils/startedWithoutAppTools.ts']) {
      const t = source(file)
      expect(t, file).toContain('restartSessionNow(')
      expect(t, file).not.toContain('openWarning')
    }
    // The status line\'s Restart is the one that opens the warning on every press.
    expect(source('src/renderer/components/RestartControl.tsx')).toContain('onClick={open}')
    expect(source('src/renderer/hooks/useRestartInput.ts')).toContain('const open = () => openRestartWarning(sessionId)')
    expect(source('src/renderer/hooks/useRestartInput.ts')).toContain('flow.openWarning(sessionId, at ? { at } : undefined)')
  })

  it('says the Claude Code folder is no longer locked at each start, and the files the app writes there still are', () => {
    const f = warnings()[3]
    expect(f).toBe('The app no longer locks your Claude Code folder to your account at each start: it leaves the folder\'s access as you and your other programs set it, so access another program gave itself there stays. The files the app writes there that hold a session\'s access tokens are still locked to your account.')
    // No writer of the token files makes the folder owner-only any more; each
    // file has an access list of its own instead (session-token-files.ts).
    for (const file of ['src/main/hooks/per-session-settings.ts', 'src/main/hooks/session-hooks-writer.ts']) {
      expect(source(file), file).not.toContain('hardenCredentialDir')
    }
    const files = source('src/main/hooks/session-token-files.ts')
    expect(files).toContain('and fights no entry another tool adds there')
    expect(files).toContain('protected (nothing passed down from any folder reaches it')
    // The folders the app still makes owner-only are its own profile homes
    // (account-profiles.ts), never the user's own Claude Code folder.
    expect(source('src/main/account-profiles.ts')).toContain('hardenProfileFolder(claudeDir)')
  })

  it('says going back to beta.34 ends the sessions an update kept, as closing the app does, and the case where it ends one it would not', () => {
    const g = warnings()[4]
    expect(g).toBe('Going back to 2.1.3-beta.34 ends the sessions an update kept running, as closing the app does. If 2.1.3-beta.35 stopped without closing normally (a crash, for one) while one of them still waited for you to open its tab, 2.1.3-beta.34 also ends it at its start, where 2.1.3-beta.35 would keep it, because it reads what 2.1.3-beta.35 left behind as a crash\'s. Before you go back, open those tabs in 2.1.3-beta.35 and let their work finish.')
    // The ways it is true, from the source. A normal quit ends every session
    // held through the helper, one kept for a tab included, and removes the
    // running mark, so beta.34 reads no mark then.
    const manager = source('src/main/session-helper/manager.ts')
    expect(manager).toContain('At a normal quit: every terminal through the helper is ended.')
    expect(manager).toContain('try { fs.rmSync(path.join(this.root, MARKER), { force: true }) } catch { /* the next start ends what is left */ }')
    // A run that ends without a quit while one waits leaves the mark "kept",
    // which beta.34 does not read (it reads only "update") and so takes for a
    // crash's; this version keeps the session for its tab again.
    expect(manager).toContain('function markReason(marker: string): \'update\' | \'kept\' | null')
    expect(manager).toContain('this.keptForTabs.size > 0 ? \'kept\'')
    expect(manager).toContain('keptWaiting = reason === \'kept\'')
    // 2.1.3-beta.38: a start after any run that did not quit keeps them (the
    // crash start), the mark naming why.
    expect(manager).toContain('this.keptAtStart(crashed, updated ? \'update\' : keptWaiting ? \'kept\' : null)')
    // The step it asks for: a restored tab takes its session over once it is shown.
    expect(manager).toContain('a restored tab not on screen')
  })

  it('restates beta.34\'s Restart warning, carries its others in one line, and each still stands at this tip', () => {
    // The carried line points at beta.34\'s entry, so it must still hold them.
    const p = (prior?.warnings ?? []).join('\n')
    expect(p).toContain('Restart is now the one control for restarting a session')
    expect(p).toContain('Closing an SSH tab on the usual SSH path while it waits at its password prompt can hold the window for about 5 seconds')
    expect(p).toContain('Switch account lists only the accounts signed in on the tab\'s machine')
    expect(prior!.warnings).toContain('The other warnings of 2.1.3-beta.33 still apply.')
    // The Restart: still a status line control that opens the warning, and
    // the Feature Guide still says it is the one control.
    expect(source('src/renderer/components/RestartControl.tsx')).toContain('Every press opens the warning (RestartWarning)')
    expect(section('statusline')).toContain('There is no separate update pill or Restart menu: Restart is the one control.')
    // The SSH tab: the close still kills the PTY on the calling thread, through the release table's kill row
    // (S2.5.1); the Feature Guide's known issue for the hold went with the usual SSH path (2.1.3-beta.39, lane LEG39, PR 5).
    expect(source('src/main/pty-manager.ts')).toContain('kill: ({ id, run }) =>')
    expect(source('src/main/pty-manager.ts')).toContain('try { run.ptyProcess.kill() } catch (err) {')
    expect(section('known-issues')).not.toContain('Closing an SSH tab on the usual SSH path')
    // Switch account: the list is still one machine\'s, and Sign in still
    // leaves the dialog open.
    expect(section('known-issues')).toContain('Switch account lists only the accounts signed in on the tab\'s machine')
    expect(section('known-issues')).toContain('Pressing Sign in in the Other accounts dialog leaves the dialog open over the tab')
  })
})

describe('the Feature Guide still says what the sandbox warning states (beta.35)', () => {
  it('the non-admin sandbox\'s cost is on the versions read so far, as the warning says', () => {
    expect(knowledge).toContain('versions read so far (0.153.4 and 0.155.1) cannot write to your project on their own')
    expect(knowledge).toContain('asks before every edit (answer yes and the edit is made), and on Auto every edit fails')
  })

  it('a session on another Windows machine runs on the non-admin sandbox', () => {
    expect(knowledge).toContain('runs on the non-admin sandbox, even where that machine has the MXC sandbox')
  })

  it('the sandbox is given from the installed version 0.162.0, where the app\'s check passed', () => {
    expect(knowledge).toContain('It gives the MXC sandbox where the installed')
    expect(knowledge).toContain('is 0.162.0 or later and the app\'s own check of it on this computer passed')
  })
})
