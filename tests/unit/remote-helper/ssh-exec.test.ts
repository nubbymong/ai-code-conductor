/**
 * Remote step 1's ssh commands (plan 2.1.3-beta.17, section A2;
 * docs/remote/helper-protocol.md sections 2, 4 and 6): the exec argv carries
 * section 2's fixed options a key-only host needs, a versioned one only from
 * the ssh version that knows it, and nothing after `--` but the target and
 * the command; every value is checked before ssh starts; the fixed scripts
 * hold no single quote, backslash or line end; ssh sees only allow-listed
 * variables; and what a host's rc files print before the marked lines is
 * dropped, up to 64 KiB.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import type { ChildProcess } from 'child_process'

// No process starts in this file: the real runner's `ssh -V` (execFile) and
// spawn are fakes, and a test that sets no answer gets an error from them.
type ExecFileCb = (e: Error | null, stdout: string, stderr: string) => void
const cp = vi.hoisted(() => ({ execFile: vi.fn(), spawn: vi.fn() }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  return { ...real, execFile: cp.execFile, spawn: cp.spawn, default: { ...real, execFile: cp.execFile, spawn: cp.spawn } }
})
beforeEach(() => {
  cp.execFile.mockReset().mockImplementation((file: string, _a: unknown, _o: unknown, cb: ExecFileCb) => {
    setImmediate(() => cb(new Error(`no process in this test: ${file}`), '', ''))
    return {}
  })
  cp.spawn.mockReset().mockImplementation((file: string) => { throw new Error(`no process in this test: ${file}`) })
})
import {
  EXIT_AFTER_OUTPUT_MS, ExecStream, PREAMBLE_MAX, execArgv, markedLines, nodeSshRunner, notStartedLogLine, openScriptStream, parseSshVersion, readHashLine, readScriptLines, readScriptResult, runScript, sshEnv, sshFailure, targetProblem,
  USER_BACKSLASH_REFUSED, USER_DOLLAR_REFUSED, USER_NAME_REFUSED, USER_MAX, USER_SSH_REFUSED, STDERR_MAX, STDERR_TAIL, exitText, localSshEnd, readExecStatus, sshUserProblem, userNameFits,
  SSH_NOT_CONNECTED, SSH_OWN_CONFIG, isFinalSshFailure, sshBeforeSessionLine, sshConnectionLine, sshEndUnexplained,
  type SshRunner, type SpawnFn,
} from '../../../src/main/remote-helper/ssh-exec'
import { windowsScriptCommand } from '../../../src/main/remote-helper/scripts-windows'
import type { ScriptStatusReading } from '../../../src/main/remote-helper/host-scripts'
import { ANCHOR_HELD, REMOTE_AWAY_SECS, scriptCommand, scriptText, holderLabel, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { FakeChild, FakeSsh } from './fake-ssh'

const T = { host: 'rocky.lan', port: 2222, user: 'dev' }
const N = '0'.repeat(32)
const D = '1'.repeat(32)
const I = '2'.repeat(32)
const SHA = 'a'.repeat(64)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const SID = `rm${'3'.repeat(30)}`
const NOT_STARTED = /ssh could not be started on this computer/

describe('ssh exec: the argv', () => {
  it('carries the fixed options of a key-only host, then -p, -l, -- target command, in that order', () => {
    const a = execArgv(T, { version: [9, 6] }, 'CMD')
    expect(a.slice(0, 5)).toEqual(['-a', '-x', '-T', '-e', 'none'])
    for (const o of ['BatchMode=yes', 'ForwardAgent=no', 'ForwardX11=no', 'ClearAllForwardings=yes', 'PermitLocalCommand=no', 'ControlMaster=no', 'ControlPath=none', 'RemoteCommand=none', 'StrictHostKeyChecking=yes', 'SetEnv=AICC_NONE=1', 'StdinNull=no', 'SessionType=default', 'ForkAfterAuthentication=no', 'EnableEscapeCommandline=no']) {
      const at = a.indexOf(o)
      expect(at, o).toBeGreaterThan(0)
      expect(a[at - 1]).toBe('-o')
    }
    expect(a.slice(-7)).toEqual(['-p', '2222', '-l', 'dev', '--', 'rocky.lan', 'CMD'])
    // Nothing forwards, and no option comes after `--`.
    expect(a).not.toContain('-R')
    expect(a).not.toContain('-L')
    expect(a).not.toContain('-A')
  })

  it('leaves out an option the local ssh is too old to know', () => {
    const old = execArgv(T, { version: [8, 1] }, 'CMD')
    expect(old).toContain('SetEnv=AICC_NONE=1')
    expect(old).not.toContain('StdinNull=no')
    expect(old).not.toContain('EnableEscapeCommandline=no')
    const unknown = execArgv(T, { version: null }, 'CMD')
    expect(unknown).not.toContain('SetEnv=AICC_NONE=1')
    expect(unknown).toContain('BatchMode=yes')
  })

  it('accepts a host key it does not know yet only on a machine\'s first connection', () => {
    expect(execArgv(T, { version: [9, 6], firstConnection: true }, 'C')).toContain('StrictHostKeyChecking=accept-new')
    expect(execArgv(T, { version: [9, 6] }, 'C')).toContain('StrictHostKeyChecking=yes')
  })

  it('reads ssh -V on Windows and elsewhere', () => {
    expect(parseSshVersion('OpenSSH_for_Windows_9.5p1, LibreSSL 3.8.2')).toEqual([9, 5])
    expect(parseSshVersion('OpenSSH_9.6p1 Ubuntu-3ubuntu13.5, OpenSSL 3.0.13 30 Jan 2024')).toEqual([9, 6])
    expect(parseSshVersion('nonsense')).toBeNull()
  })
})

describe('ssh exec: values are checked before ssh starts', () => {
  it('a bad host, user or port is refused, and no ssh starts', async () => {
    for (const bad of [{ ...T, host: '-oProxyCommand=x' }, { ...T, host: 'a b' }, { ...T, host: 'h;rm' }, { ...T, user: ' a b' }, { ...T, user: '-l' }, { ...T, port: 0 }, { ...T, port: 70000 }]) {
      expect(targetProblem(bad), JSON.stringify(bad)).not.toBeNull()
      expect(() => execArgv(bad, { version: [9, 6] }, 'C')).toThrow()
      const ssh = new FakeSsh({ answer: () => ({}) })
      await expect(runScript(ssh, bad, 'probe', [N, D, I])).rejects.toThrow()
      expect(ssh.calls).toHaveLength(0)
    }
  })

  it('a bad device id, nonce, install id, session id, folder or hash is refused, and no ssh starts', async () => {
    const cases: Array<[ScriptName, string[]]> = [
      ['probe', ['x'.repeat(32), D, I]],
      ['probe', [N, '../../etc', I]],
      ['probe', [N, '', I]],
      ['remove', [N, 'A'.repeat(32), I]],
      ['probe', [N, D, 'z'.repeat(32)]],
      ['hold', [N, D, I, FOLDER, SHA, 'bad sid;x', 'tab']],
      ['hold', [N, D, I, '../x', SHA, SID, 'tab']],
      ['hold', [N, D, I, FOLDER, 'b'.repeat(63), SID, 'tab']],
      ['hold', [N, D, I, FOLDER, SHA, SID, '$(id)']],
      ['install', [N, D, I, '1e9']],
      ['probe', [N, D]],
    ]
    for (const [script, values] of cases) {
      expect(() => scriptCommand(script, values), `${script} ${values.join(' ')}`).toThrow()
      const ssh = new FakeSsh({ answer: () => ({}) })
      await expect(runScript(ssh, T, script, values)).rejects.toThrow()
      expect(ssh.calls).toHaveLength(0)
    }
  })

  it('a holder label is the app session id when it can be one, else a fixed word', () => {
    expect(holderLabel('tab-123_x')).toBe('tab-123_x')
    expect(holderLabel('-x')).toBe('tab')
    expect(holderLabel('a b')).toBe('tab')
  })
})

describe('the fixed scripts', () => {
  const names: ScriptName[] = ['probe', 'install', 'commit', 'discard', 'remove', 'version', 'selftest', 'list', 'hold', 'anchor', 'bridge']

  it('hold no single quote, backslash or line end, and run as /bin/sh -c with values after them', () => {
    for (const n of names) {
      expect(scriptText(n), n).not.toMatch(/['\\\r\n]/)
    }
    const cmd = scriptCommand('bridge', [N, D, I, FOLDER, SHA, SID])
    expect(cmd).toBe(`/bin/sh -c '${scriptText('bridge')}' aicc ${N} ${D} ${I} ${FOLDER} ${SHA} ${SID}`)
  })

  it('every script checks the device id, the home folder and (but probe and install) the owner marker before it acts', () => {
    for (const n of names) {
      const t = scriptText(n)
      expect(t, n).toContain('no bad-device-id')
      expect(t, n).toContain('no home-open-to-others')
      if (n !== 'probe' && n !== 'install') expect(t, n).toContain('mk || no not-this-install')
    }
  })

  it('the launcher scripts hash the helper file and run it only on its expected hash', () => {
    for (const n of ['version', 'selftest', 'list', 'hold', 'bridge'] as ScriptName[]) {
      const t = scriptText(n)
      expect(t.indexOf('echo "AICC-HASH $N ok $x"'), n).toBeLessThan(t.indexOf('exec "$P"'))
      expect(t, n).toContain('[ "$x" = "$H" ] || { echo "AICC-HASH $N mismatch $x"; exit 97; }')
    }
  })

  it('Remove deletes only ~/.aicc/<did>, after the marker check', () => {
    const t = scriptText('remove')
    const del = t.indexOf('rm -rf -- "${HOME:?}/.aicc/${D:?}"')
    expect(del).toBeGreaterThan(t.indexOf('mk || no not-this-install'))
    expect(del).toBeGreaterThan(t.indexOf('[ ${#D} -eq 32 ] || no bad-device-id'))
    expect(t.match(/rm -rf/g)).toHaveLength(1)
  })

  // planning #489 (ADR-030 P3 on a clean-up host): the anchored hold.
  it('the anchored hold runs the helper only on its expected hash, holds with the away clock alone, says it holds only once the hold succeeded, then waits on its standard input', () => {
    const t = scriptText('anchor')
    const hold = t.indexOf(`"$P" hold --store "$A/store" --session "$X" --label "$L" --away ${REMOTE_AWAY_SECS} --detach; c=$?`)
    expect(hold).toBeGreaterThan(t.indexOf('[ "$x" = "$H" ] || { echo "AICC-HASH $N mismatch $x"; exit 97; }'))
    expect(hold).toBeGreaterThan(t.indexOf('echo "AICC-HASH $N ok $x"'))
    expect(t).not.toContain('until-ended')
    expect(t).not.toContain('exec "$P"')
    const failed = t.indexOf('[ $c = 0 ] || exit $c')
    const held = t.indexOf(`r ${ANCHOR_HELD}`)
    const wait = t.indexOf('while read -r x; do :; done')
    expect(failed).toBeGreaterThan(hold)
    expect(held).toBeGreaterThan(failed)
    expect(wait).toBeGreaterThan(held)
    expect(t.endsWith('while read -r x; do :; done')).toBe(true)
    // Its values: the hold's but its kind (never until-ended).
    expect(scriptCommand('anchor', [N, D, I, FOLDER, SHA, SID, 'tab-1'])).toBe(`/bin/sh -c '${t}' aicc ${N} ${D} ${I} ${FOLDER} ${SHA} ${SID} tab-1`)
    expect(() => scriptCommand('anchor', [N, D, I, FOLDER, SHA, SID, 'tab-1', 'until-ended'])).toThrow()
    // Nothing moves the holder out of its login (the Pi's note 3), and nothing leaves it behind.
    expect(t).not.toMatch(/systemd-run|systemctl|loginctl|linger|nohup|disown|setsid|crontab/)
  })

  // vm:A2 (WINDOWS_1 to Ubuntu): Add's self-test made /tmp/aicc-<uid>, the
  // holders' run folder (helper/src/transport/unix.rs run_dir), and Remove left
  // it behind, empty. Remove now takes it away only when it is empty: rmdir,
  // never a recursive delete, since another session of the same account may
  // hold a socket there.
  it('Remove takes the holders\' run folder /tmp/aicc-<uid> away only when it is the user\'s, private and empty, after the device folder', () => {
    const cmd = scriptCommand('remove', [N, D, I])
    const rmdirRun = 'pv "/tmp/aicc-$u" && rmdir -- "/tmp/aicc-$u" 2>/dev/null'
    expect(cmd).toBe(`/bin/sh -c '${scriptText('remove')}' aicc ${N} ${D} ${I}`)
    expect(cmd).toContain(rmdirRun)
    expect(cmd.indexOf(rmdirRun)).toBeGreaterThan(cmd.indexOf('u=$(id -u)'))
    expect(cmd.indexOf(rmdirRun)).toBeGreaterThan(cmd.indexOf('rm -rf -- "${HOME:?}/.aicc/${D:?}" || no cannot-remove'))
    // Nothing but that rmdir touches the run folder: no rm of any kind.
    expect(cmd).not.toMatch(/rm (-[a-z]+ )*(--)? *"?\/tmp\/aicc/)
    expect(cmd.match(/\/tmp\/aicc-/g)).toHaveLength(2)
    // No other script names the run folder.
    for (const n of names.filter((x) => x !== 'remove')) expect(scriptText(n), n).not.toContain('/tmp/aicc')
  })
})

describe('ssh exec: what a host prints', () => {
  it('ssh sees only allow-listed variables, never a token or key', () => {
    const env = sshEnv({ PATH: 'p', USERPROFILE: 'u', SystemRoot: 's', ANTHROPIC_API_KEY: 'k', GH_TOKEN: 't', CCC_SESSION_WORKTREE: 'w', SSH_AUTH_SOCK: 'a' })
    expect(env).toEqual({ PATH: 'p', USERPROFILE: 'u', SystemRoot: 's', SSH_AUTH_SOCK: 'a' })
  })

  it('rc file text before the marked lines is dropped up to 64 KiB, and past that nothing counts', () => {
    const lines = `AICC-RESULT ${N} os Linux\nAICC-RESULT ${N} end ok\n`
    const small = `Welcome to Ubuntu\n${'x'.repeat(1000)}\n${lines}`
    expect(readScriptResult(small, N)?.values.get('os')).toBe('Linux')
    const big = `${'x'.repeat(PREAMBLE_MAX + 10)}\n${lines}`
    expect(markedLines(big, 'AICC-RESULT', N)).toEqual([])
    expect(readScriptResult(big, N)).toBeNull()
    // Another exec's nonce never counts.
    expect(readScriptResult(lines.replaceAll(N, '9'.repeat(32)), N)).toBeNull()
  })

  it('one reader of the key lines: the values before the end line (the first of a key counts); an answer cut short leaves out a last line that no line end follows, when asked', () => {
    const cut = `AICC-RESULT ${N} a 1\nAICC-RESULT ${N} a 2\nAICC-RESULT ${N} b 2600 26`
    expect(readScriptLines(cut, N)).toEqual({ values: new Map([['a', '1'], ['b', '2600 26']]), end: null })
    expect(readScriptLines(cut, N, { endedOnly: true })).toEqual({ values: new Map([['a', '1']]), end: null })
    expect(readScriptLines(`AICC-RESULT ${N} a`, N, { endedOnly: true })).toEqual({ values: new Map(), end: null })
    // A whole answer reads the same either way, and nothing after its end line counts.
    const whole = `AICC-RESULT ${N} a 1\r\nAICC-RESULT ${N} end ok\r\nAICC-RESULT ${N} c 3\n`
    expect(readScriptLines(whole, N, { endedOnly: true })).toEqual({ values: new Map([['a', '1']]), end: 'ok' })
    expect(readScriptLines(whole, N)).toEqual(readScriptLines(whole, N, { endedOnly: true }))
    // readScriptResult still takes a last end line with no line end.
    expect(readScriptResult(`AICC-RESULT ${N} a 1\nAICC-RESULT ${N} end ok`, N)).toEqual({ values: new Map([['a', '1']]), ok: true, refused: null })
  })

  it('reads a refusal and the launcher\'s first hash line', () => {
    expect(readScriptResult(`AICC-RESULT ${N} end refused not-this-install\n`, N)).toMatchObject({ ok: false, refused: 'not-this-install' })
    expect(readHashLine(`hi\nAICC-HASH ${N} ok ${SHA}\nAICC-HASH ${N} mismatch x\n`, N)).toEqual({ state: 'ok', hex: SHA })
  })

  it('names a sign-in or host key failure in plain words', () => {
    expect(sshFailure({ code: 255, stderr: 'Permission denied (publickey).', timedOut: false })).toMatch(/key sign-in/)
    expect(sshFailure({ code: 255, stderr: 'Host key verification failed.', timedOut: false })).toMatch(/host key/)
    expect(sshFailure({ code: 3, stderr: '', timedOut: false })).toBeNull()
  })

  // 2.1.3-beta.31 (lane L18): Windows' cmd.exe, as a machine's ssh shell, ends the sh probe's command
  // with ssh exit 255 after ssh connected (run 47769726818), which sshFailure words as no connection.
  it('an unexplained 255: ssh ended with 255 by itself and said none of the reasons sshFailure names', () => {
    for (const stderr of ['', "'/bin/sh' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n", 'kex_exchange_identification: read: Connection reset by peer\r\n']) {
      expect(sshEndUnexplained({ code: 255, stderr, timedOut: false }), stderr).toBe(true)
      expect(sshFailure({ code: 255, stderr, timedOut: false }), stderr).toBe(SSH_NOT_CONNECTED)
    }
    expect(SSH_NOT_CONNECTED).toBe('ssh could not connect to it')
    // A reason sshFailure names is not unexplained.
    for (const stderr of ['Permission denied (publickey).', 'Host key verification failed.', 'ssh: Could not resolve hostname x: No such host is known.', 'ssh: connect to host x port 22: Connection refused', 'ssh: connect to host x port 22: Connection timed out']) {
      expect(sshEndUnexplained({ code: 255, stderr, timedOut: false }), stderr).toBe(false)
    }
    // Nor an ssh that ran out of time, was never started, or whose question was cancelled; nor any other exit.
    expect(sshEndUnexplained({ code: 255, stderr: '', timedOut: true })).toBe(false)
    expect(sshEndUnexplained({ code: null, stderr: '', timedOut: false, notStarted: true })).toBe(false)
    expect(sshEndUnexplained({ code: 255, stderr: '', timedOut: false, signInCancelled: true })).toBe(false)
    for (const code of [0, 1, 127, 254, 4294967295, null]) expect(sshEndUnexplained({ code, stderr: '', timedOut: false }), String(code)).toBe(false)
  })

  it('ssh\'s own lines for a connection it could not make or keep, as OpenSSH prints them; a shell\'s words and nothing are not', () => {
    const lines = [
      'ssh: connect to host render.lan port 22: Connection refused',
      'kex_exchange_identification: read: Connection reset by peer',
      'kex_exchange_identification: Connection closed by remote host',
      'ssh_exchange_identification: Connection closed by remote host',
      'Connection closed by render.lan port 22',
      'Connection reset by render.lan port 22',
      'banner exchange: Connection to render.lan port 22: invalid format',
      'Connection to render.lan closed by remote host.',
      'ssh_dispatch_run_fatal: Connection to render.lan port 22: message authentication code incorrect',
      'Unable to negotiate with render.lan port 22: no matching host key type found. Their offer: ssh-rsa',
      'Received disconnect from render.lan port 22:2: Too many authentication failures',
      'Disconnected from render.lan port 22',
      'Timeout, server render.lan not responding.',
      'client_loop: send disconnect: Broken pipe',
    ]
    for (const line of lines) {
      expect(sshConnectionLine(`${line}\r\n`), line).toBe(true)
      // Anywhere in standard error, after a line of the machine's own.
      expect(sshConnectionLine(`Welcome to render.lan\r\n${line}\r\n`), line).toBe(true)
    }
    const others = [
      '',
      "'/bin/sh' is not recognized as an internal or external command,\r\noperable program or batch file.",
      "/bin/sh: The term '/bin/sh' is not recognized as a name of a cmdlet, function, script file, or executable program.",
      'sh: 1: powershell.exe: not found',
      'The syntax of the command is incorrect.',
      `AICC-EXIT ${N} 1`,
      'Warning: Permanently added \'render.lan\' (ED25519) to the list of known hosts.',
    ]
    for (const text of others) expect(sshConnectionLine(text), text).toBe(false)
  })

  // Fix round 3: the lines ssh prints only before any session exists are told from those it can
  // print for a connection it lost after it had one. The first stop Add at once beside any shell's
  // words (a ProxyCommand through cmd.exe or PowerShell that cannot find its program); the others
  // give way to output and to a shell's words.
  it('ssh\'s lines printed only before any session exists are told from those it can print for a connection it lost', () => {
    const before = [
      'ssh: connect to host render.lan port 22: Connection refused',
      'kex_exchange_identification: read: Connection reset by peer',
      'kex_exchange_identification: Connection closed by remote host',
      'ssh_exchange_identification: Connection closed by remote host',
      'banner exchange: Connection to render.lan port 22: invalid format',
      'Unable to negotiate with render.lan port 22: no matching host key type found. Their offer: ssh-rsa',
    ]
    const cmdWords = "'ncat' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n"
    const psWords = "ncat : The term 'ncat' is not recognized as a name of a cmdlet, function, script file, or executable program.\r\n"
    for (const line of before) {
      expect(sshBeforeSessionLine(`${line}\r\n`), line).toBe(true)
      // After a shell's own words, and after a line of the machine's own: the same.
      expect(sshBeforeSessionLine(`${cmdWords}${line}\r\n`), line).toBe(true)
      expect(sshBeforeSessionLine(`${psWords}Welcome to render.lan\r\n${line}\r\n`), line).toBe(true)
      expect(sshConnectionLine(`${cmdWords}${line}\r\n`), line).toBe(true)
    }
    const lost = [
      'Connection closed by render.lan port 22',
      'Connection reset by render.lan port 22',
      'Connection to render.lan closed by remote host.',
      'ssh_dispatch_run_fatal: Connection to render.lan port 22: message authentication code incorrect',
      'Received disconnect from render.lan port 22:2: Too many authentication failures',
      'Disconnected from render.lan port 22',
      'Timeout, server render.lan not responding.',
      'client_loop: send disconnect: Broken pipe',
    ]
    for (const line of lost) {
      expect(sshBeforeSessionLine(`${line}\r\n`), line).toBe(false)
      expect(sshBeforeSessionLine(`${cmdWords}${line}\r\n`), line).toBe(false)
      expect(sshConnectionLine(`${line}\r\n`), line).toBe(true)
    }
    for (const text of ['', cmdWords, psWords, `AICC-EXIT ${N} 1`, 'Warning: Permanently added \'render.lan\' (ED25519) to the list of known hosts.']) {
      expect(sshBeforeSessionLine(text), text).toBe(false)
    }
  })

  // Fix round: a line of ssh's own for a connection that timed out is named by sshFailure
  // ("it did not answer"), so it is never an unexplained end, and the pattern holds no
  // alternative for it.
  it('a timed out line is sshFailure\'s own, not an unexplained end, and not in the connection lines', () => {
    for (const line of ['Connection timed out during banner exchange', 'Connection to render.lan timed out while waiting to read']) {
      expect(sshFailure({ code: 255, stderr: `${line}\r\n`, timedOut: false }), line).toBe('it did not answer')
      expect(sshEndUnexplained({ code: 255, stderr: `${line}\r\n`, timedOut: false }), line).toBe(false)
      expect(sshConnectionLine(`${line}\r\n`), line).toBe(false)
    }
  })

  // Fix round (review MINOR): the user's own ssh configuration stops ssh before it connects to
  // anything; that was worded as no connection ("ssh could not connect to it") and, on Add and
  // Check, marked the card Not reachable.
  it('a file of the user\'s own ssh configuration that stops ssh is said as that, final, and not as a connection or an unexplained end', () => {
    const lines = [
      'Bad owner or permissions on C:\\Users\\dev/.ssh/config',
      'C:\\Users\\dev/.ssh/config: line 3: Bad configuration option: nosuchoption',
      '/home/dev/.ssh/config line 3: Bad configuration option: usekeychain',
      'C:\\Users\\dev/.ssh/config: terminating, 1 bad configuration options',
    ]
    for (const line of lines) {
      for (const stderr of [`${line}\r\n`, `Warning: something first\r\n${line}\r\n`]) {
        const r = { code: 255, stderr, timedOut: false }
        expect(sshFailure(r), line).toBe(SSH_OWN_CONFIG)
        expect(sshEndUnexplained(r), line).toBe(false)
        expect(sshConnectionLine(stderr), line).toBe(false)
        expect(isFinalSshFailure({ ...r, signInCancelled: false }), line).toBe(true)
      }
      // Only an ssh's own end (255) says so: a remote command that printed the same words is not ssh's.
      expect(sshFailure({ code: 1, stderr: `${line}\r\n`, timedOut: false }), line).toBeNull()
      expect(isFinalSshFailure({ code: 1, stderr: `${line}\r\n`, signInCancelled: false }), line).toBe(false)
    }
    expect(SSH_OWN_CONFIG).toContain('its own configuration files')
    expect(SSH_OWN_CONFIG).not.toContain('connect to it')
  })
})

class Child extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  exitCode: number | null = null
  signalCode: string | null = null
  kill() { this.exitCode = 1; this.emit('close', 1); return true }
}

describe('ssh exec: the bridge stream', () => {
  it('drops what comes before the launcher\'s ok line, then passes the holder\'s bytes as they are', async () => {
    const child = new Child()
    const seen: string[] = []
    const s = new ExecStream(child as unknown as ChildProcess, N, (state) => seen.push(state))
    let got = ''
    s.on('data', (b: Buffer) => { got += b.toString() })
    child.stdout.write('motd line\r\nmore rc\n')
    child.stdout.write(`AICC-HASH ${N} ok ${SHA}\nAICC-HELLO abc {}\n\x00\x00`)
    await new Promise((r) => setImmediate(r))
    expect(seen).toEqual(['ok'])
    expect(got).toBe('AICC-HELLO abc {}\n\x00\x00')
    let wrote = ''
    child.stdin.on('data', (b: Buffer) => { wrote += b.toString() })
    s.write(Buffer.from('frame'))
    await new Promise((r) => setImmediate(r))
    expect(wrote).toBe('frame')
  })

  it('refuses more than 64 KiB before the ok line, and a hash that is not the expected one', async () => {
    const big = new Child()
    const s1 = new ExecStream(big as unknown as ChildProcess, N, () => {})
    const e1 = new Promise<Error>((r) => s1.on('error', r))
    big.stdout.write(`${'x'.repeat(PREAMBLE_MAX + 2)}`)
    expect((await e1).message).toMatch(/64 KiB/)
    const bad = new Child()
    const s2 = new ExecStream(bad as unknown as ChildProcess, N, () => {})
    const e2 = new Promise<Error>((r) => s2.on('error', r))
    bad.stdout.write(`AICC-HASH ${N} mismatch ${'b'.repeat(64)}\n`)
    expect((await e2).message).toMatch(/hash check \(mismatch\)/)
  })

  // planning #527: a launcher that refuses (scripts.ts EXISTING, before its
  // hash line) printed its own end line, which the stream dropped with the
  // rest of what comes before the hash line, so the refusal read as "ended
  // before it answered". The stream now ends with the refusal's word.
  it('a launcher\'s refusal before its hash line ends the stream with the refusal\'s word, and nothing else counts as one', async () => {
    const refusal = async (text: string) => {
      const child = new Child()
      const s = new ExecStream(child as unknown as ChildProcess, N, () => {})
      const e = new Promise<Error & { refused?: string }>((r) => s.on('error', r))
      child.stdout.write(text)
      return Promise.race([e, new Promise<null>((r) => setTimeout(() => r(null), 50))])
    }
    expect(await refusal(`motd\r\nAICC-RESULT ${N} end refused aicc-folder-not-private\r\n`)).toMatchObject({ refused: 'aicc-folder-not-private', message: expect.stringContaining('(aicc-folder-not-private)') })
    // A word the script would not print reads as unknown, as readScriptResult reads it.
    expect(await refusal(`AICC-RESULT ${N} end refused Not_A_Word!\n`)).toMatchObject({ refused: 'unknown' })
    // A hash line that failed reads as one, and gives no refusal word.
    const hashFailed = await refusal(`AICC-HASH ${N} mismatch ${'b'.repeat(64)}\nAICC-RESULT ${N} end refused aicc-folder-not-private\n`)
    expect(hashFailed).toMatchObject({ message: expect.stringMatching(/hash check \(mismatch\)/) })
    expect(hashFailed).not.toHaveProperty('refused')
    // Another exec's nonce, an end line that is not a refusal, and a refusal line cut short count for nothing.
    expect(await refusal(`AICC-RESULT ${'9'.repeat(32)} end refused aicc-folder-not-private\n`)).toBeNull()
    expect(await refusal(`AICC-RESULT ${N} end ok\n`)).toBeNull()
    expect(await refusal(`AICC-RESULT ${N} end refused aicc-folder-not-private`)).toBeNull()
  })

  it('a refusal after the hash line is the holder\'s own output: it is passed on, not read as a refusal', async () => {
    const child = new Child()
    const s = new ExecStream(child as unknown as ChildProcess, N, () => {})
    let got = ''
    s.on('data', (b: Buffer) => { got += b.toString() })
    let failed = false
    s.on('error', () => { failed = true })
    child.stdout.write(`AICC-HASH ${N} ok ${SHA}\nAICC-RESULT ${N} end refused not-this-install\n`)
    await new Promise((r) => setImmediate(r))
    expect(failed).toBe(false)
    expect(got).toBe(`AICC-RESULT ${N} end refused not-this-install\n`)
  })
})

// 2.1.3-beta.19 section 1.2, recheck of its fix round 2 (finding 0): when a
// destroyed bridge stream ends ssh. With the host's side up, at once; once
// the host's side has ended, ssh gets EXIT_AFTER_OUTPUT_MS to exit by itself
// (so a bridge's exit 3, no holder, is read), and is ended only then.
class Slow extends EventEmitter {
  stdin = new PassThrough(); stdout = new PassThrough()
  exitCode: number | null = null; signalCode: string | null = null; kills = 0
  kill() { if (this.exitCode !== null || this.signalCode !== null) return false; this.kills++; this.signalCode = 'SIGTERM'; this.emit('close', null, 'SIGTERM'); return true }
  exit(code: number) { this.exitCode = code; this.emit('close', code, null) }
}
const closed = (s: ExecStream) => new Promise<void>((r) => s.once('close', () => r()))
describe('ssh exec: when a destroyed bridge stream ends ssh', () => {
  afterEach(() => { vi.useRealTimers() })
  it('the host\'s side still up: ssh is ended at once', () => {
    const c = new Slow()
    new ExecStream(c as unknown as ChildProcess, N, () => {}).destroy()
    expect(c.kills).toBe(1)
  })
  it('the host\'s side ended: ssh has EXIT_AFTER_OUTPUT_MS to exit by itself, and is ended only then', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const c = new Slow(); const s = new ExecStream(c as unknown as ChildProcess, N, () => {}); s.resume()
    c.stdout.end(`AICC-HASH ${N} ok ${SHA}\n`); await closed(s)
    expect(c.kills).toBe(0)
    vi.advanceTimersByTime(EXIT_AFTER_OUTPUT_MS - 1); expect(c.kills).toBe(0)
    vi.advanceTimersByTime(1); expect(c.kills).toBe(1)
  })
  it('the host\'s side ended and ssh exits by itself within that time: it is never ended', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const c = new Slow(); const s = new ExecStream(c as unknown as ChildProcess, N, () => {}); s.resume()
    c.stdout.end(`AICC-HASH ${N} ok ${SHA}\n`); await closed(s)
    c.exit(3); expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(EXIT_AFTER_OUTPUT_MS); expect(c.kills).toBe(0)
  })
})

// 2.1.3-beta.18 fix round, item 3 (section 3.2's host line): with the tab's
// local ssh.exe killed, the re-attach line read "the session helper on the
// machine ended before it answered (exit 4294967295)", while the helper on the
// host kept running: it was the ssh on this computer that ended, and
// 4294967295 is Windows' -1 read unsigned. A bridge whose ssh ends before the
// launcher's hash line now says which side ended: an exit no remote command
// gives (outside 0 to 255), printed signed, or a signal, is the ssh link on
// this computer; a remote exit keeps its words.
describe('ssh exec: a bridge whose ssh ends before the helper answers', () => {
  const values = [N, D, I, FOLDER, SHA, SID]
  const cutWith = (code: number | null, signal?: string) => new FakeSsh({ answer: () => ({}), bridgeCut: () => ({ code, ...(signal ? { signal } : {}) }) })

  it('ssh ended on this computer with -1 (Windows, read unsigned): the ssh link on this computer, its exit signed', async () => {
    await expect(openScriptStream(cutWith(4294967295), T, 'bridge', values, N, 5000)).rejects.toMatchObject({
      message: 'the ssh link on this computer ended before the session helper answered (ssh exit -1)',
      final: false,
    })
  })

  it('ssh ended by a signal (POSIX): the ssh link on this computer, the signal named', async () => {
    await expect(openScriptStream(cutWith(null, 'SIGKILL'), T, 'bridge', values, N, 5000)).rejects.toMatchObject({
      message: 'the ssh link on this computer ended before the session helper answered (ssh ended by SIGKILL)',
      final: false,
    })
  })

  it('a remote exit keeps its words: 1, and 3 (no holder, final)', async () => {
    await expect(openScriptStream(cutWith(1), T, 'bridge', values, N, 5000)).rejects.toMatchObject({ message: 'the session helper on the machine ended before it answered (exit 1)', final: false })
    await expect(openScriptStream(cutWith(3), T, 'bridge', values, N, 5000)).rejects.toMatchObject({ message: 'no session helper holds this session on the machine', final: true })
  })

  // planning #527: the launcher's own refusal (scripts.ts EXISTING, before its
  // hash line) used to read as "ended before it answered (exit 0)", which no
  // new try mends. It is final, like a hash that failed or no holder, and
  // carries the word, which the caller says in plain words (session.ts).
  it('a launcher that refuses (exit 0, an end line and no hash line): the rejection carries the refusal\'s word and is final', async () => {
    const refused = new FakeSsh({ answer: () => ({}), bridgeRefused: () => 'not-this-install' })
    await expect(openScriptStream(refused, T, 'bridge', values, N, 5000)).rejects.toMatchObject({
      message: 'the session helper on the machine refused to start (not-this-install)',
      refused: 'not-this-install',
      final: true,
    })
  })
})

// Found by the beta.17 final-head review: sshProgram() throws when no ssh is
// found, and the runner kept that failure as its version for the rest of the
// run, so every later exec failed before its own handling, even once ssh was
// installed. Nothing starts here: the stand-in throws before any spawn.
describe('ssh exec: no ssh found', () => {
  it('reads as an unknown version, an exec answers its own failure, and the next call looks for ssh again', async () => {
    let looks = 0
    const runner = nodeSshRunner(() => { looks++; throw new Error('no ssh program was found') }, () => ({}))
    await expect(runner.version()).resolves.toBeNull()
    const r = await runScript(runner, T, 'probe', [N, D, I])
    expect(r).toMatchObject({ code: null, stdout: '', timedOut: false, notStarted: true })
    expect(r.stderr).toContain('no ssh program was found')
    expect(sshFailure(r)).toMatch(NOT_STARTED)
    const before = looks
    await expect(runner.version()).resolves.toBeNull()
    expect(looks).toBe(before + 1)
  })

  // An ssh found by path that then cannot be spawned (gone, or not runnable)
  // fails with an error before it has a process id. One that started and then
  // errs is not "not started".
  const erring = (child: Child): SshRunner => ({
    sshPath: () => 'ssh',
    version: async () => null,
    env: () => ({}),
    spawn: (() => {
      setImmediate(() => child.emit('error', Object.assign(new Error('spawn ssh ENOENT'), { code: 'ENOENT' })))
      return child as unknown as ChildProcess
    }) as SshRunner['spawn'],
  })

  it('an ssh that errs before it has a process id is not started; one that errs after it started is not that', async () => {
    const lost = await runScript(erring(new Child()), T, 'probe', [N, D, I])
    expect(lost).toMatchObject({ code: null, notStarted: true })
    expect(sshFailure(lost)).toMatch(NOT_STARTED)
    const ran = await runScript(erring(Object.assign(new Child(), { pid: 4242 })), T, 'probe', [N, D, I])
    expect(ran.notStarted).toBeUndefined()
    expect(sshFailure(ran)).toBeNull()
  })

  it('the bridge exec (a tab\'s reconnect) names an ssh that cannot be found or spawned, hands on the error for the log, and starts nothing', async () => {
    const values = [N, D, I, FOLDER, SHA, SID]
    const none = new FakeSsh({ answer: () => ({}) })
    none.sshPath = () => { throw new Error('no ssh program was found') }
    await expect(openScriptStream(none, T, 'bridge', values, N, 5000)).rejects.toMatchObject({ message: expect.stringMatching(NOT_STARTED), final: false, startError: 'no ssh program was found' })
    expect(none.calls).toHaveLength(0)
    await expect(openScriptStream(erring(new Child()), T, 'bridge', values, N, 5000)).rejects.toMatchObject({ message: expect.stringMatching(NOT_STARTED), final: false, startError: 'spawn ssh ENOENT' })
  })

  it('the log line for it holds the error alone, on one line, bounded', () => {
    const head = '[remote-helper] rocky.lan: ssh could not be started on this computer: '
    expect(notStartedLogLine('rocky.lan', 'spawn C:\\x\\ssh.exe EACCES')).toBe(`${head}spawn C:\\x\\ssh.exe EACCES`)
    const long = notStartedLogLine('rocky.lan', `a\r\nb\t${'x'.repeat(1000)}`)
    expect(long).not.toMatch(/[\r\n\t]/)
    expect(long.startsWith(`${head}a b x`)).toBe(true)
    expect(long.length).toBe(head.length + 300)
  })

  it('only the app sets it: host text that reads like it is a plain failure', () => {
    expect(sshFailure({ code: null, stderr: 'ssh could not be started on this computer', timedOut: false })).toBeNull()
    expect(sshFailure({ code: null, stderr: '', timedOut: false, notStarted: true })).toMatch(NOT_STARTED)
  })
})

// Found by the beta.17 final-head review: a version read is kept for the run
// (one `ssh -V`), and only a version is: an `ssh -V` that failed after it
// started (a kept path gone, its 10 s time out) gave null, and that null was
// kept for the rest of the run, so every exec left out the versioned options.
describe('ssh exec: the local ssh version', () => {
  const answers = (...outs: Array<{ err?: Error; stderr?: string }>) => {
    for (const o of outs) {
      cp.execFile.mockImplementationOnce((_f: string, _a: unknown, _o: unknown, cb: ExecFileCb) => {
        setImmediate(() => cb(o.err ?? null, '', o.stderr ?? ''))
        return {}
      })
    }
  }

  it('a version read is kept for the run: one ssh -V, however many ask, at once or later', async () => {
    answers({ stderr: 'OpenSSH_for_Windows_9.5p1, LibreSSL 3.8.2\r\n' })
    const runner = nodeSshRunner(() => 'C:\\Windows\\System32\\OpenSSH\\ssh.exe', () => ({}))
    expect(await Promise.all([runner.version(), runner.version()])).toEqual([[9, 5], [9, 5]])
    expect(await runner.version()).toEqual([9, 5])
    expect(await runner.version()).toEqual([9, 5])
    expect(cp.execFile).toHaveBeenCalledTimes(1)
    expect(cp.execFile.mock.calls[0].slice(0, 2)).toEqual(['C:\\Windows\\System32\\OpenSSH\\ssh.exe', ['-V']])
  })

  it('an ssh -V that fails after it started is not kept: the next call reads it again, until a version is read', async () => {
    answers(
      { err: Object.assign(new Error('spawn /usr/bin/ssh ENOENT'), { code: 'ENOENT' }) },
      { err: Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM' }) },
      { stderr: 'OpenSSH_9.6p1 Ubuntu-3ubuntu13.5, OpenSSL 3.0.13 30 Jan 2024\n' },
    )
    const runner = nodeSshRunner(() => '/usr/bin/ssh', () => ({}))
    expect(await runner.version()).toBeNull()
    expect(await runner.version()).toBeNull()
    expect(await runner.version()).toEqual([9, 6])
    expect(await runner.version()).toEqual([9, 6])
    expect(cp.execFile).toHaveBeenCalledTimes(3)
  })
})

// ── 2.1.3-beta.30, plan C14 and C1, step L5.7 (planning #492) ────────────────

// The user names the session helper takes, for every machine. Lane L7 part
// 2f (the owner's rule of 6 Dec 2026): any legal Windows account name, by the
// shared rule (shared/remote-names.ts): a space inside it, an apostrophe,
// letters outside ASCII and what else Windows allows; still never a leading
// dash, still one argument after -l.
describe('ssh exec: the user name rule (C14)', () => {
  const TAKEN = [
    'dev', 'a', '_svc', 'dev.ops', 'dev@corp', 'dev-01', '9to5', 'aicc-\u00e9l\u00e9ve', 'aicc sp', 'aicc-pr\u00f8f', 'CORP\\dev', 'CORP\\aicc sp',
    '\u7528\u6237', '\u03a9mega', 'Jose\u0301', '\u0905\u0928\u093f', '\u0663\u0664', 'a b c', 'a'.repeat(USER_MAX), '\u00e9'.repeat(USER_MAX), '\u{20000}'.repeat(USER_MAX),
    // A dash before a space is ssh's to take (only white space then a dash is not).
    'dev- ops',
    // Lane L7 part 2f: what Windows allows in a user name, the owner's example first.
    "Sean O'Brien", "aicc O'Brien", 'Space Name', 'a\u00a0b', 'a`b', 'a$b', 'a%b', 'a\u2019b', 'a\u{1F600}b', '\u0301a', '.dev', 'a!b', 'a^b', 'a&b', 'a(b)', 'a{b}', 'a#b', 'a~b',
  ]
  const REFUSED: Array<[string, unknown]> = [
    ['empty', ''], ['a leading dash', '-l'], ['an option', '-oProxyCommand=x'], ['a leading space', ' dev'], ['a trailing space', 'dev '],
    ['a leading backslash', '\\dev'], ['a trailing backslash', 'dev\\'], ['a second backslash', 'A\\B\\c'], ['a tab', 'a\tb'], ['a line end', 'a\nb'],
    ['a zero-width space', 'a\u200bb'], ['a direction mark', 'a\u202eb'], ['a NUL', 'a\u0000b'], ['a C1 control', 'a\u0085b'], ['a line separator', 'a\u2028b'],
    ['a double quote', 'a"b'], ['a semicolon', 'a;b'], ['a slash', 'a/b'], ['a colon', 'a:b'], ['a bracket', 'a[b'], ['a closing bracket', 'a]b'], ['a pipe', 'a|b'],
    ['an equals sign', 'a=b'], ['a comma', 'a,b'], ['a plus', 'a+b'], ['a star', 'a*b'], ['a question mark', 'a?b'], ['a less-than', 'a<b'], ['a greater-than', 'a>b'],
    ['an @ first', '@dev'], ['dots alone', '...'], ['a leading no-break space', '\u00a0dev'],
    ['65 code points', 'a'.repeat(USER_MAX + 1)], ['65 code points outside the BMP', '\u{20000}'.repeat(USER_MAX + 1)], ['not a string', 42], ['null', null],
    // The review's NIT: OpenSSH (from 9.6, ssh_valid_ruser) refuses white space then a dash in a command-line user name.
    ['a dash right after a space', 'a -b'], ['a dash right after a space, behind a backslash', 'CORP\\aicc -sp'],
  ]

  it('takes any legal Windows account name: letters of any script, spaces and one backslash inside it, an apostrophe and the other characters Windows allows, up to 64 code points', () => {
    for (const user of TAKEN) {
      expect(userNameFits(user), JSON.stringify(user)).toBe(true)
      expect(targetProblem({ ...T, user }), JSON.stringify(user)).toBeNull()
    }
  })

  it('refuses anything else, saying what a name may hold', () => {
    for (const [what, user] of REFUSED) {
      expect(userNameFits(user), what).toBe(false)
      expect(targetProblem({ ...T, user }), what).toBe(USER_NAME_REFUSED)
      expect(() => execArgv({ ...T, user } as never, { version: [9, 6] }, 'C'), what).toThrow(`The machine cannot be reached through the session helper: ${USER_NAME_REFUSED}.`)
    }
    expect(USER_NAME_REFUSED).toBe('its user name is not one the session helper takes (a user name may hold up to 64 characters: letters of any script, digits, spaces inside it, an apostrophe and the other characters Windows allows in a user name; never a control or invisible character, white space at either end, a dash first or right after a space, more than one backslash or one at either end, @ first, a name of dots alone, or a character Windows forbids in one (" / [ ] : ; | = , + * ? < >))')
  })

  it('a name that is taken is one argument of its own after -l, with -- and the host after it, whatever system the app runs on', () => {
    const was = Object.getOwnPropertyDescriptor(process, 'platform')!
    try {
      for (const platform of ['win32', 'darwin', 'linux']) {
        Object.defineProperty(process, 'platform', { value: platform, configurable: true })
        // Lane L7 part 2f: every name of TAKEN that ssh takes on its command line
        // (the ones it refuses there are refused before ssh starts: the describe below).
        const reachable = TAKEN.filter((u) => sshUserProblem(u, [9, 5]) === null)
        expect(reachable).toContain('aicc sp')
        expect(reachable).toContain('CORP\\aicc sp')
        for (const user of reachable) {
          const a = execArgv({ ...T, user }, { version: [9, 5] }, 'CMD')
          expect(a.slice(-7), `${platform} ${user}`).toEqual(['-p', '2222', '-l', user, '--', 'rocky.lan', 'CMD'])
          expect(a.indexOf(user), `${platform} ${user}`).toBe(a.indexOf('-l') + 1)
          expect(a.filter((x) => x === user), `${platform} ${user}`).toHaveLength(1)
        }
      }
    } finally {
      Object.defineProperty(process, 'platform', was)
    }
  })

  it('an exec to such a name starts ssh with the name as one argument, and the command as one more', async () => {
    const user = 'CORP\\aicc sp'
    const ssh = new FakeSsh({ answer: ({ values }) => ({ stdout: `AICC-RESULT ${values[0]} end ok\n` }) })
    await runScript(ssh, { ...T, user }, 'probe', [N, D, I])
    const args = ssh.calls[0].args
    expect(args[args.indexOf('-l') + 1]).toBe(user)
    expect(args.slice(args.indexOf('--'))).toEqual(['--', 'rocky.lan', scriptCommand('probe', [N, D, I])])
  })
})

/** A runner whose one exec writes `stderr` and ends as `end` says. */
function windowsRunner(stderr: string | Buffer, end: { code: number | null; signal?: string }): SshRunner & { args: string[][] } {
  const args: string[][] = []
  const spawn: SpawnFn = (_file, a) => {
    args.push([...a])
    const child = new FakeChild(51000 + args.length)
    setImmediate(() => {
      child.stderr.write(stderr)
      child.finish(end.code, end.signal ?? null)
    })
    return child as unknown as ChildProcess
  }
  return { args, sshPath: () => 'C:\\Windows\\System32\\OpenSSH\\ssh.exe', version: async () => [9, 5], env: () => ({}), spawn }
}

