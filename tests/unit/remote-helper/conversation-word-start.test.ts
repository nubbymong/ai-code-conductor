/**
 * 2.1.3-beta.42 (PARI42 PR 4, D4): the starts that say Conversation not found, and those that do not.
 *
 * A start on a machine that was meant to carry on (a restored tab, a Restart, a Reconnect) with no conversation id
 * of its own to carry on with begins a new conversation, never the newest one in the folder, and says so ONCE, in the
 * word a local start says (shared/resume-not-found.ts RESUME_NOT_FOUND_NOTE, on ptyUsualPathNoteChannel), at the
 * start's first attach. It says nothing:
 *
 * - for a start that carries an id (it carries on: "Conversation resumed" there, not the word), or opens the CLI's
 *   own list (a pick);
 * - for a start that is new on purpose (a Switch Account's new conversation), or a tab that is new;
 * - for a tab whose conversation just began and has no turn yet (its SessionStart came, nothing after it): there is
 *   nothing to lose, so no word, until a turn names the conversation, which the next start then carries on by id;
 * - for a start that attached to the session its machine kept (nothing was launched).
 *
 * Against remoteHelperPty with a fake ssh and a fake holder, as conversation-resumed.test.ts.
 *
 * Mutants this must catch: the word not said where nothing was carried; said twice; said for a start that carried an
 * id, a pick, a new conversation on purpose, an attach or an empty conversation; "Conversation resumed" said for a
 * start that carried nothing; the empty mark kept after a turn names the conversation; the empty mark read at the
 * first attach, where this very start's own SessionStart (replayed before the attach answer after a link that dropped
 * between the launch and the attach) can already have set it, instead of the one the tab had before the start.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch, claudeRemoteResume } from '../../../src/main/providers/claude/remote-launch'
import { endRemoteTab, forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperPty, remoteTabStoresForTest, setRemoteHelperDeps, type RemoteSignalDeps, type RemoteSpawnOptions } from '../../../src/main/remote-helper'
import type { RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { IPC, ptyUsualPathNoteChannel } from '../../../src/shared/ipc-channels'
import { RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE } from '../../../src/shared/resume-not-found'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
/** A tab its machine keeps: its kept mark (`remoteVia: 'helper'`) with a destination that keeps its session. */
const KEPT: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true }
const ONE = '0f8fad5b-d9cb-469f-a165-70867728950e'
const SAVED = { uuid: ONE, cwd: '/home/dev/work' }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let sent: Array<[string, any]> = []
const seen: string[] = []
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: (_id, e) => { seen.push(e.kind) }, serve: () => false, ended: () => {} }
const flowOf = (id: string) => sent.filter(([ch]) => ch === `${IPC.SSH_FLOW_STATE}:${id}`).map(([, m]) => m)
const resumedOf = (id: string) => flowOf(id).filter((m) => m?.resumed !== undefined)
const wordsOf = (id: string) => sent.filter(([ch]) => ch === ptyUsualPathNoteChannel(id)).map(([, d]) => d)
const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    signals,
  })
}

