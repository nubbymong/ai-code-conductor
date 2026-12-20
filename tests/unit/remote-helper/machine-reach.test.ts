/**
 * 2.1.3-beta.42 (lane REACH41, PR 1): how far a connection to a machine got,
 * read from what ssh said (src/shared/machine-reach.ts, reachOf in
 * src/main/remote-helper/ssh-exec.ts).
 *
 * The fixtures are ssh's EXACT standard error, measured on GitHub's own
 * runners by the remote_host_facts probe (tests/live/remote-host-facts.mjs,
 * facts F23), each with the run it came from. Each scenario made its
 * condition on the runner itself (a closed port, a listener that accepts and
 * says nothing, a route or firewall rule of its own, the runner's own sshd);
 * none reached another machine. The sentence column is the one sshFailure
 * said before this lane and still says (kex and banner lines say "ssh could
 * not connect to it", as they did), but for these, which changed with the
 * reading (the sentence is now read off the state, not off the text):
 *   - 'connect to host X port N: Permission denied' (this computer's own
 *     firewall or a forbidden route: Windows' firewall block, run
 *     50554616464; Linux's prohibit route, run 50556228385) was read as a
 *     refused sign-in, and as FINAL; it is now silent ('it did not answer')
 *     and tried again;
 *   - a jump host reached while the machine behind it is not (a forwarding
 *     line, then a closed banner) is lost, 'ssh could not connect to it',
 *     whatever reason the forwarding line gives. It said 'it refused the
 *     connection' for a refused forwarding (measured: the macOS and Linux
 *     rows), 'it did not answer' for a timed-out or no-route one, and 'its
 *     host name was not found' for one that could not name the machine
 *     behind it (the last two not measured);
 *   - a connection through the user's own ProxyCommand that closed with no
 *     peer address (port 65535) is lost, 'ssh could not connect to it',
 *     whatever its program said first: that program's words are not ssh's.
 *     It said the matching sentence of the program's words (refused, timed
 *     out, name not known), and read as refused; a program saying Permission
 *     denied (nc refused a connect, sh not allowed to run it) read as a
 *     refused sign-in and as FINAL, so no try followed (not measured). These
 *     lines of ssh's own are still read first there, as anywhere: its own
 *     configuration lines (this-pc) and its host key lines (host-key), both
 *     final; its connect, name and banner time-out lines (a program that is ssh
 *     itself, a jump host or ssh -W, says them: refused, silent, name), none
 *     final; and a refused sign-in in ssh's own form ('user@host: Permission
 *     denied (methods).', the user name as it is, a space in it included, or
 *     older ssh's without the user and host), the sign-in and final, a jump
 *     host's included. A jump's own closed or reset connection ('Connection
 *     closed by 192.0.2.9 port 22', 'kex_exchange_identification: read:
 *     Connection reset by peer') is not among them: it is lost;
 *   - any other text that names a time-out, a refusal, no route, a network
 *     that is unreachable or a name not known, and is not on ssh's own
 *     connect line, name line or banner time-out line, says the generic
 *     'ssh could not connect to it'. One of those words anywhere in the text
 *     used to pick its sentence ('it did not answer', 'it refused the
 *     connection', 'its host name was not found'). Examples, none measured:
 *     'Read from remote host X: Connection timed out' (a read that timed out
 *     after the sign-in), 'ssh_dispatch_run_fatal: Connection to X port N:
 *     Connection timed out' (a key exchange that stalls after the connection
 *     is made) and 'client_loop: send disconnect: Connection timed out': each
 *     is lost.
 * What was not measured is NOT a row: it reads as lost, and the rows that say
 * so are marked.
 *
 * Mutants this must catch: a sign-in read from the connect line's Permission
 * denied; a sign-in read from a proxy program's own Permission denied; a
 * jump host's refused sign-in read as lost (a user name with a space too); a
 * jump host's host key failure read as lost; the no-peer line read before a
 * banner time-out line; a refusal read from a jump's
 * closed banner; a silence read from an unknown reason (a localized Windows
 * one); a state final that is not; a refused sign-in read as anything but
 * final; a state said for an ssh that did not fail; a long line before the
 * closed connection that takes a second to read.
 *
 * Red before its green commit: src/shared/machine-reach.ts and reachOf did not exist.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import type { ChildProcess } from 'node:child_process'
import {
  KEY_SIGN_IN_REFUSED, SSH_NOT_CONNECTED, SSH_NOT_STARTED, SSH_OWN_CONFIG, STDERR_MAX, isFinalSshFailure, openScriptStream, reachOf, sshFailure,
} from '../../../src/main/remote-helper/ssh-exec'
import { listKept } from '../../../src/main/remote-helper/kept'
import { REACH_FINAL, REACH_STATES, REACH_WORDS, isFinalReach, type ReachState } from '../../../src/shared/machine-reach'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeChild, FakeSsh } from './fake-ssh'

type System = 'macos' | 'windows' | 'linux'

interface Row {
  /** The probe's scenario (facts F23.<scenario>). */
  scenario: string
  system: System
  /** ssh's own version line on that runner. */
  ssh: string
  /** The GitHub Actions run the text came from. */
  run: string
  /** ssh's exact standard error. */
  stderr: string
  state: ReachState
  /** The words sshFailure says for it. */
  says: string
}

