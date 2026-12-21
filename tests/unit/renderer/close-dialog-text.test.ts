/**
 * What the close and update dialogs say each choice does
 * to the tabs open now (src/renderer/utils/closeDialogText.ts). A line per
 * kind of tab open, with its count; a kind with none open has no line; the
 * update dialog's kept count is main's answer, never the renderer's guess.
 */
import { describe, it, expect, vi } from 'vitest'
import fs from 'fs'
import path from 'path'

// The shared SSH Persistent rule, as main's route reads it, watched: the
// dialog must go by this function, not by a copy of its rule.
vi.mock('../../../src/shared/ssh-persistent', async (actual) => {
  const real = await actual<typeof import('../../../src/shared/ssh-persistent')>()
  return { persistentTab: vi.fn(real.persistentTab) }
})

import { closeDialogCounts, closeDialogText, sshKeepsRunning, updateKeepQuestion, type CloseDialogTab } from '../../../src/renderer/utils/closeDialogText'
import { persistentTab } from '../../../src/shared/ssh-persistent'

const readSrc = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')

let n = 0
const id = () => `tab-${++n}`
const agent = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'local', ...extra })
const terminal = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'local', shellOnly: true, ...extra })
/** An SSH Persistent tab: its config never chose a Connection. */
const sshPersistent = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'ssh', sshConfig: {}, ...extra })
const signIn = (): CloseDialogTab => ({ id: id(), sessionType: 'local', shellOnly: true, transient: true })
/** An SSH tab whose config ends with its connection (not SSH Persistent). */
const sshPlain = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'ssh', sshConfig: { detachable: false }, ...extra })
const many = <T,>(count: number, make: () => T): T[] => Array.from({ length: count }, make)
/** An agent tab that started nothing: its provider cannot launch, or its start was refused. */
const idle = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => agent({ neverStarted: true, ...extra })
const none = { agents: 0, terminals: 0 }

describe('sshKeepsRunning: the SSH Persistent rule', () => {
  it('a config that never chose a Connection, or chose SSH Persistent, keeps running', () => {
    expect(sshKeepsRunning(sshPersistent())).toBe(true)
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: true } }))).toBe(true)
  })
  it('a config set to end with the connection does not', () => {
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: false } }))).toBe(false)
  })
  it('a Terminal only SSH tab, a local tab, an SSH tab with no config, a sign-in tab do not', () => {
    expect(sshKeepsRunning(sshPersistent({ shellOnly: true }))).toBe(false)
    expect(sshKeepsRunning(agent())).toBe(false)
    expect(sshKeepsRunning({ id: id(), sessionType: 'ssh' })).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ transient: true }))).toBe(false)
  })
  it('what the start said wins: kept by the helper there, not kept, anchored, no tmux', () => {
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: false }, remoteVia: 'helper' }))).toBe(true)
    expect(sshKeepsRunning(sshPersistent({ remoteVia: 'helper', remoteNotKept: true }))).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ remoteAnchored: true }))).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ sshTmuxPersistent: false }))).toBe(false)
  })
  it('a tab that started nothing (neverStarted: its provider off, its launch refused) runs nothing on its host, and is not counted as keeping running', () => {
    expect(sshKeepsRunning(sshPersistent({ neverStarted: true }))).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ neverStarted: true, remoteVia: 'helper' }))).toBe(false)
    expect(closeDialogCounts('update', [sshPersistent({ neverStarted: true }), sshPersistent()], none).ssh).toBe(1)
    expect(closeDialogCounts('close', [sshPersistent({ neverStarted: true })], none).ssh).toBe(0)
  })
  it('nothing probes a restored tab any more (2.1.3-beta.42): no flag of a session found gone changes whether a tab keeps running', () => {
    expect(sshKeepsRunning(sshPersistent({ sshRemoteReattachGone: true } as never))).toBe(true)
    expect(closeDialogCounts('update', [sshPersistent({ sshRemoteReattachGone: true } as never), sshPersistent()], none).ssh).toBe(2)
  })
  it("the config part is main's own rule (shared/ssh-persistent.ts persistentTab), not a copy of it", () => {
    for (const config of [{}, { detachable: true }, { detachable: false }]) {
      for (const shellOnly of [false, true]) {
        expect(sshKeepsRunning(sshPersistent({ sshConfig: config, shellOnly })), JSON.stringify({ config, shellOnly })).toBe(persistentTab(config, shellOnly))
      }
    }
    // The dialog asks the shared function itself: what it answers, the dialog says.
    const rule = vi.mocked(persistentTab)
    rule.mockClear()
    rule.mockReturnValueOnce(false)
    expect(sshKeepsRunning(sshPersistent({ sshConfig: {} }))).toBe(false)
    expect(rule).toHaveBeenCalledWith({}, false)
    rule.mockReturnValueOnce(true)
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: false } }))).toBe(true)
    // And main's route has no copy of its own.
    const route = readSrc('src/main/remote-helper/route.ts')
    expect(route).not.toMatch(/function persistentTab[(]/)
    expect(route).toContain("import { persistentTab } from '../../shared/ssh-persistent'")
    expect(readSrc('src/main/remote-helper/index.ts')).toContain("import { persistentTab } from '../../shared/ssh-persistent'")
  })
})

