/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): a tab that is NOT kept (its session is not one its machine keeps until it is
 * ended: a plain terminal, a partner terminal, a container tab and its step, a tab on a machine whose logind ends the user's
 * processes: the same away kind) behaves as it always did when its link drops, with the machine's one owner of the tries
 * (src/main/remote-helper/reach.ts) making the tries for it:
 *
 * - its own quick times (an attach of its own at once, then after 1, 2, 4, 8, 16, 32 and 32 s), and when they are spent it
 *   ends with the exit and the words it always had; never the minute step, never `gaveup` and stay;
 * - the machine's list never settles it: a machine that answers with no such session in its list is the machine
 *   answering, and the tab attaches in its turn (it is not "gone" because the list does not name it);
 * - it joins its HOST machine's entry (the machine's own did), so ten of them on one dead machine make one try at a time;
 * - a holder gone (the bridge's exit 3) and a refusal of the launcher end it at once, as they did;
 * - each kind of tab that is not kept (a plain terminal, a tab under tmux, a tab on a machine whose logind ends a login's processes,
 *   a container tab, a container config's step) comes back to the same holder when its machine answers within its quick times
 *   (the list not naming it), and ends with today's exit and words when they are spent;
 * - a tab that is not kept whose own attach fails on its own account beside a kept tab whose session runs: the kept tab attaches, the
 *   other ends as it always did, and the machine is not stopped for either;
 * - a container tab beside a kept tab of its host waits under the HOST's id: one try for both, and its give-up reaches the Services
 *   card under the host's id, never the container's own.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteDriver, RemoteHelperPty, remoteLaunchSpec, remoteSessionId, stepPtyId, type ContainerStart } from '../../../src/main/remote-helper/session'
import { LOST_EXIT_CODE, setLinkRetryNotice } from '../../../src/main/session-helper/helper-pty'
import { partnerPtyIdOf } from '../../../src/shared/multi-spawn-rule'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { FakeClock, testReach, tickOwner } from './reach-fixtures'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const INSTALL = 'f'.repeat(32)
const S = 1000
const TIMED_OUT = 'ssh: connect to host pi.lan port 22: Connection timed out\r\n'

let store = ''
let logs: string[] = []
beforeEach(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-reach-nk-')); logs = [] })
afterEach(() => { setLinkRetryNotice(undefined); fs.rmSync(store, { recursive: true, force: true }) })

function holderFor(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}

/** The machine and the holders of its tabs: an away holder (not a kept session), its list never naming them. */
function world(ids: string[]) {
  const holders = new Map(ids.map((id) => [id, holderFor(id)]))
  const state = { up: true, stderr: TIMED_OUT, listsThem: false, bridgeExit: undefined as number | undefined }
  const record = (h: FakeHolder) => ({ ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock` })
  const ssh = new FakeSsh({
    answer: (c) => {
      if (!state.up) return { code: 255, stderr: state.stderr }
      const n = c.values[0]
      if (c.script === 'hold') {
        const h = [...holders.values()].find((x) => c.values.includes(x.sid))!
        if (h.launch && !h.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record(h))}\n` }
      }
      if (c.script === 'list') {
        const sessions = state.listsThem ? [...holders.values()].filter((h) => h.launch && !h.ended).map(record) : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      return { stdout: result(n, {}) }
    },
    bridge: (call) => {
      const h = [...holders.values()].find((x) => call.values.includes(x.sid))
      return h && !h.ended && state.bridgeExit === undefined ? h.connect() : null
    },
    bridgeCut: () => (state.up ? undefined : { code: 255, stderr: state.stderr }),
  })
  return { holders, state, ssh }
}

function tab(w: ReturnType<typeof world>, id: string, reach: ReturnType<typeof testReach>, o: { kind?: 'away' | 'until-ended' } = {}) {
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const pty = new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, kind: o.kind ?? 'away', log: (m) => logs.push(m), reach })
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const count = (w: ReturnType<typeof world>, script: string) => w.ssh.calls.filter((c) => c.script === script).length

