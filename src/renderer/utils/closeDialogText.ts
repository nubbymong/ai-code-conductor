import type { UpdateKeepCounts, UpdateKeepTabs } from '../../shared/update-keep'
import { persistentTab } from '../../shared/ssh-persistent'

/**
 * What the close and update dialogs say each choice does
 * to the tabs open now, with counts, in plain lines: a lead-in that names
 * Save sessions, a line for each kind of tab open (what Save sessions does
 * to it), then one for Close sessions, so the two halves mirror the two
 * buttons. Each tab is in exactly one kind, a kind with none open has no
 * line, and what keeps running comes before what stops, in both dialogs.
 *
 * - kept (update only): its own session is held by the session helper and an
 *   update keeps it running, for the new version's tab to take over. Main
 *   says how many, by the rule the update itself goes by (the
 *   update:sessionsKept query): Windows only, the helper switches, a saved
 *   tab, a provider whose take-over is wired. The renderer never decides it.
 *   A quit ends every held session (a normal quit ends them).
 * - SSH sessions that keep running on their hosts (sshKeepsRunning): an SSH
 *   Persistent tab, which a quit or an update detaches from, and the next
 *   start reattaches to. Close sessions leaves them running too: their tabs
 *   close, but nothing ends them on the host.
 * - a tab that has not started (notStarted: an agent session tab, local
 *   or over SSH, with neverStarted set): nothing runs in it, because its
 *   provider cannot launch (session-persistence.ts marks it so at the
 *   restore) or a start of it was refused (TerminalView markNeverStarted).
 *   So an update or a quit stops nothing there and has no conversation to
 *   pick up: it comes back as it is, still Not started while its provider
 *   stays off. Close sessions has nothing to end in it. It is not asked
 *   about at an update (updateKeepQuestion), so main never counts it kept.
 * - the rest of the local Claude Code and Codex tabs: they restart and pick
 *   up their conversations (the conversation the app saved for each: a
 *   Claude Code session's by session-resume-enrich.ts, a Codex session's by
 *   its kept conversation, pty-manager.ts keptCodexConversations).
 * - an SSH Persistent tab through the session helper that its machine does
 *   not keep (remoteNotKept), or whose holder ends with its connection
 *   (remoteAnchored), and that is not under tmux (sshResumes): it
 *   restarts and picks up its conversation, as a local tab does: its next
 *   start carries on (remote-helper/index.ts `resumes`: a start of a tab that
 *   was restored, by its own saved conversation id or the CLI's own list,
 *   never the newest one in the folder, and a new conversation said in the
 *   tab when none is known). 2.1.3-beta.42 (PARI42 PR 4, D29): this line said
 *   only that it restarts. A tab not opened in this run is the notStarted
 *   kind above, not this one.
 * - the rest of the SSH tabs that are not Terminal only: they restart, and
 *   nothing is promised of their conversation: a Connection SSH tab begins a
 *   new conversation at the next launch (its start carries on only within a
 *   run: `clockShown`), and on the usual SSH path the first start after a
 *   relaunch is not a reconnect, so its launch carries neither --continue nor
 *   --resume (pty-manager.ts claudeCmdWith; the mark it reads,
 *   sshReachedClaudeRunning, is never saved).
 * - the rest of the Terminal only tabs: each restarts as a new terminal.
 * - a tab the app opened to sign in on a machine you added (hostSignIn.ts)
 *   or to install or update a program (commandTerminal.ts): transient, never
 *   saved, it closes and does not come back. A local sign-in tab (Add account,
 *   Sign in again) is not transient: it is saved, and counts as a Terminal
 *   only tab.
 */

/** What the dialogs read of an open tab (a sessionStore Session is one). */
export interface CloseDialogTab {
  id: string
  sessionType: 'local' | 'ssh'
  shellOnly?: boolean
  transient?: boolean
  sshConfig?: { detachable?: boolean }
  sshTmuxPersistent?: boolean
  remoteVia?: 'helper'
  remoteNotKept?: true
  remoteAnchored?: true
  neverStarted?: boolean
}