describe('updateKeepQuestion: what the dialog asks main about', () => {
  it('the local saved tabs only, split into agent sessions and Terminal only tabs, ids only', () => {
    const a = agent()
    const t = terminal()
    const q = updateKeepQuestion([a, t, sshPersistent(), signIn(), { id: id(), sessionType: 'ssh', sshConfig: { detachable: false } }])
    expect(q).toEqual({ agents: [a.id], terminals: [t.id] })
  })

  it('a tab that has not started has no session to hold: it is not asked about, so the agent ids are exactly the tabs counted as resume', () => {
    const a = agent()
    const t = terminal()
    const q = updateKeepQuestion([a, idle(), t, idle()])
    expect(q).toEqual({ agents: [a.id], terminals: [t.id] })
    // A Terminal only tab that started nothing is still a terminal, and is asked about.
    const t2 = terminal({ neverStarted: true })
    expect(updateKeepQuestion([t2]).terminals).toEqual([t2.id])
  })
})

describe('the lead-in', () => {
  it("names Save sessions with the button's own words, in both dialogs, so the lines below read as what that button does", () => {
    for (const mode of ['close', 'update'] as const) {
      expect(closeDialogText(mode, [agent()], none).lead).toBe('With Save sessions:')
    }
  })
})

describe('the update dialog', () => {
  it("the owner's case: 4 kept, 3 SSH Persistent, each kind its own line, then the Close sessions line", () => {
    const tabs = [...many(4, () => agent()), ...many(3, () => sshPersistent())]
    const text = closeDialogText('update', tabs, { agents: 4, terminals: 0 })
    expect(text.lead).toBe('With Save sessions:')
    expect(text.lines).toEqual([
      '4 keep running through the update and come back in the same tabs.',
      '3 SSH sessions keep running on their hosts and reconnect.',
    ])
    expect(text.close).toBe('Close sessions ends 4 and closes every tab; the 3 SSH sessions keep running on their hosts.')
  })

  it('what keeps running first, then what stops: kept, SSH Persistent, restart, SSH restart, terminals, tabs opened to sign in on a machine or to install', () => {
    const tabs = [...many(4, () => agent()), ...many(2, () => sshPersistent()), ...many(2, () => sshPlain()), ...many(3, () => terminal()), signIn(), signIn()]
    expect(closeDialogText('update', tabs, { agents: 2, terminals: 1 }).lines).toEqual([
      '3 keep running through the update and come back in the same tabs.',
      '2 SSH sessions keep running on their hosts and reconnect.',
      '2 restart and pick up their conversations.',
      '2 SSH sessions restart.',
      '2 terminals restart as new terminals.',
      '2 tabs the app opened to sign in on a machine you added, or to install or update a program, close and do not come back.',
    ])
  })

  it('one of a kind, among several tabs, reads in the singular', () => {
    const tabs = [agent(), agent(), terminal(), sshPersistent(), sshPlain(), signIn()]
    expect(closeDialogText('update', tabs, { agents: 1, terminals: 0 }).lines).toEqual([
      '1 keeps running through the update and comes back in its tab.',
      '1 SSH session keeps running on its host and reconnects.',
      '1 restarts and picks up its conversation.',
      '1 SSH session restarts.',
      '1 terminal restarts as a new terminal.',
      '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
    ])
  })

  it('one tab open: the line starts with It, as the Close sessions line does', () => {
    const one = (tab: CloseDialogTab, kept = none) => closeDialogText('update', [tab], kept)
    expect(one(agent(), { agents: 1, terminals: 0 }).lines).toEqual(['It keeps running through the update and comes back in its tab.'])
    expect(one(agent()).lines).toEqual(['It restarts and picks up its conversation.'])
    expect(one(sshPersistent()).lines).toEqual(['It keeps running on its host and reconnects.'])
    expect(one(sshPlain()).lines).toEqual(['It restarts.'])
    expect(one(terminal()).lines).toEqual(['It restarts as a new terminal.'])
    expect(one(signIn()).lines).toEqual(['It closes and does not come back.'])
    expect(one(agent()).close).toBe('Close sessions ends it and closes its tab.')
  })

  it('every tab open of one kind: the line starts with All', () => {
    expect(closeDialogText('update', many(4, () => agent()), { agents: 4, terminals: 0 }).lines).toEqual(['All 4 keep running through the update and come back in the same tabs.'])
    expect(closeDialogText('update', many(3, () => agent()), none).lines).toEqual(['All 3 restart and pick up their conversations.'])
    expect(closeDialogText('update', many(2, () => sshPersistent()), none).lines).toEqual(['All 2 SSH sessions keep running on their hosts and reconnect.'])
    expect(closeDialogText('update', many(2, () => sshPlain()), none).lines).toEqual(['All 2 SSH sessions restart.'])
    expect(closeDialogText('update', many(2, () => terminal()), none).lines).toEqual(['All 2 terminals restart as new terminals.'])
    expect(closeDialogText('update', [signIn(), signIn()], none).lines).toEqual(['All 2 tabs the app opened to sign in on a machine you added, or to install or update a program, close and do not come back.'])
    // Every tab kept, agent sessions and terminals alike: one line, All.
    expect(closeDialogText('update', [...many(2, () => agent()), ...many(3, () => terminal())], { agents: 2, terminals: 3 }).lines).toEqual([
      'All 5 keep running through the update and come back in the same tabs.',
    ])
    // A mixed set keeps the plain count.
    expect(closeDialogText('update', [...many(2, () => agent()), terminal()], { agents: 2, terminals: 0 }).lines).toEqual([
      '2 keep running through the update and come back in the same tabs.',
      '1 terminal restarts as a new terminal.',
    ])
  })

  it('a kind with none open has no line (nothing kept: no kept line, no SSH: no SSH line)', () => {
    const text = closeDialogText('update', [agent(), agent(), agent(), terminal()], none)
    expect(text.lines).toEqual(['3 restart and pick up their conversations.', '1 terminal restarts as a new terminal.'])
    expect(text.lines.join(' ')).not.toMatch(/\b0\b/)
  })

  it('an SSH tab that is not SSH Persistent restarts, and is never promised its conversation; a Terminal only SSH tab is a terminal', () => {
    const c = closeDialogCounts('update', [sshPlain(), sshPersistent({ sshTmuxPersistent: false }), sshPersistent({ neverStarted: true }), sshPersistent({ shellOnly: true }), agent()], none)
    expect(c).toMatchObject({ total: 5, ssh: 0, resume: 1, sshRestart: 2, notStarted: 1, fresh: 1 })
  })

  it("main's answer above the tabs asked about counts as all of them, never more", () => {
    const c = closeDialogCounts('update', [agent(), terminal()], { agents: 9, terminals: 9 })
    expect(c).toMatchObject({ total: 2, kept: 2, resume: 0, fresh: 0 })
  })
})

