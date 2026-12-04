import type { UpdateKeepCounts, UpdateKeepTabs } from '../../shared/update-keep'
import { persistentTab } from '../../shared/ssh-persistent'

/**
 * aicc_planning#514: what the close and update dialogs say each choice does
 * to the tabs open now, with counts, in plain lines. Each tab is in exactly
 * one kind, and a kind with none open has no line.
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
 * - the rest of the Claude Code and Codex tabs: they restart and pick up
 *   their conversations;
 * - the rest of the Terminal only tabs: they start again;
 * - a sign-in or install tab (transient): never saved, it ends.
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
  sshRemoteReattachGone?: boolean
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
 *   refused) runs nothing on its host;
 * - a restored tab whose remote session the restore's probe confirmed gone
 *   (sshRemoteReattachGone) runs nothing there until it starts again. Once
 *   it has, inside tmux (sshTmuxPersistent true), it is a new session there
 *   (ssh-tmux.ts: the wrapper's fresh branch makes one when the old one is
 *   gone), which a quit or an update leaves running as any other.
 */
export function sshKeepsRunning(t: CloseDialogTab): boolean {
  if (t.sessionType !== 'ssh' || !t.sshConfig || t.transient || t.neverStarted) return false
  if (t.remoteNotKept || t.remoteAnchored) return false
  if (t.remoteVia === 'helper') return !t.shellOnly
  if (t.sshRemoteReattachGone && t.sshTmuxPersistent !== true) return false
  return persistentTab(t.sshConfig, t.shellOnly === true) && t.sshTmuxPersistent !== false
}

/** The update dialog's question to main: the open local tabs that are saved
 *  (not a sign-in or install tab), split into agent sessions and Terminal
 *  only tabs. Only a local tab's session can be held by the helper here. */
export function updateKeepQuestion(tabs: ReadonlyArray<CloseDialogTab>): UpdateKeepTabs {
  const local = tabs.filter((t) => t.sessionType === 'local' && !t.transient)
  return {
    agents: local.filter((t) => !t.shellOnly).map((t) => t.id),
    terminals: local.filter((t) => t.shellOnly).map((t) => t.id),
  }
}

/** How many tabs of each kind (see the file's head). */
export interface CloseDialogCounts {
  total: number
  kept: number
  ssh: number
  resume: number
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
  let agents = 0
  let terminals = 0
  let oneOff = 0
  for (const t of tabs) {
    if (t.transient) oneOff++
    else if (sshKeepsRunning(t)) ssh++
    else if (t.shellOnly) terminals++
    else agents++
  }
  return {
    total: tabs.length,
    kept: keptAgents + keptTerminals,
    ssh,
    resume: agents - keptAgents,
    fresh: terminals - keptTerminals,
    oneOff,
  }
}

/** The dialog's text: one line per kind with any open (what Save sessions
 *  does), then what Close sessions does. */
export interface CloseDialogText {
  lines: string[]
  close: string
}

export function closeDialogText(mode: 'close' | 'update', tabs: ReadonlyArray<CloseDialogTab>, kept: UpdateKeepCounts): CloseDialogText {
  const c = closeDialogCounts(mode, tabs, kept)
  const lines: string[] = []
  const say = (n: number, one: string, many: string) => { if (n > 0) lines.push(n === 1 ? one : many.replace('{n}', String(n))) }
  if (mode === 'update') {
    say(c.kept, '1 keeps running through the update and is back in its tab straight away.', '{n} keep running through the update and are back in their tabs straight away.')
    say(c.ssh, '1 SSH session keeps running on its host and reconnects.', '{n} SSH sessions keep running on their hosts and reconnect.')
    say(c.resume, '1 restarts and picks up its conversation.', '{n} restart and pick up their conversations.')
    say(c.fresh, '1 terminal starts again.', '{n} terminals start again.')
  } else {
    say(c.resume, '1 ends and picks up its conversation at the next launch.', '{n} end and pick up their conversations at the next launch.')
    say(c.ssh, '1 SSH session keeps running on its host and reconnects at the next launch.', '{n} SSH sessions keep running on their hosts and reconnect at the next launch.')
    say(c.fresh, '1 terminal ends and starts again at the next launch.', '{n} terminals end and start again at the next launch.')
  }
  say(c.oneOff, '1 sign-in or install tab ends.', '{n} sign-in or install tabs end.')
  return { lines, close: closeLine(c) }
}

/** Close sessions ends every tab's session, but an SSH Persistent one: its
 *  tab closes and its session keeps running on its host. */
function closeLine(c: CloseDialogCounts): string {
  const ends = c.total - c.ssh
  if (c.ssh === 0) return c.total === 1 ? 'Close sessions ends it.' : `Close sessions ends all ${c.total}.`
  const running = c.ssh === 1 ? 'the SSH session keeps running on its host' : `the ${c.ssh} SSH sessions keep running on their hosts`
  if (ends > 0) return `Close sessions ends ${ends} and closes every tab; ${running}.`
  return `Close sessions closes ${c.total === 1 ? 'its tab' : 'every tab'}; ${running}.`
}
