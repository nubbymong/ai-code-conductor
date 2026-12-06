import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { buildSshArgs, buildSshExecArgs } from '../../src/main/ssh-args'

// pty-manager builds the ssh argv from this helper; these pin the EXACT argv
// (order, pairing, and length) reaching ssh/ssh.exe per platform. Whole-array
// toEqual is deliberate: a membership check (arrayContaining) can't catch a
// dropped `-o`, and an orphaned `ControlPath=none` would become a positional
// argument -- i.e. the remote command -- breaking every win32 SSH session.
const target = { username: 'me', host: 'example.com', port: 22 }
// ServerAlive* are part of BASE, not a platform extra: #242 adds them on every
// platform so a dead-but-open TCP connection surfaces and tmux reconnect can
// take over. They sit inside the base literal, before the win32 mux override.
const BASE = [
  'me@example.com', '-p', '22', '-t',
  '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'ServerAliveInterval=30',
  '-o', 'ServerAliveCountMax=3',
]
const WIN_MUX = ['-o', 'ControlMaster=no', '-o', 'ControlPath=none']
const TUNNEL = ['-R', '5111:127.0.0.1:5111']

describe('buildSshArgs', () => {
  it('linux/darwin, no tunnel: base flags only, user config untouched', () => {
    expect(buildSshArgs(target, 0, 'linux')).toEqual([...BASE])
    expect(buildSshArgs(target, 0, 'darwin')).toEqual([...BASE])
  })

  it('linux/darwin, tunnel: base flags + the 127.0.0.1 reverse tunnel', () => {
    expect(buildSshArgs(target, 5111, 'linux')).toEqual([...BASE, ...TUNNEL])
  })

  it('win32, no tunnel: base flags + BOTH ControlMaster=no and ControlPath=none, each with its own -o (#241)', () => {
    // Exact array: a single-`-o` mutant (orphaned ControlPath=none) fails here.
    expect(buildSshArgs(target, 0, 'win32')).toEqual([...BASE, ...WIN_MUX])
  })

  it('win32, tunnel: the mux override precedes the reverse tunnel, both present (#241)', () => {
    expect(buildSshArgs(target, 5111, 'win32')).toEqual([...BASE, ...WIN_MUX, ...TUNNEL])
  })

  it('does NOT disable ControlMaster/ControlPath on non-win32 platforms', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const args = buildSshArgs(target, 0, platform)
      expect(args).not.toContain('ControlMaster=no')
      expect(args).not.toContain('ControlPath=none')
    }
  })

  it('adds the reverse tunnel only when mcpPort > 0, and never to `localhost` (the IPv6 footgun)', () => {
    expect(buildSshArgs(target, 0, 'linux').some((a) => a.startsWith('-R'))).toBe(false)
    expect(buildSshArgs(target, 0, 'win32').some((a) => a.startsWith('-R'))).toBe(false)
    expect(buildSshArgs(target, 5111, 'win32')).not.toContain('5111:localhost:5111')
  })

  it('emits every -o flag as a separate argv entry (never a joined string)', () => {
    // node-pty passes argv straight to CreateProcess; a joined "-o Foo=bar"
    // entry would be parsed by ssh.exe as a single malformed option.
    // 5 = StrictHostKeyChecking + ServerAliveInterval + ServerAliveCountMax
    // (#242, all platforms) + ControlMaster + ControlPath (#241, win32-only).
    const args = buildSshArgs(target, 0, 'win32')
    expect(args.filter((a) => a === '-o')).toHaveLength(5)
    expect(args.some((a) => a.includes(' '))).toBe(false)
  })

  // #24: a distinct per-session REMOTE listen port forwarded to the ONE shared
  // LOCAL server port, so two sessions to the same host don't collide on a
  // single fixed port. Mutation to prove this: revert the `-R` to
  // `${mcpPort}:127.0.0.1:${mcpPort}` — both assertions below fail.
  it('#24: forwards the per-session remote listen port to the shared local port', () => {
    expect(buildSshArgs(target, 5111, 'linux', 40001)).toEqual([...BASE, '-R', '40001:127.0.0.1:5111'])
    // Two concurrent sessions → two distinct remote binds, same local target.
    expect(buildSshArgs(target, 5111, 'linux', 40002)).toEqual([...BASE, '-R', '40002:127.0.0.1:5111'])
  })

  it('#24: defaults the remote port to mcpPort (pre-#24 shape) when omitted or 0', () => {
    expect(buildSshArgs(target, 5111, 'linux')).toEqual([...BASE, '-R', '5111:127.0.0.1:5111'])
    expect(buildSshArgs(target, 5111, 'linux', 0)).toEqual([...BASE, '-R', '5111:127.0.0.1:5111'])
  })

  it('#24: no tunnel when the local server is down (mcpPort 0), regardless of remote port', () => {
    expect(buildSshArgs(target, 0, 'linux', 40001).some((a) => a === '-R')).toBe(false)
  })

  // #242: tmux persistence depends on the connection eventually noticing
  // it's dead (see the doc comment on buildSshArgs). Unlike ControlMaster,
  // this is NOT platform-conditional.
  it('sets ServerAliveInterval=30 and ServerAliveCountMax=3 on every platform (#242)', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const args = buildSshArgs(target, 0, platform)
      expect(args).toContain('ServerAliveInterval=30')
      expect(args).toContain('ServerAliveCountMax=3')
    }
  })
})