describe('a tab that has not started (neverStarted)', () => {
  it('is its own kind, local or over SSH: not resume, not kept, not SSH running, not an SSH restart', () => {
    const tabs = [idle(), sshPersistent({ neverStarted: true }), sshPlain({ neverStarted: true }), agent(), sshPlain()]
    expect(closeDialogCounts('update', tabs, { agents: 1, terminals: 0 })).toEqual({
      total: 5, kept: 1, ssh: 0, notStarted: 3, resume: 0, sshResume: 0, sshRestart: 1, fresh: 0, oneOff: 0,
    })
    expect(closeDialogCounts('close', tabs, none)).toMatchObject({ kept: 0, ssh: 0, notStarted: 3, resume: 1, sshRestart: 1 })
  })

  it('a Terminal only tab and a tab opened to sign in on a machine or to install are never this kind, shell-only or not', () => {
    const c = closeDialogCounts('update', [terminal({ neverStarted: true }), { ...signIn(), neverStarted: true }, idle()], none)
    expect(c).toMatchObject({ notStarted: 1, fresh: 1, oneOff: 1 })
    // The tab opened to sign in on a machine or to install is counted first, whatever else its record says.
    expect(closeDialogCounts('close', [{ id: id(), sessionType: 'local', transient: true, neverStarted: true }, agent()], none)).toMatchObject({ notStarted: 0, oneOff: 1, resume: 1 })
  })

  it("main's answer cannot take a tab that has not started as kept, or push resume below none", () => {
    const c = closeDialogCounts('update', [idle(), agent()], { agents: 5, terminals: 0 })
    expect(c).toMatchObject({ total: 2, kept: 1, notStarted: 1, resume: 0 })
  })

  it('update dialog: one, many, It and All forms, after the tabs that restart and before the sign-in line', () => {
    const lines = (tabs: CloseDialogTab[], kept = none) => closeDialogText('update', tabs, kept).lines
    expect(lines([agent(), agent(), idle(), terminal()])).toEqual([
      '2 restart and pick up their conversations.',
      '1 terminal restarts as a new terminal.',
      '1 tab that has not started comes back as it is.',
    ])
    expect(lines([agent(), ...many(2, () => idle()), signIn()])).toEqual([
      '1 restarts and picks up its conversation.',
      '2 tabs that have not started come back as they are.',
      '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
    ])
    expect(lines([idle()])).toEqual(['It has not started and comes back as it is.'])
    expect(lines(many(3, () => idle()))).toEqual(['All 3 tabs have not started and come back as they are.'])
    // Beside a kept session and an SSH one it is still its own line.
    expect(lines([agent(), idle(), sshPersistent()], { agents: 1, terminals: 0 })).toEqual([
      '1 keeps running through the update and comes back in its tab.',
      '1 SSH session keeps running on its host and reconnects.',
      '1 tab that has not started comes back as it is.',
    ])
  })

  it('quit dialog: the same, for the next launch', () => {
    const lines = (tabs: CloseDialogTab[]) => closeDialogText('close', tabs, none).lines
    expect(lines([agent(), agent(), idle(), terminal()])).toEqual([
      '2 stop now and pick up their conversations at the next launch.',
      '1 terminal closes and opens again as a new terminal at the next launch.',
      '1 tab that has not started comes back as it is at the next launch.',
    ])
    expect(lines([agent(), ...many(2, () => idle())])).toEqual([
      '1 stops now and picks up its conversation at the next launch.',
      '2 tabs that have not started come back as they are at the next launch.',
    ])
    expect(lines([idle()])).toEqual(['It has not started and comes back as it is at the next launch.'])
    expect(lines(many(3, () => idle()))).toEqual(['All 3 tabs have not started and come back as they are at the next launch.'])
  })

  it("the reviewed case: a provider is off, so two restored tabs of it read Not started beside one running tab of the other; nothing says all 3 stop or end", () => {
    const tabs = [agent(), idle(), idle()]
    const quit = closeDialogText('close', tabs, none)
    expect(quit.lines).toEqual([
      '1 stops now and picks up its conversation at the next launch.',
      '2 tabs that have not started come back as they are at the next launch.',
    ])
    expect(quit.close).toBe('Close sessions ends 1 and closes every tab.')
    const update = closeDialogText('update', tabs, none)
    expect(update.lines).toEqual(['1 restarts and picks up its conversation.', '2 tabs that have not started come back as they are.'])
    expect(update.close).toBe('Close sessions ends 1 and closes every tab.')
    for (const text of [quit, update]) expect([...text.lines, text.close].join(' ')).not.toMatch(/\b(?:all 3|ends 3|ends all 3)\b/i)
  })

  it('the Close sessions line leaves it out of what ends; with nothing else to end it closes the tabs', () => {
    expect(closeDialogText('close', [idle()], none).close).toBe('Close sessions closes its tab.')
    expect(closeDialogText('update', many(2, () => idle()), none).close).toBe('Close sessions closes every tab.')
    expect(closeDialogText('update', [agent(), terminal(), idle()], none).close).toBe('Close sessions ends 2 and closes every tab.')
    // With SSH Persistent sessions: still named, and it still ends only what has a session to end.
    expect(closeDialogText('close', [agent(), idle(), sshPersistent()], none).close)
      .toBe('Close sessions ends 1 and closes every tab; the SSH session keeps running on its host.')
    expect(closeDialogText('close', [idle(), sshPersistent(), sshPersistent()], none).close)
      .toBe('Close sessions closes every tab; the 2 SSH sessions keep running on their hosts.')
    expect(closeDialogText('close', [idle(), sshPersistent()], none).close)
      .toBe('Close sessions closes every tab; the SSH session keeps running on its host.')
  })
})