describe('ssh exec: a Windows exec\'s end status (C1)', () => {
  const OTHER = 'f'.repeat(32)
  const line: ScriptStatusReading = { kind: 'windows', nonce: N, carrier: 'line' }
  const viaSsh: ScriptStatusReading = { kind: 'windows', nonce: N, carrier: 'ssh' }
  const STDERR: Array<[string, string, number | null]> = [
    ['the line alone', `AICC-EXIT ${N} 3\n`, 3],
    ['the line behind other words', `powershell.exe : AICC-EXIT ${N} 3\r\n`, 3],
    ['with another exec\'s nonce', `AICC-EXIT ${OTHER} 0\n`, null],
    ['twice: the last counts', `AICC-EXIT ${N} 3\nAICC-EXIT ${N} 0\n`, 0],
    ['a status outside 0 to 254, as written', `AICC-EXIT ${N} 70000\n`, 70000],
    ['none', 'some rc file text\n', null],
  ]
  const SSH: Array<[string, { code: number | null; signal?: string }]> = [['0', { code: 0 }], ['1', { code: 1 }], ['3', { code: 3 }], ['255', { code: 255 }], ['a forced end', { code: null, signal: 'SIGTERM' }], ['none', { code: null }]]

  it('a row that reads the line: its status for 0 to 254 when ssh gave 0 to 254, else 1, never 0 with no line; ssh\'s own 255 and a forced end as they are', () => {
    for (const [what, err, got] of STDERR) {
      for (const [sshWhat, ssh] of SSH) {
        const r = readExecStatus(line, ssh, err, err)
        const lineCode = got !== null && got >= 0 && got <= 254 ? got : 1
        const want = ssh.signal || ssh.code === null || ssh.code === 255 ? ssh.code : lineCode
        expect(r, `${what}, ssh ${sshWhat}`).toEqual({ code: want, windowsStatus: { carrier: 'line', line: got, ssh: ssh.code } })
      }
    }
  })

  it('a row that reads ssh\'s status: ssh\'s, as it is, whatever the line says', () => {
    for (const [what, err, got] of STDERR) {
      for (const [sshWhat, ssh] of SSH) expect(readExecStatus(viaSsh, ssh, err, err), `${what}, ssh ${sshWhat}`).toEqual({ code: ssh.code, windowsStatus: { carrier: 'ssh', line: got, ssh: ssh.code } })
    }
  })

  it('a POSIX script\'s status is ssh\'s, untouched, and carries no Windows reading, whatever its standard error says', () => {
    for (const [, err] of STDERR) for (const [, ssh] of SSH) expect(readExecStatus({ kind: 'posix' }, ssh, err, err)).toEqual({ code: ssh.code })
  })

  it('the line is looked for in the last 1 KiB first: a line there counts over an older one in the first 64 KiB', () => {
    expect(readExecStatus(line, { code: 1 }, `AICC-EXIT ${N} 3\n`, `AICC-EXIT ${N} 0\n`).code).toBe(0)
    expect(readExecStatus(line, { code: 1 }, `AICC-EXIT ${N} 3\n`, 'no line here\n').code).toBe(3)
  })

  it('runScript on a Windows machine sends the Windows command and reads the line into the code: 3, behind PowerShell\'s 1', async () => {
    const r1 = windowsRunner(`AICC-EXIT ${N} 3\n`, { code: 1 })
    const res = await runScript(r1, T, 'probe', [N, D, I, 'claude'], { host: { flavour: 'windows', outerShell: 'powershell' } })
    expect(r1.args[0][r1.args[0].length - 1]).toBe(windowsScriptCommand('probe', [N, D, I, 'claude']))
    expect(res).toMatchObject({ code: 3, windowsStatus: { carrier: 'line', line: 3, ssh: 1 } })
  })

  it('a line behind more than 64 KiB of standard error is still read (the last 1 KiB is kept), and the first 64 KiB are kept for the log as before', async () => {
    const junk = 'x'.repeat(STDERR_MAX + 5000)
    const r = await runScript(windowsRunner(`${junk}\nAICC-EXIT ${N} 2\n`, { code: 1 }), T, 'probe', [N, D, I, 'claude'], { host: { flavour: 'windows' } })
    expect(r.code).toBe(2)
    expect(r.stderr).toHaveLength(STDERR_MAX)
    expect(STDERR_TAIL).toBe(1024)
    // A line beyond 64 KiB that is not in the last 1 KiB either is not seen: no line, so 1.
    const lost = await runScript(windowsRunner(`${junk}\nAICC-EXIT ${N} 0\n${'y'.repeat(STDERR_TAIL + 10)}`, { code: 0 }), T, 'probe', [N, D, I, 'claude'], { host: { flavour: 'windows' } })
    expect(lost).toMatchObject({ code: 1, windowsStatus: { line: null, ssh: 0 } })
  })

  it('no line and ssh 0 reads as 1; a POSIX exec of the same answer keeps ssh\'s 0', async () => {
    expect((await runScript(windowsRunner('', { code: 0 }), T, 'probe', [N, D, I, 'claude'], { host: { flavour: 'windows' } })).code).toBe(1)
    const posix = new FakeSsh({ answer: () => ({ stderr: `AICC-EXIT ${N} 3\n`, code: 0 }) })
    const res = await runScript(posix, T, 'probe', [N, D, I])
    expect(res.code).toBe(0)
    expect(res).not.toHaveProperty('windowsStatus')
  })

  it('a Windows machine asked for a script its table does not have yet is refused before ssh starts', async () => {
    const r = windowsRunner('', { code: 0 })
    // Part 2 (L5.3, L5.5) added remove and the rest; lane L8 part 2 the account scripts; its step L8.3 needs neither
    // paste stand-in script (a Windows machine takes a picture through its clipboard), and the refusal says so.
    await expect(runScript(r, T, 'wlsock', [N, D, I], { host: { flavour: 'windows' } })).rejects.toThrow('has no Windows script in this build (none needed: a Windows machine takes a picture through its clipboard (L8.3))')
    expect(r.args).toHaveLength(0)
  })

  it('an exit outside 0 to 255 with no status line is worded as either side\'s on a Windows machine; with a line, or on a POSIX one, as before', () => {
    const none = { carrier: 'line' as const, line: null, ssh: 4294967295 }
    expect(localSshEnd({ code: 4294967295, windowsStatus: none })).toBe('exit -1 from ssh on this computer or the machine\'s own shell')
    expect(exitText({ code: 4294967295, windowsStatus: none })).toBe('exit -1 from ssh on this computer or the machine\'s own shell')
    expect(localSshEnd({ code: 4294967295, windowsStatus: { ...none, line: 0 } })).toBe('ssh exit -1')
    expect(localSshEnd({ code: 4294967295 })).toBe('ssh exit -1')
    expect(localSshEnd({ code: null, signal: 'SIGTERM', windowsStatus: none })).toBe('ssh ended by SIGTERM')
    expect(localSshEnd({ code: 3, windowsStatus: none })).toBeNull()
  })

  it('openScriptStream on a Windows machine: the line\'s 3 reads as no holder, final; no line and an exit outside 0 to 255, either side\'s', async () => {
    const values = [N, D, I, 'claude']
    await expect(openScriptStream(windowsRunner(`AICC-EXIT ${N} 3\n`, { code: 1 }), T, 'probe', values, N, 5000, { flavour: 'windows', outerShell: 'pwsh' })).rejects.toMatchObject({
      message: 'no session helper holds this session on the machine',
      final: true,
    })
    await expect(openScriptStream(windowsRunner('', { code: 4294967295 }), T, 'probe', values, N, 5000, { flavour: 'windows' })).rejects.toMatchObject({
      message: 'the ssh link or the machine\'s own shell ended before the session helper answered (exit -1)',
      final: false,
    })
    await expect(openScriptStream(windowsRunner('', { code: 0 }), T, 'probe', values, N, 5000, { flavour: 'windows' })).rejects.toMatchObject({
      message: 'the session helper on the machine ended before it answered (exit 1)',
      final: false,
    })
  })
})

