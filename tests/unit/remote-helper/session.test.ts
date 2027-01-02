/**
 * A Claude Code SSH tab through the session helper on its machine (plan
 * 2.1.3-beta.17, section A2), with a fake ssh whose bridge
 * exec (A1's contract: `aicc-helper bridge --store <folder> --session <sid>`,
 * exit 3 with no holder) hands back a fake holder's connection: the launch
 * goes through the host's login shell with no typed line; a dropped link
 * attaches again once, with the holder's replay; a closed tab sends
 * term.end, even one closed just as its link drops (the end goes once more
 * on a new link); a holder a crash left for the tab's session is ended
 * before a new one starts; the app's own image request is typed as it is
 * (2.1.3-beta.18 section 3.2: such a tab has the image fetch tool); a launch
 * the holder refuses names the folder and the holder's words in the tab; a
 * link that stays down past every try is noted for the Services overlay,
 * a holder that is gone or a tab that is closing is not.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { RemoteHelperPty, remoteSessionId, remoteLaunchSpec, remotePlainLaunchSpec, remoteCwd, hostLang, hostRunEnv, HOLDER_LAUNCH_FAILED, FOLDER_MISSING, FOLDER_IS_FILE, FOLDER_CLOSED, PROGRAM_MISSING } from '../../../src/main/remote-helper/session'
import { remoteLaunchOf } from '../../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import type { RemoteSignalDeps } from '../../../src/main/remote-helper/signals'
import { REACH_SCHEDULE } from '../../../src/main/remote-helper/reach'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { testReach } from './reach-fixtures'
import { linksGivenUp } from '../../../src/main/helper-health'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
  claudePath: '/home/dev/.npm-global/bin/claude', path: '/home/dev/.npm-global/bin:/usr/bin:/bin', lang: 'C.UTF-8',
  helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const INSTALL = 'f'.repeat(32)

let store: string
beforeAll(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-session-')) })
afterAll(() => { fs.rmSync(store, { recursive: true, force: true }) })

async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** The record a holder's `hold --detach` prints on Linux. */
function linuxRecord(h: FakeHolder): HolderRecord {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock` }
}

function holdAnswer(c: ExecCall, h: FakeHolder): FakeAnswer {
  return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify(linuxRecord(h))}\n` }
}