/**
 * An SSH tab whose session keeps running on its host when the app closes or
 * updates, by the app's own rule for SSH Persistent, the one main's route
 * goes by (shared/ssh-persistent.ts persistentTab): its config's Connection
 * (a config that never chose one is SSH Persistent: `detachable` absent or
 * true), and not a Terminal only tab. What its tab runs wins over the
 * config:
 * - kept by the session helper there (remoteVia), not kept by that machine
 *   or ending with its connection (remoteNotKept, remoteAnchored), or on the
 *   usual path without tmux (sshTmuxPersistent false);
 * - a tab that started nothing (neverStarted: its provider off, its launch
 *   refused) runs nothing on its host.
 */
export function sshKeepsRunning(t: CloseDialogTab): boolean {
  if (t.sessionType !== 'ssh' || !t.sshConfig || t.transient || t.neverStarted) return false
  if (t.remoteNotKept || t.remoteAnchored) return false
  if (t.remoteVia === 'helper') return !t.shellOnly
  return persistentTab(t.sshConfig, t.shellOnly === true) && t.sshTmuxPersistent !== false
}

/**
 * An SSH Persistent tab through the session helper whose session does not keep running on its machine (see sshKeepsRunning): its next
 * start carries on its conversation (see the file's head). A Connection SSH tab and a tab on the usual path are not this kind.
 *
 * Read from the hold the helper's start reported, the shape the window really holds (utils/keptByHelper.ts noteHelperHold): `remoteNotKept`
 * (its machine does not keep it) or `remoteAnchored` (its holder ends with its connection). Never from `remoteVia`: main marks only a session
 * its machine keeps until it is ended (the `kept` it sends, remote-helper/index.ts keptOn), so a tab this kind is has none. A tab under tmux
 * (sshTmuxPersistent) is held by the helper not kept too (the route's noReattach), but tmux keeps its session and its next start attaches to
 * it: it keeps the plain line it had, and nothing is promised of it here.
 */
export function sshResumes(t: CloseDialogTab): boolean {
  if (t.sessionType !== 'ssh' || !t.sshConfig || t.transient || t.neverStarted || t.shellOnly) return false
  if (t.sshTmuxPersistent === true) return false
  if (!persistentTab(t.sshConfig, false)) return false
  return !sshKeepsRunning(t) && (t.remoteNotKept === true || t.remoteAnchored === true)
}

/** An agent session tab that started nothing (see the file's head). A
 *  Terminal only tab is never this kind, and a transient tab (a sign-in on a
 *  machine you added, an install) is counted as one before this is asked. */
function startedNothing(t: CloseDialogTab): boolean {
  return t.neverStarted === true && !t.shellOnly
}

/** The update dialog's question to main: the open local tabs that are saved
 *  (not a transient tab, which is never saved), split into agent sessions
 *  and Terminal only tabs. Only a local tab's session can be held by the
 *  helper here, and a tab that has not started has no session to hold, so it
 *  is not asked about: the agent ids named are exactly the tabs counted as
 *  resume. */
export function updateKeepQuestion(tabs: ReadonlyArray<CloseDialogTab>): UpdateKeepTabs {
  const local = tabs.filter((t) => t.sessionType === 'local' && !t.transient)
  return {
    agents: local.filter((t) => !t.shellOnly && !startedNothing(t)).map((t) => t.id),
    terminals: local.filter((t) => t.shellOnly).map((t) => t.id),
  }
}

/** How many tabs of each kind (see the file's head). */
export interface CloseDialogCounts {
  total: number
  kept: number
  ssh: number
  notStarted: number
  resume: number
  sshResume: number
  sshRestart: number
  fresh: number
  oneOff: number
}

/** Each open tab in one kind. `kept` is main's answer for the update dialog
 *  (nothing at a quit); a count higher than the tabs it is about counts as
 *  all of them. */
