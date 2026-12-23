/**
 * 2.1.3-beta.40, lane QUITTIME40 (issue 801), check of the merged tip: the stubborn CLI stand-in of the Services spec
 * (tests/e2e/services-sentinel-v4.spec.ts standInScript) is the proof, for the test that presses the user's Close all, that a TAB
 * holds a CLI: it writes a held-<pid> file once it runs in one. A run that is not in a tab must never write it: the app also runs the
 * CLI on its own account, for example `claude auth status` (ACCOUNT_WEB_STATUS, claude-cli-auth.ts), and such a run is not a
 * terminal, so a held- file from it would let the test press Close all with no tab holding a CLI (run 50289043411 did that, ended in
 * 281 ms, and the line proved nothing).
 *
 * The script is read out of the spec's own source and run here in a vm context with a fake process, fake fs and fake timers
 * (nothing is started and no file is written): a run with no terminal on its input, as the app's own CLI runs have, with a version
 * check and with `auth status`, may not write a held- file; a run in a terminal does.
 *
 * QWARN40: the stubborn stand-in also draws a Claude Code screen with a turn running and two background tasks (rows the app's own
 * reader reads as working, with a count of 2), so the Close all test's dialog lists a row for the tab (the shot of the dialog with a
 * working row). The plain stand-in draws none of it. Round 2: on the dialog's closing note it draws Claude Code idle with the same
 * two background tasks, once, so the test can measure and shoot a row in a wider state.
 *
 * Mutations to prove this can fail: remove the `if (!process.stdin.isTTY) process.exit(0)` line of the script (a run with no terminal
 * then writes held-<pid>), or move the held- write above it.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { readClaudeScreen, claudeBackgroundTasks } from '../../src/shared/claude-screen'

const SPEC = fs.readFileSync(path.resolve(__dirname, '../e2e/services-sentinel-v4.spec.ts'), 'utf8').replace(/\r\n/g, '\n')

/** The stand-in script's source, as the spec builds it (the function body is plain JavaScript: an array of lines joined). */
function standInSource(stubborn: boolean): string {
  const head = 'function standInScript(stubborn = false): string {\n'
  const at = SPEC.indexOf(head)
  expect(at, 'the spec has standInScript').toBeGreaterThan(0)
  const end = SPEC.indexOf('\n}\n', at)
  const body = SPEC.slice(at + head.length, end)
  return new Function('stubborn', body)(stubborn) as string
}

class Exit extends Error { constructor(readonly code: number) { super(`exit ${code}`) } }

/** Run the stand-in's source against a fake process: `tty` says whether its input is a terminal; `input`, the chunks then typed
 *  into it, one data event each. Nothing real is touched. */
function run(stubborn: boolean, args: string[], tty: boolean, input: string[] = []): { code: number | null; out: string; held: string[] } {
  const written: string[] = []
  let out = ''
  const onData: Array<(chunk: string) => void> = []
  const stdin = { isTTY: tty ? true : undefined, setRawMode: () => {}, setEncoding: () => {}, on: (event: string, fn: (chunk: string) => void) => { if (event === 'data') onData.push(fn) } }
  const fake = {
    process: { argv: ['node', 'stand-in.js', ...args], pid: 4242, stdin, stdout: { write: (s: string) => { out += s } }, exit: (c: number) => { throw new Exit(c) }, on: () => {} },
    require: (m: string) => (m === 'fs' ? { writeFileSync: (p: string) => { written.push(p) } } : m === 'path' ? { join: (...a: string[]) => a.join('/') } : {}),
    __dirname: '/stand-in',
    String,
    setTimeout: () => 0,
    setInterval: () => 0,
  }
  let code: number | null = null
  try {
    vm.runInNewContext(standInSource(stubborn), fake, { timeout: 5000 })
    for (const chunk of input) for (const fn of onData) fn(chunk)
  } catch (err) { if (err instanceof Exit) code = err.code; else throw err }
  return { code, out, held: written.filter((p) => p.includes('held-')) }
}

