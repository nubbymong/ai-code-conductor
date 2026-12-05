/**
 * 2.1.3-beta.30 (plan step L6.6; planning #492): a Windows machine keeps a
 * session through a quit and attaches to it again by its record's job
 * reading (its last Check: machines.ts logoutCleanUp), and a hold whose own
 * reading (`AICC-JOB inside|outside` on its exec's standard error, helper
 * detach.rs job_line) disagrees with the record ends that start, says Press
 * Check, and tells the app the reading (session.ts jobReadingChange,
 * RemoteSessionOptions.onJobReading).
 *
 * - The route: `left` keeps an SSH Persistent tab until it is ended; `stayed`,
 *   or no reading, starts every tab from an exec kept open and keeps none.
 * - The reading's reader and the comparison, as text.
 * - A tab on a Windows machine: a reading that agrees launches; one that
 *   disagrees ends the holder it made, launches nothing and tells the app;
 *   a kept session found for the tab is attached to, nothing launched, every
 *   exec from the Windows table.
 *
 * PURE: route.ts's rules, and a fake ssh that answers either table
 * (fake-ssh-windows.ts) with a fake holder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteHelperPty, holdJobReading, jobReadingChange, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import { launchHash, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { routeSshTab } from '../../../src/main/remote-helper/route'
import type { WindowsJobReading } from '../../../src/main/remote-helper/host-flavour'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import type { ExecCall, FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', logind: undefined,
  shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '',
  helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const STAYED: RemoteMachineRecord = { ...WINDOWS, jobReading: 'stayed' }
const { jobReading: _none, ...UNREAD } = WINDOWS
const PLAIN: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
const PERSISTENT: SSHOptions = { ...PLAIN, detachable: undefined }
const INSTALL = 'f'.repeat(32)
const CLI = { program: 'C:\\Users\\ops\\.local\\bin\\claude.exe', args: [], env: {} }

describe('the route: a Windows machine keeps a session through a quit by its record\'s job reading', () => {
  const route = (machine: RemoteMachineRecord, ssh: SSHOptions) => routeSshTab({ platform: 'win32', switchOn: true, ssh, shellOnly: false, machine, bundledSha256: () => SHA })

  it('left: an SSH Persistent tab is kept until it is ended (re-attached after a quit); any other tab is held by the away clock', () => {
    expect(route(WINDOWS, PERSISTENT)).toEqual({ via: 'helper', machine: WINDOWS, kind: 'until-ended' })
    expect(route(WINDOWS, PLAIN)).toEqual({ via: 'helper', machine: WINDOWS, kind: 'away' })
  })

  it('stayed, or no reading: every tab starts from an exec kept open, and an SSH Persistent tab is not kept', () => {
    for (const m of [STAYED, UNREAD as RemoteMachineRecord]) {
      expect(route(m, PERSISTENT), m.jobReading ?? 'none').toEqual({ via: 'helper', machine: m, kind: 'away', anchored: true, noReattach: true })
      expect(route(m, PLAIN), m.jobReading ?? 'none').toEqual({ via: 'helper', machine: m, kind: 'away', anchored: true })
    }
  })
})

describe('holdJobReading and jobReadingChange: a hold\'s own reading against the record\'s', () => {
  it('the last whole `AICC-JOB inside|outside` line, as a record keeps it; nothing else reads', () => {
    expect(holdJobReading('AICC-JOB outside\n')).toBe('left')
    expect(holdJobReading('aicc-helper: note: ...\r\nAICC-JOB inside\r\n')).toBe('stayed')
    expect(holdJobReading('AICC-JOB inside\nAICC-JOB outside')).toBe('left')
    for (const none of ['', 'AICC-JOB', 'AICC-JOB left', ' AICC-JOB outside', 'AICC-JOB outside now', 'x AICC-JOB inside', 'aicc-job outside']) expect(holdJobReading(none), JSON.stringify(none)).toBeUndefined()
  })

  it('a reading that agrees, none, or a POSIX machine: no change', () => {
    expect(jobReadingChange(WINDOWS, 'AICC-JOB outside\n')).toBeNull()
    expect(jobReadingChange(STAYED, 'AICC-JOB inside\n')).toBeNull()
    expect(jobReadingChange(UNREAD, 'AICC-JOB inside\n')).toBeNull()
    expect(jobReadingChange(WINDOWS, '')).toBeNull()
    for (const job of ['AICC-JOB inside\n', 'AICC-JOB outside\n']) expect(jobReadingChange(LINUX, job), job).toBeNull()
  })

  it('one that disagrees: the reading, and the sentence the start ends with', () => {
    expect(jobReadingChange(WINDOWS, 'AICC-JOB inside\n')).toEqual({ reading: 'stayed', why: 'the session helper on win.lan reads that a session there now ends with the connection that started it, where its last Check read that it outlives it, so the session started for this tab was ended' })
    expect(jobReadingChange(STAYED, 'AICC-JOB outside\n')).toEqual({ reading: 'left', why: 'the session helper on win.lan reads that a session there now outlives the connection that started it, where its last Check read that it does not, so the session started for this tab was ended' })
    expect(jobReadingChange(UNREAD, 'AICC-JOB outside\n')).toEqual({ reading: 'left', why: 'the session helper on win.lan reads that a session there now outlives the connection that started it, where its last Check did not read that, so the session started for this tab was ended' })
  })
})

describe('a tab on a Windows machine: the hold\'s reading, and a session kept through a quit', () => {
  let store: string
  beforeAll(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-win-job-')) })
  afterAll(() => { fs.rmSync(store, { recursive: true, force: true }) })
  const until = async (what: string, ok: () => boolean, ms = 4000): Promise<void> => {
    const start = Date.now()
    while (!ok()) {
      if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  const pipeOf = (sid: string) => `\\\\.\\pipe\\aicc-helper-${sid}-${'0123456789abcdef'.repeat(2)}`

  /** A start on `m`: its hold answers with `job` on standard error. (An
   *  anchored hold's exec answers once its record is out and stays open, so
   *  its reading is read only when it came with the record: the one shape
   *  it can then disagree in, `outside`, still holds the session.) */
  function start(m: RemoteMachineRecord, id: string, o: { job?: string; kind?: 'away' | 'until-ended'; kept?: boolean }) {
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    // A session kept from an earlier run: its CLI was launched then.
    if (o.kept) holder.launch = { t: 'term.launch' }
    const kept = o.kind === 'until-ended' ? { away: null, lifetime: 'until-ended' as const } : {}
    const record = (): HolderRecord => ({ ...holder.record(), endpoint: pipeOf(sid), ...kept, ...(o.kept ? { child: 'running' as const } : {}) })
    const hash = (c: ExecCall) => `AICC-HASH ${c.values[0]} ok ${SHA}\n`
    const answer = (c: ExecCall): FakeAnswer => {
      if (c.script === 'hold') return o.kept ? { stdout: hash(c), code: 3 } : { stdout: `${hash(c)}${JSON.stringify(record())}\n`, stderr: o.job ?? '' }
      if (c.script === 'list') return { stdout: `${hash(c)}${JSON.stringify({ v: 1, sessions: o.kept ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      return { code: 0 }
    }
    const ssh = new FakeWindowsSsh({ answer, bridge: () => holder.connect() })
    const told: WindowsJobReading[] = []
    const logs: string[] = []
    const spec = remoteLaunchSpec(m, CLI, {}, undefined, 80, 24)
    const pty = new RemoteHelperPty({
      appPtyId: id, machine: m, installId: INSTALL, runner: ssh, spec, log: (l) => logs.push(l), reconnectDelaysMs: [10], sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      ...(o.kind ? { kind: o.kind } : {}), onJobReading: (r) => told.push(r),
    })
    let out = ''
    pty.onData((d) => { out += d })
    const launches = () => holder.requests.filter((r) => r.t === 'term.launch')
    return { ssh, holder, pty, told, logs, out: () => out, launches }
  }

  it('a reading that agrees with the record: the CLI launches, the app is told nothing', async () => {
    const t = start(WINDOWS, 'win-job-agrees', { job: 'AICC-JOB outside\r\n', kind: 'until-ended' })
    await until('the launch', () => t.holder.launch !== null)
    expect(t.told).toEqual([])
    expect(t.holder.endsAsked).toBe(0)
    t.pty.kill()
    await t.pty.ended
  })

  it('left in the record, inside by the hold: its holder is ended, nothing launches, the app is told `stayed`, the tab says why and Press Check', async () => {
    const t = start(WINDOWS, 'win-job-inside', { job: 'aicc-helper: note: this process\'s job does not let a process leave it\nAICC-JOB inside\n', kind: 'until-ended' })
    await until('the note', () => t.out().includes('Press Check on the Machines page'))
    expect(t.launches()).toEqual([])
    expect(t.holder.endsAsked).toBe(1)
    expect(t.told).toEqual(['stayed'])
    expect(t.out()).toContain('This tab could not start through the session helper on win.lan: the session helper on win.lan reads that a session there now ends with the connection that started it, where its last Check read that it outlives it, so the session started for this tab was ended. Press Check on the Machines page')
    expect(t.logs.join('\n')).toContain('the job reading of its hold on win.lan is stayed, not the record\'s (left)')
    t.pty.kill()
  })

  it('no reading in the record, outside by the hold: the same, the app told `left`', async () => {
    const t = start(UNREAD as RemoteMachineRecord, 'win-job-outside', { job: 'AICC-JOB outside\n' })
    await until('the note', () => t.out().includes('Press Check on the Machines page'))
    expect(t.launches()).toEqual([])
    expect(t.holder.endsAsked).toBe(1)
    expect(t.told).toEqual(['left'])
    expect(t.out()).toContain('where its last Check did not read that, so the session started for this tab was ended.')
    t.pty.kill()
  })

  it('a session kept for the tab (a quit, an update): attached to, nothing launched, every exec from the Windows table with its launch hash', async () => {
    const t = start(WINDOWS, 'win-job-kept', { kind: 'until-ended', kept: true })
    await until('attached', () => t.holder.attached !== null)
    expect(t.launches()).toEqual([])
    expect(t.ssh.calls.map((c) => c.script)).toEqual(['hold', 'list', 'bridge'])
    expect(t.ssh.windows).toEqual([true, true, true])
    for (const c of t.ssh.calls) expect(c.values[4], c.script).toBe(launchHash(WINDOWS))
    expect(t.logs.join('\n')).toContain('a session kept for this tab runs on win.lan; attaching to it, nothing is launched')
    t.pty.kill()
  })
})