export function closeDialogCounts(mode: 'close' | 'update', tabs: ReadonlyArray<CloseDialogTab>, kept: UpdateKeepCounts): CloseDialogCounts {
  const question = updateKeepQuestion(tabs)
  const keptAgents = mode === 'update' ? Math.min(Math.max(0, kept.agents), question.agents.length) : 0
  const keptTerminals = mode === 'update' ? Math.min(Math.max(0, kept.terminals), question.terminals.length) : 0
  let ssh = 0
  let notStarted = 0
  let agents = 0
  let sshRestart = 0
  let sshResume = 0
  let terminals = 0
  let oneOff = 0
  for (const t of tabs) {
    if (t.transient) oneOff++
    else if (startedNothing(t)) notStarted++
    else if (sshKeepsRunning(t)) ssh++
    else if (t.shellOnly) terminals++
    else if (sshResumes(t)) sshResume++
    else if (t.sessionType === 'ssh') sshRestart++
    else agents++
  }
  return {
    total: tabs.length,
    kept: keptAgents + keptTerminals,
    ssh,
    notStarted,
    resume: agents - keptAgents,
    sshResume,
    sshRestart,
    fresh: terminals - keptTerminals,
    oneOff,
  }
}

/** The dialog's text: the lead-in, one line per kind with any open (what
 *  Save sessions does), then what Close sessions does. */
export interface CloseDialogText {
  lead: string
  lines: string[]
  close: string
}

/** One kind's line in its four shapes: `one` and `many` ({n}, the count) in
 *  a set of several kinds; `it` when the one tab open is of this kind; `all`
 *  ({n}) when every tab open, two or more, is. */
interface KindLine {
  one: string
  many: string
  it: string
  all: string
}

const UPDATE_LINES = {
  kept: {
    one: '1 keeps running through the update and comes back in its tab.',
    many: '{n} keep running through the update and come back in the same tabs.',
    it: 'It keeps running through the update and comes back in its tab.',
    all: 'All {n} keep running through the update and come back in the same tabs.',
  },
  ssh: {
    one: '1 SSH session keeps running on its host and reconnects.',
    many: '{n} SSH sessions keep running on their hosts and reconnect.',
    it: 'It keeps running on its host and reconnects.',
    all: 'All {n} SSH sessions keep running on their hosts and reconnect.',
  },
  resume: {
    one: '1 restarts and picks up its conversation.',
    many: '{n} restart and pick up their conversations.',
    it: 'It restarts and picks up its conversation.',
    all: 'All {n} restart and pick up their conversations.',
  },
  sshResume: {
    one: '1 SSH session restarts and picks up its conversation.',
    many: '{n} SSH sessions restart and pick up their conversations.',
    it: 'It restarts and picks up its conversation.',
    all: 'All {n} SSH sessions restart and pick up their conversations.',
  },
  sshRestart: {
    one: '1 SSH session restarts.',
    many: '{n} SSH sessions restart.',
    it: 'It restarts.',
    all: 'All {n} SSH sessions restart.',
  },
  fresh: {
    one: '1 terminal restarts as a new terminal.',
    many: '{n} terminals restart as new terminals.',
    it: 'It restarts as a new terminal.',
    all: 'All {n} terminals restart as new terminals.',
  },
  notStarted: {
    one: '1 tab that has not started comes back as it is.',
    many: '{n} tabs that have not started come back as they are.',
    it: 'It has not started and comes back as it is.',
    all: 'All {n} tabs have not started and come back as they are.',
  },
} satisfies Record<string, KindLine>

const QUIT_LINES = {
  ssh: {
    one: '1 SSH session keeps running on its host and reconnects at the next launch.',
    many: '{n} SSH sessions keep running on their hosts and reconnect at the next launch.',
    it: 'It keeps running on its host and reconnects at the next launch.',
    all: 'All {n} SSH sessions keep running on their hosts and reconnect at the next launch.',
  },
  resume: {
    one: '1 stops now and picks up its conversation at the next launch.',
    many: '{n} stop now and pick up their conversations at the next launch.',
    it: 'It stops now and picks up its conversation at the next launch.',
    all: 'All {n} stop now and pick up their conversations at the next launch.',
  },
  sshResume: {
    one: '1 SSH session stops now and picks up its conversation at the next launch.',
    many: '{n} SSH sessions stop now and pick up their conversations at the next launch.',
    it: 'It stops now and picks up its conversation at the next launch.',
    all: 'All {n} SSH sessions stop now and pick up their conversations at the next launch.',
  },
  sshRestart: {
    one: '1 SSH session stops now and starts again at the next launch.',
    many: '{n} SSH sessions stop now and start again at the next launch.',
    it: 'It stops now and starts again at the next launch.',
    all: 'All {n} SSH sessions stop now and start again at the next launch.',
  },
  fresh: {
    one: '1 terminal closes and opens again as a new terminal at the next launch.',
    many: '{n} terminals close and open again as new terminals at the next launch.',
    it: 'It closes and opens again as a new terminal at the next launch.',
    all: 'All {n} terminals close and open again as new terminals at the next launch.',
  },
  notStarted: {
    one: '1 tab that has not started comes back as it is at the next launch.',
    many: '{n} tabs that have not started come back as they are at the next launch.',
    it: 'It has not started and comes back as it is at the next launch.',
    all: 'All {n} tabs have not started and come back as they are at the next launch.',
  },
} satisfies Record<string, KindLine>

