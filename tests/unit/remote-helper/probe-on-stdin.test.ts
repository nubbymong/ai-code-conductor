/**
 * 2.1.3-beta.31 (lane L19, planning #546): the probe's text goes on standard
 * input. Before, the first command the app sent to a machine it had not met
 * was `/bin/sh -c '<probe>' aicc <values>`. On a Windows machine whose ssh
 * shell is cmd.exe (Windows' own when no DefaultShell is set), cmd.exe parses
 * that line itself and ran pieces of the probe as programs: lane L18's live
 * reading `dialog-cmd-sh-probe` (run 47782142456) has "'return' is not
 * recognized", `return` being a word of the probe after a `||`. Now the
 * probe's command line is `/bin/sh -s <values>` and its text comes on
 * standard input (scripts.ts stdinCommandLine and scriptInput), so cmd.exe
 * finds no /bin/sh and runs nothing, while /bin/sh reads the same text and
 * gives the same answers.
 *
 * Pinned here: the probe's line; that no character cmd.exe or PowerShell
 * acts on can be on it, whatever the values (a property over random values,
 * seeded so a failure repeats); its standard input; that it is the only
 * script sent so; that the dispatcher (host-scripts.ts) and runScript and
 * openScriptStream (ssh-exec.ts) send it so and give it no other input; and
 * that the shared fake ssh (./fake-ssh.ts) refuses a probe whose text is on
 * its command line, so every test that goes through it sees the probe's text
 * come on standard input. The real shells' run of it is
 * probe-on-stdin-shells.test.ts's (CI only), and the Windows machine's, over
 * its own sshd, the live file's 4b rows (tests/live/remote-windows-host.live.ts).
 *
 * Fix round (review of lane L19): the input carries none of the exec's values
 * (so a copy of it echoed back is read as no answer), and how a shell's end
 * is read for a cut of the text (./probe-cuts.ts, used by the CI-only real-shell
 * rows) is pinned here, where it can run anywhere and be seen to fail.
 */
import { describe, it, expect } from 'vitest'
import type { ChildProcess } from 'child_process'
import { SCRIPT_NAMES, STDIN_COMMAND_RE, scriptCommand, scriptInput, scriptText, stdinCommandLine } from '../../../src/main/remote-helper/scripts'
import { hostScriptCommand } from '../../../src/main/remote-helper/host-scripts'
import { windowsScriptCommand } from '../../../src/main/remote-helper/scripts-windows'
import { openScriptStream, readScriptLines, readScriptResult, runScript, type SpawnFn, type SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { FakeChild, FakeSsh, parseStdinCommand, result, stdinScript } from './fake-ssh'
import { parserStopped } from './probe-cuts'

const T = { host: 'rocky.lan', port: 2222, user: 'dev' }
const N = '0123456789abcdef'.repeat(2)
const D = 'd'.repeat(32)
const I = 'f'.repeat(32)

/** Each character cmd.exe acts on in a command line (an operator, a quote, an
 *  escape, a variable, a separator), PowerShell's own, and a line end. */
const SHELL_META = ['&', '|', '<', '>', '^', '(', ')', '%', '!', '"', "'", ';', ',', '=', '$', '@', '{', '}', '#', '~', '`', '\\', '*', '?', '[', ']', '\t', '\r', '\n', '\u0000', '\u001a']

/** A small seeded generator, so a failing value repeats from run to run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Every ASCII character, and a few beyond it that look like one or end a line elsewhere. */
const POOL = [...Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)), 'é', ' ', '\u0085', ' ', ' ', '＆', '｜', '＞', 'Ω']

/** A value: the good one, one with a character put in or changed, or any run of characters. */
function valueFrom(rnd: () => number, good: string): string {
  const pick = () => POOL[Math.floor(rnd() * POOL.length)]
  const k = Math.floor(rnd() * 4)
  if (k === 0) return good
  const at = Math.floor(rnd() * (good.length + 1))
  if (k === 1) return good.slice(0, at) + pick() + good.slice(at)
  if (k === 2) return good.slice(0, at) + pick() + good.slice(at + 1)
  return Array.from({ length: Math.floor(rnd() * 40) }, pick).join('')
}

/** What a line that holds nothing a shell acts on looks like, character by character. */
function expectInert(line: string, what: string): void {
  expect(line.startsWith('/bin/sh -s '), what).toBe(true)
  expect(line, what).toMatch(/^[A-Za-z0-9 /._-]+$/)
  expect(line, what).not.toMatch(/ {2}| $/)
  for (const c of SHELL_META) expect(line.includes(c), `${what}: ${JSON.stringify(c)}`).toBe(false)
  // No value can be taken for an option of sh's.
  for (const v of line.slice('/bin/sh -s '.length).split(' ')) expect(v, what).toMatch(/^[A-Za-z0-9]/)
}