// #265 finding 2: the builder is the argv SINK for `${username}@${host}`. ssh
// parses a leading `-` as an option (`-oProxyCommand=...` = local RCE), so the
// builder re-asserts the charset the IPC schema also gates — defence-in-depth
// against a call site that bypasses Zod and rebuilds the primitive directly.
describe('buildSshArgs rejects an option-like or whitespace host/username (sink guard)', () => {
  const rejects = /Refusing to build SSH args/
  it.each([
    ['username', '-oProxyCommand=touch /tmp/pwn'],
    ['username', '-l'],
    ['username', '- '],
    ['host', '-oProxyCommand=id'],
    ['host', '-p2222'],
  ])('throws on a leading-dash %s (%s)', (field, bad) => {
    const t = { ...target, [field]: bad }
    expect(() => buildSshArgs(t, 0, 'win32')).toThrow(rejects)
  })

  it.each([
    ['username', 'me\tx'],
    ['username', ' me'],
    ['username', 'me '],
    ['username', 'me\nx'],
    ['host', 'example.com host2'],
    ['host', 'example.com\nrm'],
  ])('throws on whitespace in %s (%s)', (field, bad) => {
    const t = { ...target, [field]: bad }
    expect(() => buildSshArgs(t, 0, 'linux')).toThrow(rejects)
  })

  it('throws on an empty username or host', () => {
    expect(() => buildSshArgs({ ...target, username: '' }, 0, 'linux')).toThrow(rejects)
    expect(() => buildSshArgs({ ...target, host: '' }, 0, 'linux')).toThrow(rejects)
  })

  it('still accepts real hosts/usernames with internal dashes, IPv6, and DOMAIN\\user', () => {
    expect(() => buildSshArgs({ username: 'my-user', host: 'my-host.example.com', port: 22 }, 0, 'linux')).not.toThrow()
    expect(() => buildSshArgs({ username: 'root', host: '[2001:db8::1]', port: 22 }, 0, 'linux')).not.toThrow()
    expect(() => buildSshArgs({ username: 'DOMAIN\\me', host: '10.0.0.5', port: 22 }, 0, 'win32')).not.toThrow()
  })
})

// Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows account
// name): the user name takes the shared rule (shared/remote-names.ts). A
// space inside it, an apostrophe and letters outside ASCII are taken; the
// destination stays ONE argv entry, byte-identical, and node-pty's Windows
// command line for ssh.exe reads back (by the C runtime's rule ssh.exe parses
// its line with) to that same entry.
describe('buildSshArgs: any legal Windows account name is one argv entry, byte-identical (lane L7 part 2f)', () => {
  const NAMES = ["Sean O'Brien", 'Space Name', 'aicc sp', 'Zo\u00eb Br\u00ebn', '\u7528\u6237 \u540d', 'CORP\\Sean O\'Brien', 'a$b%c!d^e&f(g)h{i}j`k#l~m', 'dev@corp']
  /** The C runtime's (and CommandLineToArgvW's) reading of a Windows command line. */
  function parseWindowsLine(line: string): string[] {
    const out: string[] = []
    let i = 0
    for (;;) {
      while (line[i] === ' ' || line[i] === '\t') i++
      if (i >= line.length) return out
      let arg = ''
      let quoted = false
      while (i < line.length && (quoted || (line[i] !== ' ' && line[i] !== '\t'))) {
        let slashes = 0
        while (line[i] === '\\') { slashes++; i++ }
        if (line[i] === '"') {
          arg += '\\'.repeat(Math.floor(slashes / 2))
          if (slashes % 2 === 1) { arg += '"'; i++; continue }
          if (quoted && line[i + 1] === '"') { arg += '"'; i += 2; continue }
          quoted = !quoted
          i++
          continue
        }
        arg += '\\'.repeat(slashes)
        if (i < line.length && (quoted || (line[i] !== ' ' && line[i] !== '\t'))) { arg += line[i]; i++ }
      }
      out.push(arg)
    }
  }
  const { argsToCommandLine } = createRequire(__filename)('node-pty/lib/windowsPtyAgent.js') as { argsToCommandLine: (f: string, a: string[]) => string }

  it('the reader reads back what node-pty writes, for the control lines', () => {
    expect(parseWindowsLine(argsToCommandLine('C:\\Windows\\System32\\OpenSSH\\ssh.exe', ['a b', 'c', 'd\\e f\\']))).toEqual(['C:\\Windows\\System32\\OpenSSH\\ssh.exe', 'a b', 'c', 'd\\e f\\'])
  })

  for (const username of NAMES) {
    it(`${JSON.stringify(username)}: the destination is the first entry, the name whole before the last @, and ssh.exe reads it back as one argument`, () => {
      for (const platform of ['win32', 'linux', 'darwin'] as const) {
        const args = buildSshArgs({ username, host: '127.0.0.1', port: 22 }, 0, platform)
        expect(args[0], platform).toBe(`${username}@127.0.0.1`)
        expect(args[0].slice(0, args[0].lastIndexOf('@')), platform).toBe(username)
        expect(args.filter((a) => a.includes(username)), platform).toHaveLength(1)
        const exec = buildSshExecArgs({ username, host: '127.0.0.1', port: 22 }, 'true', platform)
        expect(exec[0], platform).toBe(`${username}@127.0.0.1`)
        expect(exec[exec.length - 1], platform).toBe('true')
      }
      const ssh = 'C:\\Windows\\System32\\OpenSSH\\ssh.exe'
      const args = buildSshArgs({ username, host: '127.0.0.1', port: 22 }, 0, 'win32')
      expect(parseWindowsLine(argsToCommandLine(ssh, args))).toEqual([ssh, ...args])
    })
  }

  it.each([
    ['a control character', `me${String.fromCharCode(7)}x`],
    ['a direction mark', 'me‮x'],
    ['a dash after a space', 'me -oProxyCommand=x'],
  ])('still refuses %s', (_what, username) => {
    expect(() => buildSshArgs({ username, host: '127.0.0.1', port: 22 }, 0, 'linux')).toThrow(/Refusing to build SSH args: the username is refused/)
    expect(() => buildSshExecArgs({ username, host: '127.0.0.1', port: 22 }, 'true', 'linux')).toThrow(/Refusing to build SSH args/)
  })

  // Lane L7 part 2f's fix round (the independent review: the usual path's
  // gates narrowed without saying so). The builder does not know the
  // machine's system, so as the backstop it refuses what no machine's name
  // needs (above) and takes what it took before this lane: a character
  // Windows forbids (a winbind account `CORP+jdoe` on a Linux host) stays one
  // argv entry, and ssh says its own words for one it refuses. The door
  // refuses those for a machine its config names Windows.
  it.each([['a plus (winbind)', 'CORP+jdoe'], ['a character Windows forbids', 'me;x'], ['a second backslash', 'A\\B\\c'], ['@ first', '@dev']])('takes %s, as before this lane, as one argv entry', (_what, username) => {
    for (const platform of ['win32', 'linux'] as const) {
      const args = buildSshArgs({ username, host: '127.0.0.1', port: 22 }, 0, platform)
      expect(args[0], platform).toBe(`${username}@127.0.0.1`)
      expect(args.filter((a) => a.includes(username)), platform).toHaveLength(1)
    }
  })
})