/** One machine and one tab's holder. */
function machineOf(holder: FakeHolder): void {
  const record = () => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') {
        const sessions = holder.launch && !holder.ended ? [record()] : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

/** Real time on purpose: the holder is a FakeHolder on real duplex streams and the helper's own framing, which run on I/O callbacks that
 *  fake timers would hold back. `until` polls a condition (10 ms apart, at most 5 s), so a pass waits for the event and does not sleep a
 *  fixed span. */
async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
const launches = (h: FakeHolder) => h.requests.filter((r) => r.t === 'term.launch').length
/** A fixed span, for the tests that say NOTHING came (no word, no second launch): there is no condition to wait on for something that must
 *  not happen, so the check is that nothing arrived in a span long enough for the helper's frames to be read (the positive cases above
 *  wait on their condition and finish in a few ms). */
const settle = () => new Promise((r) => setTimeout(r, 150))

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-word-'))
  sent = []
  seen.length = 0
  registerProvider(provider)
  plugIn()
})
afterEach(async () => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

/** A kept tab that was started, showed its session, and was let go of (a quit): what a restored tab is. Its session runs on there. */
async function startedThenLeft(id: string, holder: FakeHolder, events: Array<[string, Record<string, unknown>]> = []): Promise<void> {
  machineOf(holder)
  const first = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
  await until('the first attach', () => holder.attached !== null)
  for (const [kind, payload] of events) holder.hookEvent(kind, { hook_event_name: kind, ...payload })
  if (events.length > 0) await until('its events read', () => seen.length >= events.length)
  first.kill()
  await until('let go', () => holder.attached === null)
  forgetRemoteHelperTab(id, true)
  sent = []
}

/** The next start of the tab: its session is over (gone) on the machine, so it launches. */
async function launchedAgain(id: string, old: FakeHolder, o: Partial<RemoteSpawnOptions> & Record<string, unknown> = {}, ssh0: SSHOptions = KEPT): Promise<{ fresh: FakeHolder; pty: RemoteHelperPty }> {
  old.vanish()
  const fresh = new FakeHolder(remoteSessionId(id), id, store)
  machineOf(fresh)
  const pty = remoteHelperPty(win, id, { ssh: ssh0, remoteVia: 'helper', ...o } as RemoteSpawnOptions, 100, 30) as RemoteHelperPty
  await until('the new launch', () => fresh.attached !== null)
  return { fresh, pty }
}
async function ended(id: string, pty: RemoteHelperPty): Promise<void> {
  pty.kill()
  await endRemoteTab(id)
  forgetRemoteHelperTab(id)
}

describe('a start meant to carry on that has no conversation id says the word, once', () => {
  it('a restored tab whose session ended while the app was closed: one word, no Conversation resumed, and nothing resumed on its line', async () => {
    const id = 'wd-restored-ended'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const { fresh, pty } = await launchedAgain(id, holder)
    await until('the word', () => wordsOf(id).length > 0)
    await settle()
    expect(launches(fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([RESUME_NOT_FOUND_NOTE])
    expect(resumedOf(id)).toEqual([])
    expect(argv(fresh)).not.toContain('--continue')
    expect(argv(fresh)).not.toContain('--resume')
    await ended(id, pty)
  })

  it('a start with reconnect (a Restart after the CLI ran) with nothing known, whose session is gone: the word, once', async () => {
    const id = 'wd-reconnect-gone'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    const { fresh, pty } = await launchedAgain(id, holder, {}, { ...KEPT, reconnect: true })
    await until('the word', () => wordsOf(id).length > 0)
    await settle()
    expect(launches(fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([RESUME_NOT_FOUND_NOTE])
    expect(resumedOf(id)).toEqual([])
    await ended(id, pty)
  })

  it('a tab that carries on by its saved id says Conversation resumed and not the word', async () => {
    const id = 'wd-saved'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const { fresh, pty } = await launchedAgain(id, holder, { resume: SAVED })
    await until('the resumed push', () => resumedOf(id).length > 0)
    await settle()
    expect(argv(fresh)).toContain(ONE)
    expect(resumedOf(id)).toHaveLength(1)
    expect(wordsOf(id)).toEqual([])
    await ended(id, pty)
  })
})

describe('the empty mark is the one the tab had before this start, not the one its new CLI sets', () => {
  /** The holder replays the hook events that waited for a connection ahead of its attach answer (a link that dropped between the launch and the first attach). */
  function replaysEventsBeforeTheAttachAnswer(h: FakeHolder): void {
    const was = (h as unknown as { answer: (c: { sendJson: (m: unknown) => void }, m: { t?: string }) => void }).answer.bind(h)
    ;(h as unknown as { answer: unknown }).answer = (c: { sendJson: (m: unknown) => void }, m: { t?: string }) => {
      if (m.t === 'term.attach') for (const e of h.waitingEvents.splice(0)) c.sendJson(e)
      was(c, m)
    }
  }

  it('a start meant to carry on with nothing known says the word, though its own new CLI\'s SessionStart came before the attach answer', async () => {
    const id = 'wd-own-start-event'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    holder.vanish()
    const fresh = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(fresh)
    replaysEventsBeforeTheAttachAnswer(fresh)
    // The CLI this very start launches begins its conversation (no turn in it yet) while no connection is attached.
    fresh.onLaunch = () => { fresh.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: ONE, source: 'startup' }) }
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' } as RemoteSpawnOptions, 100, 30) as RemoteHelperPty
    await until('the new launch', () => fresh.attached !== null)
    await until('its own event read', () => seen.includes('SessionStart'))
    await until('the word', () => wordsOf(id).length > 0)
    await settle()
    expect(launches(fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([RESUME_NOT_FOUND_NOTE])
    expect(argv(fresh)).not.toContain('--resume')
    await ended(id, pty)
  })

  it('the same start with the SessionStart of the tab\'s earlier run on record still says nothing: that conversation had no turn to lose', async () => {
    const id = 'wd-earlier-empty-record'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder, [['SessionStart', { session_id: ONE, source: 'startup' }]])
    const second = await launchedAgain(id, holder, {}, { ...KEPT, reconnect: true })
    await settle()
    expect(wordsOf(id)).toEqual([])
    await ended(id, second.pty)
  })
})

describe('the teardown ledger reads the conversations store whatever its record holds', () => {
  it('a record that holds only the empty mark (a SessionStart, no turn) is seen as held, kept across a Restart, and gone with the tab', async () => {
    const id = 'wd-ledger-empty-only'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder, [['SessionStart', { session_id: ONE, source: 'startup' }]])
    // The record holds no conversation id, only the mark that the CLI's conversation had just begun: a store a ledger must still see.
    expect(remoteTabStoresForTest(id).conversations).toBe(true)
    forgetRemoteHelperTab(id)
    expect(remoteTabStoresForTest(id).conversations).toBe(false)
  })
})

describe('and says nothing where there is nothing to say', () => {
  it('a conversation that just began (its SessionStart, no turn since) has nothing to lose: no word at its next start; a turn then names it, and the start after carries it on by id', async () => {
    const id = 'wd-empty'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder, [['SessionStart', { session_id: ONE, source: 'startup' }]])
    const second = await launchedAgain(id, holder, {}, { ...KEPT, reconnect: true })
    await settle()
    expect(launches(second.fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([])
    expect(argv(second.fresh)).not.toContain('--resume')
    // The new conversation has its first turn: the next start carries it on by id, and says no word.
    second.fresh.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('the turn read', () => seen.includes('UserPromptSubmit'))
    second.pty.kill()
    forgetRemoteHelperTab(id, true)
    sent = []
    const third = await launchedAgain(id, second.fresh, {}, { ...KEPT, reconnect: true })
    await until('the resumed push', () => resumedOf(id).length > 0)
    await settle()
    expect(argv(third.fresh)).toContain(ONE)
    expect(wordsOf(id)).toEqual([])
    await ended(id, third.pty)
  })

  it('a start that begins a new conversation on purpose (a Switch Account\'s Start a new conversation) says nothing, though its session was over', async () => {
    const id = 'wd-fresh'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const { fresh, pty } = await launchedAgain(id, holder, { freshConversation: true })
    await settle()
    expect(launches(fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([])
    await ended(id, pty)
  })

  it('a Restart and pick a conversation opens the CLI\'s own list there and says nothing', async () => {
    const id = 'wd-pick'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    const { fresh, pty } = await launchedAgain(id, holder, { useResumePicker: true }, { ...KEPT, reconnect: true })
    await settle()
    expect(argv(fresh)).toContain('--resume')
    expect(wordsOf(id)).toEqual([])
    await ended(id, pty)
  })

  it('a tab that is new says nothing at its first start', async () => {
    const id = 'wd-new'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    machineOf(holder)
    const pty = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30)!
    await until('the attach', () => holder.attached !== null)
    await settle()
    expect(launches(holder)).toBe(1)
    expect(wordsOf(id)).toEqual([])
    await ended(id, pty)
  })

  it('a restored tab whose session still runs attaches to it: nothing was launched, nothing is said', async () => {
    const id = 'wd-attached'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const again = remoteHelperPty(win, id, { ssh: KEPT, remoteVia: 'helper' }, 100, 30) as RemoteHelperPty
    await until('the attach to the kept session', () => holder.attached !== null)
    await settle()
    expect(again.attachedToKept).toBe(true)
    expect(launches(holder)).toBe(1)
    expect(wordsOf(id)).toEqual([])
    await ended(id, again)
  })
})

// Recheck of PARI42 PR 4: the word sent with Pick one is only true where the package's launch can open a list for a pick. A third
// package that names its tabs' conversations (conversationOf) and carries one on by id, but whose launch has no list, was sent the word
// that offers Pick one: a press would restart into another new conversation and say the word again. shared/resume-not-found.ts keeps
// the word without the action for that case, and the toast offers none. The package's own answer decides it, never a name.
//
// Mutants this must catch: the word with Pick one sent whatever the package's pick gives (the package's list not asked); the word
// without Pick one sent for a package that does open a list (the control).
describe('the word has no Pick one where the package\'s launch can open no list', () => {
  type ResumeOptions = Parameters<NonNullable<typeof claudeRemoteLaunch.resumeArgs>>[0]
  /** A package like Claude Code's in every other way, with no list for a pick: its resume arguments give nothing for one. */
  const withoutList = { ...provider, remoteLaunch: { ...claudeRemoteLaunch, resumeArgs: (o: ResumeOptions) => (o.pickConversation === true ? [] : claudeRemoteResume(o)) } } as unknown as SessionProvider

  it('a restored tab with nothing known, on a package that opens no list: the word without Pick one, once', async () => {
    registerProvider(withoutList)
    const id = 'wd-no-list'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const { fresh, pty } = await launchedAgain(id, holder)
    await until('the word', () => wordsOf(id).length > 0)
    await settle()
    expect(launches(fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([RESUME_NOT_FOUND_NO_LIST_NOTE])
    await ended(id, pty)
  })

  it('the same start on a package that opens a list says the word with Pick one (the control)', async () => {
    const id = 'wd-with-list'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    await startedThenLeft(id, holder)
    noteRestoredRemoteTabs([{ id }])
    const { fresh, pty } = await launchedAgain(id, holder)
    await until('the word', () => wordsOf(id).length > 0)
    await settle()
    expect(launches(fresh)).toBe(1)
    expect(wordsOf(id)).toEqual([RESUME_NOT_FOUND_NOTE])
    await ended(id, pty)
  })
})