function tab(ssh: FakeSsh, appPtyId: string, logs: string[] = [], machine: RemoteMachineRecord = MACHINE, remotePath = '~/work') {
  const spec = remoteLaunchSpec(machine, { program: machine.claudePath!, args: ['--model', 'opus[1m]'], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }, {}, remotePath, 100, 30)
  const pty = new RemoteHelperPty({ appPtyId, machine, installId: INSTALL, runner: ssh, spec, log: (m) => logs.push(m), reach: testReach({ runner: ssh, machine: machine, installId: INSTALL, quickMs: [10, 10], log: (m) => logs.push(m) }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
  let out = ''
  pty.onData((d) => { out += d })
  let exit: number | null = null
  pty.onExit((e) => { exit = e.exitCode })
  return { pty, out: () => out, exit: () => exit }
}

describe('remote session: the launch', () => {
  it('a config\'s remote path is made absolute against the host home', () => {
    expect(remoteCwd('', '/home/n')).toBe('/home/n')
    expect(remoteCwd('~', '/home/n')).toBe('/home/n')
    expect(remoteCwd('~/a b', '/home/n')).toBe('/home/n/a b')
    expect(remoteCwd('/srv/x', '/home/n')).toBe('/srv/x')
    expect(remoteCwd('proj', '/home/n/')).toBe('/home/n/proj')
  })

  it('starts the CLI through the host\'s login shell, values as arguments, with the -il PATH, in the tab\'s folder, and nothing typed', async () => {
    const sid = remoteSessionId('tab-launch')
    const holder = new FakeHolder(sid, 'tab-launch', store)
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const t = tab(ssh, 'tab-launch')
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch?.argv).toEqual(['/bin/bash', '-il', '-c', 'exec "$0" "$@"', '/home/dev/.npm-global/bin/claude', '--model', 'opus[1m]'])
    expect(holder.launch?.cwd).toBe('/home/dev/work')
    expect(holder.launch?.env).toMatchObject({ HOME: '/home/dev', USER: 'dev', SHELL: '/bin/bash', PATH: '/home/dev/.npm-global/bin:/usr/bin:/bin', TERM: 'xterm-256color', CLAUDE_CODE_DISABLE_MOUSE: '1' })
    // Its pid is never one on this computer.
    expect(t.pty.pid).toBe(0)
    // The hold exec names the helper folder, hash and session; the bridge too.
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    // 2.1.3-beta.19: the holder's kind; a plain SSH tab's has the away clock.
    expect(ssh.calls[0].values.slice(1)).toEqual([MACHINE.did, INSTALL, MACHINE.helper.folder, SHA, sid, 'tab-launch', 'away'])
    expect(ssh.calls[1].values.slice(3)).toEqual([MACHINE.helper.folder, SHA, sid])
    holder.output('FAKE-CLI READY\r\n')
    await until('output', () => t.out().includes('FAKE-CLI READY'))
    t.pty.write('hello\r')
    await until('input', () => Buffer.concat(holder.input).toString() === 'hello\r')
    t.pty.resize(120, 40)
    await until('the resize', () => holder.size?.cols === 120 && holder.size.rows === 40)
    t.pty.kill()
    await t.pty.ended
  })
})

// 2.1.3-beta.29 (plan section 5.4, step L4.6): LANG where the host's login gave none is chosen by its
// system, as not every macOS has a C.UTF-8 locale: en_US.UTF-8 on a Mac, C.UTF-8 on Linux. A host's own
// LANG is kept on either. The CLI's launch, a plain terminal's and the run mode's environment all take it.
describe('remote session: LANG by system', () => {
  const MAC: RemoteMachineRecord = { ...MACHINE, host: 'mac.lan', os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', claudePath: '/opt/homebrew/bin/claude', path: '/opt/homebrew/bin:/usr/bin:/bin' }
  const langs = (m: RemoteMachineRecord) => [
    remoteLaunchSpec(m, { program: m.claudePath!, args: [], env: {} }, {}, '~', 100, 30).env.LANG,
    remotePlainLaunchSpec(m, { partner: false }, {}, '~', 100, 30).env.LANG,
    hostRunEnv(m).LANG,
  ]

  it('a Mac whose login gave no LANG gets en_US.UTF-8, and a Linux machine C.UTF-8', () => {
    expect(hostLang({ os: 'Darwin', lang: null })).toBe('en_US.UTF-8')
    expect(hostLang({ os: 'Linux', lang: null })).toBe('C.UTF-8')
    expect(langs({ ...MAC, lang: null })).toEqual(['en_US.UTF-8', 'en_US.UTF-8', 'en_US.UTF-8'])
    expect(langs({ ...MACHINE, lang: null })).toEqual(['C.UTF-8', 'C.UTF-8', 'C.UTF-8'])
  })

  it('a LANG the host gave is kept, on a Mac and on Linux', () => {
    expect(langs({ ...MAC, lang: 'fr_FR.UTF-8' })).toEqual(['fr_FR.UTF-8', 'fr_FR.UTF-8', 'fr_FR.UTF-8'])
    expect(langs({ ...MACHINE, lang: 'en_GB.UTF-8' })).toEqual(['en_GB.UTF-8', 'en_GB.UTF-8', 'en_GB.UTF-8'])
  })
})

describe('remote session: a dropped link', () => {
  it('attaches again from the last byte seen, once, and the replay shows what came meanwhile, each byte once', async () => {
    const sid = remoteSessionId('tab-drop')
    const holder = new FakeHolder(sid, 'tab-drop', store)
    let bridges = 0
    let detachedAtSecond: boolean | null = null
    const ssh = new FakeSsh({
      answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }),
      bridge: () => {
        if (++bridges === 2) {
          // While the link is down the program goes on writing: only the ring has it.
          detachedAtSecond = holder.attached === null
          holder.output('two ')
        }
        return holder.connect()
      },
    })
    const logs: string[] = []
    const t = tab(ssh, 'tab-drop', logs)
    await until('attached', () => holder.attached !== null)
    holder.output('one ')
    await until('first output', () => t.out() === 'one ')
    // The ssh child of the bridge ends (a dropped link).
    const first = ssh.children[1]
    expect(t.pty.linkPid).toBe(first.pid)
    first.kill()
    await until('attached again', () => holder.attaches === 2 && t.out() === 'one two ')
    expect(detachedAtSecond).toBe(true)
    expect(t.pty.linkPid).toBe(ssh.children[2].pid)
    expect(ssh.scripts()).toEqual(['hold', 'bridge', 'bridge'])
    const attaches = holder.requests.filter((r) => r.t === 'term.attach')
    expect(attaches.map((r) => r.from)).toEqual([0, 4])
    expect(logs.some((l) => l.includes('attaching again from 4'))).toBe(true)
    holder.output('three')
    await until('live again', () => t.out() === 'one two three')
    t.pty.kill()
    await t.pty.ended
  })

  // 2.1.3-beta.18 fix round, item 3: the host line's re-attach line, with the
  // tab's local ssh killed (exit -1 on Windows, read unsigned), blamed the
  // helper on the machine. It names the ssh link on this computer now.
  it.each([
    ['ssh killed on Windows (-1, read unsigned)', { code: 4294967295 }, 'ssh exit -1'],
    ['ssh ended by a signal', { code: null, signal: 'SIGKILL' }, 'ssh ended by SIGKILL'],
  ] as const)('%s while the link is down: the re-attach line names the ssh link on this computer', async (_name, cut, end) => {
    const id = `tab-cut-${end.length}`
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    let bridges = 0
    const ssh = new FakeSsh({
      answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }),
      bridge: () => holder.connect(),
      bridgeCut: () => (++bridges === 2 ? { ...cut } : undefined),
    })
    const logs: string[] = []
    const t = tab(ssh, id, logs)
    await until('attached', () => holder.attached !== null)
    ssh.children[1].kill()
    await until('attached again', () => holder.attaches === 2)
    expect(logs.filter((l) => l.includes('is not back yet'))).toEqual([
      `[remote-helper] ${sid}: the link to rocky.lan is not back yet (the ssh link on this computer ended before the session helper answered (${end}))`,
    ])
    t.pty.kill()
    await t.pty.ended
  })

  it('a bridge that finds no holder (exit 3) is not tried again, and the tab ends', async () => {
    const sid = remoteSessionId('tab-gone')
    const holder = new FakeHolder(sid, 'tab-gone', store)
    let bridges = 0
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => (++bridges === 1 ? holder.connect() : null) })
    const t = tab(ssh, 'tab-gone')
    await until('attached', () => holder.attached !== null)
    ssh.children[1].kill()
    await until('the end', () => t.exit() !== null, 6000)
    // One try to come back (it found no holder), then the end's own try: nothing more.
    expect(ssh.scripts().filter((s) => s === 'bridge').length).toBeLessThanOrEqual(3)
    expect(REACH_SCHEDULE.quickMs.reduce((a, b) => a + b, 0)).toBeLessThan(120_000)
  })
})