// SSH tmux enhancement (item 4): buildSshExecArgs — the argv for the SEPARATE
// non-interactive ssh exec that ends a remote session (tmux kill-session +
// sidecar cleanup). Validated against real ssh.exe on Windows and ssh on Linux
// in headless testing; these pin the exact shape + guards.
describe('buildSshExecArgs (item 4 — one-shot end-remote exec)', () => {
  const target = { username: 'dev', host: 'box.example.com', port: 2222 }
  it('builds a batch, non-TTY argv with the remote command as the final positional arg', () => {
    const args = buildSshExecArgs(target, 'tmux kill-session -t ccc-x; true', 'linux')
    expect(args[0]).toBe('dev@box.example.com')
    expect(args).toContain('-p'); expect(args).toContain('2222')
    // Batch: no interactive password prompt, fail-fast connect.
    expect(args).toContain('BatchMode=yes')
    expect(args).toContain('ConnectTimeout=8')
    expect(args).toContain('StrictHostKeyChecking=accept-new')
    // No TTY and no MCP tunnel (unlike buildSshArgs).
    expect(args).not.toContain('-t')
    expect(args).not.toContain('-R')
    // The remote command is the LAST arg (ssh joins trailing args with spaces).
    expect(args[args.length - 1]).toBe('tmux kill-session -t ccc-x; true')
  })
  it('forces ControlMaster/ControlPath OFF on EVERY platform (the exec must not multiplex over the live PTY that is about to be killed)', () => {
    // Unlike buildSshArgs (win32-only #241), the end-remote exec disables
    // multiplexing everywhere: it is dispatched right before the caller tears
    // down the shared connection's master, so on a POSIX client with
    // `ControlMaster auto` a multiplexed exec would be cut off mid-kill
    // (adversarial review, 2026-08-18). Each `-o` must have its own flag so a
    // single-`-o` mutant leaves an orphaned positional.
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      const args = buildSshExecArgs(target, 'true', platform)
      const i = args.indexOf('ControlMaster=no')
      const j = args.indexOf('ControlPath=none')
      expect(i).toBeGreaterThan(0)
      expect(args[i - 1]).toBe('-o')
      expect(j).toBeGreaterThan(0)
      expect(args[j - 1]).toBe('-o')
    }
  })
  it('#572: batchMode:false drops BatchMode and bounds password prompts to exactly one', () => {
    // The password-auth End path runs this argv under a PTY and answers the
    // prompt itself; BatchMode would refuse password auth outright, and more
    // than one prompt would re-ask into a pane nobody is watching.
    const args = buildSshExecArgs(target, 'true', 'linux', { batchMode: false })
    expect(args).not.toContain('BatchMode=yes')
    const i = args.indexOf('NumberOfPasswordPrompts=1')
    expect(i).toBeGreaterThan(0)
    expect(args[i - 1]).toBe('-o')
    // Everything else is identical to the default shape.
    expect(args).toContain('StrictHostKeyChecking=accept-new')
    expect(args).toContain('ControlMaster=no')
    expect(args).toContain('ControlPath=none')
    expect(args[args.length - 1]).toBe('true')
    // Default and explicit true stay the original BatchMode shape.
    expect(buildSshExecArgs(target, 'true', 'linux')).toContain('BatchMode=yes')
    expect(buildSshExecArgs(target, 'true', 'linux', { batchMode: true })).toContain('BatchMode=yes')
    expect(buildSshExecArgs(target, 'true', 'linux')).not.toContain('NumberOfPasswordPrompts=1')
  })
  it('re-asserts the same argv field guard as buildSshArgs (leading dash / whitespace / empty)', () => {
    expect(() => buildSshExecArgs({ ...target, username: '-oProxyCommand=x' }, 'true', 'linux')).toThrow()
    expect(() => buildSshExecArgs({ ...target, host: 'a b' }, 'true', 'linux')).toThrow()
    expect(() => buildSshExecArgs({ ...target, host: '' }, 'true', 'linux')).toThrow()
  })
})