const ONE_OFF_LINE: KindLine = {
  one: '1 tab the app opened to sign in on a machine you added, or to install or update a program, closes and does not come back.',
  many: '{n} tabs the app opened to sign in on a machine you added, or to install or update a program, close and do not come back.',
  it: 'It closes and does not come back.',
  all: 'All {n} tabs the app opened to sign in on a machine you added, or to install or update a program, close and do not come back.',
}

/** The lead-in, with the button's own name, so the lines below it read as
 *  what that button does. */
export const SAVE_SESSIONS_LEAD = 'With Save sessions:'

export function closeDialogText(mode: 'close' | 'update', tabs: ReadonlyArray<CloseDialogTab>, kept: UpdateKeepCounts): CloseDialogText {
  const c = closeDialogCounts(mode, tabs, kept)
  const lines: string[] = []
  const say = (n: number, w: KindLine) => {
    if (n <= 0) return
    const shape = c.total === 1 ? w.it : n === c.total ? w.all : n === 1 ? w.one : w.many
    lines.push(shape.replace('{n}', String(n)))
  }
  // What keeps running first, then what stops.
  if (mode === 'update') {
    say(c.kept, UPDATE_LINES.kept)
    say(c.ssh, UPDATE_LINES.ssh)
    say(c.resume, UPDATE_LINES.resume)
    say(c.sshResume, UPDATE_LINES.sshResume)
    say(c.sshRestart, UPDATE_LINES.sshRestart)
    say(c.fresh, UPDATE_LINES.fresh)
    say(c.notStarted, UPDATE_LINES.notStarted)
  } else {
    say(c.ssh, QUIT_LINES.ssh)
    say(c.resume, QUIT_LINES.resume)
    say(c.sshResume, QUIT_LINES.sshResume)
    say(c.sshRestart, QUIT_LINES.sshRestart)
    say(c.fresh, QUIT_LINES.fresh)
    say(c.notStarted, QUIT_LINES.notStarted)
  }
  say(c.oneOff, ONE_OFF_LINE)
  return { lead: SAVE_SESSIONS_LEAD, lines, close: closeLine(c) }
}

/** Close sessions ends every tab's session and closes its tab, but an SSH
 *  Persistent one: its tab closes and its session keeps running on its host
 *  (a quit's or an update's teardown detaches tmux, pty-manager.ts
 *  gracefulExitPty, and lets go of a kept remote, remote-helper/session.ts
 *  RemoteHelperPty.kill). A tab that has not started has no session, so it
 *  closes with nothing to end and is left out of the count of what ends. */
function closeLine(c: CloseDialogCounts): string {
  const ends = c.total - c.ssh - c.notStarted
  if (c.ssh === 0 && c.notStarted === 0) return c.total === 1 ? 'Close sessions ends it and closes its tab.' : `Close sessions ends all ${c.total} and closes their tabs.`
  const running = c.ssh === 0 ? '' : c.ssh === 1 ? '; the SSH session keeps running on its host' : `; the ${c.ssh} SSH sessions keep running on their hosts`
  if (ends > 0) return `Close sessions ends ${ends} and closes every tab${running}.`
  return `Close sessions closes ${c.total === 1 ? 'its tab' : 'every tab'}${running}.`
}
