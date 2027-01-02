/**
 * F24 (2.1.3-beta.42, lane REACH41, PR 1): what the app's own ping says on each
 * system, for the readings the one-ping check of a later PR rests on.
 *
 * Run only by the dispatch-only remote-host-facts jobs of ci.yml, on GitHub's
 * own runners, through `node tests/live/remote-host-facts.mjs ping` (which
 * runs this file under vitest and puts each reading in the journal). Never on a
 * person's computer, and never against a machine that is not the runner itself:
 * every address it pings is the runner's own, or one reserved for documentation
 * (RFC 5737 TEST-NET-1 for IPv4, RFC 3849 for IPv6). The one route it makes is
 * to such an address, on the runner, and is taken away at the end.
 *
 * It calls host-ping.ts's own buildPingArgs and pingBinary, as they are in the
 * tree, so a change to the arguments is read here the next time it runs. It
 * prints nothing else of the app: each reading is the output, exit status and
 * time of one ping, and is written to FACTS_PING_FILE as one JSON list.
 *
 * F25 and F26 (REACH41 PR 6) are two more facts of the same file: F25, what the
 * app's own one answer (host-ping.ts pingOnce: true, false or null) is for each
 * of the cases above, on this system; F26, what this computer's address towards
 * one host is (reach-address.ts addressToward: a UDP socket connected to it,
 * which sends nothing; a name is looked up once). Their scenarios are named
 * F25.<name> and F26.<name>, and the readings of the address are the runner's own
 * addresses, which are never printed anywhere but this journal of a throwaway runner.
 */
import { describe, it } from 'vitest'
import { execFile, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import { buildPingArgs, HOST_PING_TIMEOUT_MS, pingBinary, pingOnce } from '../../src/main/host-ping'
import { addressToward } from '../../src/main/remote-helper/reach-address'

interface Reading {
  scenario: string
  host: string
  command: string
  exit: number | string | null
  ms: number
  stdout: string
  stderr: string
}

const platform = process.platform
const readings: Reading[] = []
const clip = (s: unknown): string => String(s ?? '').replace(/\r/g, '').trim().slice(0, 1200)

/** One ping as the app builds it (host-ping.ts): the app's binary and arguments, its own time-out, no shell. */
function ping(scenario: string, host: string): Promise<void> {
  const args = buildPingArgs(host, platform)
  const t0 = Date.now()
  return new Promise((resolve) => {
    try {
      execFile(pingBinary(platform), args, { timeout: HOST_PING_TIMEOUT_MS, windowsHide: true }, (err, stdout, stderr) => {
        const code = err ? ((err as NodeJS.ErrnoException & { code?: number | string }).code ?? 'error') : 0
        readings.push({ scenario, host, command: `${pingBinary(platform)} ${args.join(' ')}`, exit: code, ms: Date.now() - t0, stdout: clip(stdout), stderr: clip(stderr) })
        resolve()
      })
    } catch (e) {
      readings.push({ scenario, host, command: `${pingBinary(platform)} ${args.join(' ')}`, exit: 'not started', ms: Date.now() - t0, stdout: '', stderr: clip((e as Error).message) })
      resolve()
    }
  })
}

const run = (cmd: string): { status: number | null; text: string } => {
  const r = platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 60_000, windowsHide: true })
    : spawnSync('bash', ['-c', cmd], { encoding: 'utf8', timeout: 60_000 })
  return { status: r.status, text: clip(`${r.stdout ?? ''} ${r.stderr ?? ''}`) }
}

/** The runner's own first non-internal IPv4 address, or null. */
function ownAddress(): string | null {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (!a.internal && a.family === 'IPv4') return a.address
  }
  return null
}