describe('the quit dialog', () => {
  it('held sessions stop at a quit: nothing is kept, whatever is passed', () => {
    const tabs = [agent(), agent(), terminal()]
    const c = closeDialogCounts('close', tabs, { agents: 2, terminals: 1 })
    expect(c.kept).toBe(0)
    expect(closeDialogText('close', tabs, { agents: 2, terminals: 1 }).lines).toEqual([
      '2 stop now and pick up their conversations at the next launch.',
      '1 terminal closes and opens again as a new terminal at the next launch.',
    ])
  })

  it('the same order as the update dialog: what keeps running first (SSH Persistent), then what stops; singular forms', () => {
    expect(closeDialogText('close', [agent(), sshPersistent(), sshPlain(), terminal(), signIn()], none).lines).toEqual([
      '1 SSH session keeps running on its host and reconnects at the next launch.',
      '1 stops now and picks up its conversation at the next launch.',
      '1 SSH session stops now and starts again at the next launch.',
      '1 terminal closes and opens again as a new terminal at the next launch.',
      '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
    ])
  })

  it('plural, It and All forms', () => {
    expect(closeDialogText('close', [...many(2, () => agent()), ...many(3, () => sshPersistent()), ...many(2, () => sshPlain()), ...many(2, () => terminal())], none).lines).toEqual([
      '3 SSH sessions keep running on their hosts and reconnect at the next launch.',
      '2 stop now and pick up their conversations at the next launch.',
      '2 SSH sessions stop now and start again at the next launch.',
      '2 terminals close and open again as new terminals at the next launch.',
    ])
    expect(closeDialogText('close', [agent()], none).lines).toEqual(['It stops now and picks up its conversation at the next launch.'])
    expect(closeDialogText('close', [sshPersistent()], none).lines).toEqual(['It keeps running on its host and reconnects at the next launch.'])
    expect(closeDialogText('close', [sshPlain()], none).lines).toEqual(['It stops now and starts again at the next launch.'])
    expect(closeDialogText('close', [terminal()], none).lines).toEqual(['It closes and opens again as a new terminal at the next launch.'])
    expect(closeDialogText('close', many(2, () => agent()), none).lines).toEqual(['All 2 stop now and pick up their conversations at the next launch.'])
    expect(closeDialogText('close', many(2, () => sshPersistent()), none).lines).toEqual(['All 2 SSH sessions keep running on their hosts and reconnect at the next launch.'])
    expect(closeDialogText('close', many(2, () => sshPlain()), none).lines).toEqual(['All 2 SSH sessions stop now and start again at the next launch.'])
    expect(closeDialogText('close', many(2, () => terminal()), none).lines).toEqual(['All 2 terminals close and open again as new terminals at the next launch.'])
  })

  it('"ends" is the Close sessions verb only: no Save line says a session ends', () => {
    const tabs = [agent(), agent(), idle(), sshPersistent(), sshPlain(), terminal(), signIn()]
    for (const mode of ['close', 'update'] as const) {
      for (const line of closeDialogText(mode, tabs, none).lines) expect(line).not.toMatch(/\bends?\b/)
    }
  })

  it('never says the update line', () => {
    const text = closeDialogText('close', [agent(), terminal()], { agents: 1, terminals: 1 })
    expect(text.lines.join(' ')).not.toContain('through the update')
  })
})