/** The rows the stand-in drew, as the pane holds them: one per line of its output. */
const rowsOf = (out: string) => out.split(/\r?\n/).map((text) => ({ text, typed: text }))

describe('the stubborn stand-in draws a Claude Code screen with a turn running and two background tasks (QWARN40)', () => {
  it('the app\'s own reader reads it as a turn on the screen, with 2 background tasks; the dim pointer is not needed', () => {
    const rows = rowsOf(run(true, [], true).out)
    expect(readClaudeScreen(rows).screen).toBe('busy')
    expect(claudeBackgroundTasks(rows)).toBe(2)
  })

  it('it is drawn before the held- file is written, so a test that waits for the file finds the screen drawn', () => {
    const src = standInSource(true)
    expect(src.indexOf('esc to interrupt'), 'the busy row is in the script').toBeGreaterThan(0)
    expect(src.indexOf('esc to interrupt')).toBeLessThan(src.indexOf('held-'))
  })

  it('the plain stand-in and a run with no terminal draw none of it', () => {
    expect(run(false, [], true).out).not.toContain('esc to interrupt')
    expect(run(true, [], false).out).not.toContain('esc to interrupt')
    expect(run(true, ['--version'], true).out).not.toContain('esc to interrupt')
  })
})

// QWARN40 round 2 (the check's MINOR 3): the Close all test presses Tell session on the row, so that the row reaches a wide state (Told,
// Tell again, idle + 2 background tasks) whose layout it measures and shoots. The stubborn stand-in takes the closing note (in whatever
// chunks it comes) and draws Claude Code idle with the same two background tasks, once; an exit key draws nothing (it stays stubborn).
const ESC = String.fromCharCode(27)
const NOTE = 'Closing soon: stop background agents and commands, write a resume prompt, then say ready.'
const CLEAR = `${ESC}[2J${ESC}[H`

describe('the stubborn stand-in takes the close dialog\'s Tell (QWARN40 round 2)', () => {
  it('on the closing note it draws Claude Code idle with 2 background tasks, read so by the app\'s own reader, once', () => {
    const r = run(true, [], true, [ESC, 'Closing so', NOTE.slice('Closing so'.length), '\r', NOTE])
    expect(r.code, 'it stays up').toBeNull()
    expect(r.out.split(CLEAR), 'drawn once').toHaveLength(2)
    const rows = rowsOf(r.out.split(CLEAR)[1])
    expect(readClaudeScreen(rows).screen).toBe('ready')
    expect(claudeBackgroundTasks(rows)).toBe(2)
  })

  it('its exit keys draw nothing, and it does not end on them', () => {
    const r = run(true, [], true, [ESC, String.fromCharCode(3), '/exit', '\r'])
    expect(r.code).toBeNull()
    expect(r.out).not.toContain(CLEAR)
  })
})

describe('the stubborn stand-in writes held-<pid> only in a terminal', () => {
  it('a run with no terminal on its input (the app\'s own `claude auth status`) ends at once with no held- file', () => {
    const r = run(true, ['auth', 'status'], false)
    expect(r.code).toBe(0)
    expect(r.held).toEqual([])
    expect(r.out).not.toContain('ready')
  })

  it('a version check answers the version and writes no held- file, in a terminal or not', () => {
    for (const tty of [false, true]) {
      const r = run(true, ['--version'], tty)
      expect(r.code, `tty ${tty}`).toBe(0)
      expect(r.out).toContain('Claude Code')
      expect(r.held, `tty ${tty}`).toEqual([])
    }
  })

  it('a run in a terminal (a tab\'s PTY) says it is ready and writes its held- file: the proof the test waits for', () => {
    const r = run(true, [], true)
    expect(r.code, 'it stays up').toBeNull()
    expect(r.out).toContain('Services stand-in: ready')
    expect(r.held).toEqual(['/stand-in/held-4242'])
  })

  it('the plain stand-in has no held- file at all: only the stubborn one is the proof', () => {
    expect(standInSource(false)).not.toContain('held-')
    expect(run(false, [], true).held).toEqual([])
  })
})
