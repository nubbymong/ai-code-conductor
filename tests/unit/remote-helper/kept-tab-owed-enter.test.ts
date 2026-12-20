/**
 * A write owed to a helper tab's session goes through a close, a Restart or
 * a quit of an SSH Persistent tab (2.1.3-beta.25 plan phase 6),
 * against a FAKE helper.
 *
 * A canvas note's line is typed alone into a helper tab, and its Enter goes
 * as its own write a moment later (canvas/claude-marker-typing.ts, ITS
 * ENTER). A tab kept until it is ended that was closed, restarted or quit in
 * that gap let go of its holder at once, so the line stayed typed and unsent
 * at the session's prompt there. Now RemoteHelperPty.owedWrite takes that
 * Enter:
 *
 * - while the tab is open it goes through the app's write port, as before;
 * - a close (or a quit, or a Restart) of a tab kept until it is ended lets go
 *   of its holder only once the owed Enter went, straight into the holder:
 *   no term.end, its exit after the Enter, and the tab's next start (a
 *   Restart reuses its id) attaches only after it;
 * - the wait has a bound: an Enter that never comes does not hold the let-go;
 * - a tab with the away clock, and End, end the session at once, and the
 *   owed Enter is not written;
 * - nothing owed can reach a holder whose link is down or whose program has
 *   exited: the let-go does not wait for it, and an owed Enter that comes due
 *   then answers false (so the canvas is told the note was not sent), never
 *   true for bytes that went nowhere.
 *
 * Mutants this must catch: a let-go that does not wait (the Enter never
 * reaches the holder); an owed write that skips the port while the tab is
 * open; a Restart that attaches before the Enter went; a let-go that waits
 * while the link is down or the program has exited; an owed write that
 * answers true with the link down.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { OWED_WRITE_WAIT_MS, RemoteHelperPty, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { HolderKind } from '../../../src/main/remote-helper/scripts'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { TEST_SCHEDULE, testReach } from './reach-fixtures'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
const LINE = 'Approved v2 on the canvas · canvas_version_verdict recorded · round 2!'

let store = ''
let logs: string[] = []
let ssh: FakeSsh
/** What reached the holder, in order: each attach (`bridge`) and each frame typed into the program. */
let order: string[] = []
/** The link to the host is down: every new bridge's ssh ends before the launcher's line, as a cut link does. */
let linkDown = false

/** The fake host for one holder: a hold starts it until it is launched; from
 *  then on a hold exits 3 and list mode lists it, while it runs. */
function host(holder: FakeHolder, kind: HolderKind): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(kind === 'until-ended' ? { away: null, lifetime: 'until-ended' } : {}) })
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      if (c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => {
      if (holder.ended) return null
      order.push('bridge')
      return holder.connect()
    },
    bridgeCut: () => (linkDown ? { code: 255 } : undefined),
  }
  holder.onTyped = (b) => { order.push(`typed:${b.toString('utf8')}`) }
}

/** How a test's tab waits: its tries at a dropped link, and the bound of every sleep (the let-go's included). */
interface Waits { reconnectDelaysMs?: number[]; boundMs?: number }

function tab(id: string, kind: HolderKind, waits: Waits = {}): RemoteHelperPty {
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  // The let-go's bound goes through the sleep seam: a test bound of 50 ms, unless set.
  const bound = waits.boundMs ?? 50
  // The owner's quick tries are the test's own delays (a kept tab waits on it; any other tab keeps its own tries).
  const reach = testReach({ runner: ssh, machine: MACHINE, installId: INSTALL, log: (m) => logs.push(m), schedule: { ...TEST_SCHEDULE, quickMs: waits.reconnectDelaysMs ?? [10, 10] } })
  return new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: ssh, spec, kind, log: (m) => logs.push(m), reach, reconnectDelaysMs: waits.reconnectDelaysMs ?? [10, 10], sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, bound))) })
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

/** A promise settled by hand: the line's settle (PROMPT_ENTER_DELAY_MS after its last slice). */
function gate(): { after: Promise<void>; open: () => void } {
  let open!: () => void
  const after = new Promise<void>((r) => { open = r })
  return { after, open }
}