describe('the Close sessions line', () => {
  it('ends them and says their tabs close when no SSH session keeps running', () => {
    expect(closeDialogText('update', [...many(4, () => agent()), ...many(3, () => terminal())], { agents: 4, terminals: 0 }).close).toBe('Close sessions ends all 7 and closes their tabs.')
    expect(closeDialogText('close', [agent()], none).close).toBe('Close sessions ends it and closes its tab.')
  })

  it('says the SSH Persistent sessions keep running: their tabs close, the hosts keep them', () => {
    expect(closeDialogText('update', [agent(), agent(), sshPersistent(), sshPersistent(), sshPersistent()], none).close)
      .toBe('Close sessions ends 2 and closes every tab; the 3 SSH sessions keep running on their hosts.')
    expect(closeDialogText('close', [agent(), sshPersistent()], none).close)
      .toBe('Close sessions ends 1 and closes every tab; the SSH session keeps running on its host.')
  })

  it('only SSH Persistent tabs: it closes the tabs and ends nothing', () => {
    expect(closeDialogText('close', [sshPersistent(), sshPersistent()], none).close).toBe('Close sessions closes every tab; the 2 SSH sessions keep running on their hosts.')
    expect(closeDialogText('close', [sshPersistent()], none).close).toBe('Close sessions closes its tab; the SSH session keeps running on its host.')
  })
})

