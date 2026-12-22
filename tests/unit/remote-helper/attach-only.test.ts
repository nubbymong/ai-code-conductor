/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): a start that can only attach, from its first step.
 *
 * PR 3 made a start that waited for its machine attach-only from its first wait on (RemoteDriver.attachOnly, set by waitToAttach). PR 4
 * lets the window ask for it from the first step: a press on a left-running card, a Re-attach, and the start that follows a helper
 * update the app's own try ran send the spawn flag `attachOnly` (pty:spawn's schema: tests/unit/main/spawn-attach-only.test.ts), which
 * reaches the driver through index.ts (RemoteSpawnOptions) and RemoteSessionOptions. This file is the proof that the flag holds where a
 * start can go (proof (d) of the plan's scope 3.6): the machine's helper is this build's, an older one (the machine's record names it),
 * one updated meanwhile (the record names this build's helper and the tab's session still runs under the older one it started with), one
 * that was replaced since the record was made, or gone, and its session of the tab runs, ended, or was never launched in: in none of the
 * fifteen does a start with the flag send a hold exec or a term.launch, or end a holder; and the same tab without the flag does (the control).
 *
 * Against a fake ssh and a fake holder. Nothing waits for real: the owner's time is a fake clock.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteStatusLine } from '../../../src/main/providers/types'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId, type DriverStanding } from '../../../src/main/remote-helper/session'
import { setHeldLinkNotice, setLinkRetryNotice } from '../../../src/main/session-helper/helper-pty'
import type { RemoteSignalDeps } from '../../../src/main/remote-helper'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { HookEventFrame } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { FakeClock, testReach } from './reach-fixtures'

const SHA = 'a'.repeat(64)
const OLDER = 'c'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
/** The same machine as an earlier build left it: its record names another helper file than this build's. */
const OLDER_MACHINE: RemoteMachineRecord = { ...MACHINE, helper: { ...MACHINE.helper, sha256: OLDER, folder: `0.0.9-${OLDER.slice(0, 12)}` } }
const INSTALL = 'f'.repeat(32)

let store = ''
let logs: string[] = []
beforeEach(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-attach-only-')); logs = [] })
afterEach(() => { setLinkRetryNotice(undefined); setHeldLinkNotice(undefined); fs.rmSync(store, { recursive: true, force: true }) })

function signals() {
  const deps: RemoteSignalDeps = {
    toolsServed: () => true,
    status: (_id: string, _line: RemoteStatusLine) => {},
    event: (_id: string, _e: HookEventFrame) => {},
    serve: () => true,
    ended: () => {},
    account: () => {},
    started: () => {},
  }
  return deps
}

function holderFor(id: string, helperVersion?: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  if (helperVersion) h.helperVersion = helperVersion
  return h
}

function linuxRecord(h: FakeHolder, child?: 'waiting'): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended', ...(child ? { child } : {}) }
}

/**
 * What the machine's helper file says to the launcher's hash check: `ok` for the file the machine's record names (this build's, or an
 * older one's, which the machine still has), `mismatch` for a file that was replaced since (an update by another connection, a Check),
 * `missing` for none.
 */
type HelperFile = 'ok' | 'mismatch' | 'missing'