const MAC = 'OpenSSH_9.9p2, LibreSSL 3.3.6'
const WIN = 'OpenSSH_for_Windows_9.5p2, LibreSSL 3.8.2'
const LINUX = 'OpenSSH_10.2p1 Ubuntu-2ubuntu3.8, OpenSSL 3.5.5 27 Jan 2026'
const RUN1 = '50554616464'
/** The second dispatch, on the commit that mended the linux sshd step and the cuts: its linux and macOS readings. */
const RUN2 = '50556228385'

const NAME_NOT_FOUND = 'its host name was not found'
const REFUSED = 'it refused the connection'
const DID_NOT_ANSWER = 'it did not answer'

/** What the runners said, exactly. */
const MEASURED: Row[] = [
  // macOS (macos-15, run RUN1).
  { scenario: 'name', system: 'macos', ssh: MAC, run: RUN1, stderr: 'ssh: Could not resolve hostname nosuch.invalid: nodename nor servname provided, or not known\r\n', state: 'name', says: NAME_NOT_FOUND },
  { scenario: 'closed', system: 'macos', ssh: MAC, run: RUN1, stderr: 'ssh: connect to host 127.0.0.1 port 49187: Connection refused\r\n', state: 'refused', says: REFUSED },
  { scenario: 'silent', system: 'macos', ssh: MAC, run: RUN1, stderr: 'ssh: connect to host 192.0.2.1 port 22: Operation timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'accept-close', system: 'macos', ssh: MAC, run: RUN1, stderr: 'Connection closed by 127.0.0.1 port 49191\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  { scenario: 'accept-reset', system: 'macos', ssh: MAC, run: RUN1, stderr: 'kex_exchange_identification: read: Connection reset by peer\r\nConnection reset by 127.0.0.1 port 49193\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  { scenario: 'accept-silent', system: 'macos', ssh: MAC, run: RUN1, stderr: 'Connection timed out during banner exchange\r\nConnection to 127.0.0.1 port 49195 timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'route-reject', system: 'macos', ssh: MAC, run: RUN1, stderr: 'ssh: connect to host 192.0.2.40 port 22: No route to host\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'route-blackhole', system: 'macos', ssh: MAC, run: RUN1, stderr: 'ssh: connect to host 192.0.2.41 port 22: Operation timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'unused-address', system: 'macos', ssh: MAC, run: RUN1, stderr: 'ssh: connect to host 192.0.2.77 port 22: Operation timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'wrong-key', system: 'macos', ssh: MAC, run: RUN1, stderr: 'runner@127.0.0.1: Permission denied (publickey).\r\n', state: 'sign-in', says: KEY_SIGN_IN_REFUSED },
  // A jump host reached, the machine behind it not: its forwarding line, then a closed banner. The sentence was 'it refused the connection' (the machine behind it said so); it is lost now.
  { scenario: 'jump-closed', system: 'macos', ssh: MAC, run: RUN1, stderr: 'channel 0: open failed: connect failed: Connection refused\r\nstdio forwarding failed\r\nConnection closed by UNKNOWN port 65535\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
  // Windows (windows-2025, run RUN1).
  { scenario: 'name', system: 'windows', ssh: WIN, run: RUN1, stderr: 'ssh: Could not resolve hostname nosuch.invalid: No such host is known. \r\n', state: 'name', says: NAME_NOT_FOUND },
  // A port nothing listens on: Windows' ssh says it as a banner exchange line, 2 s later, with no host or port.
  { scenario: 'closed', system: 'windows', ssh: WIN, run: RUN1, stderr: 'banner exchange: Connection to UNKNOWN port -1: Connection refused\r\n', state: 'refused', says: REFUSED },
  { scenario: 'silent', system: 'windows', ssh: WIN, run: RUN1, stderr: 'ssh: connect to host 192.0.2.1 port 22: Connection timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'accept-close', system: 'windows', ssh: WIN, run: RUN1, stderr: 'Connection closed by 127.0.0.1 port 50822\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  { scenario: 'accept-reset', system: 'windows', ssh: WIN, run: RUN1, stderr: 'Connection reset by 127.0.0.1 port 50824\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  { scenario: 'accept-silent', system: 'windows', ssh: WIN, run: RUN1, stderr: 'Connection timed out during banner exchange\r\nConnection to 127.0.0.1 port 50826 timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  // The runner's own Windows Firewall rule blocked the address: ssh's connect() was refused with Permission denied. Nothing answered; it is no sign-in.
  { scenario: 'firewall-block', system: 'windows', ssh: WIN, run: RUN1, stderr: 'ssh: connect to host 192.0.2.42 port 22: Permission denied\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'wrong-key', system: 'windows', ssh: WIN, run: RUN1, stderr: 'aicc-std@127.0.0.1: Permission denied (publickey).\r\n', state: 'sign-in', says: KEY_SIGN_IN_REFUSED },
  // The runner's sshd does not allow forwarding: the jump host was reached, the machine behind it was not asked.
  { scenario: 'jump-closed', system: 'windows', ssh: WIN, run: RUN1, stderr: 'channel 0: open failed: administratively prohibited: open failed\r\nstdio forwarding failed\r\nConnection closed by UNKNOWN port 65535\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
  // Windows on Arm says a reset in other words than x64 does: the system's reason is Unknown error, on the key exchange line and on a banner exchange line. ssh's own words say the connection was made and cut short.
  { scenario: 'accept-reset', system: 'windows', ssh: WIN, run: RUN2, stderr: 'kex_exchange_identification: read: Unknown error\r\nbanner exchange: Connection to 127.0.0.1 port 50706: Unknown error\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  // The same reset on Windows on Arm in the run after, said in the other systems' words but for the system's reason (Connection reset).
  { scenario: 'accept-reset', system: 'windows', ssh: WIN, run: '50560750423', stderr: 'kex_exchange_identification: read: Connection reset\r\nConnection reset by 127.0.0.1 port 56456\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  // Windows, second run: the sshd processes stopped under a signed-in link (the first run's restart of the service left it up).
  { scenario: 'cut-close', system: 'windows', ssh: WIN, run: RUN2, stderr: 'client_loop: send disconnect: Connection reset\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
  // macOS, second run: the sshd end of a signed-in link cut. The link was up, then it was not: ssh says so after the fact.
  { scenario: 'cut-close', system: 'macos', ssh: MAC, run: RUN2, stderr: 'Connection to 127.0.0.1 closed by remote host.\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
  // Linux (ubuntu-latest, run RUN2; the runner's own sshd where it signed in).
  { scenario: 'name', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: Could not resolve hostname nosuch.invalid: Name or service not known\r\n', state: 'name', says: NAME_NOT_FOUND },
  { scenario: 'closed', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 127.0.0.1 port 33671: Connection refused\r\n', state: 'refused', says: REFUSED },
  { scenario: 'silent', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.1 port 22: Connection timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'accept-close', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'Connection closed by 127.0.0.1 port 38911\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  { scenario: 'accept-reset', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'kex_exchange_identification: read: Connection reset by peer\r\nConnection reset by 127.0.0.1 port 34131\r\n', state: 'refused', says: SSH_NOT_CONNECTED },
  { scenario: 'accept-silent', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'Connection timed out during banner exchange\r\nConnection to 127.0.0.1 port 36601 timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'route-unreachable', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.40 port 22: No route to host\r\n', state: 'silent', says: DID_NOT_ANSWER },
  // The runner's own route table said prohibit: ssh's connect() was refused with Permission denied, as Windows' firewall block was.
  { scenario: 'route-prohibit', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.41 port 22: Permission denied\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'firewall-drop', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.42 port 22: Connection timed out\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'firewall-reject', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.43 port 22: No route to host\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'no-network', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.1 port 22: Network is unreachable\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'unused-address', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'ssh: connect to host 192.0.2.77 port 22: No route to host\r\n', state: 'silent', says: DID_NOT_ANSWER },
  { scenario: 'wrong-key', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'runner@127.0.0.1: Permission denied (publickey,keyboard-interactive).\r\n', state: 'sign-in', says: KEY_SIGN_IN_REFUSED },
  { scenario: 'jump-closed', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'channel 0: open failed: connect failed: Connection refused\r\nstdio forwarding failed\r\nConnection closed by UNKNOWN port 65535\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
  // A signed-in link cut by the machine, and one that went silent after the sign-in: lost either way (the link was up; tried again).
  { scenario: 'cut-close', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'Connection to 127.0.0.1 closed by remote host.\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
  { scenario: 'cut-silent', system: 'linux', ssh: LINUX, run: RUN2, stderr: 'Timeout, server 127.0.0.1 not responding.\r\n', state: 'lost', says: SSH_NOT_CONNECTED },
]

const end = (stderr: string) => ({ code: 255, stderr, timedOut: false })
const FINAL: ReachState[] = ['sign-in', 'host-key', 'this-pc']

describe('the closed list', () => {
  it('names the states and which are final, and the words of how far a try got', () => {
    expect([...REACH_STATES]).toEqual(['name', 'silent', 'refused', 'ping', 'lost', 'sign-in', 'host-key', 'this-pc', 'helper'])
    expect([...REACH_FINAL]).toEqual(FINAL)
    for (const s of REACH_STATES) expect(isFinalReach(s), s).toBe(FINAL.includes(s))
    // 'helper' is final only at the third in a row, which the one owner of the tries counts (PR 2): never at the first.
    expect(isFinalReach('helper')).toBe(false)
    expect(REACH_WORDS).toEqual({ name: 'Name not found', silent: 'No answer', refused: 'SSH refused', ping: 'Ping only', lost: null, 'sign-in': null, 'host-key': null, 'this-pc': null, helper: null })
  })
})

describe('what ssh said on the runners, exactly (probe F23)', () => {
  for (const row of MEASURED) {
    it(`${row.system} ${row.scenario} (${row.ssh}, run ${row.run}): ${row.state}`, () => {
      expect(reachOf(end(row.stderr))).toBe(row.state)
      expect(sshFailure(end(row.stderr))).toBe(row.says)
      expect(isFinalSshFailure(end(row.stderr))).toBe(FINAL.includes(row.state))
    })
  }

  it('every system measured has its rows for the ways in which a machine is out of reach', () => {
    for (const system of ['macos', 'windows', 'linux'] as const) {
      const have = new Set(MEASURED.filter((r) => r.system === system).map((r) => r.scenario))
      for (const s of ['name', 'closed', 'silent', 'accept-close', 'accept-reset', 'accept-silent', 'wrong-key', 'jump-closed']) expect(have.has(s), `${system} ${s}`).toBe(true)
    }
    // The reading of the probe's own readings is by the run that made it: none without its run.
    for (const r of MEASURED) expect(r.run, `${r.system} ${r.scenario}`).toMatch(/^\d{11}$/)
    // Every state a text can give is read from a measured row, but the ones that are not read from ssh's words.
    const said = new Set(MEASURED.map((r) => r.state))
    for (const s of ['name', 'silent', 'refused', 'lost', 'sign-in'] as const) expect(said.has(s), s).toBe(true)
  })
})

describe('Permission denied on a connect line is silent, and never final', () => {
  const line = 'ssh: connect to host build.lan port 22: Permission denied\r\n'

  it('is a firewall or a forbidden route on this computer: nothing answered, tried again', () => {
    expect(reachOf(end(line))).toBe('silent')
    expect(isFinalSshFailure(end(line))).toBe(false)
    expect(sshFailure(end(line))).toBe(DID_NOT_ANSWER)
    expect(sshFailure(end(line))).not.toBe(KEY_SIGN_IN_REFUSED)
  })

  it('a sign-in the machine refused, beside such a line, is still the sign-in and final: the machine answered', () => {
    // ssh tried two addresses: the first could not connect, the second signed in and was refused.
    const both = `ssh: connect to host 2001:db8::1 port 22: Permission denied\r\nbuild.lan: Permission denied (publickey,password).\r\n`
    expect(reachOf(end(both))).toBe('sign-in')
    expect(isFinalSshFailure(end(both))).toBe(true)
    expect(sshFailure(end(both))).toBe(KEY_SIGN_IN_REFUSED)
  })

  it('a text that only says Permission denied, with no connect line, is the sign-in, as it was', () => {
    for (const stderr of ['Permission denied (publickey).', 'Permission denied, please try again.', 'user@host: Permission denied (publickey,keyboard-interactive).']) {
      expect(reachOf(end(stderr)), stderr).toBe('sign-in')
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
    }
  })
})

describe('a jump host reached while the machine behind it is not', () => {
  it('a forwarding line and a closed banner are lost, never a refusal, whatever reason the forwarding line gives', () => {
    for (const reason of ['connect failed: Connection refused', 'connect failed: No route to host', 'connect failed: Connection timed out', 'administratively prohibited: open failed']) {
      const stderr = `channel 0: open failed: ${reason}\r\nstdio forwarding failed\r\nConnection closed by UNKNOWN port 65535\r\n`
      expect(reachOf(end(stderr)), reason).toBe('lost')
      expect(sshFailure(end(stderr)), reason).toBe(SSH_NOT_CONNECTED)
      expect(isFinalSshFailure(end(stderr)), reason).toBe(false)
    }
  })

  it('the jump host itself not answering is said of it, as for any machine, with the closed banner ssh adds after it or without', () => {
    // The jump's own connect line comes first; ssh then ends with the closing line of the connection it was given (no peer address).
    // It is read AFTER the connect lines: read before them it would turn both into lost.
    for (const closing of ['', 'Connection closed by UNKNOWN port 65535\r\n']) {
      const silent = `ssh: connect to host jump.lan port 22: Operation timed out\r\n${closing}`
      const refused = `ssh: connect to host jump.lan port 22: Connection refused\r\n${closing}`
      expect(reachOf(end(silent)), silent).toBe('silent')
      expect(sshFailure(end(silent)), silent).toBe(DID_NOT_ANSWER)
      expect(reachOf(end(refused)), refused).toBe('refused')
      expect(sshFailure(end(refused)), refused).toBe(REFUSED)
    }
  })
})

describe('a connection through the user\'s own ProxyCommand', () => {
  // NOT measured: the probe's runners have no proxy program of the user's. These are ssh's own lines as it prints them when the
  // program it runs ends (its own words first, then ssh's: the connection it was given closed at once, with no peer address).
  const proxied = (own: string) => `${own}\r\nkex_exchange_identification: Connection closed by remote host\r\nConnection closed by UNKNOWN port 65535\r\n`

  it('a target the proxy could not reach, whatever its own program said (its Permission denied too), is lost: only the local program closed, the machine never refused', () => {
    for (const own of [
      'nc: connect to build.lan port 22 (tcp) failed: Connection timed out',
      'nc: connect to build.lan port 22 (tcp) failed: Connection refused',
      'nc: connect to build.lan port 22 (tcp) failed: No route to host',
      'nc: getaddrinfo for host "build.lan" port 22: Name or service not known',
      'sh: 1: nosuchproxy: not found',
      // Its own Permission denied is no sign-in either: the program was refused, or refused to run, and the machine never answered.
      'nc: connect to build.lan port 22 (tcp) failed: Permission denied',
      'sh: 1: /usr/local/bin/px: Permission denied',
    ]) {
      expect(reachOf(end(proxied(own))), own).toBe('lost')
      expect(sshFailure(end(proxied(own))), own).toBe(SSH_NOT_CONNECTED)
      expect(isFinalSshFailure(end(proxied(own))), own).toBe(false)
    }
  })

  it('a jump host\'s own refused sign-in, said in ssh\'s own form before the closed connection, stays the sign-in and final', () => {
    for (const own of [
      'alice@jump.lan: Permission denied (publickey).',
      'alice@jump.lan: Permission denied (publickey,keyboard-interactive).',
      // ssh prints the user name as it is: a Windows account name may hold a space.
      'alice smith@jump.lan: Permission denied (publickey).',
      // Older ssh says it without the user and the host.
      'Permission denied (publickey).',
    ]) {
      for (const stderr of [`${own}\r\nConnection closed by UNKNOWN port 65535\r\n`, proxied(own)]) {
        expect(reachOf(end(stderr)), stderr).toBe('sign-in')
        expect(sshFailure(end(stderr)), stderr).toBe(KEY_SIGN_IN_REFUSED)
        expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
      }
    }
  })

  it('a program that is ssh itself is read from its own lines: a connect line says refused or silent, a name line says name', () => {
    expect(reachOf(end(proxied('ssh: connect to host jump.lan port 22: Connection refused')))).toBe('refused')
    expect(reachOf(end(proxied('ssh: connect to host jump.lan port 22: Connection timed out')))).toBe('silent')
    expect(reachOf(end(proxied('ssh: Could not resolve hostname jump.lan: Name or service not known')))).toBe('name')
    // Its connect line that says Permission denied is this computer's firewall, not a sign-in, here as anywhere.
    expect(reachOf(end(proxied('ssh: connect to host jump.lan port 22: Permission denied')))).toBe('silent')
  })

  it('what ssh itself prints is read first, with the closed connection after it: a host key that is not the known one and a bad configuration line are final, a banner time-out is silent and not final', () => {
    const closing = 'Connection closed by UNKNOWN port 65535\r\n'
    for (const own of ['Host key verification failed.', '@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@\r\nHost key verification failed.']) {
      for (const stderr of [`${own}\r\n${closing}`, proxied(own)]) {
        expect(reachOf(end(stderr)), stderr).toBe('host-key')
        expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
      }
    }
    const config = '/home/u/.ssh/config line 3: Bad configuration option: foo\r\n/home/u/.ssh/config: terminating, 1 bad configuration options'
    for (const stderr of [`${config}\r\n${closing}`, proxied(config)]) {
      expect(reachOf(end(stderr)), stderr).toBe('this-pc')
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
    }
    // Each of the banner time-out lines alone, and both, as on the runners.
    for (const own of ['Connection timed out during banner exchange', 'Connection to jump.lan port 22 timed out', 'Connection timed out during banner exchange\r\nConnection to jump.lan port 22 timed out']) {
      for (const stderr of [`${own}\r\n${closing}`, proxied(own)]) {
        expect(reachOf(end(stderr)), stderr).toBe('silent')
        expect(sshFailure(end(stderr)), stderr).toBe(DID_NOT_ANSWER)
        expect(isFinalSshFailure(end(stderr)), stderr).toBe(false)
      }
    }
  })

  it('a connection closed or reset with no peer address (port 65535) is lost with or without the key exchange line; one with an address, or Windows\' banner line with its reason, is as measured', () => {
    expect(reachOf(end('Connection closed by UNKNOWN port 65535\r\n'))).toBe('lost')
    expect(reachOf(end('Connection reset by UNKNOWN port 65535\r\n'))).toBe('lost')
    expect(reachOf(end('Connection closed by 127.0.0.1 port 49191\r\n'))).toBe('refused')
    expect(reachOf(end('banner exchange: Connection to UNKNOWN port -1: Connection refused\r\n'))).toBe('refused')
  })
})

describe('a long line before the closed connection', () => {
  const closing = 'Connection closed by UNKNOWN port 65535\r\n'
  const N = '0'.repeat(32)
  const values = [N, '1'.repeat(32), '2'.repeat(32), `0.1.0-${'a'.repeat(12)}`, 'a'.repeat(64), `rm${'3'.repeat(30)}`]
  const target = { host: 'build.lan', port: 22, user: 'dev' }

  it('is read as lost, at once, whatever it is made of: the whole text a start reads, as long as the app keeps', async () => {
    for (const unit of ['@', 'a@', '@:']) {
      const stderr = `${unit.repeat(Math.floor((STDERR_MAX - closing.length - 2) / unit.length))}\r\n${closing}`
      expect(stderr.length).toBeLessThanOrEqual(STDERR_MAX)
      const began = performance.now()
      expect(reachOf(end(stderr)), unit).toBe('lost')
      expect(sshFailure(end(stderr)), unit).toBe(SSH_NOT_CONNECTED)
      expect(isFinalSshFailure(end(stderr)), unit).toBe(false)
      // The end of a start reads it more than once (the words, whether it is final, how far it got).
      const ssh = new FakeSsh({ answer: () => ({}), bridgeCut: () => ({ code: 255, stderr }) })
      await expect(openScriptStream(ssh, target, 'bridge', values, N, 5000), unit).rejects.toMatchObject({ message: SSH_NOT_CONNECTED, reach: 'lost', final: false })
      // A generous bound: each of these takes about a millisecond.
      expect(performance.now() - began, unit).toBeLessThan(1000)
    }
  }, 120_000)
})

describe('a link lost after the sign-in, and a jump whose machine behind it is not named', () => {
  it('a read that timed out after the sign-in is lost, in no detail: the connection was made and then cut', () => {
    const stderr = 'Read from remote host build.lan: Connection timed out\r\nclient_loop: send disconnect: Broken pipe\r\n'
    expect(reachOf(end(stderr))).toBe('lost')
    expect(sshFailure(end(stderr))).toBe(SSH_NOT_CONNECTED)
  })

  it('ssh\'s other lines that say a time-out after the connection was made are lost, in no detail, not "it did not answer"', () => {
    // A key exchange that stalls, and a link that dropped with a time-out (SSH_LOST_CONNECTION_LINE knows both forms). Not measured.
    for (const stderr of [
      'ssh_dispatch_run_fatal: Connection to build.lan port 22: Connection timed out\r\n',
      'client_loop: send disconnect: Connection timed out\r\n',
    ]) {
      expect(reachOf(end(stderr)), stderr).toBe('lost')
      expect(sshFailure(end(stderr)), stderr).toBe(SSH_NOT_CONNECTED)
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(false)
    }
  })

  it('the rule: a time-out, refusal, no-route or name text that is not on ssh\'s own connect, name or banner time-out line says the generic sentence, wherever else it is', () => {
    for (const stderr of [
      'Connection timed out\r\n',
      'Connection refused\r\n',
      'No route to host\r\n',
      'Network is unreachable\r\n',
      'Name or service not known\r\n',
      'No such host is known.\r\n',
      'mux_client_request_session: read from master failed: Connection timed out\r\n',
      'kex_exchange_identification: read: Connection refused\r\n',
      'channel 0: open failed: connect failed: Connection timed out\r\nstdio forwarding failed\r\n',
    ]) {
      expect(sshFailure(end(stderr)), stderr).toBe(SSH_NOT_CONNECTED)
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(false)
    }
    // On ssh's own lines the sentence is still the one for what they say.
    expect(sshFailure(end('ssh: connect to host build.lan port 22: Connection timed out\r\n'))).toBe(DID_NOT_ANSWER)
    expect(sshFailure(end('ssh: connect to host build.lan port 22: Connection refused\r\n'))).toBe(REFUSED)
    expect(sshFailure(end('ssh: Could not resolve hostname build.lan: Name or service not known\r\n'))).toBe(NAME_NOT_FOUND)
    expect(sshFailure(end('Connection timed out during banner exchange\r\nConnection to build.lan port 22 timed out\r\n'))).toBe(DID_NOT_ANSWER)
  })

  it('a jump host whose forwarding could not name the machine behind it is lost, as for every forwarding reason', () => {
    const stderr = 'channel 0: open failed: connect failed: Name or service not known\r\nstdio forwarding failed\r\nConnection closed by UNKNOWN port 65535\r\n'
    expect(reachOf(end(stderr))).toBe('lost')
    expect(sshFailure(end(stderr))).toBe(SSH_NOT_CONNECTED)
  })
})

describe('a refused sign-in, a changed host key and ssh itself stopping are final', () => {
  it('Permission denied from the sign-in, and a password question that was cancelled', () => {
    expect(reachOf(end('Permission denied (publickey).'))).toBe('sign-in')
    expect(reachOf({ code: 255, stderr: '', timedOut: false, signInCancelled: true })).toBe('sign-in')
    expect(isFinalSshFailure({ code: 255, stderr: '', signInCancelled: true })).toBe(true)
    expect(sshFailure({ code: 255, stderr: 'Permission denied (publickey).', timedOut: false, signInNote: 'its own words' })).toBe('its own words')
  })

  it('a disconnect for too many authentication failures is a refused sign-in, in ssh\'s own form, final; another disconnect is not', () => {
    for (const stderr of [
      'Received disconnect from 192.0.2.1 port 22:2: Too many authentication failures\r\n',
      'Received disconnect from build.lan port 22:2: Too many authentication failures\r\nDisconnected from build.lan port 22\r\n',
      // A jump host's own, said before the closed connection.
      'Received disconnect from jump.lan port 22:2: Too many authentication failures\r\nConnection closed by UNKNOWN port 65535\r\n',
    ]) {
      expect(reachOf(end(stderr)), stderr).toBe('sign-in')
      expect(sshFailure(end(stderr)), stderr).toBe(KEY_SIGN_IN_REFUSED)
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
    }
    for (const stderr of [
      'Received disconnect from 192.0.2.1 port 22:2: Too many sessions\r\n',
      'Disconnected from 192.0.2.1 port 22\r\n',
      // Only ssh's own line counts: a word of a program in front of it does not.
      'the proxy said: Received disconnect from 192.0.2.1 port 22:2: Too many authentication failures\r\n',
    ]) {
      expect(reachOf(end(stderr)), stderr).toBe('lost')
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(false)
    }
  })

  it('a host key that is not the known one', () => {
    for (const stderr of ['Host key verification failed.\r\n', '@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@\r\nHost key verification failed.\r\n']) {
      expect(reachOf(end(stderr)), stderr).toBe('host-key')
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
    }
  })

  it('ssh that did not start, or stopped at one of its own configuration files: this computer\'s', () => {
    expect(reachOf({ code: null, stderr: '', timedOut: false, notStarted: true })).toBe('this-pc')
    expect(sshFailure({ code: null, stderr: '', timedOut: false, notStarted: true })).toBe(SSH_NOT_STARTED)
    for (const stderr of ['Bad owner or permissions on /home/u/.ssh/config\r\n', '/home/u/.ssh/config line 3: Bad configuration option: foo\r\n/home/u/.ssh/config: terminating, 1 bad configuration options\r\n']) {
      expect(reachOf(end(stderr)), stderr).toBe('this-pc')
      expect(sshFailure(end(stderr)), stderr).toBe(SSH_OWN_CONFIG)
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(true)
    }
  })
})

describe('what is not measured reads as lost', () => {
  it('an unknown 255: no line of ssh\'s own, a shell\'s words, a reason in another language, a link that dropped', () => {
    for (const stderr of [
      '',
      "'/bin/sh' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n",
      // The reason after the colon is the system's: one this does not know is no guess.
      'ssh: connect to host build.lan port 22: Zeitüberschreitung bei Verbindung\r\n',
      'ssh: connect to host build.lan port 22: Host is down\r\n',
      'client_loop: send disconnect: Broken pipe\r\n',
      'Timeout, server build.lan not responding.\r\n',
      'Connection to build.lan closed by remote host.\r\n',
    ]) {
      expect(reachOf(end(stderr)), stderr).toBe('lost')
      expect(sshFailure(end(stderr)), stderr).toBe(SSH_NOT_CONNECTED)
      expect(isFinalSshFailure(end(stderr)), stderr).toBe(false)
    }
  })

  it('a machine that was reached and answered no (refused) beats an address that did not answer, in the same text', () => {
    expect(reachOf(end('ssh: connect to host 2001:db8::1 port 22: Network is unreachable\r\nssh: connect to host 192.0.2.1 port 22: Connection refused\r\n'))).toBe('refused')
    expect(reachOf(end('ssh: connect to host 2001:db8::1 port 22: Network is unreachable\r\nssh: connect to host 192.0.2.1 port 22: Connection timed out\r\n'))).toBe('silent')
  })
})

describe('an ssh that did not fail has no state', () => {
  it('another exit, a clean one, a time-out of the app\'s own', () => {
    for (const code of [0, 1, 3, 127, 254, null]) expect(reachOf({ code, stderr: 'Permission denied', timedOut: false }), String(code)).toBeNull()
    expect(sshFailure({ code: 3, stderr: '', timedOut: false })).toBeNull()
    // The app's own time-out with no standard output from the machine is silence.
    expect(reachOf({ code: null, stderr: '', timedOut: true })).toBe('silent')
    expect(sshFailure({ code: null, stderr: '', timedOut: true })).toBe('the machine did not answer in time')
  })
})

describe('the app\'s own time-out reads silence only when no standard output came from the machine', () => {
  afterEach(() => { vi.useRealTimers() })
  // An exec's end as runScript gives it: what the machine printed before the app ended ssh is in stdout.
  const timedOut = (stdout: string) => ({ code: null, stdout, stderr: '', timedOut: true })

  it('runScript\'s end: the launcher\'s hash line, or any text, said before the time-out is a machine that answered: lost, with the same words', () => {
    expect(reachOf(timedOut(''))).toBe('silent')
    for (const said of ['AICC-HASH 00000000000000000000000000000000 ok\r\n', 'some rc file text\n', 'x']) {
      expect(reachOf(timedOut(said)), said).toBe('lost')
      expect(sshFailure(timedOut(said)), said).toBe('the machine did not answer in time')
    }
  })

  it('only standard output counts: a login banner arrives on standard error, so a machine that showed its banner and then hung still reads silent', () => {
    expect(reachOf({ code: null, stdout: '', stderr: 'Welcome to build.lan\r\n', timedOut: true })).toBe('silent')
  })

  // A stalled bridge: ssh started, and the host's side prints `heard` (or nothing) and never the launcher's hash line.
  const stalled = (heard: string) => {
    const ssh = new FakeSsh({ answer: () => ({}) })
    ssh.spawn = (() => {
      const child = new FakeChild(41000)
      if (heard) child.stdout.write(heard)
      return child as unknown as ChildProcess
    }) as typeof ssh.spawn
    return ssh
  }
  const N = '0'.repeat(32)
  const values = [N, '1'.repeat(32), '2'.repeat(32), `0.1.0-${'a'.repeat(12)}`, 'a'.repeat(64), `rm${'3'.repeat(30)}`]
  const target = { host: 'build.lan', port: 22, user: 'dev' }

  it('openScriptStream\'s own time-out: silent when no byte came from the machine, lost when one did; never final, the words unchanged', async () => {
    for (const [heard, reach] of [['', 'silent'], ['some rc file text\n', 'lost']] as const) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const settled = openScriptStream(stalled(heard), target, 'bridge', values, N, 5000).catch((e) => e as Error)
      await vi.advanceTimersByTimeAsync(0)
      await vi.advanceTimersByTimeAsync(5001)
      expect(await settled, JSON.stringify(heard)).toMatchObject({ message: 'the machine did not answer in time', reach, final: false })
      vi.useRealTimers()
    }
  })
})

describe('the failure of a start and the answer of a look carry the state', () => {
  const N = '0'.repeat(32)
  const SHA = 'a'.repeat(64)
  const target = { host: 'build.lan', port: 22, user: 'dev' }
  const values = [N, '1'.repeat(32), '2'.repeat(32), `0.1.0-${SHA.slice(0, 12)}`, SHA, `rm${'3'.repeat(30)}`]
  const cut = (code: number | null, stderr: string) => new FakeSsh({ answer: () => ({}), bridgeCut: () => ({ code, stderr }) })

  it('openScriptStream rejects with the state beside its words and final, for each way ssh failed', async () => {
    for (const row of MEASURED.filter((r) => r.system === 'windows')) {
      await expect(openScriptStream(cut(255, row.stderr), target, 'bridge', values, N, 5000), row.scenario).rejects.toMatchObject({ message: row.says, reach: row.state, final: FINAL.includes(row.state) })
    }
  })

  it('a launcher or a helper that answered carries none: the machine was reached', async () => {
    const err = await openScriptStream(cut(3, ''), target, 'bridge', values, N, 5000).catch((e) => e as Error)
    expect(err).toMatchObject({ message: 'no session helper holds this session on the machine', final: true })
    expect(err).not.toHaveProperty('reach')
    const exit1 = await openScriptStream(cut(1, ''), target, 'bridge', values, N, 5000).catch((e) => e as Error)
    expect(exit1).not.toHaveProperty('reach')
  })

  it('an ssh that was never started says this computer\'s', async () => {
    const none = new FakeSsh({ answer: () => ({}) })
    none.sshPath = () => { throw new Error('no ssh program was found') }
    await expect(openScriptStream(none, target, 'bridge', values, N, 5000)).rejects.toMatchObject({ reach: 'this-pc', final: false })
  })

  it('listKept\'s answer for a machine ssh could not reach says how far it got, and has no word of it for one that was reached', async () => {
    const m: RemoteMachineRecord = {
      did: '0123456789abcdef0123456789abcdef', host: 'build.lan', port: 22, user: 'dev', label: 'Build', addedAt: 1,
      os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
      path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
      logind: { kill: 'no', exclude: 'root', linger: 'no' },
    }
    const ask = (code: number, stderr: string) => listKept({ runner: new FakeSsh({ answer: () => ({ code, stderr }) }), installId: 'f'.repeat(32), log: () => {} }, m)
    expect(await ask(255, 'ssh: connect to host build.lan port 22: Operation timed out\r\n')).toEqual({ ok: false, why: `build.lan could not be reached: ${DID_NOT_ANSWER}`, how: 'silent' })
    expect(await ask(255, 'Permission denied (publickey).\r\n')).toEqual({ ok: false, why: `build.lan could not be reached: ${KEY_SIGN_IN_REFUSED}`, how: 'sign-in' })
    // A listing the helper did not give, on a machine that was reached: no word of how far.
    const reached = await ask(0, '')
    expect(reached.ok).toBe(false)
    expect(reached).not.toHaveProperty('how')
  })
})
