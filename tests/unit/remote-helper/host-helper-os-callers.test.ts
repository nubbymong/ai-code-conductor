/**
 * 2.1.3-beta.30 (plan lane L1, gap W7): the places that read a holder's
 * record or a listing from a machine, or check a launch for it, ask the
 * machine's record which of the protocol's rules hold there
 * (host-flavour.ts hostHelperOs) instead of naming the Unix rules. For every
 * record before this beta (no flavour) the answer is the Unix rules, as
 * before; a Windows record gets the Windows rules.
 *
 * - The source: none of the call shapes W7 removed is left in
 *   src/main/remote-helper (a protocol reader or launch check handed `'unix'`,
 *   or `os: 'unix'`), and each of the six places calls hostHelperOs. A later
 *   lane may still compare a record's answer with `'unix'`, or quote the word
 *   in a comment: only those shapes are refused.
 * - One of them run (kept.ts listKept): a POSIX record reads a listing whose
 *   holders answer on Unix sockets, as before; a Windows record refuses that
 *   listing and reads one whose holders answer on named pipes.
 *
 * PURE: the source tree, and listKept over a fake ssh.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { listKept } from '../../../src/main/remote-helper/kept'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeWindowsSsh } from './fake-ssh-windows'

const DIR = resolve(__dirname, '..', '..', '..', 'src', 'main', 'remote-helper')
const read = (name: string) => readFileSync(join(DIR, name), 'utf8')

/** The lines of `text` that hand the Unix rules to the protocol by name, the shapes W7 removed: a reader or the
 *  launch check called with `'unix'` as its last argument (`readListing(line, 'unix')`), or `os: 'unix'`. Comment
 *  lines, and a comparison such as `hostHelperOs(m) === 'unix'`, are not those shapes. */
function unixByName(text: string): number[] {
  const hits: number[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) return
    if (/\b(?:readListing|readRecord|checkLaunch)\(.*,\s*'unix'\s*\)/.test(line) || /\bos:\s*'unix'/.test(line)) hits.push(i + 1)
  })
  return hits
}

describe('unixByName, the shapes the source guard refuses', () => {
  it('flags each call shape the six places had before this beta', () => {
    for (const line of [
      "held = line ? readRecord(JSON.parse(line), 'unix') : null",
      "const listing = line ? readListing(line, 'unix') : null",
      "        os: 'unix',",
      "const problem = checkLaunch(spec, 'unix')",
      "readListing(line,'unix' )",
    ]) expect(unixByName(line), line).toEqual([1])
  })

  it('leaves a comparison with the word, a comment that quotes it, and the answer of hostHelperOs alone', () => {
    for (const line of [
      "if (hostHelperOs(m) === 'unix') return",
      "const rules: 'unix' | 'windows' = hostHelperOs(m)",
      "  // readListing(line, 'unix') was the call before W7",
      "   * a Windows record: os: 'unix' is not its protocol",
      "/* readRecord(x, 'unix') */",
      "readListing(line, hostHelperOs(m))",
    ]) expect(unixByName(line), line).toEqual([])
  })
})

describe('the protocol\'s rules on a machine come from its record', () => {
  it('no reader or launch check in src/main/remote-helper is handed \'unix\' by name any more', () => {
    const found: string[] = []
    for (const f of readdirSync(DIR).filter((n) => n.endsWith('.ts'))) {
      for (const n of unixByName(read(f))) found.push(`${f}:${n}`)
    }
    expect(found).toEqual([])
    expect(read('host-flavour.ts')).toContain("'unix'")
  })

  it('each of the six places asks hostHelperOs, with the record it has', () => {
    const session = read('session.ts')
    expect(session).toContain('readRecord(JSON.parse(line), hostHelperOs(this.o.machine))')
    expect(session).toContain('readListing(line, hostHelperOs(this.o.machine))')
    expect(session).toContain('os: hostHelperOs(this.o.machine),')
    expect(session).toContain('checkLaunch(spec, hostHelperOs(o.machine))')
    expect(read('kept.ts')).toContain('readListing(line, hostHelperOs(m))')
    expect(read('machines.ts')).toContain('readListing(line, hostHelperOs(m))')
  })
})

describe('kept.ts listKept, one of the six, run', () => {
  const SHA = 'a'.repeat(64)
  const SID = 'rm0123456789abcdef0123456789abcd'
  const LINUX: RemoteMachineRecord = {
    did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
    os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null,
    path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  }
  const WINDOWS: RemoteMachineRecord = {
    ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, path: '',
    flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows',
  }
  const holder = (endpoint: string) => ({
    v: 1, session: SID, label: 'tab-1', pid: 4242, endpoint, nonce: '0123456789abcdef0123456789abcdef',
    helper: '0.1.0', started: 1, away: 120, attached: false, child: 'running', code: null,
  })
  const SOCKET = holder(`/tmp/aicc-1000/${SID}-0123456789abcdef.sock`)
  const PIPE = holder(`\\\\.\\pipe\\aicc-helper-${SID}-0123456789abcdef0123456789abcdef`)
  const lister = (sessions: unknown[]) => new FakeWindowsSsh({
    answer: (c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` } : { code: 1 }),
  })
  const list = (m: RemoteMachineRecord, sessions: unknown[]) => listKept({ runner: lister(sessions), installId: 'f'.repeat(32), log: () => {} }, m)

  it('a POSIX record reads a listing of Unix sockets, as before, and refuses one of named pipes', async () => {
    expect(await list(LINUX, [SOCKET])).toMatchObject({ ok: true, sessions: [{ session: SID, endpoint: SOCKET.endpoint }] })
    expect(await list(LINUX, [PIPE])).toEqual({ ok: false, why: 'the session helper on box.lan did not list its sessions' })
  })

  it('a Windows record reads a listing of named pipes, and refuses one of Unix sockets', async () => {
    expect(await list(WINDOWS, [PIPE])).toMatchObject({ ok: true, sessions: [{ session: SID, endpoint: PIPE.endpoint }] })
    expect(await list(WINDOWS, [SOCKET])).toEqual({ ok: false, why: 'the session helper on box.lan did not list its sessions' })
  })
})