const typed = (h: FakeHolder): string[] => h.input.map((b) => b.toString('utf8'))

/** Starts tab `id` against a new holder, waits for its attach, and types the note's line. */
async function startedWithLine(id: string, kind: HolderKind, waits?: Waits): Promise<{ holder: FakeHolder; pty: RemoteHelperPty; exited: () => boolean }> {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  host(holder, kind)
  const pty = tab(id, kind, waits)
  let exited = false
  pty.onExit(() => { exited = true })
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  pty.write(LINE)
  await until('the line', () => typed(holder).includes(LINE))
  return { holder, pty, exited: () => exited }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-owed-enter-'))
  logs = []
  order = []
  linkDown = false
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
})
afterEach(() => {
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a write owed to a helper tab\'s session', () => {
  it('while the tab is open: it goes through the app\'s write port, once its line has settled', async () => {
    const { holder, pty } = await startedWithLine('owed-open', 'until-ended')
    const { after, open } = gate()
    const port: string[] = []
    const owed = pty.owedWrite('\r', after, () => { port.push('\r'); return true })
    await new Promise((r) => setTimeout(r, 20))
    expect(port).toEqual([])
    open()
    expect(await owed).toBe(true)
    expect(port).toEqual(['\r'])
    // Not straight into the holder: the port is the app's write path.
    expect(typed(holder)).toEqual([LINE])
    expect(pty.lettingGo).toBe(false)
    pty.kill()
    await until('let go', () => holder.attached === null)
  })

  it('an SSH Persistent tab closed (or quit) in the gap: the Enter goes into the holder, then the tab lets go of it, never ending it, and only then exits', async () => {
    const { holder, pty, exited } = await startedWithLine('owed-close', 'until-ended')
    const { after, open } = gate()
    const port: string[] = []
    const owed = pty.owedWrite('\r', after, () => { port.push('\r'); return true })
    pty.kill()
    // It waits: still attached, no exit, and it says so.
    expect(pty.lettingGo).toBe(true)
    await new Promise((r) => setTimeout(r, 20))
    expect(holder.attached).not.toBeNull()
    expect(exited()).toBe(false)
    expect(logs.some((l) => l.includes(`${remoteSessionId('owed-close')}: a write owed to its session (a canvas note's Enter) goes before it is let go of`))).toBe(true)
    open()
    expect(await owed).toBe(true)
    await until('let go', () => holder.attached === null && exited())
    expect(typed(holder)).toEqual([LINE, '\r'])
    expect(port).toEqual([])
    expect(holder.ended).toBe(false)
    expect(holder.endsAsked).toBe(0)
    expect(pty.lettingGo).toBe(false)
    expect(logs.some((l) => l.includes('let go of; its session runs on until it is ended'))).toBe(true)
  })

  it('a Restart in the gap: the tab\'s next start attaches only after the Enter went into the holder', async () => {
    const id = 'owed-restart'
    const { holder, pty } = await startedWithLine(id, 'until-ended')
    const { after, open } = gate()
    const owed = pty.owedWrite('\r', after, () => true)
    pty.kill()
    // The Restart's new terminal for the same tab starts at once; the line
    // settles 20 ms later (within the test's 50 ms bound).
    const next = tab(id, 'until-ended')
    setTimeout(open, 20)
    await until('attached again', () => holder.attaches >= 2 && holder.attached !== null)
    expect(await owed).toBe(true)
    expect(next.attachedToKept).toBe(true)
    expect(order).toEqual(['bridge', `typed:${LINE}`, 'typed:\r', 'bridge'])
    expect(holder.ended).toBe(false)
    next.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('an Enter that never comes holds the let-go no longer than its bound, and is then not written', async () => {
    expect(OWED_WRITE_WAIT_MS).toBe(3_000)
    const { holder, pty, exited } = await startedWithLine('owed-bound', 'until-ended')
    const { after, open } = gate()
    const owed = pty.owedWrite('\r', after, () => true)
    pty.kill()
    // The test's bound is 50 ms (the sleep seam), the app's OWED_WRITE_WAIT_MS.
    await until('let go', () => holder.attached === null && exited(), 2000)
    open()
    expect(await owed).toBe(false)
    expect(typed(holder)).toEqual([LINE])
    expect(holder.ended).toBe(false)
  })

  it('a tab with the away clock: its close ends the session at once, and the Enter owed to it is not written', async () => {
    const { holder, pty } = await startedWithLine('owed-clock', 'away')
    const { after, open } = gate()
    const owed = pty.owedWrite('\r', after, () => true)
    pty.kill()
    expect(pty.lettingGo).toBe(false)
    await until('ended', () => holder.ended)
    open()
    expect(await owed).toBe(false)
    expect(typed(holder)).toEqual([LINE])
  })

  it('End: the session ends, and the Enter owed to it is not written', async () => {
    const { holder, pty } = await startedWithLine('owed-end', 'until-ended')
    const { after, open } = gate()
    const owed = pty.owedWrite('\r', after, () => true)
    expect(await pty.end()).toEqual({ ok: true })
    expect(holder.ended).toBe(true)
    open()
    expect(await owed).toBe(false)
    expect(typed(holder)).toEqual([LINE])
  })

  it('a close while the link is down: nothing owed can reach the holder, so the tab lets go at once, and the Enter answers false', async () => {
    const id = 'owed-link-down'
    // Its tries at the dropped link wait 40 ms each: the close comes between them.
    const { holder, pty, exited } = await startedWithLine(id, 'until-ended', { reconnectDelaysMs: [40, 40] })
    const { after, open } = gate()
    const port: string[] = []
    const owed = pty.owedWrite('\r', after, () => { port.push('\r'); return true })
    linkDown = true
    holder.dropAll()
    await until('the first try at the link', () => logs.some((l) => l.includes('rocky.lan: not reached')))
    pty.kill()
    expect(pty.lettingGo).toBe(false)
    expect(logs.some((l) => l.includes('before it is let go of'))).toBe(false)
    await until('exited', exited)
    open()
    expect(await owed).toBe(false)
    expect(typed(holder)).toEqual([LINE])
    expect(port).toEqual([])
    expect(holder.ended).toBe(false)
    expect(holder.endsAsked).toBe(0)
  })

  it('the link drops while the let-go waits: the Enter that comes due then answers false and is not written, never true for bytes that went nowhere', async () => {
    const id = 'owed-drop-in-wait'
    const sid = remoteSessionId(id)
    // A let-go bound of 2 s, so the Enter comes due while it still waits.
    const { holder, pty, exited } = await startedWithLine(id, 'until-ended', { boundMs: 2_000 })
    const { after, open } = gate()
    const port: string[] = []
    const owed = pty.owedWrite('\r', after, () => { port.push('\r'); return true })
    pty.kill()
    expect(pty.lettingGo).toBe(true)
    linkDown = true
    holder.dropAll()
    await until('the drop seen', () => logs.some((l) => l.includes(`${sid}: the connection closed; attaching again`)))
    expect(pty.lettingGo).toBe(true)
    open()
    expect(await owed).toBe(false)
    await until('exited', exited)
    expect(typed(holder)).toEqual([LINE])
    expect(port).toEqual([])
    expect(holder.ended).toBe(false)
    expect(holder.endsAsked).toBe(0)
  })

  it('a close after its program exited: the tab does not wait, and the Enter answers false', async () => {
    const { holder, pty, exited } = await startedWithLine('owed-exited', 'until-ended')
    const { after, open } = gate()
    const owed = pty.owedWrite('\r', after, () => true)
    holder.exitChild(0)
    await until('exited', exited)
    pty.kill()
    expect(pty.lettingGo).toBe(false)
    expect(logs.some((l) => l.includes('before it is let go of'))).toBe(false)
    open()
    expect(await owed).toBe(false)
    expect(typed(holder)).toEqual([LINE])
  })

  it('nothing is owed to a tab already closed: the write is refused at once', async () => {
    const { holder, pty } = await startedWithLine('owed-late', 'until-ended')
    pty.kill()
    await until('let go', () => holder.attached === null)
    expect(await pty.owedWrite('\r', Promise.resolve(), () => true)).toBe(false)
    expect(typed(holder)).toEqual([LINE])
  })
})
