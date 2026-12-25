/**
 * A tab through the session helper whose session an earlier build left
 * running under tmux (2.1.3-beta.39, lane LEG39, PR 1), by the real start
 * (index.ts remoteHelperPty) against a fake holder and a fake ssh:
 *
 * - the launch: a tab restored with no mark, a Re-attach, or one whose own session is in the
 *   left-running registry (by its session id), starts with the fixed attach
 *   step first in its launch, the safe session id its first argument; any
 *   other tab (new, kept, a registry entry of another session, an id the
 *   name gate refuses) starts as it did, with no step;
 * - the tab says it is under tmux only once its session is attached (the
 *   step's mark in its output, read across chunks, once): then its toast says
 *   Under tmux with End, and the window is told its session runs under tmux
 *   (its close dialog's End, its wheel). A tab whose session is gone says
 *   nothing: its step says so (the none mark) and ends, and the app starts
 *   the tab again through the helper, kept as any new tab is (main tells the
 *   window, which starts it by its own Restart); an attach that fails after
 *   the mark does the same and takes the tab's tmux standing back;
 * - End (the close dialog's, the toast's) ends the tmux session through the
 *   ender, over the machine's own sign-in, reading the tab as the call
 *   arrives (the renderer's kill follows at once); a tab with no session
 *   attached has none to end;
 * - Restart is End, then a new start through the helper that never attaches,
 *   kept as any new tab is; that start waits for the End.
 *
 * Mutants this must catch: a session id reaching the step unchecked (an id
 * the gate refuses starts with a step); a tab that is not under tmux given
 * the step; a registry entry of another session counted; a toast before the
 * mark; End that ends another tab's session; a Restart that attaches again;
 * a tab sent to the usual path.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { ChildProcess } from 'child_process'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { endRemoteTmuxTab, forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperPty, remoteTabConversation, restoredTabStanding, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { CLIP_STAND_IN_WRAPPER, POST_CONNECT_ENV, RemoteHelperPty, SUDO_ENV, remoteSessionId } from '../../../src/main/remote-helper/session'
import { ROUTE_WHY } from '../../../src/main/remote-helper/route'
import { TMUX_ATTACHED_OSC, TMUX_NONE_OSC, TMUX_REATTACH_STEP } from '../../../src/main/remote-helper/tmux-reattach'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { REMOTE_ROUTE_STATES, routeNoteFrom } from '../../../src/shared/remote-machines'
import { IPC } from '../../../src/shared/ipc-channels'
import type { SSHOptions } from '../../../src/main/ssh-options'
import type { DetachedRemote } from '../../../src/shared/types'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeChild, FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
/** SSH Persistent: a config with no `detachable` value. */
const PERSISTENT: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work' }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

/** A fake ssh that also answers the End's one exec (the tmux kill), recording it. */
class EndingSsh extends FakeSsh {
  readonly ends: string[][] = []
  endCode = 0
  constructor(host: ConstructorParameters<typeof FakeSsh>[0]) {
    super(host)
    const base = this.spawn
    let pid = 47000
    this.spawn = ((file: string, args: readonly string[], o?: { env?: Record<string, string> }): ChildProcess => {
      if (/kill-session/.test(args[args.length - 1] ?? '')) {
        this.ends.push([...args])
        const child = new FakeChild(pid++)
        child.stdin.on('finish', () => setImmediate(() => child.finish(this.endCode)))
        return child as unknown as ChildProcess
      }
      return base(file, args, o)
    }) as typeof this.spawn
  }
}

let store = ''
let ssh: EndingSsh
let machine: RemoteMachineRecord = LINUX
let registry: DetachedRemote[] = []
let logs: string[] = []
const sent: Array<[string, unknown]> = []
const win = { webContents: { send: (ch: string, msg: unknown) => { sent.push([ch, msg]) } }, isDestroyed: () => false }
const notes = (id: string): string[] => sent.filter(([ch]) => ch === `pty:usualPathNote:${id}`).map(([, m]) => String(m))
const infos = (id: string): unknown[] => sent.filter(([ch]) => ch === `ssh:sessionInfo:${id}`).map(([, m]) => m)
/** What main told the window to start tab `id` again for (the renderer's own Restart answers it). */
const startsAgain = (id: string): unknown[] => sent.filter(([ch, m]) => ch === IPC.REMOTE_HELPER_UPDATE && (m as { sessionId?: string }).sessionId === id).map(([, m]) => m)

