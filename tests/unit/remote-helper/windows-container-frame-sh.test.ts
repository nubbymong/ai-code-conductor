// HOST QUARANTINE: starts real processes (/bin/sh, running a fixed script's text through the container frame) and makes a home folder and files in the CI runner's temporary folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The container half of a Windows machine's exec (2.1.3-beta.39, containers under machines, PR 4), on a real sh:
 * the frame (scripts-windows.ts WINDOWS_CONTAINER_FRAME, `IFS= read -r t; eval "$t"`) is the script of the engine's
 * `exec -i <id> /bin/sh -c`, and the fixed script's text is the first line of the exec's standard input. A Windows
 * command cannot hold the sh scripts' text (its budget is 2900 characters), so the text goes on the input, where the
 * sudo password's line goes on a POSIX machine.
 *
 * - The text is run exactly: a fixed script run through the frame prints what it prints when run as `sh -c '<text>'`.
 * - What follows the line reaches the script untouched: `install` takes the bytes after the line, with newlines, NULs,
 *   a line that looks like a command and the frame's own words in them, and says the hash of exactly those bytes. This is
 *   what the shell's `read` is held to: one line from a pipe, a byte at a time, no more.
 * - The text holds no single quote, no backslash and no line end (scripts.ts scriptTextProblem), so nothing in `eval "$t"`
 *   changes it.
 *
 * The scripts refuse a home under a folder its group or others may write (scripts.ts CHECKS), so the test homes are new
 * folders in the CI runner's own temp folder (RUNNER_TEMP), as in sweep-earlier-helpers-sh.test.ts. On CI without it the
 * file fails, never skips; elsewhere without it, and where there is no /bin/sh (Windows), it is skipped. The real engine's
 * exec of this frame, in a real container, is tests/live/remote-container.live.ts (g).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_CONTAINER_FRAME } from '../../../src/main/remote-helper/scripts-windows'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && process.env.CI && !BASE) throw new Error('RUNNER_TEMP is needed on CI: the frame\'s tests make their homes there and would otherwise be skipped')

const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'

describe.skipIf(!POSIX || !BASE)('a fixed script run through the container frame, on a real sh', () => {
  let root = ''
  let home = ''
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(BASE, 'aicc-frame-sh-'))
    home = path.join(root, 'home')
    fs.mkdirSync(home, { recursive: true })
    fs.chmodSync(home, 0o700)
  })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-frame-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  const sh = (args: string[], input: Buffer) => {
    const r = spawnSync('/bin/sh', args, { input, env: { HOME: home, PATH: '/usr/bin:/bin' }, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 })
    return { code: r.status, out: (r.stdout ?? Buffer.alloc(0)).toString('utf8'), err: (r.stderr ?? Buffer.alloc(0)).toString('utf8') }
  }
  /** The frame as the engine runs it: the frame is the script, the values are its arguments, the text is the first line of its input. */
  const framed = (script: ScriptName, values: string[], rest: Buffer = Buffer.alloc(0)) => sh(['-c', WINDOWS_CONTAINER_FRAME, 'aicc', ...values], Buffer.concat([Buffer.from(`${scriptText(script)}\n`, 'ascii'), rest]))
  const words = (out: string, nonce: string): Map<string, string> => {
    const m = new Map<string, string>()
    for (const line of out.split('\n')) {
      const x = new RegExp(`^AICC-RESULT ${nonce} (\\S+) ?(.*)$`).exec(line)
      if (x) m.set(x[1], x[2])
    }
    return m
  }

  it('the frame is one word of the shell\'s own, with no quote or backslash of its own to be misread', () => {
    expect(WINDOWS_CONTAINER_FRAME).toBe('IFS= read -r t; eval "$t"')
    expect(WINDOWS_CONTAINER_FRAME).not.toMatch(/['\\\n]/)
  })

  it('a fixed script (probe) says what it says when run as its own sh -c', () => {
    const viaFrame = framed('probe', [N, D, I])
    const direct = sh(['-c', scriptText('probe'), 'aicc', N, D, I], Buffer.alloc(0))
    expect(words(viaFrame.out, N).get('end'), `${viaFrame.out} ${viaFrame.err}`).toBe('ok')
    expect(words(viaFrame.out, N).get('os')).toBe(words(direct.out, N).get('os'))
    expect(words(viaFrame.out, N).get('home')).toBe(words(direct.out, N).get('home'))
  })

  // 2.1.3-beta.43: the first contact's own command on any machine that is not Windows, and in any container.
  it('the first contact as `sh -s`, its text the first line of the input, says what `sh -c` says; and so it does behind a shell that took one line of the same input first, as the sudo head takes the password\'s, which is neither run nor printed', () => {
    const line = Buffer.from(`${scriptText('probe')}\n`, 'ascii')
    const direct = words(sh(['-c', scriptText('probe'), 'aicc', N, D, I], Buffer.alloc(0)).out, N)
    const taken = 'a-line-that-is-no-command'
    const ways = [sh(['-s', N, D, I], line), sh(['-c', 'IFS= read -r p; exec "$@"', 'aicc', '/bin/sh', '-s', N, D, I], Buffer.concat([Buffer.from(`${taken}\n`), line]))]
    for (const r of ways) {
      const w = words(r.out, N)
      expect(w.get('end'), `${r.out} ${r.err}`).toBe('ok')
      expect(w.get('os')).toBe(direct.get('os'))
      expect(w.get('home')).toBe(direct.get('home'))
      expect(r.code).toBe(0)
      expect(`${r.out}\n${r.err}`).not.toContain(taken)
    }
  })

  it('the bytes after the line reach the script whole: newlines, NULs, a line that looks like a command, the frame\'s own words', () => {
    const body = Buffer.concat([
      randomBytes(40_000),
      Buffer.from('\n\necho owned > /tmp/aicc-frame-escape\n'),
      Buffer.from(`${WINDOWS_CONTAINER_FRAME}\n`),
      Buffer.from([0, 0, 10, 10, 13, 10, 255, 254, 0]),
      randomBytes(1000),
    ])
    const n = '8899aabbccddeeff0011223344556677'
    const up = framed('install', [n, D, I, String(body.length)], body)
    const w = words(up.out, n)
    expect(w.get('end'), `${up.out} ${up.err}`).toBe('ok')
    expect(w.get('hash')).toBe(createHash('sha256').update(body).digest('hex'))
    // Nothing of the body was run.
    expect(fs.existsSync('/tmp/aicc-frame-escape')).toBe(false)
    // The staged file is exactly the bytes.
    const staged = path.join(home, '.aicc', D, 'helper', `.new-${n}`, 'aicc-helper')
    expect(fs.readFileSync(staged).equals(body)).toBe(true)
  })

  it('an input with no line at all runs nothing and says nothing (the exec ended before the text)', () => {
    const r = sh(['-c', WINDOWS_CONTAINER_FRAME, 'aicc', N, D, I], Buffer.alloc(0))
    expect(r.out).toBe('')
  })
})