describe('the probe\'s command line (scripts.ts, lane L19)', () => {
  it('is /bin/sh -s and its three values, with none of its text', () => {
    const line = scriptCommand('probe', [N, D, I])
    expect(line).toBe(`/bin/sh -s ${N} ${D} ${I}`)
    expect(STDIN_COMMAND_RE.test(line)).toBe(true)
    expect(line).not.toContain(scriptText('probe').slice(0, 20))
    expectInert(line, 'the probe')
  })

  it('holds no character cmd.exe or PowerShell acts on, whatever the values: a property over random values', () => {
    const rnd = seeded(0x1919546)
    let given = 0
    let refused = 0
    for (let i = 0; i < 4000; i++) {
      const values = [N, D, I].map((good) => valueFrom(rnd, good))
      let line: string | null = null
      try { line = scriptCommand('probe', values) } catch { refused++ }
      if (line !== null) {
        given++
        expectInert(line, JSON.stringify(values))
        expect(line).toBe(`/bin/sh -s ${values.join(' ')}`)
      }
    }
    // The run tried both kinds: lines given and values refused.
    expect(given).toBeGreaterThan(50)
    expect(refused).toBeGreaterThan(1000)
  })

  it('stdinCommandLine, which builds it, refuses any value with a character cmd.exe or PowerShell acts on, wherever it is: a property over random values', () => {
    const rnd = seeded(0x546)
    let given = 0
    let refused = 0
    for (let i = 0; i < 4000; i++) {
      const values = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => valueFrom(rnd, rnd() < 0.5 ? 'abc_1.2-x' : D))
      let line: string | null = null
      try { line = stdinCommandLine(values) } catch { refused++ }
      if (line !== null) {
        given++
        expectInert(line, JSON.stringify(values))
        // Each value is one word of the line: none became two (a space), none was lost.
        expect(line.slice('/bin/sh -s '.length).split(' '), JSON.stringify(values)).toEqual(values)
      }
    }
    expect(given).toBeGreaterThan(200)
    expect(refused).toBeGreaterThan(1000)
    // Each such character, first, inside and last in a value.
    for (const c of SHELL_META) {
      for (const v of [`${c}abc`, `ab${c}cd`, `abc${c}`]) expect(() => stdinCommandLine([N, v, I]), JSON.stringify(v)).toThrow(/cannot carry/)
    }
    // A value sh would read as an option, an empty one, a space in one, and none at all.
    for (const v of ['-s', '-', '.x', '_x', '', 'a b']) expect(() => stdinCommandLine([N, v]), JSON.stringify(v)).toThrow(/cannot carry/)
    expect(() => stdinCommandLine([])).toThrow(/cannot carry/)
  })

  it('a good set of values always gives its line: a property over random hex', () => {
    const rnd = seeded(0xbeef)
    const hex = () => Array.from({ length: 32 }, () => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('')
    for (let i = 0; i < 500; i++) {
      const values = [hex(), hex(), hex()]
      expect(scriptCommand('probe', values)).toBe(`/bin/sh -s ${values.join(' ')}`)
    }
  })

  it('its values are checked against their patterns first, as before, naming the value', () => {
    expect(() => scriptCommand('probe', ['x'.repeat(32), D, I])).toThrow(/the nonce is not one/)
    expect(() => scriptCommand('probe', [N, '../../etc', I])).toThrow(/the device id is not one/)
    expect(() => scriptCommand('probe', [N, D, `${I}&`])).toThrow(/the install id is not one/)
    expect(() => scriptCommand('probe', [N, D])).toThrow(/takes 3 values/)
  })
})