// 2.1.3-beta.32 (lane L17 step L17.2): the Services overlay keeps a machine
// lost while a tab of it has ended with its link given up on (src/main/helper-health.ts linksGivenUp).
describe('remote session: a link that stays down is noted for the Services overlay', () => {
  const machineOf = (n: string): RemoteMachineRecord => ({ ...MACHINE, did: n.repeat(32) })
  const answerHold = (holder: FakeHolder) => (c: ExecCall): FakeAnswer => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 })

  it('every try failing (the ssh link cannot be made) notes the machine, when it was; its tab ends', async () => {
    const m = machineOf('b')
    const holder = new FakeHolder(remoteSessionId('tab-down'), 'tab-down', store)
    let bridges = 0
    // Every try is cut: the bridge, and the owner's look (list mode) too.
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 255 }), bridge: () => holder.connect(), bridgeCut: () => (++bridges >= 2 ? { code: 255 } : undefined) })
    const logs: string[] = []
    const t = tab(ssh, 'tab-down', logs, m)
    await until('attached', () => holder.attached !== null)
    expect(linksGivenUp().has(m.did)).toBe(false)
    const before = Date.now()
    ssh.children[1].kill()
    await until('the end', () => t.exit() !== null, 6000)
    // The tab's own attach is logged, and the owner says the machine is not reached, once.
    expect(logs.filter((l) => l.includes('is not back yet'))).toHaveLength(1)
    expect(logs.filter((l) => l.includes(`${m.host}: not reached`))).toHaveLength(1)
    expect(ssh.scripts().filter((s) => s === 'list')).toHaveLength(2)
    const at = linksGivenUp().get(m.did)
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at).toBeLessThanOrEqual(Date.now())
  })

  it('a machine that answers with no holder (the session is over there) is not noted: it is reachable', async () => {
    const m = machineOf('c')
    const holder = new FakeHolder(remoteSessionId('tab-over'), 'tab-over', store)
    let bridges = 0
    const ssh = new FakeSsh({ answer: answerHold(holder), bridge: () => (++bridges === 1 ? holder.connect() : null) })
    const t = tab(ssh, 'tab-over', [], m)
    await until('attached', () => holder.attached !== null)
    ssh.children[1].kill()
    await until('the end', () => t.exit() !== null, 6000)
    expect(linksGivenUp().has(m.did)).toBe(false)
  })

  it('a tab closed while it waits to try again is not noted: it is no tab that lost its link', async () => {
    const m = machineOf('d')
    const holder = new FakeHolder(remoteSessionId('tab-shut'), 'tab-shut', store)
    let bridges = 0
    let shut: (() => void) | null = null
    const ssh = new FakeSsh({
      answer: answerHold(holder),
      bridge: () => holder.connect(),
      // The first try to come back fails, and the tab is closed while it waits to make the next.
      bridgeCut: () => {
        if (++bridges === 2) setTimeout(() => shut?.(), 30)
        return bridges >= 2 ? { code: 255 } : undefined
      },
    })
    const logs: string[] = []
    const spec = remoteLaunchSpec(m, { program: m.claudePath!, args: [], env: {} }, {}, '~/work', 100, 30)
    const pty = new RemoteHelperPty({ appPtyId: 'tab-shut', machine: m, installId: INSTALL, runner: ssh, spec, log: (l) => logs.push(l), reach: testReach({ runner: ssh, machine: m, installId: INSTALL, quickMs: [400, 400] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    let exit: number | null = null
    pty.onExit((e) => { exit = e.exitCode })
    shut = () => pty.kill()
    await until('attached', () => holder.attached !== null)
    ssh.children[1].kill()
    await until('the end', () => exit !== null, 6000)
    await new Promise((r) => setTimeout(r, 500))
    expect(logs.filter((l) => l.includes('is not back yet')).length).toBeGreaterThanOrEqual(1)
    expect(linksGivenUp().has(m.did)).toBe(false)
  })

  it('a first link that is never made is not noted: no link was given up', async () => {
    const m = machineOf('e')
    const holder = new FakeHolder(remoteSessionId('tab-first'), 'tab-first', store)
    // The holder is started, and the link to it is never made.
    const ssh = new FakeSsh({ answer: answerHold(holder), bridge: () => holder.connect(), bridgeCut: () => ({ code: 255 }) })
    const t = tab(ssh, 'tab-first', [], m)
    await until('the end', () => t.exit() !== null, 6000)
    await new Promise((r) => setTimeout(r, 100))
    expect(ssh.scripts().filter((s) => s === 'bridge').length).toBeGreaterThanOrEqual(1)
    expect(linksGivenUp().has(m.did)).toBe(false)
  })
})

describe('remote session: the end', () => {
  it('a closed tab sends term.end, and the holder ends', async () => {
    const sid = remoteSessionId('tab-close')
    const holder = new FakeHolder(sid, 'tab-close', store)
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const t = tab(ssh, 'tab-close')
    await until('attached', () => holder.attached !== null)
    t.pty.kill()
    await t.pty.ended
    expect(holder.endsAsked).toBe(1)
    expect(holder.ended).toBe(true)
    expect(t.exit()).not.toBeNull()
  })

  it('a tab closed just as its link drops still ends its holder: the end goes once more, over a link of its own', async () => {
    const sid = remoteSessionId('tab-close-drop')
    const holder = new FakeHolder(sid, 'tab-close-drop', store)
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const logs: string[] = []
    const t = tab(ssh, 'tab-close-drop', logs)
    await until('attached', () => holder.attached !== null)
    // The link's ssh dies and the tab is closed in the same moment: the end
    // sent on the old link goes down with it (a dead ssh carries nothing).
    ssh.children[1].kill()
    t.pty.kill()
    await t.pty.ended
    await until('the holder ended', () => holder.ended)
    expect(holder.endsAsked).toBe(1)
    expect(ssh.scripts()).toEqual(['hold', 'bridge', 'bridge'])
    expect(logs.some((l) => l.includes('the link dropped as the tab closed; its end goes once more on a new link'))).toBe(true)
  })

  it('a tab closed as its link drops, when the end did reach the holder: the second try finds no holder and stops', async () => {
    const sid = remoteSessionId('tab-close-gone')
    const holder = new FakeHolder(sid, 'tab-close-gone', store)
    let bridges = 0
    // The second bridge finds no holder (exit 3): the end had reached it after all.
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => (++bridges === 1 ? holder.connect() : null) })
    const t = tab(ssh, 'tab-close-gone')
    await until('attached', () => holder.attached !== null)
    ssh.children[1].kill()
    t.pty.kill()
    await t.pty.ended
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.scripts()).toEqual(['hold', 'bridge', 'bridge'])
    expect(t.exit()).not.toBeNull()
  })

  it('a holder an earlier run left for the tab\'s session (hold exits 3) is ended first, then a new one starts: never two CLIs on one conversation', async () => {
    const sid = remoteSessionId('tab-left')
    const left = new FakeHolder(sid, 'tab-left', store)
    left.launch = { t: 'term.launch' }
    left.child = 'running'
    const fresh = new FakeHolder(sid, 'tab-left', store)
    let holds = 0
    const ssh = new FakeSsh({
      answer: (c) => {
        if (c.script === 'hold') return ++holds === 1 ? { code: 3, stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n` } : holdAnswer(c, fresh)
        if (c.script === 'list') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n{"v":1,"sessions":[${JSON.stringify(linuxRecord(left))}],"removed":0,"skipped":0}\n` }
        return { code: 1 }
      },
      bridge: (c) => (c.values[0] && left.ended ? fresh.connect() : left.connect()),
    })
    const t = tab(ssh, 'tab-left')
    await until('the new holder attached', () => fresh.attached !== null)
    expect(left.endsAsked).toBe(1)
    expect(left.ended).toBe(true)
    expect(ssh.scripts().slice(0, 4)).toEqual(['hold', 'list', 'bridge', 'hold'])
    t.pty.kill()
    await t.pty.ended
  })

  it('a helper with no bridge mode (exit 2, a usage error) is not tried again: the tab names the exit and ends', async () => {
    const sid = remoteSessionId('tab-no-bridge')
    const holder = new FakeHolder(sid, 'tab-no-bridge', store)
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => null, bridgeExit: 2 })
    const t = tab(ssh, 'tab-no-bridge')
    await until('the end', () => t.exit() !== null)
    expect(t.out()).toContain("the session helper's bridge on rocky.lan exited 2")
    // The start's one try, then the end's one try at term.end: never the back-off.
    expect(ssh.scripts()).toEqual(['hold', 'bridge', 'bridge'])
  })

  it('a launch the holder refuses (the folder is not there) names the folder and the holder\'s words, not "it did not answer", and the holder is ended', async () => {
    const sid = remoteSessionId('tab-refused')
    const holder = new FakeHolder(sid, 'tab-refused', store)
    const ssh = new FakeSsh({
      answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }),
      // Its hello says the session is new; then it refuses the launch.
      bridge: () => { const end = holder.connect(); holder.launch = { t: 'term.launch' }; return end },
    })
    const t = tab(ssh, 'tab-refused')
    await until('the end', () => t.exit() !== null)
    expect(t.out()).toContain('Claude Code could not be started in /home/dev/work on rocky.lan: this holder has launched its session already')
    expect(t.out()).not.toContain('it did not answer')
    await until('the holder ended', () => holder.ended)
    expect(holder.endsAsked).toBe(1)
  })

  it('a helper file that fails its hash check on the host starts nothing: the tab says why and ends', async () => {
    const ssh = new FakeSsh({ answer: (c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} mismatch ${'b'.repeat(64)}\n` }) })
    const t = tab(ssh, 'tab-bad-hash')
    await until('the end', () => t.exit() !== null)
    expect(t.exit()).toBe(1)
    expect(t.out()).toContain('could not start through the session helper on rocky.lan')
    expect(t.out()).toContain('did not pass its hash check (mismatch)')
    expect(ssh.scripts()).toEqual(['hold'])
  })

  // The launcher's first checks (scripts.ts EXISTING, at the
  // start of LAUNCH) refuse before it prints its hash line, in the script's
  // own words. The start read only the hash line, so a ~/.aicc that is not
  // private read as "did not answer". The hash line is still read first.
  it('a launcher that refuses starts nothing: the tab names its reason; a hash line still reads first, and an answer with neither still did not answer', async () => {
    const cases: Array<[string, (c: ExecCall) => FakeAnswer, string]> = [
      ['a refusal', (c) => ({ stdout: `Welcome!\n${result(c.values[0], {}, 'refused aicc-folder-not-private')}` }),
        'rocky.lan did not start the session helper: ~/.aicc there is not a private folder of yours'],
      ['a hash that failed beside a refusal', (c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} mismatch ${'b'.repeat(64)}\n${result(c.values[0], {}, 'refused aicc-folder-not-private')}` }),
        'the session helper file on rocky.lan did not pass its hash check (mismatch)'],
      ['neither', () => ({ stdout: 'Welcome!\n' }),
        'rocky.lan did not answer the session helper (is it still added?)'],
    ]
    for (const [i, [name, answer, why]] of cases.entries()) {
      const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? answer(c) : { code: 1 }) })
      const t = tab(ssh, `tab-launch-refused-${i}`)
      await until('the end', () => t.exit() !== null)
      expect(t.exit(), name).toBe(1)
      expect(t.out(), name).toContain(`could not start through the session helper on rocky.lan: ${why}.`)
      // The note's own next step says to press Check, and the sentence before it does not say it again.
      expect(t.out(), name).toContain(`${why}. Press Check on the Machines page, then Restart.`)
      expect(t.out().match(/press Check/gi), name).toHaveLength(1)
      expect(ssh.scripts(), name).toEqual(['hold'])
    }
  })

  // The bridge exec runs the same launcher. When the folder
  // changed while a tab ran (a link that dropped and came back to a launcher
  // that now refuses), the log named "ended before it answered (exit 0)" and
  // the link was tried again through the whole back-off. A refusal is named,
  // as a start names it, and no new try mends it.
  it('a link that comes back to a launcher that refuses: the log names the refusal and no new try is made', async () => {
    const sid = remoteSessionId('tab-bridge-refused')
    const holder = new FakeHolder(sid, 'tab-bridge-refused', store)
    let bridges = 0
    const ssh = new FakeSsh({
      answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }),
      bridge: () => holder.connect(),
      bridgeRefused: () => (++bridges >= 2 ? 'aicc-folder-not-private' : undefined),
    })
    const logs: string[] = []
    const t = tab(ssh, 'tab-bridge-refused', logs)
    await until('attached', () => holder.attached !== null)
    ssh.children[1].kill()
    await until('the end', () => t.exit() !== null, 6000)
    expect(logs.some((l) => l.includes('the terminal could not be attached again: rocky.lan did not start the session helper: ~/.aicc there is not a private folder of yours'))).toBe(true)
    expect(logs.some((l) => l.includes('ended before it answered'))).toBe(false)
    expect(logs.some((l) => l.includes('is not back yet'))).toBe(false)
    // The first link, the one try to come back (refused), and the end's own try: never the back-off.
    expect(ssh.scripts().filter((s) => s === 'bridge').length).toBe(3)
  })

  it('a bridge whose launcher refuses at a start (the folder changed after the hold) names the refusal, as the start does', async () => {
    const sid = remoteSessionId('tab-bridge-refused-start')
    const holder = new FakeHolder(sid, 'tab-bridge-refused-start', store)
    const ssh = new FakeSsh({
      answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }),
      bridgeRefused: () => 'not-this-install',
    })
    const t = tab(ssh, 'tab-bridge-refused-start')
    await until('the end', () => t.exit() !== null)
    expect(t.out()).toContain("could not start through the session helper on rocky.lan: rocky.lan did not start the session helper: the helper's folder there belongs to another install of the app.")
    expect(t.out()).not.toContain('ended before it answered')
    expect(t.out().match(/press Check/gi)).toHaveLength(1)
    // The start's one try, then the end's one try at term.end: never the back-off.
    expect(ssh.scripts()).toEqual(['hold', 'bridge', 'bridge'])
  })
})

