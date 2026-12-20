/**
 * 2.1.3-beta.30 (plan step L5.7; L5's hand-off 4): a tab's words for an
 * exec's end that no remote command gives (session.ts localEndWords) read
 * all of what ssh-exec.ts localSshEnd reads: its signal and, on a Windows
 * machine, its status reading. A Windows exec that ended outside 0 to 255
 * with no status line may have been ended by the machine's own shell, so
 * its words say either side, never "the ssh link on this computer" alone:
 * the bridge's end before its hello, and the anchored hold's exec's end.
 *
 * PURE: localEndWords as text, and a fake ssh that answers either table
 * (fake-ssh-windows.ts) with a fake holder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteHelperPty, localEndWords, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { ANCHOR_HELD } from '../../../src/main/remote-helper/scripts'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from '../main/session-helper-fake-holder'
import type { ExecCall, FakeAnswer } from './fake-ssh'
import { testReach } from './reach-fixtures'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const WINDOWS: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'win.lan', port: 22, user: 'ops', label: 'Win', addedAt: 1,
  os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '', lang: null,
  helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  check: { at: 1, ok: true }, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'stayed',
}
/** Windows' -1 (a process ended by force), as ssh's exit status reads it. */
const FORCED = 4294967295
const EITHER = 'exit -1 from ssh on this computer or the machine\'s own shell'

describe('localEndWords: an end no remote command gives, in a tab\'s words', () => {
  it('a remote command\'s exit: none', () => {
    expect(localEndWords({ code: 0 })).toBeNull()
    expect(localEndWords({ code: 255 })).toBeNull()
    expect(localEndWords({ code: 3, windowsStatus: { carrier: 'stderr', line: null, ssh: 3 } })).toBeNull()
    expect(localEndWords({ code: null })).toBeNull()
  })

  it('ssh on this computer: a signal, or an exit outside 0 to 255 on a POSIX machine or with a Windows status line', () => {
    expect(localEndWords({ code: null, signal: 'SIGTERM' })).toBe('the ssh link on this computer ended: ssh ended by SIGTERM')
    expect(localEndWords({ code: FORCED })).toBe('the ssh link on this computer ended: ssh exit -1')
    expect(localEndWords({ code: FORCED, windowsStatus: { carrier: 'stderr', line: 7, ssh: FORCED } })).toBe('the ssh link on this computer ended: ssh exit -1')
    expect(localEndWords({ code: null, signal: 'SIGKILL', windowsStatus: { carrier: 'stderr', line: null, ssh: null } })).toBe('the ssh link on this computer ended: ssh ended by SIGKILL')
  })

  it('a Windows exec with no status line: either side, as localSshEnd words it', () => {
    expect(localEndWords({ code: FORCED, windowsStatus: { carrier: 'stderr', line: null, ssh: FORCED } })).toBe(EITHER)
  })
})

describe('a tab on a Windows machine whose exec ends outside 0 to 255 with no status line', () => {
  let store: string
  beforeAll(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-win-end-')) })
  afterAll(() => { fs.rmSync(store, { recursive: true, force: true }) })
  const until = async (what: string, ok: () => boolean, ms = 4000): Promise<void> => {
    const start = Date.now()
    while (!ok()) {
      if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  const pipeOf = (sid: string) => `\\\\.\\pipe\\aicc-helper-${sid}-${'0123456789abcdef'.repeat(2)}`

  it('the bridge, before its hello: its words name either side', async () => {
    const id = 'win-end-bridge'
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    const hold = (c: ExecCall): FakeAnswer => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: pipeOf(sid) } satisfies HolderRecord)}\n` })
    const ssh = new FakeWindowsSsh({
      answer: (c) => (c.script === 'hold' ? hold(c) : { code: 0 }),
      // The bridge's launcher answered, then its exec ended with Windows' -1 and no status line.
      bridge: (_c, child) => { child.stderr.end(); return null },
      bridgeExit: FORCED,
    })
    const logs: string[] = []
    const pty = new RemoteHelperPty({ appPtyId: id, machine: WINDOWS, installId: 'f'.repeat(32), runner: ssh, spec: remoteLaunchSpec(WINDOWS, { program: WINDOWS.claudePath!, args: [], env: {} }, {}, undefined, 80, 24), log: (l) => logs.push(l), reach: testReach({ runner: ssh, machine: WINDOWS, installId: 'f'.repeat(32), quickMs: [10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    await until('the bridge\'s end named', () => logs.some((l) => l.includes(EITHER)))
    const said = logs.join('\n')
    expect(said).toContain(`(${EITHER})`)
    expect(said).not.toContain('the ssh link on this computer ended')
    pty.kill()
  })

  it('the anchored hold\'s exec: the connection that holds the session ended, by either side', async () => {
    const id = 'win-end-anchor'
    const sid = remoteSessionId(id)
    const holder = new FakeHolder(sid, id, store)
    const anchor = (c: ExecCall): FakeAnswer => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: pipeOf(sid) } satisfies HolderRecord)}\nAICC-RESULT ${c.values[0]} ${ANCHOR_HELD}\n` })
    const ssh = new FakeWindowsSsh({ answer: (c) => (c.script === 'anchor' ? anchor(c) : { code: 0 }), bridge: () => holder.connect() })
    const logs: string[] = []
    const pty = new RemoteHelperPty({ appPtyId: id, machine: WINDOWS, installId: 'f'.repeat(32), runner: ssh, spec: remoteLaunchSpec(WINDOWS, { program: WINDOWS.claudePath!, args: [], env: {} }, {}, undefined, 80, 24), anchored: true, log: (l) => logs.push(l), reach: testReach({ runner: ssh, machine: WINDOWS, installId: 'f'.repeat(32), quickMs: [10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
    await until('the launch', () => holder.launch !== null)
    const at = ssh.calls.findIndex((c) => c.script === 'anchor')
    expect(at).toBeGreaterThanOrEqual(0)
    // The anchor's exec ends on the machine's side with Windows' -1 and no status line.
    const child = ssh.children[at]
    child.stderr.end()
    child.finish(FORCED)
    await until('the anchor\'s end named', () => logs.some((l) => l.includes('the connection that holds its session on win.lan ended')))
    expect(logs.join('\n')).toContain(`the connection that holds its session on win.lan ended (${EITHER}); a session there lasts only as long as it`)
    pty.kill()
  })
})
