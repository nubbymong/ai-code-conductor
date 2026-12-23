/**
 * End's removal of a kept session's folder when the holder's record is still
 * there (2.1.3-beta.25; found by the remote helper e2e after
 * the start-up list stopped removing session folders).
 *
 * The `unsession` exec keeps a folder whose holder still has a record
 * (`held`). Two ways a holder End has ended still has one when End's removal
 * runs: a holder from before 2.1.3-beta.42 answers term.end before it drops
 * its record (from then it drops it first: helper/src/serve.rs
 * carry_out_end), and a holder killed on the host
 * leaves its record until list mode drops it. Until 2.1.3-beta.24 the
 * start-up list removed what End left, unnamed and on a connection the user
 * did not start; from beta.25 it removes nothing, so End finishes its own
 * removal: on `held` it waits (END_FOLDER_RETRY_MS), runs list mode (which
 * drops a gone holder's record and keeps a live one's), and asks again.
 *
 * - a holder gone already (the bridge finds none): list mode, then the
 *   removal again, and the folder goes with no log line;
 * - a holder that answered term.end and drops its record a moment later:
 *   the same, one wait;
 * - a record that stays through every try: one line saying the next Check
 *   removes it, after the three waits;
 * - only `held` is asked again: another refusal, or ssh failing, is logged
 *   at once, with no list;
 * - a tab's own end (not End) is as before: one removal, no list.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { END_FOLDER_RETRY_MS, RemoteDriver, remoteSessionId } from '../../../src/main/remote-helper/session'
import { readRecord, type HolderRecord } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)

let store = ''
let logs: string[] = []
let waits: number[] = []

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-end-held-'))
  logs = []
  waits = []
})
afterEach(() => {
  fs.rmSync(store, { recursive: true, force: true })
})

/** The until-ended record list mode and hold print on Linux. */
function recordOf(h: FakeHolder): HolderRecord {
  const rec = readRecord({ ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }, 'unix')
  if (!rec) throw new Error('the test\'s own record does not read')
  return rec
}

/** A fake host whose unsession answers from `unsession` (by its count, from
 *  1), whose list mode lists nothing, and whose bridge reaches `holder`, or
 *  finds none (exit 3) when it is null or has ended. */
function hostWith(holder: FakeHolder | null, unsession: (n: number, c: ExecCall) => FakeAnswer): FakeSsh {
  let unsessions = 0
  return new FakeSsh({
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'unsession') return unsession(++unsessions, c)
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 1, skipped: 0 })}\n` }
      return { code: 1 }
    },
    bridge: () => (holder && !holder.ended ? holder.connect() : null),
  })
}

const held = (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], {}, 'refused held') })
const removed = (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], {}) })

function driverOn(ssh: FakeSsh, id: string): RemoteDriver {
  const d = RemoteDriver.forEnd({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: ssh, log: (m) => logs.push(m) })
  // No real waits: each one asked for is recorded.
  ;(d as unknown as { sleep: (ms: number) => Promise<void> }).sleep = async (ms) => { waits.push(ms) }
  return d
}

const notRemoved = () => logs.filter((l) => l.includes('was not removed'))

describe('End removes its session\'s folder when the holder\'s record is still there at first', () => {
  it('a holder gone already (killed on the host): list mode drops its record, then the removal again, and no log line', async () => {
    const id = 'end-held-killed'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    const rec = recordOf(holder)
    holder.ended = true
    const ssh = hostWith(holder, (n, c) => (n === 1 ? held(c) : removed(c)))
    expect(await driverOn(ssh, id).endKept(rec)).toEqual({ ok: true })
    expect(ssh.scripts()).toEqual(['bridge', 'unsession', 'list', 'unsession'])
    // Each removal and the list are for this session, on this machine's helper.
    expect(ssh.calls.filter((c) => c.script === 'unsession').map((c) => c.values.at(-1))).toEqual([rec.session, rec.session])
    expect(ssh.calls.find((c) => c.script === 'list')!.values.slice(1)).toEqual([MACHINE.did, INSTALL, MACHINE.helper.folder, SHA])
    expect(waits).toEqual([END_FOLDER_RETRY_MS[0]])
    expect(notRemoved()).toEqual([])
  })

  it('a holder that answered term.end and drops its record a moment later: one wait, list mode, the removal again', async () => {
    const id = 'end-held-race'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    const rec = recordOf(holder)
    const ssh = hostWith(holder, (n, c) => (n === 1 ? held(c) : removed(c)))
    expect(await driverOn(ssh, id).endKept(rec)).toEqual({ ok: true })
    expect(holder.endsAsked).toBe(1)
    expect(ssh.scripts()).toEqual(['bridge', 'unsession', 'list', 'unsession'])
    expect(waits).toEqual([END_FOLDER_RETRY_MS[0]])
    expect(notRemoved()).toEqual([])
  })

  it('a record that stays through every try: one line saying the next Check removes it, after the three waits', async () => {
    const id = 'end-held-stays'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    const rec = recordOf(holder)
    const ssh = hostWith(holder, (_n, c) => held(c))
    expect(await driverOn(ssh, id).endKept(rec)).toEqual({ ok: true })
    expect(END_FOLDER_RETRY_MS).toEqual([250, 1_000, 2_000])
    expect(ssh.scripts()).toEqual(['bridge', 'unsession', 'list', 'unsession', 'list', 'unsession', 'list', 'unsession'])
    expect(waits).toEqual([...END_FOLDER_RETRY_MS])
    expect(notRemoved()).toEqual([`[remote-helper] ${rec.session}: the session's folder on pi.lan was not removed (its holder still runs); the next Check on the Machines page removes it`])
  })

  it('only held is asked again: another refusal, or ssh failing, is logged at once, with no list', async () => {
    for (const [i, answer, why] of [
      [1, (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], {}, 'refused session-folder-not-private') }), 'refused'],
      [2, (): FakeAnswer => ({ code: 255, stderr: 'Connection reset' }), 'ssh'],
    ] as const) {
      logs = []
      waits = []
      const id = `end-held-other-${i}`
      const holder = new FakeHolder(remoteSessionId(id), id, store)
      const rec = recordOf(holder)
      holder.ended = true
      const ssh = hostWith(holder, (_n, c) => answer(c))
      expect(await driverOn(ssh, id).endKept(rec), why).toEqual({ ok: true })
      expect(ssh.scripts(), why).toEqual(['bridge', 'unsession'])
      expect(waits, why).toEqual([])
      expect(notRemoved(), why).toHaveLength(1)
    }
  })
})