describe('plain text', () => {
  it('no em dash, no curly quotes, every line a sentence', () => {
    const tabs = [agent(), agent(), idle(), idle(), terminal(), terminal(), sshPersistent(), sshPersistent(), sshPlain(), signIn(), signIn()]
    for (const mode of ['close', 'update'] as const) {
      const text = closeDialogText(mode, tabs, { agents: 1, terminals: 1 })
      for (const line of [...text.lines, text.close]) {
        expect(line).not.toMatch(/[\u2014\u2018\u2019\u201c\u201d]/)
        expect(line).toMatch(/^[0-9A-Z].*\.$/)
      }
      expect(text.lead).toMatch(/^[A-Z][^.]*:$/)
    }
  })
})

// 2.1.3-beta.42 (PARI42 PR 4, D29): what a dialog says of a tab is what its next start does. A tab on a machine through the session helper
// that its machine does not keep (the away clock or an anchored holder) and whose config is SSH Persistent starts again on its conversation
// (remote-helper/index.ts: a start meant to carry on, with its saved id, never the newest). It said only "restarts". A tab whose Connection is
// SSH starts a new conversation at the next launch, and a tab on the usual path says nothing of one, so those stay as they were; a tab not
// opened in this run (neverStarted) is its own kind, as before.
//
// Mutants this must catch: the helper tab that is not kept said to only restart; a Connection SSH tab promised its conversation; a usual-path
// tab promised one; the new line missing from the quit dialog, or placed after the plain restart line; a tab not started counted as resuming.
//
// The shapes are the ones the window really holds (fixes of the review of this PR): only a session the machine keeps until it is ended
// is marked remoteVia 'helper' (main sends `kept` for an until-ended holder only: remote-helper/index.ts keptOn, the window's markKeptByHelper),
// and a tab its machine does not keep says so with remoteNotKept, or remoteAnchored where its holder ends with its connection
// (utils/keptByHelper.ts noteHelperHold), and has NO remoteVia. A table built from remoteVia 'helper' with remoteNotKept passed on a shape the
// app never produces.
describe('what the next start does, for every kind of tab (D29)', () => {
  /** A tab its machine keeps until it is ended: the one shape that carries remoteVia. */
  const helper = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => sshPersistent({ remoteVia: 'helper', ...extra })
  /** A tab its machine does not keep, as the window holds it after the start: no remoteVia, remoteNotKept (and remoteAnchored where logind ends the login's processes). */
  const away = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => sshPersistent({ remoteNotKept: true, ...extra })
  const KINDS: Array<[string, CloseDialogTab, keyof ReturnType<typeof closeDialogCounts>]> = [
    ['a local agent tab', agent(), 'resume'],
    ['a local terminal', terminal(), 'fresh'],
    ['a local tab that has not started', idle(), 'notStarted'],
    ['a tab opened to sign in on a machine', signIn(), 'oneOff'],
    ['SSH Persistent on the usual path (tmux keeps it)', sshPersistent(), 'ssh'],
    ['SSH Persistent through the helper, kept by its machine', helper(), 'ssh'],
    ['SSH Persistent through the helper, its machine does not keep it (no remoteVia)', away(), 'sshResume'],
    ['SSH Persistent through the helper, ending with its connection (no remoteVia)', away({ remoteAnchored: true }), 'sshResume'],
    ['SSH Persistent through the helper, anchored alone', sshPersistent({ remoteAnchored: true }), 'sshResume'],
    ['SSH Persistent through the helper, marked kept by an earlier start and not kept now', helper({ remoteNotKept: true }), 'sshResume'],
    ['SSH Persistent under tmux, held by the helper not kept (tmux keeps it: the plain line, as before)', away({ sshTmuxPersistent: true }), 'sshRestart'],
    ['SSH Persistent on the usual path without tmux', sshPersistent({ sshTmuxPersistent: false }), 'sshRestart'],
    ['Connection SSH on the usual path', sshPlain(), 'sshRestart'],
    ['Connection SSH through the helper, anchored', sshPlain({ remoteAnchored: true }), 'sshRestart'],
    ['Connection SSH through the helper, not anchored', sshPlain(), 'sshRestart'],
    ['an SSH tab through the helper that has not started', away({ neverStarted: true }), 'notStarted'],
    ['a sign-in tab on a machine, not kept', away({ transient: true }), 'oneOff'],
    ['an SSH terminal', sshPersistent({ shellOnly: true }), 'fresh'],
    ['an SSH terminal through the helper', helper({ shellOnly: true }), 'fresh'],
  ]
  for (const [what, tab, kind] of KINDS) {
    it(`${what} is counted as ${kind}, alone`, () => {
      const c = closeDialogCounts('update', [tab], none)
      const wanted: Record<string, number> = { total: 1, kept: 0, ssh: 0, notStarted: 0, resume: 0, sshResume: 0, sshRestart: 0, fresh: 0, oneOff: 0 }
      wanted[kind] = 1
      expect(c).toEqual(wanted)
    })
  }

  it('update dialog: one, many, It and All forms, between the conversations that resume and the plain SSH restart', () => {
    const mix = [agent(), away(), sshPlain(), terminal()]
    expect(closeDialogText('update', mix, none).lines).toEqual([
      '1 restarts and picks up its conversation.',
      '1 SSH session restarts and picks up its conversation.',
      '1 SSH session restarts.',
      '1 terminal restarts as a new terminal.',
    ])
    const two = [...many(2, () => away()), agent()]
    expect(closeDialogText('update', two, none).lines).toEqual(['1 restarts and picks up its conversation.', '2 SSH sessions restart and pick up their conversations.'])
    expect(closeDialogText('update', [away()], none).lines).toEqual(['It restarts and picks up its conversation.'])
    expect(closeDialogText('update', many(3, () => away()), none).lines).toEqual(['All 3 SSH sessions restart and pick up their conversations.'])
  })

  it('quit dialog: the same, for the next launch', () => {
    const mix = [agent(), away(), sshPlain()]
    expect(closeDialogText('close', mix, none).lines).toEqual([
      '1 stops now and picks up its conversation at the next launch.',
      '1 SSH session stops now and picks up its conversation at the next launch.',
      '1 SSH session stops now and starts again at the next launch.',
    ])
    expect(closeDialogText('close', [away()], none).lines).toEqual(['It stops now and picks up its conversation at the next launch.'])
    expect(closeDialogText('close', many(2, () => away()).concat(agent()), none).lines).toEqual([
      '1 stops now and picks up its conversation at the next launch.',
      '2 SSH sessions stop now and pick up their conversations at the next launch.',
    ])
    expect(closeDialogText('close', many(2, () => away()), none).lines).toEqual(['All 2 SSH sessions stop now and pick up their conversations at the next launch.'])
  })

  it('Close sessions ends them: the new kind is in what ends, as the plain SSH restart is', () => {
    const tabs = [away(), helper(), agent()]
    expect(closeDialogText('close', tabs, none).close).toBe('Close sessions ends 2 and closes every tab; the SSH session keeps running on its host.')
  })
})
