/**
 * 2.1.3-beta.40 (lane STAT40, PR 1; the approved "Title bar statuses" v1): a tab's
 * own terminal, on this computer or on another machine, says to the window when
 * its connection dropped and it attaches again (retrying), when it is attached
 * again (back), and when it gave up (gaveup), through setLinkRetryNotice
 * (helper-pty.ts, channel pty:linkRetry).
 *
 * - A drop says retrying once; the attach again that follows says back.
 * - A connect that fails says gaveup: through waitForReconnect for a tab on this
 *   computer (a holder that did not answer), through lost() for a tab on another
 *   machine (the driver there tried every delay before it threw). A tab on this
 *   computer whose holder is gone starts again on its own, so it never says
 *   gaveup: it says back once its new terminal attaches.
 * - REATTACH_TRIES used up says gaveup, in both.
 * - A partner terminal says nothing. A terminal that is closing, released or
 *   over says nothing; a first attach says nothing; the held link's words are
 *   what they were (the control).
 *
 * Built on the real HelperPty against the fake holder, in memory, as
 * session-helper-flow.test.ts is.
 *
 * Mutants this must catch: retrying said for a partner terminal; gaveup said for
 * a terminal that is closing or let go of; retrying said twice for one drop; back
 * said at the first attach; no gaveup at the end of the budget; gaveup for a tab
 * that starts again on its own; the held link's words changed.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import { HolderConnection, HolderError } from '../../../src/main/session-helper/connection'
import { HelperPty, LOST_EXIT_CODE, NothingStartedError, setHeldLinkNotice, setHeldTerminalLostNotice, setLinkRetryNotice, type HeldLink, type HelperPtyDriver } from '../../../src/main/session-helper/helper-pty'
import { heldSessionId, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from './session-helper-fake-holder'
import type { LinkRetryState } from '../../../src/shared/link-retry'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('node-pty is not used in this file') } }))

/** A connect error the machine answered with a final no (the driver's FinalError carries `answered`). */
const answered = (why: string): Error => Object.assign(new Error(why), { answered: true })

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 4000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

function fakeDirect(): IPty {
  return { pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} } as unknown as IPty
}

interface Rig {
  h: FakeHolder
  p: HelperPty
  exits: number[]
  clock: { now: number }
  /** The connect fails with this while it is set; the attach again is refused with `attach`
   *  (a holder that answered), the launch with `launch`. */
  fail: { with: Error | null; attach: Error | null; launch: Error | null }
  /** The connect waits at this gate while it is set. */
  gate: { wait: Promise<void> | null }
}

const folders: string[] = []
const rigs: Rig[] = []
let n = 0

let listened = false