// ── 2.1.3-beta.30, plan C14, step L5.7's recheck (part 1's Opus MINOR) ──────

// OpenSSH from 10.6 refuses a backslash in a user name given on its command
// line. The app refuses such a name for that ssh before it starts, in its own
// words, where ssh's would read as the machine's; the user@domain form signs in.
describe('ssh exec: a backslash in a user name and the ssh on this computer', () => {
  it('is taken by an ssh before 10.6 and refused, before anything starts, by 10.6 and later', () => {
    const user = 'CORP\\dev'
    expect(user).toHaveLength(8)
    expect(execArgv({ ...T, user }, { version: [10, 5] }, 'C').slice(-5)).toEqual(['-l', user, '--', 'rocky.lan', 'C'])
    expect(execArgv({ ...T, user }, { version: [9, 6] }, 'C')).toContain(user)
    for (const version of [[10, 6], [10, 7], [11, 0]] as Array<[number, number]>) {
      expect(() => execArgv({ ...T, user }, { version }, 'C'), String(version)).toThrow(`The machine cannot be reached through the session helper: ${USER_BACKSLASH_REFUSED}.`)
    }
    // A version ssh -V did not give is not read as 10.6: ssh says its own words then.
    expect(execArgv({ ...T, user }, { version: null }, 'C')).toContain(user)
    // A name with no backslash is untouched by 10.6.
    expect(execArgv({ ...T, user: 'dev@corp' }, { version: [10, 6] }, 'C')).toContain('dev@corp')
    expect(USER_BACKSLASH_REFUSED).toBe('the ssh on this computer (OpenSSH 10.6 or later) refuses a backslash in a user name; use the user@domain form (for example dev@CORP), which the session helper takes too')
  })
})

