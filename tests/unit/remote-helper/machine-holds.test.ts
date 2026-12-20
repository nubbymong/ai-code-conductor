/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): machineHolds (kept.ts), the one place a SAVED session is asked whether its machine still
 * holds it, with no start behind it. The tab's attach-only start reads it (RemoteDriver.attachKept), and the Resume window (a later
 * lane) calls it with nothing but a machine's record and a saved session's id: it builds no tab, no launch and no driver, and it starts
 * nothing on the machine (list mode reads and removes no session).
 *
 * Its three answers, against a fake ssh:
 * - held: the machine lists a session of that id that runs until it is ended and has launched its program (the record is handed back);
 * - not held: the machine answered and does not list it, lists one that was never launched (it holds no session to come back to), or lists
 *   one that ends by a clock;
 * - not reached: ssh did not reach it (how far it got is carried), or it answered with something that is not a list (the helper did not run).
 *
 * Mutants this must catch: a launcher-less holder read as held; a clock holder read as held; a list that failed read as not held (which
 * would say Ended for a session that runs); an exec of any script but the list.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { machineHolds } from '../../../src/main/remote-helper/kept'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const INSTALL = 'f'.repeat(32)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SID = 'rm0123456789abcdef0123456789abc'
const OTHER = 'rm' + 'f'.repeat(30)

let store = ''
beforeEach(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-holds-')) })
afterEach(() => { fs.rmSync(store, { recursive: true, force: true }) })

/** A holder's record as list mode shows it (the fake holder's own, on a Linux machine). */
function record(o: { session?: string; lifetime?: 'until-ended' | 'away'; child?: 'running' | 'waiting' } = {}): Record<string, unknown> {
  const sid = o.session ?? SID
  const h = new FakeHolder(sid, 'tab', store)
  return {
    ...h.record(), endpoint: `/tmp/aicc-1000/${sid}-0123456789abcdef.sock`,
    ...(o.lifetime === 'away' ? { away: 120 } : { away: null, lifetime: 'until-ended' }), child: o.child ?? 'running',
  }
}

function machine(sessions: Array<Record<string, unknown>>): FakeSsh {
  return new FakeSsh({ answer: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }) })
}
const deps = (ssh: FakeSsh) => ({ runner: ssh, installId: INSTALL, log: () => {} })

describe('whether a machine still holds a saved session, with no start behind the question', () => {
  it('held: the machine lists the session, kept until it is ended with its program launched; the record comes back', async () => {
    const ssh = machine([record({ session: OTHER }), record()])
    const answer = await machineHolds(deps(ssh), MACHINE, SID)
    expect(answer).toMatchObject({ state: 'held', record: { session: SID } })
    expect(ssh.scripts()).toEqual(['list'])
  })

  it('not held: the machine answered and does not list it', async () => {
    const ssh = machine([record({ session: OTHER })])
    expect(await machineHolds(deps(ssh), MACHINE, SID)).toEqual({ state: 'not-held' })
    expect(ssh.scripts()).toEqual(['list'])
  })

  it('not held: a holder listed for it that never launched its program holds no session to come back to', async () => {
    const ssh = machine([record({ child: 'waiting' })])
    expect(await machineHolds(deps(ssh), MACHINE, SID)).toEqual({ state: 'not-held' })
  })

  it('not held: a holder that ends by a clock is not a session kept until it is ended', async () => {
    const ssh = machine([record({ lifetime: 'away' })])
    expect(await machineHolds(deps(ssh), MACHINE, SID)).toEqual({ state: 'not-held' })
  })

  it('not reached: ssh did not get to the machine, and how far it got comes with the answer', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out' }) })
    const answer = await machineHolds(deps(ssh), MACHINE, SID)
    expect(answer).toMatchObject({ state: 'not-reached', how: 'silent' })
    expect(answer).not.toMatchObject({ answered: true })
  })

  it('not reached: the machine answered with something that is not a list (its helper did not run): said to have answered', async () => {
    const ssh = new FakeSsh({ answer: (c) => ({ stdout: result(c.values[0], {}, 'refused device-folder-not-private') }) })
    const answer = await machineHolds(deps(ssh), MACHINE, SID)
    expect(answer).toMatchObject({ state: 'not-reached', answered: true })
    expect(answer).not.toHaveProperty('how')
  })
})