/** One machine with one tab's holder (its helper's version: `holderHelper`, the older one a session started under before an update). `stray`: a holder made for the tab and never launched in; `gone`: the session it held is not there now. */
function world(id: string, sha: string, holderHelper?: string) {
  let holder = holderFor(id, holderHelper)
  const state = { helper: 'ok' as HelperFile, gone: false, stray: false }
  const hashLine = (n: string): string => (state.helper === 'ok' ? `AICC-HASH ${n} ok ${sha}\n` : state.helper === 'missing' ? `AICC-HASH ${n} missing\n` : `AICC-HASH ${n} mismatch ${'d'.repeat(64)}\n`)
  const ssh = new FakeSsh({
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'hold') {
        if (state.helper !== 'ok') return { stdout: hashLine(n), code: 3 }
        if (holder.ended) holder = holderFor(id, holderHelper)
        // A hold on a tab whose session it holds answers code 3, as the helper does.
        if (holder.launch && !state.gone) return { stdout: hashLine(n), code: 3 }
        return { stdout: `${hashLine(n)}${JSON.stringify(linuxRecord(holder))}\n` }
      }
      if (c.script === 'list') {
        if (state.helper !== 'ok') return { stdout: hashLine(n) }
        const live = holder.launch && !holder.ended && !state.gone
        const sessions = live ? [linuxRecord(holder)] : state.stray ? [linuxRecord(holder, 'waiting')] : []
        return { stdout: `${hashLine(n)}${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      return { stdout: result(n, {}) }
    },
    bridge: () => (!holder.ended && !state.gone && state.helper === 'ok' ? holder.connect() : null),
  })
  return { holder: () => holder, state, ssh }
}

interface Tab { pty: RemoteHelperPty; seen: { exit: number | null; shown: string }; standing: Array<DriverStanding | null> }

function tab(w: ReturnType<typeof world>, id: string, reach: ReturnType<typeof testReach>, machine: RemoteMachineRecord, o: { attachOnly?: boolean; ranBefore?: boolean } = {}): Tab {
  const spec = remoteLaunchSpec(machine, { program: machine.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const standing: Array<DriverStanding | null> = []
  const pty = new RemoteHelperPty({
    appPtyId: id, machine, installId: INSTALL, runner: w.ssh, spec, kind: 'until-ended', signals: signals(), log: (m) => logs.push(m), reach,
    ...(o.attachOnly ? { attachOnly: true as const } : {}), ...(o.ranBefore ? { ranBefore: true } : {}),
    onStanding: (s) => { standing.push(s) },
  })
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen, standing }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const launches = (h: FakeHolder) => h.requests.filter((r) => r.t === 'term.launch').length
const count = (w: ReturnType<typeof world>, script: string) => w.ssh.calls.filter((c) => c.script === script).length
const last = (t: Tab) => t.standing.at(-1) ?? null

type Session = 'runs' | 'ended' | 'never launched'

const HELPERS: Array<{ name: string; machine: RemoteMachineRecord; file: HelperFile; holderHelper?: string }> = [
  { name: 'this build\'s', machine: MACHINE, file: 'ok' },
  { name: 'an older one', machine: OLDER_MACHINE, file: 'ok' },
  // The machine was updated to this build's helper while the tab's session ran: its holder is the older helper's, and is attached to by its own record.
  { name: 'updated meanwhile (the session runs on an older one)', machine: MACHINE, file: 'ok', holderHelper: '0.0.8' },
  { name: 'one replaced since', machine: MACHINE, file: 'mismatch' },
  { name: 'none (gone)', machine: MACHINE, file: 'missing' },
]
const SESSIONS: Session[] = ['runs', 'ended', 'never launched']

describe('proof (d): a start that only attaches never holds, launches or ends anything, whatever the machine\'s helper and the tab\'s session are', () => {
  for (const h of HELPERS) {
    for (const session of SESSIONS) {
      it(`helper: ${h.name}; session: ${session}`, async () => {
        const id = `ao-${HELPERS.indexOf(h)}-${SESSIONS.indexOf(session)}`
        const w = world(id, h.machine.helper.sha256, h.holderHelper)
        const reach = testReach({ runner: w.ssh, machine: h.machine, installId: INSTALL, clock: new FakeClock(), log: (m) => logs.push(m) })
        if (session !== 'never launched') {
          // A session that ran on the machine and was let go of (a quit): its holder and its launch stay there.
          const first = tab(w, id, reach, h.machine)
          await until('the first start attaches', () => w.holder().attached !== null)
          first.pty.kill()
          await new Promise((r) => setTimeout(r, 100))
          if (session === 'ended') w.state.gone = true
        } else {
          // A holder made for the tab by a hold whose link was lost, with nothing launched in it.
          w.state.stray = true
        }
        w.state.helper = h.file
        const before = { holds: count(w, 'hold'), launches: launches(w.holder()), ends: w.holder().endsAsked, attached: w.holder().attached }
        const t = tab(w, id, reach, h.machine, { attachOnly: true, ranBefore: session !== 'never launched' })
        if (h.file !== 'ok') {
          // The machine answered and its helper did not run: the start ends with the helper's own refusal, as any start does. Nothing else.
          await until('the start ends', () => t.seen.exit !== null)
        } else if (session === 'runs') {
          await until('attached', () => w.holder().attached !== null && w.holder().attached !== before.attached)
        } else {
          await until('stands', () => last(t) === (session === 'ended' ? 'ended' : 'notMade'))
          // The tab stands first and its terminal ends a timer turn later (the note that says why, then its exit): both are waited for.
          await until('the start ends', () => t.seen.exit !== null)
        }
        expect(count(w, 'hold') - before.holds, 'hold execs').toBe(0)
        expect(launches(w.holder()) - before.launches, 'term.launch').toBe(0)
        expect(w.holder().endsAsked - before.ends, 'ends asked of the holder').toBe(0)
        expect(w.ssh.scripts().filter((s) => s === 'install' || s === 'commit' || s === 'remove'), 'the helper is neither installed nor removed').toEqual([])
        if (h.file === 'ok' && session === 'runs') expect(t.seen.exit).toBeNull()
        t.pty.kill()
      })
    }
  }

  it('the control: the same tab WITHOUT the flag, on a machine that holds no session of it, holds and launches', async () => {
    const id = 'ao-control'
    const w = world(id, SHA)
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock: new FakeClock(), log: (m) => logs.push(m) })
    const t = tab(w, id, reach, MACHINE)
    await until('held and launched', () => launches(w.holder()) === 1)
    expect(count(w, 'hold')).toBeGreaterThan(0)
    t.pty.kill()
  })
})

describe('the flag is for a tab its machine keeps, and is refused for any other when the start is made', () => {
  it('a holder that ends by a clock is not a session its machine keeps: the start is refused before anything is sent', () => {
    const w = world('ao-refuse', SHA)
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock: new FakeClock(), log: (m) => logs.push(m) })
    const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
    const base = { appPtyId: 'ao-refuse', machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, signals: signals(), log: () => {}, reach, attachOnly: true as const }
    expect(() => new RemoteHelperPty({ ...base, kind: 'away' })).toThrow(/only attaches/)
    expect(w.ssh.calls).toEqual([])
  })
})