// The remote side of the local start's fix (manager.ts holdFailureReason).
// On a Windows machine whose holders stay inside the ssh logon's job,
// `hold --detach` prints the job note (131 characters) before it waits, so a
// hold that exited with a code was named by the first 200 characters of its
// standard error: the note, then about 68 of the helper's own reason. The
// reason is the first line that is not the note (by its fixed words), cut at
// 200 characters; with no such line, the exit alone.
describe('remote session: a hold that exits with a code', () => {
  const NOTE = "aicc-helper: note: this process's job does not let a process leave it, so the holder runs inside the job and ends when the job does"
  const REASON = 'aicc-helper: the holder (process 4242) did not write its record in 15 seconds: no record file was there when the wait ended; the wait lasted 15003 ms, the longest gap between two checks was 41 ms, the last check began 12 ms before the wait ended'
  const failedHold = (stderr: string) => (c: ExecCall): FakeAnswer => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n`, code: 1, stderr } : { code: 1 })

  it('names the helper\'s own reason, not the job note printed before it, cut at 200 characters', async () => {
    expect(REASON.length).toBeGreaterThan(200)
    const t = tab(new FakeSsh({ answer: failedHold(`${NOTE}\r\n${REASON}\r\n`) }), 'tab-hold-job-note')
    await until('the end', () => t.exit() !== null)
    expect(t.out()).toContain(`could not start through the session helper on rocky.lan: the session helper on rocky.lan could not start a holder (exit 1: ${REASON.slice(0, 200)}).`)
    expect(t.out()).not.toContain('job does not let a process leave it')
  })

  it('a hold whose only words were the job note is named by its exit alone', async () => {
    const t = tab(new FakeSsh({ answer: failedHold(`${NOTE}\r\n`) }), 'tab-hold-only-note')
    await until('the end', () => t.exit() !== null)
    expect(t.out()).toContain('could not start through the session helper on rocky.lan: the session helper on rocky.lan could not start a holder (exit 1).')
    expect(t.out()).not.toContain('job does not let a process leave it')
  })
})

describe('remote session: a long typed line', () => {
  it('a line longer than 64 characters and its Enter are typed as they are, in one write (2.1.3-beta.18 section 3.2)', async () => {
    const sid = remoteSessionId('tab-image')
    const holder = new FakeHolder(sid, 'tab-image', store)
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const t = tab(ssh, 'tab-image')
    await until('attached', () => holder.attached !== null)
    // A one-line request of the kind the app types for a user, about 175 characters.
    const request = `${'Please read the second paragraph of the report and list every figure it quotes, with the page each one is on, one per line, then say which of them disagree. '.slice(0, 160)}\r`
    t.pty.write(request)
    await until('typed', () => Buffer.concat(holder.input).toString() === request)
    expect(t.out()).not.toMatch(/nothing was typed/)
    t.pty.kill()
    await t.pty.ended
  })
})

// Found by the beta.17 final-head review: an ssh that could not be started
// was named nowhere, and the error its start got went to no log, so a blocked
// ssh.exe could not be told from a missing one.
describe('remote session: no ssh on this computer', () => {
  const noSsh = () => { throw new Error('ssh was not found in a folder PATH names (ssh.exe).') }
  const line = '[remote-helper] rocky.lan: ssh could not be started on this computer: ssh was not found in a folder PATH names (ssh.exe).'

  it('a tab start says so in its note, logs the error ssh\'s start got, and starts nothing', async () => {
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
    ssh.sshPath = noSsh
    const logs: string[] = []
    const t = tab(ssh, 'tab-no-ssh', logs)
    await until('the end', () => t.exit() !== null)
    expect(t.out()).toContain('could not start through the session helper on rocky.lan: rocky.lan could not be reached: ssh could not be started on this computer')
    expect(logs).toContain(line)
    expect(ssh.calls).toHaveLength(0)
  })

  it('a reconnect (the bridge exec) logs the error ssh\'s start got', async () => {
    const sid = remoteSessionId('tab-no-ssh-again')
    const holder = new FakeHolder(sid, 'tab-no-ssh-again', store)
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const logs: string[] = []
    const t = tab(ssh, 'tab-no-ssh-again', logs)
    await until('attached', () => holder.attached !== null)
    ssh.sshPath = noSsh
    ssh.children[1].kill()
    await until('the log line', () => logs.includes(line))
    expect(ssh.scripts()).toEqual(['hold', 'bridge'])
    t.pty.kill()
    await t.pty.ended
  })
})

// 2.1.3-beta.42 (PARI42 PR 8, review): a holder from before the limits read cannot be asked over its connection; only then is the
// installed helper's field mode asked for the same object, once per start, after the attach and never held for. A holder that offers
// `limits` costs no ssh call of its own: its connection asks (machine-limits.ts).
describe('remote session: the machine\'s copy of the limits and an older holder', () => {
  const NEWER: RemoteMachineRecord = { ...MACHINE, helper: { version: '0.5.0', sha256: SHA, folder: `0.5.0-${SHA.slice(0, 12)}` } }
  const REPORT = { now: 1766368800000, copy: null, account: { uuid: 'u1', email: 'dev@example.com' } }

  function started(id: string, caps: string[] | null, machine: RemoteMachineRecord = NEWER) {
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    if (caps) holder.caps = caps
    const asked: string[] = []
    const got: unknown[] = []
    const ssh: FakeSsh = new FakeSsh({
      answer: (c) => {
        if (c.script === 'hold') return holdAnswer(c, holder)
        if (c.script === 'reads' || c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(c.values[0], {}) }
        if (c.script !== 'field') return { code: 1 }
        asked.push(`${c.values[6]} after ${ssh.scripts().includes('bridge') ? 'the bridge' : 'nothing'}`)
        const printed = c.values[6] === 'usageLimits' ? `${JSON.stringify(REPORT)}\n` : ''
        return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${printed}` }
      },
      bridge: () => holder.connect(),
    })
    const deps: RemoteSignalDeps = {
      toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {},
      limits: (_id, report) => { got.push(report) },
    }
    const plan = remoteLaunchOf(claudeRemoteLaunch, machine, { ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false } }, null, () => true, sid, 100, 30)
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: INSTALL, runner: ssh, spec: plan.spec, plan, signals: deps, log: () => {}, reach: testReach({ runner: ssh, machine, installId: INSTALL, quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    pty.onData(() => {})
    const copyAsks = () => asked.filter((a) => a.startsWith('usageLimits'))
    return { pty, holder, ssh, got, copyAsks }
  }

  it('an older holder: the installed helper is asked once, after the attach, and the answer reaches the tab', async () => {
    const t = started('tab-copy-old', null)
    await until('the copy', () => t.got.length === 1)
    expect(t.copyAsks()).toEqual(['usageLimits after the bridge'])
    expect(t.got).toEqual([REPORT])
    // A new link attaches again and asks no more.
    t.ssh.children[t.ssh.scripts().indexOf('bridge')].kill()
    await until('attached again', () => t.holder.attaches === 2)
    await new Promise((r) => setTimeout(r, 30))
    expect(t.copyAsks()).toHaveLength(1)
    t.pty.kill()
    await t.pty.ended
  })

  it('a holder that offers the limits read costs no ssh call for the copy', async () => {
    const t = started('tab-copy-new', ['core', 'local', 'hooks', 'mcp', 'limits'])
    await until('attached', () => t.holder.attached !== null)
    await new Promise((r) => setTimeout(r, 30))
    expect(t.copyAsks()).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })

  it('an installed helper from before the limits read is not asked', async () => {
    const t = started('tab-copy-none', null, MACHINE)
    await until('attached', () => t.holder.attached !== null)
    await new Promise((r) => setTimeout(r, 30))
    expect(t.copyAsks()).toEqual([])
    t.pty.kill()
    await t.pty.ended
  })
})