describe('F24: the app\'s own ping on this system', () => {
  it('an answered IPv4 address, the runner\'s own, a silent one, and the IPv6 pair', async () => {
    await ping('answered-v4-loopback', '127.0.0.1')
    const own = ownAddress()
    if (own) await ping('answered-v4-own', own)
    // RFC 5737 TEST-NET-1: reserved for documentation, nobody owns it.
    await ping('silent-v4', '192.0.2.1')
    await ping('answered-v6-loopback', '::1')
    // RFC 3849: the documentation prefix.
    await ping('silent-v6', '2001:db8::1')
  }, 120_000)

  it('one its own router calls unreachable: a route marked so, made on the runner for a documentation address', async () => {
    const target = '192.0.2.30'
    const make = platform === 'linux' ? `sudo -n ip route add unreachable ${target}/32`
      : platform === 'darwin' ? `sudo -n route -n add -host ${target} 127.0.0.1 -reject`
        : null
    const undo = platform === 'linux' ? `sudo -n ip route del unreachable ${target}/32`
      : platform === 'darwin' ? `sudo -n route -n delete -host ${target}`
        : null
    if (!make || !undo) {
      readings.push({ scenario: 'router-unreachable-v4', host: target, command: '', exit: 'not made', ms: 0, stdout: '', stderr: 'no way to make a route the runner\'s own router refuses on this system' })
      return
    }
    const made = run(make)
    try {
      if (made.status !== 0) {
        readings.push({ scenario: 'router-unreachable-v4', host: target, command: make, exit: 'not made', ms: 0, stdout: '', stderr: made.text })
        return
      }
      await ping('router-unreachable-v4', target)
    } finally {
      run(undo)
    }
  }, 60_000)

  it('how long os.networkInterfaces takes (the one reading of this computer\'s addresses a later PR makes on a timer)', () => {
    const t0 = process.hrtime.bigint()
    let n = 0
    for (let i = 0; i < 100; i++) n = Object.keys(os.networkInterfaces()).length
    const ms = Number(process.hrtime.bigint() - t0) / 1e6
    readings.push({ scenario: 'networkInterfaces-x100', host: '', command: 'os.networkInterfaces() x 100', exit: 0, ms: Math.round(ms * 10) / 10, stdout: `${n} interfaces`, stderr: '' })
  })

  it('F25: the app\'s own one answer (pingOnce) for each case: the runner\'s own address, a silent one, a loopback, IPv6, a name, and a route its router refuses', async () => {
    const once = async (scenario: string, host: string): Promise<void> => {
      const t0 = Date.now()
      let answer: boolean | null | 'threw'
      try { answer = await pingOnce(host) } catch { answer = 'threw' }
      readings.push({ scenario: `F25.${scenario}`, host, command: `pingOnce(${host})`, exit: String(answer), ms: Date.now() - t0, stdout: `pingOnce -> ${String(answer)}`, stderr: '' })
    }
    const own = ownAddress()
    if (own) await once('answered-v4-own', own)
    await once('loopback-v4', '127.0.0.1')
    await once('silent-v4', '192.0.2.1')
    await once('v6-loopback', '::1')
    await once('v6-silent', '2001:db8::1')
    await once('name-localhost', 'localhost')
    await once('option-as-host', '-c1')
    const target = '192.0.2.31'
    const make = platform === 'linux' ? `sudo -n ip route add unreachable ${target}/32`
      : platform === 'darwin' ? `sudo -n route -n add -host ${target} 127.0.0.1 -reject`
        : null
    const undo = platform === 'linux' ? `sudo -n ip route del unreachable ${target}/32`
      : platform === 'darwin' ? `sudo -n route -n delete -host ${target}`
        : null
    if (!make || !undo) {
      readings.push({ scenario: 'F25.router-unreachable-v4', host: target, command: '', exit: 'not made', ms: 0, stdout: '', stderr: 'no way to make a route the runner\'s own router refuses on this system' })
      return
    }
    const made = run(make)
    try {
      if (made.status !== 0) readings.push({ scenario: 'F25.router-unreachable-v4', host: target, command: make, exit: 'not made', ms: 0, stdout: '', stderr: made.text })
      else await once('router-unreachable-v4', target)
    } finally {
      run(undo)
    }
  }, 120_000)

  it('F26: this computer\'s address towards one host (addressToward): the runner\'s own address, loopbacks, documentation addresses, a name and a name that does not exist', async () => {
    const toward = async (scenario: string, host: string): Promise<void> => {
      const t0 = Date.now()
      let answer: string | null | 'threw'
      try { answer = await addressToward(host, 22) } catch { answer = 'threw' }
      readings.push({ scenario: `F26.${scenario}`, host, command: `addressToward(${host}, 22)`, exit: answer === null ? 'null' : answer === 'threw' ? 'threw' : 'address', ms: Date.now() - t0, stdout: `addressToward -> ${String(answer)}`, stderr: '' })
    }
    const own = ownAddress()
    if (own) await toward('v4-own', own)
    await toward('v4-loopback', '127.0.0.1')
    await toward('v6-loopback', '::1')
    await toward('v4-documentation', '192.0.2.1')
    await toward('v6-documentation', '2001:db8::1')
    await toward('name-localhost', 'localhost')
    // RFC 6761: .invalid never resolves.
    await toward('name-invalid', 'nosuch.invalid')
    await toward('option-as-host', '-oProxyCommand=id')
  }, 120_000)

  it('writes the readings', () => {
    const file = process.env.FACTS_PING_FILE
    if (!file) throw new Error('FACTS_PING_FILE is not set (this file runs through remote-host-facts.mjs ping only)')
    writeFileSync(file, JSON.stringify(readings, null, 2))
  })
})