afterEach(async () => {
  if (listened) setLinkRetryNotice(undefined)
  listened = false
  setHeldLinkNotice(undefined)
  setHeldTerminalLostNotice(undefined)
  for (const r of rigs.splice(0)) r.h.vanish()
  await tick(10)
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

/** A terminal through one fake holder. `local`: a tab's own terminal on this
 *  computer (the driver restarts it when lost); not `local`: a tab's on another machine. */
function rig(o: { local?: boolean; partner?: boolean; label?: string; holdThrows?: Error; connectThrows?: Error; launchThrows?: Error; attachThrows?: Error; adopt?: boolean; startsNothing?: boolean; takenAfterAttachReply?: boolean } = {}): Rig {
  const store = mkdtempSync(join(tmpdir(), 'aicc-link-retry-'))
  folders.push(store)
  const app = `abcdef0123456789abcdef${String(n++ % 100).padStart(2, '0')}`
  const h = new FakeHolder(heldSessionId(app), app, store)
  const clock = { now: 1_000_000 }
  const fail: Rig['fail'] = { with: null, attach: o.attachThrows ?? null, launch: o.launchThrows ?? null }
  const gate: Rig['gate'] = { wait: null }
  const open = (record: HolderRecord) => HolderConnection.open({
    record,
    os: 'windows',
    openStream: async () => {
      if (h.gone || h.ended) throw new HolderError('io', 'the holder could not be reached: connect ENOENT no holder at that endpoint')
      return h.connect()
    },
    replyTimeoutMs: 2000,
    pingEveryMs: 0,
  })
  const driver: HelperPtyDriver = {
    hold: async () => {
      if (o.holdThrows) throw o.holdThrows
      h.writeRecord()
      return h.record()
    },
    connect: async (record) => {
      if (gate.wait) await gate.wait
      if (o.connectThrows) throw o.connectThrows
      if (fail.with) throw fail.with
      const conn = await open(record)
      // A holder that answers the attach again, or the launch, with a refusal (its own code).
      const request = conn.request.bind(conn) as (msg: { t: string }, ...rest: unknown[]) => Promise<Record<string, unknown>>
      ;(conn as unknown as { request: typeof request }).request = (msg, ...rest) => (
        fail.attach && msg.t === 'term.attach' ? Promise.reject(fail.attach)
          : fail.launch && msg.t === 'term.launch' ? Promise.reject(fail.launch)
            // Another connection takes the terminal right after the holder's reply to the attach: its notice (the one the holder
            // sends the older connection, which the connection hands up as a 'notice' of code 'replaced', so the terminal's own
            // handler marks it taken, as in production) and the close come before the attach is read as done.
            : o.takenAfterAttachReply && msg.t === 'term.attach'
              ? request(msg, ...rest).then((reply) => {
                (conn as unknown as { emit: (event: string, ...args: unknown[]) => boolean }).emit('notice', 'replaced', 'a newer connection attached to this terminal')
                conn.close()
                return reply
              })
              : request(msg, ...rest)
      )
      return conn
    },
    direct: vi.fn(() => fakeDirect()),
    ending: () => {},
    attachedChanged: () => {},
    log: () => {},
    now: () => clock.now,
    ...(o.local ? { restartsWhenLost: true as const } : {}),
    ...(o.startsNothing ? { startsNothing: true as const } : {}),
  }
  const p = new HelperPty({
    sid: h.sid,
    label: o.partner ? `${app}-partner` : (o.label ?? app),
    spec: { argv: ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'], cwd: 'C:\\work', env: { Path: 'C:\\Windows' }, cols: 80, rows: 24 },
    driver,
    // A tab restarted over the session its machine kept (Persistent): the terminal takes the holder over.
    // An adopted holder that has launched its program (a holder that outlived the app), so its attach is answered.
    ...(o.adopt ? { adopt: (o.takenAfterAttachReply && (h.launch = { t: 'term.launch' }, h.child = 'running'), h.writeRecord(), h.record()) } : {}),
  })
  const exits: number[] = []
  p.onData(() => {})
  p.onExit((e) => exits.push(e.exitCode))
  const r: Rig = { h, p, exits, clock, fail, gate }
  rigs.push(r)
  return r
}

async function attached(r: Rig): Promise<void> {
  await until(() => r.p.isAttached, 'the terminal to attach')
}

interface Said { id: string; word: LinkRetryState; n: number }
function listen(): Said[] {
  const said: Said[] = []
  setLinkRetryNotice((id, word, n) => { said.push({ id, word, n }) })
  listened = true
  return said
}
const words = (said: Said[]): string[] => said.map((s) => s.word)

/** The connection drops until the attach-again budget is spent: three attaches
 *  again, then a fourth drop within the minute. */
async function dropUntilSpent(r: Rig): Promise<void> {
  const before = r.h.attaches
  for (let i = 0; i < 3; i++) {
    r.clock.now += 1_000
    r.h.idleTimeout()
    await until(() => r.h.attaches === before + i + 1 && r.p.isAttached, `attach again number ${i + 1}`)
  }
  r.clock.now += 1_000
  r.h.idleTimeout()
}

describe.each([
  ['a tab on this computer', true],
  ['a tab on another machine', false],
])('%s: a drop, and the attach again that follows', (_name, local) => {
  it('a drop says retrying once, and the attach again says back once, each with the terminal\'s own number', async () => {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    expect(said).toEqual([])
    r.h.fallBehind()
    await until(() => r.h.attaches === 2 && r.p.isAttached, 'the attach again')
    await until(() => words(said).length === 2, 'the two words')
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(said[0].id).toBe(r.p.label)
    expect(said[1].id).toBe(r.p.label)
    expect(said[0].n).toBe(said[1].n)
    expect(said[0].n).toBeGreaterThanOrEqual(1)
    await tick(30)
    expect(words(said)).toEqual(['retrying', 'back'])
  })

  it('three drops that each attach again say retrying and back three times, and no gaveup', async () => {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    for (let i = 0; i < 3; i++) {
      r.clock.now += 25_000
      r.h.fallBehind()
      await until(() => r.h.attaches === i + 2 && r.p.isAttached, `attach number ${i + 2}`)
    }
    await tick(30)
    expect(words(said)).toEqual(['retrying', 'back', 'retrying', 'back', 'retrying', 'back'])
  })

  it('a first attach says nothing', async () => {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    await tick(30)
    expect(said).toEqual([])
  })

  it('the attach-again budget used up says gaveup after the last retrying', async () => {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    await dropUntilSpent(r)
    await until(() => said.some((s) => s.word === 'gaveup'), 'the gaveup')
    expect(words(said)).toEqual(['retrying', 'back', 'retrying', 'back', 'retrying', 'back', 'gaveup'])
    expect(words(said).filter((w) => w === 'gaveup')).toHaveLength(1)
    // A tab on another machine is over (lost); one on this computer waits, its holder kept.
    if (!local) await until(() => r.exits.length === 1, 'the exit')
    expect(r.exits).toEqual(local ? [] : [LOST_EXIT_CODE])
  })
})

describe('a connect that fails', () => {
  it('a tab on this computer whose holder did not answer says gaveup, its holder kept (waitForReconnect)', async () => {
    const said = listen()
    const r = rig({ local: true })
    await attached(r)
    r.fail.with = new HolderError('timeout', 'the holder sent no hello in time')
    r.h.fallBehind()
    await until(() => words(said).includes('gaveup'), 'the gaveup')
    expect(words(said)).toEqual(['retrying', 'gaveup'])
    expect(r.exits).toEqual([])
    // Reconnect pressed: it retries, and is back once the holder answers.
    r.fail.with = null
    expect(r.p.reconnectByHand()).toBe('started')
    await until(() => r.p.isAttached, 'the attach after the press')
    await until(() => words(said).length === 4, 'the words after the press')
    expect(words(said)).toEqual(['retrying', 'gaveup', 'retrying', 'back'])
  })

  it('a tab on another machine whose connect threw after its tries says gaveup (lost), and its exit follows', async () => {
    const said = listen()
    const r = rig({ local: false })
    await attached(r)
    r.fail.with = new Error('the machine did not answer after every try')
    r.h.fallBehind()
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'gaveup'])
    expect(r.exits).toEqual([LOST_EXIT_CODE])
  })

  it('a tab on this computer whose holder is gone starts again on its own: it says retrying, never gaveup, and back once its new terminal attaches', async () => {
    const said = listen()
    const told: string[] = []
    setHeldTerminalLostNotice((id) => { told.push(id) })
    const r = rig({ local: true, label: 'tab-gone-1' })
    await attached(r)
    r.h.vanish()
    await until(() => r.exits.length === 1, 'the exit')
    expect(told).toEqual(['tab-gone-1'])
    expect(words(said)).toEqual(['retrying'])
    // The tab's next terminal, of the same tab, attaches: its first attach closes the incident.
    const next = rig({ local: true, label: 'tab-gone-1' })
    await attached(next)
    await until(() => words(said).includes('back'), 'the back')
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
  })
})

describe('a retry that ends with no attach (a word closes it)', () => {
  // Two narrow ways a terminal ends while its retry is open, with no attach to say back:
  // another connection takes the terminal right after the attach reply (giveUp, replaced),
  // and its program's exit arrives before the reply (finish). Without a word the window
  // would show Reconnecting until the tab is closed.
  type Inside = { replaced: boolean; giveUp: (why: string, endIt?: boolean) => void; finish: (code: number) => void }

  async function retryOpen(local: boolean): Promise<{ r: Rig; said: Said[]; release: () => void }> {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    let go: () => void = () => {}
    r.gate.wait = new Promise<void>((res) => { go = res })
    r.h.fallBehind()
    await until(() => words(said).includes('retrying'), 'the retrying')
    return { r, said, release: go }
  }

  it.each([
    ['this computer', true],
    ['another machine', false],
  ])('a terminal on %s that another connection takes while it attaches again says gaveup', async (_name, local) => {
    const { r, said, release } = await retryOpen(local)
    const inside = r.p as unknown as Inside
    inside.replaced = true
    inside.giveUp('another connection took this terminal', false)
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'gaveup'])
    release()
    await tick(40)
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  it.each([
    ['this computer', true],
    ['another machine', false],
  ])('a terminal on %s whose program ends while it attaches again says back', async (_name, local) => {
    const { r, said, release } = await retryOpen(local)
    ;(r.p as unknown as Inside).finish(0)
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'back'])
    release()
    await tick(40)
    expect(words(said)).toEqual(['retrying', 'back'])
  })

  it('a terminal that is over after it said back says nothing more at its exit', async () => {
    const said = listen()
    const r = rig({ local: false })
    await attached(r)
    r.h.fallBehind()
    await until(() => r.h.attaches === 2 && r.p.isAttached, 'the attach again')
    await until(() => words(said).length === 2, 'the two words')
    ;(r.p as unknown as Inside).finish(0)
    await tick(30)
    expect(words(said)).toEqual(['retrying', 'back'])
  })
})