// 2.1.3-beta.42 (PARI42 PR 8, review): how the CLI on the machine is signed in is one more ssh call at a start, and no start waits
// for it. Its answer is handed over when it lands, after the account, to a start that stands; a start that failed and a tab that
// closed drop it.
describe('remote session: the read of how the CLI is signed in holds no start', () => {
  const NEWER: RemoteMachineRecord = { ...MACHINE, helper: { version: '0.5.0', sha256: SHA, folder: `0.5.0-${SHA.slice(0, 12)}` } }
  const via = { ...claudeRemoteLaunch, limitsCopyFile: undefined, signInMethodField: () => ({ file: '.tool/sign-in.json', key: 'signIn.method' }) }
  const METHOD = (c: ExecCall): boolean => c.script === 'field' && c.values[6] === 'signIn.method'

  function started(id: string, opts: { holdFails?: boolean; answersAtOnce?: boolean } = {}) {
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    const told: string[] = []
    const ssh: FakeSsh = new FakeSsh({
      answer: (c) => {
        if (c.script === 'hold') return opts.holdFails ? { code: 1 } : holdAnswer(c, holder)
        if (c.script === 'reads' || c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(c.values[0], {}) }
        if (c.script !== 'field') return { code: 1 }
        return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${c.values[6] === 'signIn.method' ? 'apiKey' : 'dev@example.com'}\n` }
      },
      hang: (c) => METHOD(c) && opts.answersAtOnce !== true,
      bridge: () => holder.connect(),
    })
    const deps: RemoteSignalDeps = {
      toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {},
      account: () => { told.push('account') },
      signInMethod: (_id, method) => { told.push(`method ${method}`) },
    }
    const plan = remoteLaunchOf(via, NEWER, { ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false } }, null, () => true, sid, 100, 30)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: NEWER, installId: INSTALL, runner: ssh, spec: plan.spec, plan, signals: deps, log: () => {}, reach: testReach({ runner: ssh, machine: NEWER, installId: INSTALL, quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    let out = ''
    pty.onData((d) => { out += d })
    /** The hanging read's ssh prints the word and ends. */
    const answer = (): void => {
      const i = ssh.calls.findIndex(METHOD)
      ssh.children[i].stdout.write(`AICC-HASH ${ssh.calls[i].values[0]} ok ${SHA}\napiKey\n`)
      ssh.children[i].finishAfterOutput(0)
    }
    return { pty, holder, ssh, told, answer, out: () => out }
  }

  const soon = (): Promise<void> => new Promise((r) => setTimeout(r, 80))

  it('a read that never answers does not hold the start, and its answer is handed over when it lands, after the account', async () => {
    const t = started('tab-method-late')
    await until('attached', () => t.holder.attached !== null)
    expect(t.told).toEqual(['account'])
    t.answer()
    await until('the word', () => t.told.length === 2)
    expect(t.told).toEqual(['account', 'method apiKey'])
    t.pty.kill()
    await t.pty.ended
  })

  it('an answer that lands after the tab closed is dropped', async () => {
    const t = started('tab-method-closed')
    await until('attached', () => t.holder.attached !== null)
    t.pty.kill()
    await t.pty.ended
    t.answer()
    await soon()
    expect(t.told).toEqual(['account'])
  })

  it.each([
    ['that answered before the start failed', true],
    ['that answers after it failed', false],
  ])('a start that failed drops the answer of a read %s', async (_name, answersAtOnce) => {
    const t = started(`tab-method-failed-${String(answersAtOnce)}`, { holdFails: true, answersAtOnce })
    await until('the failed start', () => t.out().includes('could not'))
    if (!answersAtOnce) t.answer()
    await soon()
    expect(t.told).toEqual(['account'])
    t.pty.kill()
    await t.pty.ended
  })
})

// #925: a launch refused over its folder says that and what helps, in place of the system's words. A newer holder names the
// reason in fixed words; an older one gives the system's words alone, and the note claims only what their number can mean.
describe('remote session: a folder that is not there', () => {
  const FOLDER = '/home/dev/work'
  const CONFIG = 'under Folder in the config, and start it again.'
  const MAKE = `Make the folder there, then press Restart. Or close this tab, choose another folder ${CONFIG}`
  const either = `Claude Code was not started on Rocky: the folder ${FOLDER} or the program is not there. If the folder is missing, make it there, then press Restart. If it is there, press Check on the Machines page, then Restart.`

  async function refused(id: string, words: string, o: { machine?: RemoteMachineRecord; path?: string } = {}) {
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launchRefusals.push({ code: 'io', text: `${HOLDER_LAUNCH_FAILED}: ${words}` })
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'hold' ? holdAnswer(c, holder) : { code: 1 }), bridge: () => holder.connect() })
    const logs: string[] = []
    const t = tab(ssh, id, logs, o.machine, o.path)
    await until('the end', () => t.exit() !== null)
    await until('the holder ended', () => holder.ended)
    return { t, logs, holder }
  }

  it.each([
    ['missing', 'the folder is not there: No such file or directory (os error 2)', `The folder ${FOLDER} is not on Rocky, so Claude Code was not started. ${MAKE}`],
    ['a file', 'the folder is a file: Not a directory (os error 20)', `${FOLDER} on Rocky is a file, not a folder, so Claude Code was not started. Close this tab, choose a folder ${CONFIG}`],
    ['closed', 'the folder cannot be opened: Permission denied (os error 13)', `The folder ${FOLDER} on Rocky cannot be opened (no permission), so Claude Code was not started. Give dev access to it there, then press Restart. Or close this tab, choose another folder ${CONFIG}`],
    ['an older helper, error 2', 'No such file or directory (os error 2)', either],
    ['an older helper, error 20', 'Not a directory (os error 20)', either],
  ])('%s: the tab says it in one plain note, and nothing of the system\'s words', async (name, words, note) => {
    const { t, logs, holder } = await refused(`tab-folder-${name.replace(/[^a-z0-9]+/g, '-')}`, words)
    expect(t.out()).toContain(`[${note}]`)
    expect(t.out()).not.toContain('could not start')
    expect(t.out()).not.toContain('rocky.lan')
    expect(t.out()).not.toContain('session it keeps')
    expect(t.out().includes('Machines page')).toBe(name.startsWith('an older helper'))
    // The folder is the tab's to show, not the log's.
    expect(logs.join('\n')).not.toContain(FOLDER)
    expect(holder.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
  })

  // The helper's words for a missing program only say that the folder is fine: they are not shown.
  it.each([
    ['the program is not there: No such file or directory (os error 2)', 'No such file or directory (os error 2)'],
    ['Permission denied (os error 13)', 'Permission denied (os error 13)'],
    ['Text file busy (os error 26)', 'Text file busy (os error 26)'],
  ])('%s: the note is as it was', async (words, shown) => {
    const { t } = await refused(`tab-program-${words.replace(/[^0-9]+/g, '')}-${words.length}`, words)
    expect(t.out()).toContain(`[This tab could not start through the session helper on rocky.lan: Claude Code could not be started in ${FOLDER} on rocky.lan: ${HOLDER_LAUNCH_FAILED}: ${shown}. Press Check on the Machines page, then Restart.]`)
  })

  it('a launch in the home folder keeps the note it had: no folder of the config\'s is at fault', async () => {
    const words = 'No such file or directory (os error 2)'
    const { t } = await refused('tab-folder-home', words, { path: '~' })
    expect(t.out()).toContain(`Claude Code could not be started in /home/dev on rocky.lan: ${HOLDER_LAUNCH_FAILED}: ${words}. Press Check`)
    expect(t.out()).not.toContain('or the program')
  })

  it('the machine is named as the app names it and the folder shown, both cleaned; by its host where it has no name', async () => {
    const words = 'the folder is not there: No such file or directory (os error 2)'
    const named = await refused('tab-folder-label', words, { machine: { ...MACHINE, label: 'Ro\u202Ecky' } })
    expect(named.t.out()).toContain('is not on Ro cky, so')
    const bare = await refused('tab-folder-host', words, { machine: { ...MACHINE, label: '' } })
    expect(bare.t.out()).toContain('is not on rocky.lan, so')
    // The folder holds the machine's own home path, so it is cleaned too.
    const home = await refused('tab-folder-odd-home', words, { machine: { ...MACHINE, home: '/home/d\u202Eev' } })
    expect(home.t.out()).toContain('The folder /home/d ev/work is not on Rocky, so')
    expect(home.t.out()).not.toContain('\u202E')
  })

  // The words are the helper's: the two sides hold the same ones (helper/src/pty/mod.rs start_failure).
  it('the fixed words are the ones the helper writes', () => {
    const rust = fs.readFileSync(path.resolve(__dirname, '../../../helper/src/pty/mod.rs'), 'utf8')
    for (const [name, words] of [['FOLDER_MISSING', FOLDER_MISSING], ['FOLDER_IS_FILE', FOLDER_IS_FILE], ['FOLDER_CLOSED', FOLDER_CLOSED], ['PROGRAM_MISSING', PROGRAM_MISSING]]) {
      expect(rust, name).toContain(`const ${name}: &str = "${words}";`)
    }
    expect(rust).toContain('format!("{words}: {e}")')
  })
})