describe('a tab that is not kept, with the machine\'s owner making its tries', () => {
  it('a plain terminal: its own quick times, the machine\'s list shared, then it ends as it always did; never `gaveup` and stay, never a minute step', async () => {
    const id = 'nk-plain'
    const words: string[] = []
    setLinkRetryNotice((sid, word) => { if (sid === id) words.push(word) })
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    const lists = count(w, 'list')
    w.state.up = false
    holder.attached!.close()
    await tickOwner(clock, 0)
    await tickOwner(clock, 94 * S)
    expect(t.seen.exit).toBeNull()
    expect(words).toEqual(['retrying'])
    await tickOwner(clock, 2 * S)
    await until('the tab ended', () => t.seen.exit !== null)
    // Seven looks (after 1, 2, 4, 8, 16, 32 and 32 s), the first try being the tab's own attach.
    expect(count(w, 'list') - lists).toBe(7)
    expect(words).toEqual(['retrying', 'gaveup'])
    // Nothing waits any more: no try follows, whatever the time.
    const execs = w.ssh.calls.length
    await tickOwner(clock, 3 * 60 * 60 * S)
    expect(w.ssh.calls.length).toBe(execs)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('the machine\'s list never settles it: a machine that answers with no such session in its list is the machine answering, and the tab attaches', async () => {
    const id = 'nk-unlisted'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tickOwner(clock, 0)
    await tickOwner(clock, 10 * S)
    expect(t.seen.exit).toBeNull()
    // Back: its list names no session, and the bridge reaches the holder.
    w.state.up = true
    await tickOwner(clock, 30 * S)
    await until('attached again', () => holder.attached !== null)
    expect(t.seen.exit).toBeNull()
    expect(t.seen.shown).not.toContain('is over')
    expect(holder.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    t.pty.kill()
  })

  it('a holder that is gone ends it at once, as it did: the bridge says so, and the owner makes no try for it', async () => {
    const id = 'nk-gone'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    holder.ended = true
    holder.attached!.close()
    await until('the tab ended', () => t.seen.exit !== null)
    expect(count(w, 'list')).toBe(0)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('a partner terminal and a plain terminal wait for their machine as one entry: ten of them on a dead machine make one try at a time', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => (i < 3 ? partnerPtyIdOf(`nk-ten-${i}`) : `nk-ten-${i}`))
    const w = world(ids)
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const tabs = ids.map((id) => tab(w, id, reach))
    await until('all attached', () => ids.every((id) => w.holders.get(id)!.attached !== null))
    const bridges = count(w, 'bridge')
    const lists = count(w, 'list')
    w.state.up = false
    for (const id of ids) w.holders.get(id)!.attached!.close()
    // Time does not move until every tab has dropped and the first attach is over (and after each step, tickOwner waits for the owner
    // to have nothing open): a slow runner takes longer than a fixed wait for the drops and the tries.
    await until('every tab waits for its machine', () => reach.snapshot().waiters === ids.length)
    await until('the first attach is over', () => reach.stateOf(MACHINE.did)?.busy !== true)
    await tickOwner(clock, 0)
    await tickOwner(clock, 94 * S)
    // The first try is one tab's own attach; the other nine wait for its result, and the owner's tries are lists.
    expect(count(w, 'bridge') - bridges).toBeLessThanOrEqual(1)
    await tickOwner(clock, 2 * S)
    await until('every tab ended', () => tabs.every((x) => x.seen.exit !== null))
    expect(count(w, 'list') - lists).toBe(7)
  })

  it('only a session its machine keeps waits as a kept tab does: a partner terminal, a container tab and a step do not', () => {
    const base = { machine: MACHINE, installId: INSTALL, runner: new FakeSsh({ answer: () => ({ code: 1 }) }), spec: remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30), log: () => {} }
    expect(new RemoteDriver({ ...base, appPtyId: 'tab', kind: 'until-ended' }).waitsOnOwner).toBe(true)
    expect(new RemoteDriver({ ...base, appPtyId: 'tab', kind: 'away' }).waitsOnOwner).toBe(false)
    expect(new RemoteDriver({ ...base, appPtyId: partnerPtyIdOf('tab'), kind: 'until-ended' }).waitsOnOwner).toBe(false)
    expect(new RemoteDriver({ ...base, appPtyId: 'tab', kind: 'until-ended', asStep: true }).waitsOnOwner).toBe(false)
    expect(new RemoteDriver({ ...base, appPtyId: 'tab', kind: 'until-ended', container: {} as never }).waitsOnOwner).toBe(false)
  })
})

// ── each kind that is not kept ─────────────────────────────────────────────────────────────────────────────────────────

type Kind = 'plain' | 'tmux' | 'logind' | 'step' | 'container'
const KINDS: Kind[] = ['plain', 'tmux', 'logind', 'step', 'container']
/** The container's own record: its id is derived and saved nowhere (container.ts), never the machine's. */
const CONTAINER_DID = 'c'.repeat(32)

/** A tab of the kind given, on the world's machine, kind away, waiting on `reach`. */
function tabOfKind(w: ReturnType<typeof world>, kind: Kind, id: string, reach: ReturnType<typeof testReach>) {
  const cli = { program: MACHINE.claudePath!, args: [], env: {} }
  const base = { machine: MACHINE, installId: INSTALL, runner: w.ssh, spec: remoteLaunchSpec(MACHINE, cli, {}, '~', 100, 30), kind: 'away' as const, log: (m: string) => logs.push(m), reach }
  const appId = kind === 'step' ? stepPtyId(id) : id
  let pty: RemoteHelperPty
  switch (kind) {
    case 'plain': pty = new RemoteHelperPty({ ...base, appPtyId: id }); break
    case 'tmux': pty = new RemoteHelperPty({ ...base, appPtyId: id, spec: remoteLaunchSpec(MACHINE, cli, {}, '~', 100, 30, undefined, undefined, undefined, 'nk-tmux') }); break
    case 'logind': pty = new RemoteHelperPty({ ...base, appPtyId: id, machine: { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } } }); break
    case 'step': pty = new RemoteHelperPty({ ...base, appPtyId: appId, asStep: true }); break
    case 'container': {
      const container: ContainerStart = {
        open: async () => ({ ok: true as const, machine: { ...MACHINE, did: CONTAINER_DID }, release: () => {} }),
        rebuild: () => ({ spec: base.spec }),
        refused: () => {},
      }
      pty = new RemoteHelperPty({ ...base, appPtyId: id, container })
      break
    }
  }
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen, appId }
}