describe('a terminal that says nothing', () => {
  it.each([
    ['a partner terminal on this computer', true],
    ['a partner terminal on another machine', false],
  ])('%s: a drop, an attach again and a spent budget say nothing', async (_name, local) => {
    const said = listen()
    const r = rig({ local, partner: true })
    await attached(r)
    await dropUntilSpent(r)
    await tick(60)
    expect(r.h.attaches).toBe(4)
    expect(said).toEqual([])
  })

  it.each([
    ['this computer', true],
    ['another machine', false],
  ])('a terminal on %s that is closed while it attaches again says retrying, and then nothing', async (_name, local) => {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    let go: () => void = () => {}
    r.gate.wait = new Promise<void>((res) => { go = res })
    r.h.fallBehind()
    await until(() => words(said).includes('retrying'), 'the retrying')
    r.p.kill()
    r.fail.with = new HolderError('timeout', 'the holder sent no hello in time')
    go()
    await tick(80)
    expect(words(said)).toEqual(['retrying'])
  })

  it.each([
    ['this computer', true],
    ['another machine', false],
  ])('a terminal on %s that is let go of for an update while it attaches again says retrying, and then nothing', async (_name, local) => {
    const said = listen()
    const r = rig({ local })
    await attached(r)
    let go: () => void = () => {}
    r.gate.wait = new Promise<void>((res) => { go = res })
    r.h.fallBehind()
    await until(() => words(said).includes('retrying'), 'the retrying')
    expect(r.p.release()).toBe(true)
    r.fail.with = new HolderError('io', 'the holder could not be reached')
    go()
    await tick(80)
    expect(words(said)).toEqual(['retrying'])
  })

  it('a terminal that is over says nothing more: its exit is not a give-up', async () => {
    const said = listen()
    const r = rig({ local: true })
    await attached(r)
    r.p.kill()
    await r.p.ended
    await tick(30)
    expect(said).toEqual([])
  })
})