function plugIn(): void {
  ssh = new EndingSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    // containerDeps: a container config's start (the one after the none mark) reads its container through the machine's deps.
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32), containerDeps: () => ({ runner: ssh, installId: () => 'f'.repeat(32), bundled: async () => ({ ok: true as const, helpers: [] }), log: (m: string) => logs.push(m), sleep: async () => {} }) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    registry: () => registry,
  })
}

/** The holder's record, kept (`until-ended`) when the hold asked for that kind (its last value). */
const recordLine = (holder: FakeHolder, kind: string): string => JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(kind === 'until-ended' ? { away: null, lifetime: 'until-ended' } : {}) })

function host(holder: FakeHolder): void {
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${recordLine(holder, c.values.at(-1) ?? '')}\n` }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const rhPty = (...a: Parameters<typeof remoteHelperPty>): RemoteHelperPty | null => remoteHelperPty(...a) as RemoteHelperPty | null
const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv

/** Starts tab `id` against a new holder and waits for its launch and attach. */
async function started(id: string, s: SSHOptions = PERSISTENT, extra: Record<string, unknown> = {}, prep?: (h: FakeHolder) => void): Promise<{ holder: FakeHolder; pty: RemoteHelperPty; shown: () => string }> {
  const holder = new FakeHolder(remoteSessionId(id), id.slice(0, 40), store)
  prep?.(holder)
  host(holder)
  const pty = rhPty(win as never, id, { ssh: s, configId: 'cfg-rocky', ...extra }, 100, 30)
  expect(pty, `${id} goes through the helper`).not.toBeNull()
  let out = ''
  pty!.onData((d) => { out += d })
  try {
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
  } catch (err) {
    throw new Error(`${(err as Error).message}; the exec scripts: ${ssh.scripts().join(',')}; the log: ${logs.join(' | ')}`)
  }
  return { holder, pty: pty!, shown: () => out }
}

const left = (sessionId: string, over: Partial<DetachedRemote> = {}): DetachedRemote => ({ sessionId, configId: 'cfg-rocky', host: 'rocky.lan', username: 'dev', remotePath: '~/work', port: 22, mux: 'tmux', label: 'Rocky', detachedAt: 1, ...over })

beforeEach(() => {
  machine = LINUX
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-tmux-tab-'))
  registerProvider(provider)
  registry = []
  logs = []
  sent.length = 0
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('the launch of a tab whose session may run under tmux', () => {
  it('a tab restored with no mark: the step first in its launch, its safe session id after the program', async () => {
    const id = 'tab-restored.1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      const a = argv(tab.holder)
      expect(a.slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(a[4]).toBe(LINUX.claudePath)
      expect(a[5]).toBe('tab-restored_1')
      expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper on dev@rocky.lan:22`) && l.includes('attaches to its session under tmux'))).toBe(true)
      // Not kept by the helper: tmux keeps its session; the away clock is the helper's.
      expect(tab.pty.untilEnded).toBe(false)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a config\'s New conversation each time, on a start that attaches under tmux: the conversation stays the tab\'s', async () => {
    const id = 'tab-restored-new-each-time'
    const saved = '0f8fad5b-d9cb-469f-a165-70867728950e'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id, PERSISTENT, { resume: { uuid: saved, cwd: '/home/dev/work' }, freshConversation: 'when-started' })
    try {
      expect(argv(tab.holder)[3]).toContain(TMUX_REATTACH_STEP)
      await new Promise((r) => setTimeout(r, 150))
      expect(remoteTabConversation(id)).toBe(saved)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a tab whose own session is in the left-running registry (by its session id): the step, with its id', async () => {
    const id = 'tab-left-1'
    registry = [left(id)]
    const tab = await started(id)
    try {
      expect(argv(tab.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(argv(tab.holder)[5]).toBe('tab-left-1')
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a registry entry of another session of its config holds nothing: a new tab is kept, with no step', async () => {
    const id = 'tab-new-1'
    registry = [left('tab-left-other')]
    const tab = await started(id)
    try {
      expect(argv(tab.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      expect(tab.pty.untilEnded).toBe(true)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('an entry of the helper\'s own (kept) is no tmux session', async () => {
    const id = 'tab-new-2'
    registry = [left(id, { mux: 'helper', did: LINUX.did })]
    const tab = await started(id)
    try {
      expect(argv(tab.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a new tab: no step, as before', async () => {
    const fresh = await started('tab-plain-1')
    try {
      expect(argv(fresh.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', CLIP_STAND_IN_WRAPPER])
      expect(fresh.pty.untilEnded).toBe(true)
    } finally {
      fresh.pty.kill()
      forgetRemoteHelperTab('tab-plain-1')
    }
  })

  it('a Re-attach (its registry entry already dropped by the resume, reconnect asked): the step, as its first start', async () => {
    const id = 'tab-reattach-1'
    const tab = await started(id, { ...PERSISTENT, reconnect: true })
    try {
      expect(argv(tab.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(argv(tab.holder)[5]).toBe('tab-reattach-1')
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a reconnect asked by a tab already started this run attaches to nothing', async () => {
    const id = 'tab-reattach-2'
    const first = await started(id)
    first.pty.kill()
    forgetRemoteHelperTab(id, true)
    const again = await started(id, { ...PERSISTENT, reconnect: true })
    try {
      expect(argv(again.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
    } finally {
      again.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a tab attached under tmux whose pty starts again (no Restart, no End): attaches again, as a Re-attach does too', async () => {
    const id = 'tab-reattach-3'
    noteRestoredRemoteTabs([{ id }])
    const first = await started(id)
    first.holder.output(TMUX_ATTACHED_OSC)
    await until('the note', () => notes(id).length > 0)
    first.pty.kill()
    const again = await started(id)
    try {
      expect(argv(again.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(argv(again.holder)[5]).toBe('tab-reattach-3')
    } finally {
      again.pty.kill()
      forgetRemoteHelperTab(id)
    }
    const asked = await started(id, { ...PERSISTENT, reconnect: true })
    asked.holder.output(TMUX_ATTACHED_OSC)
    try {
      expect(argv(asked.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
    } finally {
      asked.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('an id the name gate refuses (longer than 128): nothing is attached to, the tab starts new through the helper, saying nothing of tmux', async () => {
    const id = `tab-${'x'.repeat(130)}`
    registry = [left(id)]
    const tab = await started(id)
    try {
      expect(argv(tab.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      expect(logs.some((l) => l.includes('under tmux'))).toBe(false)
      // Nothing to attach to, so it is a new tab: kept until it is ended, as any new SSH Persistent tab is.
      expect(tab.pty.untilEnded).toBe(true)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })
})

describe('the tab says it is under tmux once its session is attached', () => {
  it('no note and no tmux belief before the mark; the window is told its session is not under tmux at the start', async () => {
    const id = 'tab-mark-1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      expect(notes(id)).toEqual([])
      expect(infos(id)).toContainEqual({ tmuxPersistent: false })
      expect(infos(id)).not.toContainEqual({ tmuxPersistent: true })
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('the mark in its output: one toast (Under tmux, End) naming its standing, and the window told its session runs under tmux', async () => {
    const id = 'tab-mark-2'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(`${TMUX_ATTACHED_OSC}welcome back`)
      await until('the note', () => notes(id).length > 0)
      const note = routeNoteFrom(notes(id)[0])
      expect(note?.reason).toBe('restoredUnmarked')
      expect(REMOTE_ROUTE_STATES.restoredUnmarked).toEqual({ state: 'Under tmux', action: 'end' })
      expect(note?.sentence).toContain(ROUTE_WHY.restoredUnmarked)
      expect(infos(id)).toContainEqual({ tmuxPersistent: true })
      // Once: its screen coming again (a re-attach to the holder) says nothing more.
      tab.holder.output(`${TMUX_ATTACHED_OSC}`)
      await new Promise((r) => setTimeout(r, 50))
      expect(notes(id)).toHaveLength(1)
      expect(infos(id).filter((m) => (m as { tmuxPersistent?: boolean }).tmuxPersistent === true)).toHaveLength(1)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('the mark cut across two chunks of output is read too', async () => {
    const id = 'tab-mark-3'
    registry = [left(id)]
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC.slice(0, 9))
      await new Promise((r) => setTimeout(r, 30))
      expect(notes(id)).toEqual([])
      tab.holder.output(TMUX_ATTACHED_OSC.slice(9))
      await until('the note', () => notes(id).length > 0)
      expect(routeNoteFrom(notes(id)[0])?.reason).toBe('configUnderTmux')
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('output with no mark in it (a CLI that started new) says nothing of tmux', async () => {
    const id = 'tab-mark-4'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output('Claude Code starts here')
      await new Promise((r) => setTimeout(r, 50))
      expect(notes(id)).toEqual([])
      expect(infos(id)).not.toContainEqual({ tmuxPersistent: true })
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('output that merely holds the sequence\'s first bytes is no mark', async () => {
    const id = 'tab-mark-5'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output('\x1b]7770;something-else\x07\x1b]7770;')
      await new Promise((r) => setTimeout(r, 50))
      expect(notes(id)).toEqual([])
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })
})

describe('a tab whose session is gone starts again, kept, with no step (the none mark)', () => {
  it('a restored tab: the none mark makes main tell the window once to start it again; it says nothing of tmux, and its next start is kept', async () => {
    const id = 'tab-none-1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      expect(argv(tab.holder)[3]).toBe(`${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`)
      // Where none of the tmux locations has the session the step says so and ends; the app hears it.
      tab.holder.output(TMUX_NONE_OSC)
      await until('the word to start again', () => startsAgain(id).length > 0)
      expect(startsAgain(id)).toEqual([{ sessionId: id, state: 'again' }])
      // A second mark (a screen drawn again, a retry) asks nothing more.
      tab.holder.output(TMUX_NONE_OSC)
      await new Promise((r) => setTimeout(r, 50))
      expect(startsAgain(id)).toHaveLength(1)
      // It never said it was under tmux, and has no tmux session to end.
      expect(notes(id)).toEqual([])
      expect(infos(id)).not.toContainEqual({ tmuxPersistent: true })
      expect(endRemoteTmuxTab(id)).toBeNull()
    } finally {
      tab.pty.kill()
    }
    // The renderer's own Restart answers it: the same tab, the same route, now a new tab's (nothing left under tmux): kept until it is ended, with no step and no Restart pressed by anyone.
    forgetRemoteHelperTab(id, true)
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.ends, 'no tmux session to end: it was gone').toHaveLength(0)
    const again = await started(id)
    try {
      expect(argv(again.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      expect(argv(again.holder).join(' ')).not.toContain(TMUX_REATTACH_STEP)
      expect(again.pty.untilEnded, 'kept until it is ended, as any new SSH Persistent tab').toBe(true)
      // It never asks again: nothing under tmux, so it carries no step and sends no word.
      again.holder.output(TMUX_NONE_OSC)
      await new Promise((r) => setTimeout(r, 50))
      expect(startsAgain(id)).toHaveLength(1)
    } finally {
      again.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  // 2.1.3-beta.42 (REACH41 PR 3): the word to start again is for a start whose attach found nothing at its first look. Once this
  // start's link has dropped and attached again, a none mark on the redrawn screen is the screen's, not a start's answer: nothing
  // is told, and the tab ends as its launch did, with its own Restart live.
  it('a start whose link dropped and attached again tells nothing of starting again when the none mark is on its redrawn screen', async () => {
    const id = 'tab-none-dropped'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      let shown = ''
      tab.pty.onData((d) => { shown += d })
      const before = tab.holder.acks.length
      tab.holder.dropAll()
      await until('attached again on a second connection', () => tab.holder.acks.length > before && tab.holder.attached !== null)
      // Output on the new connection reaches the tab (the control), and the mark among it is the screen's, not an answer.
      tab.holder.output('STILL HERE\r\n')
      await until('output on the new connection', () => shown.includes('STILL HERE'))
      tab.holder.output(TMUX_NONE_OSC)
      await new Promise((r) => setTimeout(r, 200))
      expect(startsAgain(id)).toEqual([])
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('the none mark cut across two chunks is read too', async () => {
    const id = 'tab-none-2'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_NONE_OSC.slice(0, 7))
      await new Promise((r) => setTimeout(r, 30))
      expect(startsAgain(id)).toEqual([])
      tab.holder.output(TMUX_NONE_OSC.slice(7))
      await until('the word to start again', () => startsAgain(id).length > 0)
      expect(startsAgain(id)).toHaveLength(1)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a Re-attach whose session is gone: the same, and its next start is a new tab\'s, kept', async () => {
    const id = 'tab-none-3'
    registry = [left(id)]
    const tab = await started(id, { ...PERSISTENT, reconnect: true })
    try {
      tab.holder.output(TMUX_NONE_OSC)
      await until('the word to start again', () => startsAgain(id).length > 0)
    } finally {
      tab.pty.kill()
    }
    forgetRemoteHelperTab(id, true)
    const again = await started(id)
    try {
      expect(argv(again.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      expect(again.pty.untilEnded).toBe(true)
    } finally {
      again.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('an attach that failed after the mark: the tab is not under tmux (the window is told so, End has nothing), and it starts again', async () => {
    const id = 'tab-none-4'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      expect(infos(id)).toContainEqual({ tmuxPersistent: true })
      tab.holder.output(TMUX_NONE_OSC)
      await until('the word to start again', () => startsAgain(id).length > 0)
      const told = infos(id)
      expect(told[told.length - 1], 'the last word of the window').toEqual({ tmuxPersistent: false })
      expect(endRemoteTmuxTab(id), 'a tab no longer attached has no tmux session to end').toBeNull()
    } finally {
      tab.pty.kill()
    }
    forgetRemoteHelperTab(id, true)
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.ends, 'its Restart ends no session: none is attached').toHaveLength(0)
    const again = await started(id)
    try {
      expect(argv(again.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      expect(again.pty.untilEnded).toBe(true)
    } finally {
      again.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('an End the user pressed ends the attach too (a non-zero attach, the none mark after it): nothing starts again', async () => {
    const id = 'tab-none-5'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      expect(await endRemoteTmuxTab(id)).toEqual({ outcome: 'completed' })
      tab.holder.output(TMUX_NONE_OSC)
      await new Promise((r) => setTimeout(r, 50))
      expect(startsAgain(id), 'End asked for the end, so the tab\'s end is the answer').toEqual([])
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a Restart of an attached tab ends the attach too: the none mark of the old pty starts nothing again', async () => {
    const id = 'tab-none-6'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      forgetRemoteHelperTab(id, true)
      tab.holder.output(TMUX_NONE_OSC)
      await new Promise((r) => setTimeout(r, 50))
      expect(startsAgain(id)).toEqual([])
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a tab that was never given the step (a new tab, a kept one) sends no word whatever its output says', async () => {
    const id = 'tab-none-7'
    const tab = await started(id)
    try {
      expect(argv(tab.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      tab.holder.output(TMUX_NONE_OSC)
      await new Promise((r) => setTimeout(r, 50))
      expect(startsAgain(id)).toEqual([])
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })
})

// 2.1.3-beta.39 (containers PR 2 merged with this lane). A config that runs in a container, whose session an earlier build
// left under tmux, is attached to on its machine like any tab under tmux: the launch is the lane's step first, which ends it
// (after an attach, and on the none mark), so the post-connect wrapper and the CLI never run. What the container route gives its
// tab (the engine's sudo answer, the config's command) goes nowhere on that route: the saved sudo password is the engine's,
// and a machine session must never be given it. Where no session is left, the start the none mark asks for takes the container
// route, as any new tab of the config does.
//
// Mutants this must catch: the container return placed before the tmux return (the launch is a container's); the config's
// command or the sudo answer carried into the step's launch; a start after the none mark that attaches again or runs on the
// machine; the step's launch started in the config's folder on the machine (which may exist only in the container, so the holder
// fails to spawn before the step runs), or a plain tmux tab moved off its own folder.
describe('a container config whose session an earlier build left under tmux', () => {
  const SECRET = 'correct horse battery'
  /** A 2.1.2 docker exec line beside a saved sudo password: the one shape whose command the machine's launch would carry, and whose password the machine's session would be answered with. */
  const BOX: SSHOptions = { ...PERSISTENT, postCommand: 'sudo docker exec -it dev bash', sudoPassword: SECRET }

  it('the tab is attached on its machine: the step alone in its launch, with no command of the config\'s and no sudo answer; the engine\'s password goes nowhere', async () => {
    const id = 'tab-box-1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id, BOX, {}, (h) => { h.caps = [...h.caps, 'sudo'] })
    try {
      const a = argv(tab.holder)
      expect(a.slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(a[4]).toBe(LINUX.claudePath)
      expect(a[5]).toBe('tab-box-1')
      const launch = tab.holder.launch as { argv: string[]; env: Record<string, string> }
      // No post-connect wrapper and no command in its environment (the docker line is the way in, never run on the machine).
      expect(launch.env).not.toHaveProperty(POST_CONNECT_ENV)
      expect(JSON.stringify(launch)).not.toContain('docker exec')
      // The sudo answer: none of its variables, no capability asked of the holder, and the password in no launch, argv or log.
      expect(Object.keys(launch.env).filter((k) => (Object.values(SUDO_ENV) as string[]).includes(k))).toEqual([])
      expect(tab.holder.attached?.ackedCaps).not.toContain('sudo')
      expect(JSON.stringify(launch)).not.toContain(SECRET)
      expect(logs.join('\n')).not.toContain(SECRET)
      // It is on the machine (the tab attaches to tmux there), not in a container: no container read, nothing placed in one.
      expect(ssh.scripts()).not.toContain('container')
      expect(ssh.calls.every((c) => c.container === undefined)).toBe(true)
      expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper on dev@rocky.lan:22`) && !l.includes('in container') && l.includes('attaches to its session under tmux'))).toBe(true)
      // Not kept by the helper: tmux keeps its session.
      expect(tab.pty.untilEnded).toBe(false)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('the standings reach the same launch: its own session in the left-running registry, a Re-attach', async () => {
    const inBox: SSHOptions = { ...PERSISTENT, runtime: { type: 'container', container: 'box' } }
    const id = 'tab-box-2'
    registry = [left(id)]
    const tab = await started(id, inBox)
    try {
      expect(argv(tab.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(argv(tab.holder)[5]).toBe('tab-box-2')
      expect(ssh.scripts()).not.toContain('container')
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
    const again = 'tab-box-3'
    const reattach = await started(again, { ...inBox, reconnect: true })
    try {
      expect(argv(reattach.holder).slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
      expect(ssh.scripts()).not.toContain('container')
    } finally {
      reattach.pty.kill()
      forgetRemoteHelperTab(again)
    }
  })

  // The config's folder (remotePath) may exist only inside the container (the 2.1.2 path made it with a `cd` after the container
  // hop), so the machine has none of it. The step ends the launch before any wrapper's `cd`, so this launch needs no folder: it
  // starts in the machine's home, and the holder is not asked to spawn into a folder that is missing there.
  describe('its launch starts in the machine\'s home folder, never the config\'s folder', () => {
    const ENTRY = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 5 } as const
    const IN_CONTAINER = '/workspace'
    // The three ways a config names its container (container-target.ts), each with a folder that exists only in the container.
    const SHAPES: ReadonlyArray<readonly [string, SSHOptions]> = [
      ['a docker exec line in its command', { ...BOX, remotePath: IN_CONTAINER }],
      ['a Runtime of type container', { ...PERSISTENT, remotePath: IN_CONTAINER, runtime: { type: 'container', container: 'box' } } as SSHOptions],
      ['a containerRef', { ...PERSISTENT, remotePath: IN_CONTAINER, containerRef: 'maps-dev' } as SSHOptions],
    ]
    // The three standings: restored with no mark, its own session in the left-running registry, a Re-attach.
    const STANDINGS: ReadonlyArray<readonly [string, (id: string) => void, Record<string, unknown>]> = [
      ['restored with no mark', (id) => noteRestoredRemoteTabs([{ id }]), {}],
      ['its own session in the left-running registry', (id) => { registry = [left(id)] }, {}],
      ['a Re-attach', () => {}, { reconnect: true }],
    ]
    let n = 0
    for (const [shape, config] of SHAPES) {
      for (const [standing, arrange, over] of STANDINGS) {
        it(`${shape}, ${standing}: cwd is the machine's home, and the config's folder is in no part of the launch`, async () => {
          const id = `tab-cwd-${++n}`
          machine = { ...LINUX, containers: [ENTRY] }
          arrange(id)
          const tab = await started(id, { ...config, ...over } as SSHOptions)
          try {
            const launch = tab.holder.launch as { argv: string[]; cwd: string; env: Record<string, string> }
            // It is the step's launch (the machine's tmux), and no folder of the container's is in it.
            expect(launch.argv.slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
            expect(launch.cwd).toBe(LINUX.home)
            expect(JSON.stringify(launch)).not.toContain(IN_CONTAINER)
          } finally {
            tab.pty.kill()
            forgetRemoteHelperTab(id)
          }
        })
      }
    }

    it('a tab that is not a container config keeps its own folder as the cwd of the step\'s launch', async () => {
      const id = 'tab-cwd-plain'
      noteRestoredRemoteTabs([{ id }])
      const tab = await started(id, { ...PERSISTENT, remotePath: '/srv/app' })
      try {
        const launch = tab.holder.launch as { argv: string[]; cwd: string }
        expect(launch.argv.slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`])
        expect(launch.cwd).toBe('/srv/app')
      } finally {
        tab.pty.kill()
        forgetRemoteHelperTab(id)
      }
      const home = 'tab-cwd-plain-home'
      noteRestoredRemoteTabs([{ id: home }])
      const rel = await started(home, PERSISTENT)
      try {
        expect((rel.holder.launch as { cwd: string }).cwd).toBe('/home/dev/work')
      } finally {
        rel.pty.kill()
        forgetRemoteHelperTab(home)
      }
    })
  })

  it('the mark says Under tmux with End, as any tab\'s: its session is ended through the ender', async () => {
    const id = 'tab-box-4'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id, BOX)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      expect(routeNoteFrom(notes(id)[0])?.reason).toBe('restoredUnmarked')
      expect(infos(id)).toContainEqual({ tmuxPersistent: true })
      expect(await endRemoteTmuxTab(id)).toEqual({ outcome: 'completed' })
      expect(ssh.ends).toHaveLength(1)
      expect(ssh.ends[0][ssh.ends[0].length - 1]).toContain("tmux kill-session -t '=ccc-tab-box-4'")
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('where its session is gone (the none mark): main asks for the start again, and that start takes the container route, not the machine\'s', async () => {
    const id = 'tab-box-5'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id, BOX)
    try {
      tab.holder.output(TMUX_NONE_OSC)
      await until('the word to start again', () => startsAgain(id).length > 0)
      expect(startsAgain(id)).toEqual([{ sessionId: id, state: 'again' }])
    } finally {
      tab.pty.kill()
    }
    forgetRemoteHelperTab(id, true)
    // The Restart's own clean-up of the first start's session folder runs first (an exec of its own).
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.ends, 'no tmux session to end: it was gone').toHaveLength(0)
    // The renderer's own Restart: the machine now answers only the read of the container (a stopped one: its state, a start of nothing).
    const first = ssh.calls.length
    ssh.host = {
      answer: (c) => (c.script === 'container' ? { stdout: result(c.values[0], { id: 'ab'.repeat(32), state: 'exited', platform: 'linux', sudo: 'plain', mac: '0' }) } : { code: 1, stderr: 'an exec the container route never makes first' }),
      bridge: () => null,
    }
    const again = rhPty(win as never, id, { ssh: BOX, configId: 'cfg-rocky' }, 100, 30)
    try {
      expect(again, 'the container route starts through the helper').not.toBeNull()
      await until('the read of the container', () => ssh.calls.length > first)
      const after = ssh.scripts().slice(first)
      // The first thing it asks of the machine is its container: no attach to a session under tmux, no holder on the machine.
      expect(after[0]).toBe('container')
      expect(after).not.toContain('hold')
      expect(after).not.toContain('bridge')
      await until('its state', () => logs.some((l) => l.includes(`${id}: nothing started, because its container is exited`)))
      expect(startsAgain(id)).toHaveLength(1)
    } finally {
      forgetRemoteHelperTab(id)
    }
  })
})

describe('a tab attached under tmux stays so where its machine ends logins', () => {
  it('its start again attaches again whatever its machine\'s logind says: the attach is its own session\'s, so the restore notice says it re-attaches', async () => {
    const id = 'tab-logind-1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      // The machine's Check now reads logind ending the user's processes at logout.
      machine = { ...LINUX, logind: { kill: 'yes', exclude: '', linger: 'no' } }
      expect(restoredTabStanding(id, { ssh: PERSISTENT, configId: 'cfg-rocky', marked: false })).toBe('reattach')
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })
})

describe('End ends the tab\'s own session under tmux, through the ender', () => {
  it('after the mark: one exec, the kill of this tab\'s session only, over the ssh runner; the tab\'s record is read as End is called', async () => {
    const id = 'tab-end-1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      const ended = endRemoteTmuxTab(id)
      expect(ended).not.toBeNull()
      // The renderer's kill follows at once: the End has read the tab already.
      forgetRemoteHelperTab(id)
      expect(await ended).toEqual({ outcome: 'completed' })
      expect(ssh.ends).toHaveLength(1)
      const command = ssh.ends[0][ssh.ends[0].length - 1]
      expect(command).toContain("tmux kill-session -t '=ccc-tab-end-1'")
      expect(command).not.toContain('tab-end-2')
      expect(ssh.ends[0].slice(-5, -1)).toEqual(['-l', 'dev', '--', 'rocky.lan'])
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('the exec failing is said (failed), not claimed', async () => {
    const id = 'tab-end-2'
    registry = [left(id)]
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      ssh.endCode = 255
      expect(await endRemoteTmuxTab(id)).toEqual({ outcome: 'failed' })
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('an End that failed is tried again: the tab keeps its session to end until one End completes', async () => {
    const id = 'tab-end-5'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      ssh.endCode = 255
      expect(await endRemoteTmuxTab(id)).toEqual({ outcome: 'failed' })
      ssh.endCode = 0
      expect(await endRemoteTmuxTab(id)).toEqual({ outcome: 'completed' })
      expect(ssh.ends).toHaveLength(2)
      // Ended: nothing more to end.
      expect(endRemoteTmuxTab(id)).toBeNull()
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('two Ends at once (the dialog and the toast) run one exec and give one answer', async () => {
    const id = 'tab-end-6'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      const a = endRemoteTmuxTab(id)
      const b = endRemoteTmuxTab(id)
      expect(await Promise.all([a, b])).toEqual([{ outcome: 'completed' }, { outcome: 'completed' }])
      expect(ssh.ends).toHaveLength(1)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('an End that completed tells the window the tab is no longer under tmux, whatever follows it (a Restart too)', async () => {
    const id = 'tab-end-7'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      expect(await endRemoteTmuxTab(id)).toEqual({ outcome: 'completed' })
      const told = infos(id)
      expect(told).toContainEqual({ tmuxPersistent: true })
      expect(told[told.length - 1], 'the last word of the window').toEqual({ tmuxPersistent: false })
      // The Restart that follows (its End came through ssh:endRemote) ends nothing again.
      tab.pty.kill()
      forgetRemoteHelperTab(id, true)
      await new Promise((r) => setTimeout(r, 50))
      expect(ssh.ends).toHaveLength(1)
    } finally {
      forgetRemoteHelperTab(id)
    }
  })

  it('a tab with no session attached has none to end: another tab\'s id, a new tab, a tab before its mark', async () => {
    const id = 'tab-end-3'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    try {
      expect(endRemoteTmuxTab(id), 'before the mark').toBeNull()
      expect(endRemoteTmuxTab('tab-end-never'), 'a tab that does not exist').toBeNull()
      tab.holder.output(TMUX_ATTACHED_OSC)
      await until('the note', () => notes(id).length > 0)
      expect(endRemoteTmuxTab('tab-end-other'), 'another tab').toBeNull()
      expect(ssh.ends).toHaveLength(0)
    } finally {
      tab.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a tab closed (Leave running) has nothing left to end', async () => {
    const id = 'tab-end-4'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    tab.holder.output(TMUX_ATTACHED_OSC)
    await until('the note', () => notes(id).length > 0)
    tab.pty.kill()
    forgetRemoteHelperTab(id)
    expect(endRemoteTmuxTab(id)).toBeNull()
    expect(ssh.ends).toHaveLength(0)
  })
})

describe('Restart is End, then a new start through the helper that never attaches', () => {
  it('an attached tab: its session is ended, its next start is kept as any new tab, with no step, on its conversation', async () => {
    const id = 'tab-restart-1'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    tab.holder.output(TMUX_ATTACHED_OSC)
    await until('the note', () => notes(id).length > 0)
    // The renderer's Restart: the kill, then the door.
    tab.pty.kill()
    forgetRemoteHelperTab(id, true)
    await until('the end', () => ssh.ends.length === 1)
    expect(ssh.ends[0][ssh.ends[0].length - 1]).toContain("tmux kill-session -t '=ccc-tab-restart-1'")
    const again = await started(id)
    try {
      expect(argv(again.holder)[3]).toBe(CLIP_STAND_IN_WRAPPER)
      expect(again.pty.untilEnded).toBe(true)
    } finally {
      again.pty.kill()
      forgetRemoteHelperTab(id)
    }
  })

  it('a tab with no session attached ends nothing at its Restart, and starts as it did', async () => {
    const id = 'tab-restart-2'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    tab.pty.kill()
    forgetRemoteHelperTab(id, true)
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.ends).toHaveLength(0)
    forgetRemoteHelperTab(id)
  })

  it('the next start waits for the End: the new session is not launched while the old is being ended', async () => {
    const id = 'tab-restart-3'
    noteRestoredRemoteTabs([{ id }])
    const tab = await started(id)
    tab.holder.output(TMUX_ATTACHED_OSC)
    await until('the note', () => notes(id).length > 0)
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const base = ssh.spawn
    ssh.spawn = ((file: string, args: readonly string[], o?: { env?: Record<string, string> }) => {
      const child = base(file, args, o) as unknown as FakeChild
      if (/kill-session/.test(args[args.length - 1] ?? '')) {
        // The End's ssh answers only when the test lets it.
        const finish = child.finish.bind(child)
        child.finish = ((code: number | null, signal?: string | null) => { void gate.then(() => finish(code, signal ?? null)) }) as typeof child.finish
      }
      return child as unknown as ChildProcess
    }) as typeof ssh.spawn
    tab.pty.kill()
    forgetRemoteHelperTab(id, true)
    const holder2 = new FakeHolder(remoteSessionId(id), id.slice(0, 40), store)
    host(holder2)
    const pty2 = rhPty(win as never, id, { ssh: PERSISTENT, configId: 'cfg-rocky' }, 100, 30)
    expect(pty2).not.toBeNull()
    await new Promise((r) => setTimeout(r, 100))
    expect(holder2.launch, 'not launched before the End ends').toBeNull()
    release()
    await until('the launch', () => holder2.launch !== null)
    pty2!.kill()
    forgetRemoteHelperTab(id)
  })
})