describe('the probe\'s standard input (scripts.ts scriptInput, lane L19)', () => {
  it('is its text in one brace group and a line end: /bin/sh reads the one line whole before it runs any of it', () => {
    const input = scriptInput('probe')
    expect(input).not.toBeNull()
    expect(input!.toString('utf8')).toBe(`{ ${scriptText('probe')}; }\n`)
    expect(input!.toString('utf8').split('\n')).toEqual([`{ ${scriptText('probe')}; }`, ''])
    expect(input!.every((b) => b < 0x80)).toBe(true)
    expect(input!.toString('latin1')).toBe(input!.toString('utf8'))
  })

  it('the probe is the only script sent so: every other one keeps its text on its command line and its standard input for its own data', () => {
    expect(SCRIPT_NAMES.filter((n) => scriptInput(n) !== null)).toEqual(['probe'])
    expect(scriptCommand('remove', [N, D, I])).toBe(`/bin/sh -c '${scriptText('remove')}' aicc ${N} ${D} ${I}`)
  })

  // ADR-009 note (planning #546, review of lane L19): a host, or a login file, that echoes the
  // exec's standard input back puts the probe's text in front of its answer. Nothing in that text
  // is read as an answer: it takes no values (scriptInput(name) has none), so none of the nonce,
  // the device id or the install id (each 32 hex digits) is in it, and its one line starts with
  // `{ `, not `AICC-RESULT`.
  it('carries none of the exec\'s values: a copy of it echoed back reads as no answer, and one in front of a real answer changes nothing', () => {
    const text = scriptInput('probe')!.toString('utf8')
    expect(text).not.toMatch(/[0-9a-f]{32}/i)
    expect(text.split('\n').some((l) => l.startsWith('AICC-RESULT'))).toBe(false)
    // A real answer, as the probe prints it, and the same with a copy of the text before it.
    const answer = result(N, { os: 'Linux', arch: 'x86_64' })
    for (const echoed of [text, `${text}${text}`, text.replace(/\n$/, '\r\n')]) {
      expect(readScriptLines(echoed, N), 'echo alone').toEqual({ values: new Map(), end: null })
      expect(readScriptResult(echoed, N), 'echo alone').toBeNull()
      expect(readScriptResult(`${echoed}${answer}`, N)).toEqual(readScriptResult(answer, N))
    }
    expect(readScriptResult(answer, N)).toMatchObject({ ok: true })
    expect(readScriptResult(answer, N)!.values.get('os')).toBe('Linux')
    // The check can fail: a text that did hold the nonce, on a line of its own, would be read.
    const baked = `AICC-RESULT ${N} end ok\n${text}`
    expect(readScriptResult(baked, N)).not.toBeNull()
  })

  it('holds neither "not found" nor "syntax error", so a shell that prints the line it stopped at puts neither there (probe-cuts.ts)', () => {
    const text = scriptInput('probe')!.toString('utf8')
    expect(text).not.toMatch(/not found/i)
    expect(text).not.toMatch(/syntax error/i)
  })
})

// How the CI-only real-shell rows (probe-on-stdin-shells.test.ts) read a shell's end for a cut of the
// text. The words are each shell's own, as measured (bash 5.2) or as its source has them (dash).
describe('a cut of the probe\'s text is stopped by the shell\'s parser: how its end is read (probe-cuts.ts, lane L19 fix round)', () => {
  const dashRest = 'sh: 1: Syntax error: "}" unexpected\n'
  const bashRest = "sh: line 1: syntax error near unexpected token `}'\nsh: line 1: `r os \"$(uname -s)\"; r arch \"$(uname -m)\"; }'\n"
  const bashEof = 'sh: line 2: syntax error: unexpected end of file\n'
  const bashQuote = "sh: line 1: unexpected EOF while looking for matching `\"'\n"
  const dashQuote = 'sh: 1: Syntax error: Unterminated quoted string\n'

  it('a rest the parser stopped: a syntax error, a non-zero exit and no piece run', () => {
    for (const err of [dashRest, bashRest]) expect(parserStopped('rest', 2, err), err).toBeNull()
  })

  it('a start the parser stopped: a non-zero exit and its words, a syntax error or not', () => {
    for (const err of [bashEof, bashQuote, dashQuote, dashRest]) expect(parserStopped('start', 2, err), err).toBeNull()
  })

  it('a rest whose pieces ran is told apart: its first read would have found no "r" (the cut took its definition away)', () => {
    // Both print no answer and exit non-zero; neither is a parser's stop.
    for (const err of ['sh: 1: r: not found\n', 'sh: line 1: r: command not found\n', `${dashRest}sh: 1: r: not found\n`]) {
      expect(parserStopped('rest', 127, err), err).toMatch(/ran a piece/)
      expect(parserStopped('start', 127, err), err).toMatch(/ran a piece/)
    }
  })

  it('a rest that is not stopped as a syntax error is told apart, whatever else it said', () => {
    expect(parserStopped('rest', 1, 'sh: line 1: unexpected EOF while looking for matching `"\'\n')).toMatch(/not a syntax error/)
    expect(parserStopped('rest', 1, 'something else\n')).toMatch(/not a syntax error/)
  })

  it('a shell that ran the cut text to its end, said nothing, or was killed is no parser\'s stop', () => {
    expect(parserStopped('rest', 0, dashRest)).toMatch(/exit 0/)
    expect(parserStopped('start', 0, '')).toMatch(/exit 0/)
    expect(parserStopped('rest', 2, '')).toMatch(/said nothing/)
    expect(parserStopped('start', 2, '  \n')).toMatch(/said nothing/)
    expect(parserStopped('rest', null, dashRest)).toMatch(/did not end by itself/)
  })
})

