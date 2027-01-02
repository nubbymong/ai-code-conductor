/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the one ping a failed try may ask for (src/main/host-ping.ts), read from what the system's ping
 * prints. It says Ping only when ssh heard nothing and the host's echo was answered, so an answer counts only with a reply's own TTL
 * in the output: every other line (a router's "Destination host unreachable", a timeout, an IPv6 reply that carries no TTL on
 * Windows) is no answer.
 *
 * The texts below are MEASURED (REACH41 PR 1, probe F24, GitHub's own runners; the F24 journal of run 50556228385), each with its
 * system. Nothing here starts a ping, resolves a name or opens a socket: execFile is a fake, in every test.
 */
import { describe, it, expect } from 'vitest'
import { pingAnswer, pingOnce, pingProgram, buildPingArgs, HOST_PING_TIMEOUT_MS } from '../../src/main/host-ping'

// ── measured output ─────────────────────────────────────────────────────────

const LINUX_ANSWERED = 'PING 127.0.0.1 (127.0.0.1) 56(84) bytes of data.\n64 bytes from 127.0.0.1: icmp_seq=1 ttl=64 time=0.045 ms\n\n--- 127.0.0.1 ping statistics ---\n1 packets transmitted, 1 received, 0% packet loss, time 0ms\nrtt min/avg/max/mdev = 0.045/0.045/0.045/0.000 ms'
const LINUX_SILENT = 'PING 192.0.2.1 (192.0.2.1) 56(84) bytes of data.\n\n--- 192.0.2.1 ping statistics ---\n1 packets transmitted, 0 received, 100% packet loss, time 0ms'
const LINUX_IPV6_ANSWERED = 'PING ::1 (::1) 56 data bytes\n64 bytes from ::1: icmp_seq=1 ttl=64 time=0.028 ms\n\n--- ::1 ping statistics ---\n1 packets transmitted, 1 received, 0% packet loss, time 0ms'
const MAC_ANSWERED = 'PING 192.168.64.5 (192.168.64.5): 56 data bytes\n64 bytes from 192.168.64.5: icmp_seq=0 ttl=64 time=0.409 ms\n\n--- 192.168.64.5 ping statistics ---\n1 packets transmitted, 1 packets received, 0.0% packet loss'
const MAC_SILENT = 'PING 192.0.2.1 (192.0.2.1): 56 data bytes\n\n--- 192.0.2.1 ping statistics ---\n1 packets transmitted, 0 packets received, 100.0% packet loss'
const WIN_ANSWERED = 'Pinging 127.0.0.1 with 32 bytes of data:\nReply from 127.0.0.1: bytes=32 time<1ms TTL=128\n\nPing statistics for 127.0.0.1:\n    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),\nApproximate round trip times in milli-seconds:\n    Minimum = 0ms, Maximum = 0ms, Average = 0ms'
const WIN_SILENT = 'Pinging 192.0.2.1 with 32 bytes of data:\nRequest timed out.\n\nPing statistics for 192.0.2.1:\n    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),'
// Windows prints no TTL for an IPv6 reply (measured): an answer it cannot tell from a router's refusal.
const WIN_IPV6_REPLY_NO_TTL = 'Pinging ::1 with 32 bytes of data:\nReply from ::1: time<1ms \n\nPing statistics for ::1:\n    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),'
const WIN_IPV6_FAILED = 'Pinging 2001:db8::1 with 32 bytes of data:\nPING: transmit failed. General failure. \n\nPing statistics for 2001:db8::1:\n    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),'
// Not measured (a runner has no router that refuses): Windows says it with exit 0 and a reply line from the router, and no TTL.
const WIN_ROUTER_UNREACHABLE = 'Pinging 192.0.2.30 with 32 bytes of data:\nReply from 198.51.100.1: Destination host unreachable.\n\nPing statistics for 192.0.2.30:\n    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),'
const WIN_TTL_EXPIRED = 'Pinging 192.0.2.30 with 32 bytes of data:\nReply from 198.51.100.1: TTL expired in transit.\n'

describe('pingAnswer: a reply counts only with its own TTL', () => {
  it('reads the measured replies of each system as answered', () => {
    expect(pingAnswer(LINUX_ANSWERED), 'linux').toBe(true)
    expect(pingAnswer(MAC_ANSWERED), 'macos').toBe(true)
    expect(pingAnswer(WIN_ANSWERED), 'windows').toBe(true)
  })

  it('reads the measured silence and failures of each system as no answer', () => {
    expect(pingAnswer(LINUX_SILENT), 'linux silent').toBe(false)
    expect(pingAnswer(MAC_SILENT), 'macos silent').toBe(false)
    expect(pingAnswer(WIN_SILENT), 'windows silent').toBe(false)
    expect(pingAnswer(WIN_IPV6_FAILED), 'windows IPv6 failed').toBe(false)
    expect(pingAnswer(''), 'nothing').toBe(false)
  })

  it('does not count a reply that carries no TTL: Windows\'s IPv6 reply, and a router that says Destination host unreachable', () => {
    expect(pingAnswer(WIN_IPV6_REPLY_NO_TTL)).toBe(false)
    expect(pingAnswer(WIN_ROUTER_UNREACHABLE)).toBe(false)
    expect(pingAnswer(WIN_TTL_EXPIRED)).toBe(false)
  })

  it('counts the TTL of an IPv6 reply where the system prints it (Linux), but the owner never pings an IPv6 host (pingOnce)', () => {
    expect(pingAnswer(LINUX_IPV6_ANSWERED)).toBe(true)
  })

  it('a TTL needs its number: ttl alone, ttl= with nothing, or a word that only contains ttl, is no reply', () => {
    for (const t of ['ttl', 'ttl=', 'TTL expired', 'bottle=3', 'ttl=abc', 'ttl=1234567']) expect(pingAnswer(t), t).toBe(false)
  })

  it('only reads text: anything else is no answer', () => {
    for (const v of [undefined, null, 5, {}, ['ttl=64']]) expect(pingAnswer(v as unknown as string)).toBe(false)
  })
})

// ── the process start: a fake execFile, in every case ──────────────────────

interface Call { file: string; args: string[]; options: Record<string, unknown> }

/** A fake execFile (child_process's shape) that records its calls and answers from a script. */
function fakeExec(answer: { stdout?: string; stderr?: string; error?: (Error & { code?: unknown }) | null; throws?: Error }) {
  const calls: Call[] = []
  const execFile = ((file: string, args: string[], options: Record<string, unknown>, cb: (e: Error | null, stdout: string, stderr: string) => void) => {
    calls.push({ file, args, options })
    if (answer.throws) throw answer.throws
    queueMicrotask(() => cb(answer.error ?? null, answer.stdout ?? '', answer.stderr ?? ''))
    return {}
  }) as unknown as NonNullable<Parameters<typeof pingOnce>[2]>['execFile']
  return { calls, execFile }
}

const WIN_ENV = { SystemRoot: 'C:\\Windows' } as NodeJS.ProcessEnv

describe('pingOnce: one echo, started with execFile and a fixed argv, never a shell', () => {
  it('starts the system\'s ping once with the platform\'s arguments, the host last and alone, and no shell', async () => {
    for (const [platform, file] of [['linux', 'ping'], ['darwin', 'ping']] as const) {
      const f = fakeExec({ stdout: platform === 'linux' ? LINUX_ANSWERED : MAC_ANSWERED })
      expect(await pingOnce('192.0.2.7', undefined, { execFile: f.execFile, platform, env: {} }), platform).toBe(true)
      expect(f.calls).toHaveLength(1)
      expect(f.calls[0].file).toBe(file)
      expect(f.calls[0].args).toEqual(buildPingArgs('192.0.2.7', platform))
      expect(f.calls[0].options.shell, 'no shell').toBeUndefined()
      expect(f.calls[0].options.windowsHide).toBe(true)
      expect(f.calls[0].options.timeout).toBeGreaterThanOrEqual(HOST_PING_TIMEOUT_MS)
      expect(f.calls[0].options.maxBuffer, 'its output is bounded').toBeLessThanOrEqual(1 << 16)
    }
  })

  it('starts Windows\'s ping from the system folder, never by a bare name a search could resolve elsewhere', async () => {
    const f = fakeExec({ stdout: WIN_ANSWERED })
    expect(await pingOnce('192.0.2.7', undefined, { execFile: f.execFile, platform: 'win32', env: WIN_ENV })).toBe(true)
    expect(f.calls[0].file).toBe('C:\\Windows\\System32\\ping.exe')
    expect(f.calls[0].args).toEqual(['-n', '1', '-w', '3000', '192.0.2.7'])
    expect(pingProgram('win32', WIN_ENV)).toBe('C:\\Windows\\System32\\ping.exe')
    expect(pingProgram('linux', {})).toBe('ping')
  })

  it('starts nothing on Windows when there is no plain system folder to name it from: not decided', async () => {
    for (const env of [{}, { SystemRoot: '..\\evil' }, { SystemRoot: '\\\\server\\share' }, { SystemRoot: 'C:\\Win%x%' }] as NodeJS.ProcessEnv[]) {
      const f = fakeExec({ stdout: WIN_ANSWERED })
      expect(await pingOnce('192.0.2.7', undefined, { execFile: f.execFile, platform: 'win32', env })).toBeNull()
      expect(f.calls).toHaveLength(0)
    }
  })

  it('reads a reply as true, silence as false, whatever the exit code says', async () => {
    // A ping that heard nothing ends with an error code on Linux and macOS; Windows ends with 0 for a router's refusal.
    const silent = Object.assign(new Error('Command failed'), { code: 1 })
    expect(await pingOnce('192.0.2.7', undefined, { execFile: fakeExec({ stdout: LINUX_SILENT, error: silent }).execFile, platform: 'linux', env: {} })).toBe(false)
    expect(await pingOnce('192.0.2.7', undefined, { execFile: fakeExec({ stdout: WIN_ROUTER_UNREACHABLE }).execFile, platform: 'win32', env: WIN_ENV })).toBe(false)
    expect(await pingOnce('192.0.2.7', undefined, { execFile: fakeExec({ stdout: WIN_SILENT, error: silent }).execFile, platform: 'win32', env: WIN_ENV })).toBe(false)
    // An error code with a reply in the output is still a reply.
    expect(await pingOnce('192.0.2.7', undefined, { execFile: fakeExec({ stdout: MAC_ANSWERED, error: silent }).execFile, platform: 'darwin', env: {} })).toBe(true)
  })

  it('is not decided (null) where the ping could not run: no such program, a start that threw, an abort', async () => {
    const enoent = Object.assign(new Error('spawn ping ENOENT'), { code: 'ENOENT' })
    expect(await pingOnce('192.0.2.7', undefined, { execFile: fakeExec({ error: enoent }).execFile, platform: 'linux', env: {} })).toBeNull()
    expect(await pingOnce('192.0.2.7', undefined, { execFile: fakeExec({ throws: new Error('EACCES') }).execFile, platform: 'linux', env: {} })).toBeNull()
    const ac = new AbortController()
    ac.abort()
    const aborted = Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' })
    expect(await pingOnce('192.0.2.7', ac.signal, { execFile: fakeExec({ error: aborted }).execFile, platform: 'linux', env: {} })).toBeNull()
    // A signal that is aborted already starts nothing.
    const g = fakeExec({ stdout: LINUX_ANSWERED })
    expect(await pingOnce('192.0.2.7', ac.signal, { execFile: g.execFile, platform: 'linux', env: {} })).toBeNull()
    expect(g.calls).toHaveLength(0)
  })

  it('REFUSES a host that is not a host, before any process starts: an option, a shell word, a scope, a space, an odd length', async () => {
    for (const h of ['-oProxyCommand=id', '--help', '-n', 'pi.local; id', 'pi.local|id', 'pi.local%eth0', 'pi local', 'pi.local\n', '', 'a'.repeat(256), '$(id)', '`id`']) {
      const f = fakeExec({ stdout: LINUX_ANSWERED })
      expect(await pingOnce(h, undefined, { execFile: f.execFile, platform: 'linux', env: {} }), JSON.stringify(h)).toBeNull()
      expect(f.calls, JSON.stringify(h)).toHaveLength(0)
    }
    for (const h of [undefined, null, 5, {}, ['pi.local']]) {
      const f = fakeExec({ stdout: LINUX_ANSWERED })
      expect(await pingOnce(h as unknown as string, undefined, { execFile: f.execFile, platform: 'linux', env: {} })).toBeNull()
      expect(f.calls).toHaveLength(0)
    }
  })

  it('pings IPv4 and names only: an IPv6 address is never pinged (Windows prints no TTL for it, macOS\'s ping takes none), so it reads No answer', async () => {
    for (const h of ['::1', '2001:db8::1', '[2001:db8::1]', 'fe80::1', '::ffff:192.0.2.7', '2001:DB8:0:0:0:0:0:1']) {
      const f = fakeExec({ stdout: LINUX_IPV6_ANSWERED })
      expect(await pingOnce(h, undefined, { execFile: f.execFile, platform: 'linux', env: {} }), h).toBeNull()
      expect(f.calls, h).toHaveLength(0)
    }
    const name = fakeExec({ stdout: LINUX_ANSWERED })
    expect(await pingOnce('pi.local', undefined, { execFile: name.execFile, platform: 'linux', env: {} })).toBe(true)
    expect(name.calls).toHaveLength(1)
  })

  it('does not ping this computer\'s own loopback: it always answers and says nothing of the machine', async () => {
    for (const h of ['127.0.0.1', '127.1.2.3', 'localhost', 'LOCALHOST']) {
      const f = fakeExec({ stdout: LINUX_ANSWERED })
      expect(await pingOnce(h, undefined, { execFile: f.execFile, platform: 'linux', env: {} }), h).toBeNull()
      expect(f.calls, h).toHaveLength(0)
    }
  })

  it('hands the process the abort signal, so a machine that is forgotten or an app that quits does not wait for it', async () => {
    const f = fakeExec({ stdout: LINUX_SILENT })
    const ac = new AbortController()
    await pingOnce('192.0.2.7', ac.signal, { execFile: f.execFile, platform: 'linux', env: {} })
    expect(f.calls[0].options.signal).toBe(ac.signal)
  })
})
