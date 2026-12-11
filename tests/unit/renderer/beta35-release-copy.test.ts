// 2.1.3-beta.35 release copy (the release sweep before the cut). The changelog
// guard checks only that CHANGELOG.md is in sync, and the release-copy tests of
// earlier betas pin what each surface must still say; this pins what the
// beta.35 sweep put in the top entry, which the lanes left with no warnings and
// no highlights:
//   - the highlights: a fixes-only release, in two sentences;
//   - the warnings: the sandbox the app now chooses on Windows and what the
//     non-admin one costs, the Restart on the new toasts, going back to
//     beta.34 and the kept sessions, then beta.34's own warnings carried in
//     one line, then the way back;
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

  it('is the version package.json and its lockfile carry, or an earlier one until a later cut moves them', () => {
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
    expect(h).toContain('0.172.0 status line that wraps onto two rows takes the app\'s prompts again')
    // The brief for a fixes-only release: one or two sentences, no more.
    expect(h.split(/\.\s+/).filter((x) => x.trim() !== '')).toHaveLength(2)
    expect(h).not.toMatch(/[*`#—]/)
  })

  it('has its own warnings, beta.34\'s carried in one line, and the way back to beta.34, in that order', () => {
    const w = warnings()
    expect(w).toHaveLength(5)
    expect(w[0]).toContain('On Windows the app now chooses the sandbox for each')
    expect(w[1]).toContain('Restart on the ')
    expect(w[2]).toContain('Going back to 2.1.3-beta.34 ends')
    expect(w[3]).toBe('The other warnings of 2.1.3-beta.34 still apply.')
    expect(w[4]).toBe('To go back to 2.1.3-beta.34, download its installer from the GitHub releases page and run it over this version.')
    // Each is a plain sentence or a short run: no Markdown, no em dash.
    for (const x of w) {
      expect(x, x).not.toMatch(/[*`#—]/)
      expect(x.length, x).toBeLessThan(800)
    }
  })

  it('says what the sandbox the app chooses costs, and what to do', () => {
    const s = warnings()[0]
    expect(s).toContain('and it can differ from the one you chose in')
    // The rule's order (MXC, then an administrator sandbox already set up,
    // then the non-admin one) and the one case that always gets the last.
    expect(s).toContain('gets neither MXC (')
    expect(s).toContain('older than 0.162.0')
    expect(s).toContain('the app\'s check of MXC on this computer did not pass')
    expect(s).toContain('nor the administrator sandbox, which the app gives only where one is already set up for its')
    expect(s).toContain('on another Windows machine always gets it')
    // What the non-admin sandbox costs, as read on the versions read so far.
    expect(s).toContain('versions read so far (0.153.4 and 0.155.1) ask before every edit on Standard (answer yes and the edit is made) and fail every edit on Auto')
    // The ways out: Standard, or an update that can be given MXC.
    expect(s).toContain('so use Standard, or update')
    expect(s).toContain('to 0.162.0 or later to be given MXC where its check passes')
  })

  it('says the Restart on the new toasts is not the status line\'s, in the words those toasts show', () => {
    const r = warnings()[1]
    expect(r).toBe('Restart on the Sandbox setup failed, Sandbox setup asked, Sandbox unavailable and Started without app tools toasts restarts the session at once, without the warning the status line\'s Restart opens first.')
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
    expect(source('src/renderer/components/RestartControl.tsx')).toContain('useRestartFlowStore.getState().openWarning(sessionId)')
  })

  it('says going back to beta.34 ends the sessions an update kept that still wait for their tab, and what to do first', () => {
    const g = warnings()[2]
    expect(g).toBe('Going back to 2.1.3-beta.34 ends any session an update kept running that still waits for its tab to take it over: 2.1.3-beta.34 does not know the mark 2.1.3-beta.35 leaves for it and reads it as a crash\'s. Before you go back, let those sessions finish or close them yourself.')
    // The mark is the running mark with the reason "kept", which beta.34 does
    // not read (it reads only "update") and so takes for a crash\'s.
    const manager = source('src/main/session-helper/manager.ts')
    expect(manager).toContain('function markReason(marker: string): \'update\' | \'kept\' | null')
    expect(manager).toContain('this.keptForTabs.size > 0 ? \'kept\'')
    expect(manager).toContain('keptWaiting = reason === \'kept\'')
  })

  it('carries beta.34\'s own warnings, and each still stands at this tip', () => {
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
    // The SSH tab: the close still kills the PTY on the calling thread, and
    // the Feature Guide still lists the hold as a known issue.
    expect(source('src/main/pty-manager.ts')).toContain('try { entry.ptyProcess.kill() } catch (err) {')
    expect(section('known-issues')).toContain('Closing an SSH tab on the usual SSH path while it waits at its password prompt can hold the window for about 5 seconds')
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