describe('a machine that ANSWERED and holds no session any more is not lost', () => {
  // The machine answered (the bridge found no holder: exit 3, or any other final answer): main does not note
  // a lost link for it (remote-helper/session.ts connect), so the title bar must not read Unreachable. The
  // incident closes with `back`, and the tab's own text says the session is over (its exit follows).
  it('a tab on another machine whose connect threw a final answer says retrying, then back, and its exit follows', async () => {
    const said = listen()
    const r = rig({ local: false })
    await attached(r)
    r.fail.with = answered('no holder runs for this tab on build-box any more')
    r.h.fallBehind()
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(r.exits).toEqual([LOST_EXIT_CODE])
    await tick(40)
    expect(words(said)).toEqual(['retrying', 'back'])
  })

  it('a tab on another machine whose holder refused the attach again with its own code says retrying, then back', async () => {
    const said = listen()
    const r = rig({ local: false })
    await attached(r)
    r.fail.attach = new HolderError('ending', 'the holder is ending: its away clock ran out')
    r.h.fallBehind()
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'back'])
  })

  it('control: a connect that failed with no answer from the machine still says gaveup (the link stayed down)', async () => {
    const said = listen()
    const r = rig({ local: false })
    await attached(r)
    r.fail.with = new Error('the machine did not answer after every try')
    r.h.fallBehind()
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  it('control: an attach again that failed on the connection (no answer of a holder) still says gaveup', async () => {
    const said = listen()
    const r = rig({ local: false })
    await attached(r)
    r.fail.attach = new HolderError('io', 'the connection closed')
    r.h.fallBehind()
    await until(() => r.exits.length === 1, 'the exit')
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })
})