// Lane L7 part 2f: OpenSSH refuses a user name named on its command line that
// holds ' ` & ( ) { } (ssh.c valid_ruser: "remote username contains invalid
// characters"): from 9.6, and in earlier builds that carry the same fix (the
// 9.5p2 Windows ships: `ssh -G -l "aicc O'Brien" 127.0.0.1` says so on Windows
// 11, no connection made; Git's 10.0p2 too). The shared rule takes those
// (Windows allows them), so the app says why, whatever the version, before ssh
// starts; from 10.6 a $ too.
describe('ssh exec: an apostrophe and the other characters OpenSSH refuses on its command line, and the ssh on this computer', () => {
  it('each is refused in the app\'s words, before anything starts, whatever the version (Windows\' own 9.5p2 refuses them too)', () => {
    for (const user of ["Sean O'Brien", "aicc O'Brien", 'a`b', 'a&b', 'a(b', 'a)b', 'a{b', 'a}b', "CORP\\Sean O'Brien"]) {
      expect(userNameFits(user), user).toBe(true)
      // (From 10.6 a name with a backslash is refused for that first: the describe above.)
      for (const version of [[8, 9], [9, 5], [9, 6], [9, 9], [10, 5], ...(user.includes('\\') ? [] : [[10, 6]]), null] as Array<[number, number] | null>) {
        expect(sshUserProblem(user, version), `${user} ${String(version)}`).toBe(USER_SSH_REFUSED)
        expect(() => execArgv({ ...T, user }, { version }, 'C'), `${user} ${String(version)}`).toThrow(`The machine cannot be reached through the session helper: ${USER_SSH_REFUSED}.`)
      }
    }
    // A space, a letter outside ASCII, ! ^ % # ~: every version takes them, one argument after -l.
    for (const user of ['Space Name', 'aicc sp', 'aicc-\u00e9l\u00e9ve', 'a!b', 'a^b', 'a%b', 'a#b', 'a~b']) {
      for (const version of [[9, 5], [9, 6], [10, 6], [11, 0], null] as Array<[number, number] | null>) {
        expect(sshUserProblem(user, version), `${user} ${String(version)}`).toBeNull()
        expect(execArgv({ ...T, user }, { version }, 'C').slice(-5), `${user} ${String(version)}`).toEqual(['-l', user, '--', 'rocky.lan', 'C'])
      }
    }
    expect(USER_SSH_REFUSED).toBe('the ssh on this computer refuses a user name that holds an apostrophe, a backtick, & ( ) { or } when it is named on its command line, as the app names it (OpenSSH 9.6 and later, and the earlier builds with the same fix, the 9.5p2 Windows ships among them), so this account cannot be reached through it yet')
  })

  it('a $ is taken before 10.6 and refused from 10.6, in the app\'s words', () => {
    expect(sshUserProblem('a$b', [10, 5])).toBeNull()
    expect(execArgv({ ...T, user: 'a$b' }, { version: [9, 6] }, 'C').slice(-5)).toEqual(['-l', 'a$b', '--', 'rocky.lan', 'C'])
    expect(sshUserProblem('a$b', [10, 6])).toBe(USER_DOLLAR_REFUSED)
    expect(sshUserProblem('a$b', null)).toBeNull()
    expect(USER_DOLLAR_REFUSED).toBe('the ssh on this computer (OpenSSH 10.6 or later) refuses a $ in a user name, so this account cannot be reached through it; an ssh before 10.6 can reach it')
  })
})