describe.each(KINDS)('a %s tab that is not kept', (kind) => {
  it('comes back to the same holder when its machine answers within its quick times, whatever the machine\'s list names; nothing is launched again', async () => {
    const id = `nk-kind-${kind}`
    const words: string[] = []
    const w = world([kind === 'step' ? stepPtyId(id) : id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tabOfKind(w, kind, id, reach)
    setLinkRetryNotice((sid, word) => { if (sid === t.appId) words.push(word) })
    const holder = w.holders.get(t.appId)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tickOwner(clock, 0)
    await tickOwner(clock, 5 * S)
    expect(t.seen.exit).toBeNull()
    // Back within the quick times: the list names no session of its kind, and the bridge reaches the holder it has.
    w.state.up = true
    await tickOwner(clock, 30 * S)
    await until('attached again', () => holder.attached !== null)
    expect(t.seen.exit).toBeNull()
    expect(words.at(-1)).toBe('back')
    expect(holder.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    t.pty.kill()
  })

  it('ends with today\'s exit and words when its own quick times are spent: not at 94 s, at 96 s; never the minute step, never Disconnected-and-stay', async () => {
    const id = `nk-spent-${kind}`
    const words: string[] = []
    const w = world([kind === 'step' ? stepPtyId(id) : id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tabOfKind(w, kind, id, reach)
    setLinkRetryNotice((sid, word) => { if (sid === t.appId) words.push(word) })
    const holder = w.holders.get(t.appId)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tickOwner(clock, 0)
    await tickOwner(clock, 94 * S)
    expect(t.seen.exit).toBeNull()
    expect(words).toEqual(['retrying'])
    await tickOwner(clock, 2 * S)
    await until('the tab ended', () => t.seen.exit !== null)
    expect(t.seen.exit).toBe(LOST_EXIT_CODE)
    expect(words).toEqual(['retrying', 'gaveup'])
    // A kept tab's line about its session running on is not this tab's.
    expect(t.seen.shown).not.toContain('no longer attached')
    const execs = w.ssh.calls.length
    await tickOwner(clock, 3 * 60 * 60 * S)
    expect(w.ssh.calls.length).toBe(execs)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })
})

// ── a tab that is not kept beside a kept tab, on one machine ───────────────────────────────────────────────────────────

/** A machine with a kept tab ('until-ended': its list names it) and tabs that are not kept (away: it never does). */
function mixedWorld(kinds: Record<string, 'away' | 'until-ended'>) {
  const holders = new Map(Object.keys(kinds).map((id) => [id, holderFor(id)]))
  const state = { up: true, stderr: TIMED_OUT, broken: new Set<string>() }
  const record = (id: string, h: FakeHolder) => ({ ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, ...(kinds[id] === 'away' ? {} : { away: null, lifetime: 'until-ended' }) })
  const idOf = (c: { values: string[] }) => [...holders.entries()].find(([, x]) => c.values.includes(x.sid))
  const ssh = new FakeSsh({
    answer: (c) => {
      if (!state.up) return { code: 255, stderr: state.stderr }
      const n = c.values[0]
      if (c.script === 'hold') {
        const [id, h] = idOf(c)!
        if (h.launch && !h.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record(id, h))}\n` }
      }
      if (c.script === 'list') {
        const sessions = [...holders.entries()].filter(([id, h]) => kinds[id] !== 'away' && h.launch && !h.ended).map(([id, h]) => record(id, h))
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      return { stdout: result(n, {}) }
    },
    bridge: (call) => { const e = idOf(call); return e && !e[1].ended ? e[1].connect() : null },
    // A tab that cannot attach on its own account (its container stopped): its bridge ends with an error that is no ssh word.
    bridgeCut: (call) => {
      if (!state.up) return { code: 255, stderr: state.stderr }
      const e = idOf(call)
      return e && state.broken.has(e[0]) ? { code: 1, stderr: 'Error response from daemon: the container is not running\n' } : undefined
    },
  })
  return { holders, state, ssh }
}

function mixedTab(w: ReturnType<typeof mixedWorld>, id: string, kind: 'away' | 'until-ended', reach: ReturnType<typeof testReach>, container?: ContainerStart) {
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const pty = new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, kind, log: (m) => logs.push(m), reach, ...(container ? { container } : {}) })
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen }
}

describe('a tab that is not kept beside a kept tab of the same machine', () => {
  it('whose own attach fails on its own account: the kept tab attaches, the other ends at its own 95 s as it always did, and the machine is not stopped', async () => {
    const cid = 'nk-mixed-c'
    const kid = 'nk-mixed-k'
    const w = mixedWorld({ [cid]: 'away', [kid]: 'until-ended' })
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const c = mixedTab(w, cid, 'away', reach)
    const k = mixedTab(w, kid, 'until-ended', reach)
    await until('attached', () => [...w.holders.values()].every((h) => h.attached !== null))
    // A short network loss: the not-kept tab's link goes first, then the kept tab's; then the network is back, and the not-kept tab's container is stopped.
    w.state.up = false
    w.holders.get(cid)!.attached!.close()
    await new Promise((r) => setTimeout(r, 60))
    w.holders.get(kid)!.attached!.close()
    await new Promise((r) => setTimeout(r, 200))
    w.state.up = true
    w.state.broken.add(cid)
    const t0 = clock.t
    let keptAttachedAfter: number | null = null
    let ended: number | null = null
    for (let i = 0; i < 120 && ended === null; i++) {
      await tickOwner(clock, 1 * S)
      if (keptAttachedAfter === null && w.holders.get(kid)!.attached !== null) keptAttachedAfter = (clock.t - t0) / S
      if (c.seen.exit !== null) ended = (clock.t - t0) / S
    }
    // The kept tab attached within seconds, with no end of its own.
    expect(keptAttachedAfter).not.toBeNull()
    expect(keptAttachedAfter!).toBeLessThanOrEqual(5)
    expect(k.seen.exit).toBeNull()
    // The other ended at about its own 95 s from its drop (not within seconds), with today's exit.
    expect(ended).not.toBeNull()
    expect(ended!).toBeGreaterThanOrEqual(80)
    expect(c.seen.exit).toBe(LOST_EXIT_CODE)
    expect(reach.stateOf(MACHINE.did)?.mode).not.toBe('needs-check')
    // The kept session still runs, and a drop there is not refused at once: the tab waits on the owner.
    expect(w.holders.get(kid)!.ended).toBe(false)
    w.holders.get(kid)!.attached!.close()
    w.state.up = false
    await tickOwner(clock, 0)
    await tickOwner(clock, 20 * S)
    expect(k.seen.exit).toBeNull()
    k.pty.kill()
  })

  it('a container tab beside a kept tab of its host waits under the HOST\'s id: one try for both, and its give-up reaches the card under the host\'s id', async () => {
    const cid = 'nk-cont-c'
    const kid = 'nk-cont-k'
    const w = mixedWorld({ [cid]: 'away', [kid]: 'until-ended' })
    const clock = new FakeClock()
    const givenUp: string[] = []
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m), givenUp: (did) => { givenUp.push(did) } })
    const container: ContainerStart = {
      open: async () => ({ ok: true as const, machine: { ...MACHINE, did: CONTAINER_DID }, release: () => {} }),
      rebuild: () => ({ spec: remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30) }),
      refused: () => {},
    }
    const c = mixedTab(w, cid, 'away', reach, container)
    const k = mixedTab(w, kid, 'until-ended', reach)
    await until('attached', () => [...w.holders.values()].every((h) => h.attached !== null))
    const lists = w.ssh.calls.filter((x) => x.script === 'list').length
    const bridges = w.ssh.calls.filter((x) => x.script === 'bridge').length
    w.state.up = false
    w.holders.get(cid)!.attached!.close()
    w.holders.get(kid)!.attached!.close()
    await tickOwner(clock, 0)
    await tickOwner(clock, 94 * S)
    // One try at a time for both: the first try is one tab's own attach, the owner's tries are lists (six so far in the quick times).
    expect(w.ssh.calls.filter((x) => x.script === 'bridge').length - bridges).toBeLessThanOrEqual(1)
    expect(w.ssh.calls.filter((x) => x.script === 'list').length - lists).toBe(6)
    await tickOwner(clock, 2 * S)
    await until('the container tab ended', () => c.seen.exit !== null)
    expect(w.ssh.calls.filter((x) => x.script === 'list').length - lists).toBe(7)
    // Its give-up, and the kept tab's own, reach the Services card under the machine's id: never the container's.
    expect(givenUp.length).toBeGreaterThan(0)
    expect(new Set(givenUp)).toEqual(new Set([MACHINE.did]))
    expect(k.seen.exit).toBeNull()
    expect(reach.snapshot().waiters).toBe(1)
    k.pty.kill()
  })
})