describe('a tab started again while its machine is down', () => {
  // The link dropped and the bar says Reconnecting; the user presses the tab's own Restart while the machine is
  // still down. The old terminal is ending (it says nothing), and the new start starts nothing. Its retry is
  // still open for the tab: the new terminal says gaveup, so the bar reads Unreachable with Reconnect instead of
  // Reconnecting with no button until the tab is closed.
  async function restarted(second: { holdThrows?: Error; connectThrows?: Error; launchThrows?: Error; attachThrows?: Error; adopt?: boolean; startsNothing?: boolean; takenAfterAttachReply?: boolean }): Promise<{ said: Said[] }> {
    const said = listen()
    const first = rig({ local: false })
    await attached(first)
    let go: () => void = () => {}
    first.gate.wait = new Promise<void>((res) => { go = res })
    first.h.fallBehind()
    await until(() => words(said).includes('retrying'), 'the retrying')
    first.p.kill()
    first.fail.with = new Error('the machine did not answer after every try')
    go()
    await tick(60)
    expect(words(said)).toEqual(['retrying'])
    rig({ local: false, label: first.p.label, ...second })
    await tick(80)
    return { said }
  }

  it('a start that ends with nothing started says gaveup with the new terminal\'s number', async () => {
    const { said } = await restarted({ holdThrows: new NothingStartedError('the machine could not be reached') })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
    expect(said[1].id).toBe(said[0].id)
  })

  it('a driver that starts nothing says it for any failed hold, not only the one that names it', async () => {
    const { said } = await restarted({ holdThrows: new Error('ssh: connect to host build-box port 22: no route to host'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  // 2.1.3-beta.40, the review of the fold: the fix above must not draw the false red the answered cases removed. A tab
  // restarted AFTER its machine is back, whose start the machine refuses with an answer (its account is signed out
  // there, its launcher refuses, its container is stopped), has no lost link: the retry closes with `back`, and the bar
  // does not go red Unreachable with Reconnect for a machine that answered.
  it('a start the machine ANSWERED with a refusal (an account signed out there) closes the retry with back, not gaveup', async () => {
    const { said } = await restarted({ holdThrows: answered('the account is signed out there'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
    expect(said[1].id).toBe(said[0].id)
  })

  it('a start the container refused (a NothingStartedError that carries the answer) closes the retry with back too', async () => {
    const { said } = await restarted({ holdThrows: new NothingStartedError('the container is stopped', true), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'back'])
  })

  it('a connect to the holder the machine answered with a final no closes the retry with back', async () => {
    const { said } = await restarted({ holdThrows: undefined, connectThrows: answered('the launcher refused it'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'back'])
  })

  // Third review round: a launch the HOLDER refused (its own code, on a connection that is up) is an answer too: the
  // machine is there, so the retry closes with back. A launch that failed on the connection itself is not one.
  it('a launch the holder refused with a code of its own closes the retry with back, not gaveup', async () => {
    const { said } = await restarted({ launchThrows: new HolderError('denied', 'the holder refused the launch: its program is not allowed'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
  })

  it('control: a launch that failed on the connection itself (no answer of a holder) still says gaveup', async () => {
    const { said } = await restarted({ launchThrows: new HolderError('io', 'the connection closed'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  it('control: a failed hold the machine did NOT answer (no route to it) still says gaveup', async () => {
    const { said } = await restarted({ holdThrows: Object.assign(new Error('ssh: connect to host build-box port 22: no route to host'), { answered: false }), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  // Recheck of the third round: the two other ways a restarted tab's start ends with no attach. A Persistent tab's
  // Restart takes over the session its machine kept (adopt); any other launches. In both, the ATTACH itself can fail on
  // a live connection while the earlier terminal's retry is still open, and the holder either answered (it refused
  // with a code of its own: the machine is there, so `back`) or did not (the connection dropped, or no reply in time:
  // `gaveup`). Neither may leave the bar on Reconnecting with no button, or on Unreachable for a machine that answered.
  it('an adopt attach the holder refused with a code of its own (its session ended) closes the retry with back, not gaveup', async () => {
    const { said } = await restarted({ adopt: true, attachThrows: new HolderError('not-found', 'no such terminal: its session ended'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
    expect(said[1].id).toBe(said[0].id)
  })

  it('control: an adopt attach that failed on the connection itself (an io drop) still says gaveup', async () => {
    const { said } = await restarted({ adopt: true, attachThrows: new HolderError('io', 'the connection closed'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  it('control: an adopt attach the holder did not answer in time still says gaveup', async () => {
    const { said } = await restarted({ adopt: true, attachThrows: new HolderError('timeout', 'no reply to the attach'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  it('a launch whose first attach the holder refused with a code of its own closes the retry with back, not no word at all', async () => {
    const { said } = await restarted({ attachThrows: new HolderError('denied', 'the holder refused the attach'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'back'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
    expect(said[1].id).toBe(said[0].id)
  })

  it('control: a launch whose first attach failed on the connection (io) says gaveup, so the bar offers Reconnect', async () => {
    const { said } = await restarted({ attachThrows: new HolderError('io', 'the connection reset'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  it('control: a launch whose first attach got no reply in time says gaveup', async () => {
    const { said } = await restarted({ attachThrows: new HolderError('timeout', 'no reply to the attach'), startsNothing: true })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
  })

  // The merge check's finding: a launch or adopt terminal whose attach got its reply and was then taken by another connection ended
  // through giveUp with no word, and closeRetry closes only this terminal's own retrying: the retry an earlier terminal of the tab
  // opened stayed open, and the bar read Reconnecting with no button. Nothing attaches it on its own now: gaveup.
  it.each([
    ['launch', false],
    ['adopt', true],
  ])('a terminal that starts by %s and that another connection takes right after its attach reply closes the retry an earlier terminal opened: gaveup', async (_name, adopt) => {
    const { said } = await restarted({ takenAfterAttachReply: true, adopt })
    expect(words(said)).toEqual(['retrying', 'gaveup'])
    expect(said[1].n).toBeGreaterThan(said[0].n)
    expect(said[1].id).toBe(said[0].id)
  })

  it('control: a terminal taken right after its attach reply, with no retry open for the tab, says nothing', async () => {
    const said = listen()
    const r = rig({ local: false, takenAfterAttachReply: true })
    await tick(120)
    expect(r.p.isAttached).toBe(false)
    expect(said).toEqual([])
  })

  it('control: a first start whose attach fails, with no retry open for the tab, says nothing (neither word opens one)', async () => {
    const said = listen()
    const refused = rig({ local: false, attachThrows: new HolderError('denied', 'the holder refused the attach'), startsNothing: true })
    const dropped = rig({ local: false, adopt: true, attachThrows: new HolderError('io', 'the connection closed'), startsNothing: true })
    await tick(80)
    expect(refused.p.isAttached || dropped.p.isAttached).toBe(false)
    expect(said).toEqual([])
  })

  it('control: a start that ends with nothing started, with no retry open for the tab, says nothing', async () => {
    const said = listen()
    const r = rig({ local: false, holdThrows: new NothingStartedError('the machine could not be reached') })
    await tick(80)
    expect(r.p.isAttached).toBe(false)
    expect(said).toEqual([])
  })

  it('control: a start that falls back to the usual way (a shell does start) says nothing: the retry stays open', async () => {
    const { said } = await restarted({ holdThrows: new Error('the helper could not be started') })
    expect(words(said)).toEqual(['retrying'])
  })
})

describe('the held link\'s words, beside it', () => {
  it('are what they were: up at each attach, off when the budget is spent, none at the end (control: green before the new word)', async () => {
    const said: HeldLink[] = []
    setHeldLinkNotice((_id, link) => { said.push(link) })
    const r = rig({ local: true })
    await attached(r)
    await dropUntilSpent(r)
    await until(() => said.includes('off'), 'the link said off')
    expect(said).toEqual(['up', 'up', 'up', 'up', 'off'])
    r.p.kill()
    await r.p.ended
    expect(said.at(-1)).toBe('none')
  })
})