describe('the dispatcher and the exec (host-scripts.ts, ssh-exec.ts; lane L19)', () => {
  it('a POSIX machine\'s probe (or one of no flavour) carries its text for standard input; a Windows one\'s and any other script\'s carry none', () => {
    for (const host of [undefined, {}, { flavour: 'posix' as const }]) {
      expect(hostScriptCommand('probe', [N, D, I], host)).toEqual({ command: `/bin/sh -s ${N} ${D} ${I}`, status: { kind: 'posix' }, stdinText: scriptInput('probe') })
      expect(hostScriptCommand('remove', [N, D, I], host)).toEqual({ command: scriptCommand('remove', [N, D, I]), status: { kind: 'posix' } })
    }
    const win = hostScriptCommand('probe', [N, D, I, 'claude'], { flavour: 'windows' })
    expect(win.command).toBe(windowsScriptCommand('probe', [N, D, I, 'claude']))
    expect(win).not.toHaveProperty('stdinText')
  })

  /** An ssh that records each exec's command line and what came on its standard input, then ends it. */
  function recording(): SshRunner & { lines: string[]; inputs: Buffer[] } {
    const lines: string[] = []
    const inputs: Buffer[] = []
    const spawn: SpawnFn = (_file, args) => {
      const i = lines.length
      lines.push(args[args.length - 1])
      inputs.push(Buffer.alloc(0))
      const child = new FakeChild(53000 + i)
      const chunks: Buffer[] = []
      child.stdin.on('data', (b: Buffer) => chunks.push(b))
      child.stdin.on('finish', () => {
        inputs[i] = Buffer.concat(chunks)
        child.stdout.write(result(N, { os: 'Linux' }))
        child.finish(0)
      })
      return child as unknown as ChildProcess
    }
    return { lines, inputs, sshPath: () => 'ssh', version: async () => [9, 5], env: () => ({}), spawn }
  }

  it('runScript sends the probe as /bin/sh -s with its values, writes its text whole on standard input and ends it', async () => {
    const ssh = recording()
    const r = await runScript(ssh, T, 'probe', [N, D, I])
    expect(r.code).toBe(0)
    expect(ssh.lines).toEqual([`/bin/sh -s ${N} ${D} ${I}`])
    expect(ssh.inputs[0].equals(scriptInput('probe')!)).toBe(true)
    // A Windows machine's probe, as before: its own command, and nothing on standard input.
    const win = recording()
    await runScript(win, T, 'probe', [N, D, I, 'claude'], { host: { flavour: 'windows' } })
    expect(win.lines).toEqual([windowsScriptCommand('probe', [N, D, I, 'claude'])])
    expect(win.inputs[0].length).toBe(0)
    // Any other script, as before: its text on its line, its standard input its own.
    const other = recording()
    await runScript(other, T, 'remove', [N, D, I])
    expect(other.lines).toEqual([scriptCommand('remove', [N, D, I])])
    expect(other.inputs[0].length).toBe(0)
  })

  it('the probe takes no other input, and is never left open: such a call is refused before ssh starts', async () => {
    const ssh = recording()
    await expect(runScript(ssh, T, 'probe', [N, D, I], { stdin: Buffer.from('more') })).rejects.toThrow(/takes its own text on standard input/)
    await expect(runScript(ssh, T, 'probe', [N, D, I], { openWhen: () => true })).rejects.toThrow(/takes its own text on standard input/)
    await expect(openScriptStream(ssh, T, 'probe', [N, D, I], N, 5000)).rejects.toThrow(/takes its own text on standard input/)
    expect(ssh.lines).toEqual([])
  })

  it('the fake ssh every remote-helper test shares sees the probe\'s text on standard input, and refuses a probe whose text is on its command line', async () => {
    const fake = new FakeSsh({ answer: (c) => ({ stdout: result(c.values[0], {}) }) })
    await runScript(fake, T, 'probe', [N, D, I])
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]).toMatchObject({ script: 'probe', values: [N, D, I], textOnStdin: true })
    expect(fake.calls[0].stdin.length).toBe(0)
    expect(parseStdinCommand(`/bin/sh -s ${N} ${D} ${I}`)).toEqual([N, D, I])
    expect(parseStdinCommand(scriptCommand('remove', [N, D, I]))).toBeNull()
    expect(stdinScript(scriptInput('probe')!)).toBe('probe')
    expect(() => stdinScript(Buffer.from(`${scriptText('probe')}\n`))).toThrow(/not a fixed script's text/)
    // The line before lane L19, as the shared fake would have been given it.
    expect(() => fake.spawn('ssh', ['--', 'rocky.lan', `/bin/sh -c '${scriptText('probe')}' aicc ${N} ${D} ${I}`], {})).toThrow(/text goes on standard input/)
  })
})
