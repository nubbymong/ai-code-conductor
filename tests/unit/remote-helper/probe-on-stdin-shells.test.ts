// HOST QUARANTINE: starts real processes (/bin/sh, bash, dash and zsh where present; on Windows cmd.exe and Git for Windows' bash and sh where present) that read the session helper's probe and run its read-only lines in a temporary folder. [CI] only -- never run on the owner's machine.
/**
 * 2.1.3-beta.31 (lane L19, planning #546): the probe as the app sends it now,
 * on real shells. Its command line is `/bin/sh -s <values>` and its text
 * comes on standard input, inside one brace group (scripts.ts
 * stdinCommandLine, scriptInput); before, the text was on the command line,
 * `/bin/sh -c '<probe>' aicc <values>`, and a Windows machine's cmd.exe ran
 * pieces of it.
 *
 * - The sh family (each login shell at hand, started as ssh starts it, `<shell>
 *   -c <line>`): the probe as sent now gives the same answers as the line
 *   before, to its end line. On a Linux runner the temporary folder is under
 *   /tmp, which others can write, so the probe ends at its refusal there; on a
 *   Mac it runs to its end; the remote helper e2e legs run it whole through
 *   real ssh (Add).
 * - Part of the text (a connection cut short, or a login file that read some
 *   of standard input): a start of it, and a rest of it from a top-level read,
 *   each run by /bin/sh, dash and bash as `sh -s` reads it, print no answer at
 *   all: an unclosed brace group, or a closing brace with none open, is a
 *   syntax error found before any of the line runs. Fix round (review of lane
 *   L19): that is read from the shell's own end, not from the lack of an answer
 *   (a rest whose pieces ran would print none either, and exit non-zero with
 *   `r: not found`): a rest ends with a syntax error and no "not found" line,
 *   a start with a stop and no "not found" line (./probe-cuts.ts parserStopped,
 *   whose reading is pinned in probe-on-stdin.test.ts where it can run anywhere).
 * - cmd.exe (a Windows machine's ssh shell when none is set): the line as sent
 *   now, with the text on standard input, prints nothing, names no word as not
 *   recognized, says it cannot find /bin/sh's path, ends with an exit other
 *   than 0 and leaves its folder as it was; the line before, as the control,
 *   names a word of the probe's text (lane L18's live reading: 'return').
 * - Git Bash (a Windows ssh shell a user can set): the same answers as the
 *   text run by sh from a file (the line before, without its quoting through
 *   the Windows command line), and a start of the text, and the rest from a read,
 *   print no answer and end at the shell's parser (parserStopped).
 *
 * Each system's block is registered on that system only. The probe writes
 * nothing; its login shell run (`$S -ilc`) reads the test's own HOME.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync, type SpawnSyncReturns } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { scriptCommand, scriptInput, scriptText } from '../../../src/main/remote-helper/scripts'
import { parserStopped, type Cut } from './probe-cuts'

const WIN = process.platform === 'win32'
const POSIX = !WIN && fs.existsSync('/bin/sh')
const LOGIN_SHELLS = POSIX ? ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh', '/usr/bin/zsh'].filter((s) => fs.existsSync(s)) : []
/** What reads `sh -s`'s standard input: /bin/sh, and the sh family's others that read it the same way. */
const READERS = POSIX ? ['/bin/sh', '/bin/dash', '/bin/bash'].filter((s) => fs.existsSync(s)) : []

const N = '0123456789abcdef'.repeat(2)
const D = 'd'.repeat(32)
const I = 'f'.repeat(32)
const VALUES = [N, D, I]
/** The command line as the app sends it now. */
const LINE = scriptCommand('probe', VALUES)
/** The probe's text as its exec's standard input. */
const INPUT = scriptInput('probe') ?? Buffer.alloc(0)
const TEXT = INPUT.toString('utf8')
/** The command line as the app sent it before lane L19. */
const BEFORE = `/bin/sh -c '${scriptText('probe')}' aicc ${VALUES.join(' ')}`

/** The probe's answers in what it printed, in order. */
function answers(stdout: string): string[] {
  return stdout.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.startsWith(`AICC-RESULT ${N} `))
}

/** Each word a Windows shell said it did not recognize (cmd.exe's and PowerShell's words). */
function notRecognized(text: string): string[] {
  return [...text.matchAll(/'([^'\r\n]*)' is not recognized as/g)].map((m) => m[1])
}

/** A small seeded generator (mulberry32), so a failing cut is the same cut on the next run. */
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

/** Where the text may be cut: after each `; ` (every one, up to `most` of them evenly), and `random` places at random. */
function startCuts(most: number, random: number): number[] {
  const all: number[] = []
  for (let i = TEXT.indexOf('; '); i >= 0; i = TEXT.indexOf('; ', i + 1)) all.push(i + 2)
  const step = Math.max(1, Math.ceil(all.length / most))
  const cuts = new Set(all.filter((_, k) => k % step === 0))
  const rnd = seeded(0x546)
  for (let k = 0; k < random; k++) cuts.add(1 + Math.floor(rnd() * (TEXT.length - 2)))
  return [...cuts].sort((x, y) => x - y)
}

/** Where a rest of the text may start: at each top-level read (`; r <key> `), the probe's own lines. */
function restCuts(): number[] {
  const cuts: number[] = []
  for (let i = TEXT.indexOf('; r '); i >= 0; i = TEXT.indexOf('; r ', i + 1)) cuts.push(i + 2)
  return cuts
}

let base = ''
beforeAll(() => {
  if (!POSIX && !WIN) return
  // Its real path, long names on Windows (the runner's temporary folder can be an 8.3 one).
  base = WIN ? fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-probe-'))) : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-probe-')))
  if (POSIX) fs.chmodSync(base, 0o700)
})
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }) })

describe('the probe\'s command line and its text (lane L19)', () => {
  it('the line holds the values and nothing else, and the text is one brace group on one line', () => {
    expect(LINE).toBe(`/bin/sh -s ${N} ${D} ${I}`)
    expect(TEXT.startsWith('{ ')).toBe(true)
    expect(TEXT.endsWith('; }\n')).toBe(true)
    expect(TEXT.slice(0, -1)).not.toMatch(/[\r\n]/)
    expect(restCuts().length).toBeGreaterThan(5)
  })
})

if (POSIX) describe('the probe on the sh family, as ssh starts it (lane L19)', () => {
  const env = (): Record<string, string> => ({ HOME: base, PATH: '/usr/bin:/bin' })
  const run = (file: string, args: string[], input: Buffer | string): SpawnSyncReturns<string> =>
    spawnSync(file, args, { cwd: base, env: env(), input, encoding: 'utf8', timeout: 60_000 })

  it('has /bin/sh, and a reader of `sh -s`', () => {
    expect(LOGIN_SHELLS).toContain('/bin/sh')
    expect(READERS).toContain('/bin/sh')
  })

  for (const sh of LOGIN_SHELLS) {
    it(`${sh} as the login shell: the probe with its text on standard input gives the same answers as the line before lane L19, to its end line`, () => {
      const before = run(sh, ['-c', BEFORE], '')
      const now = run(sh, ['-c', LINE], INPUT)
      const said = `${now.stdout}${now.stderr}`
      expect(now.error, said).toBeUndefined()
      const got = answers(now.stdout)
      expect(got.length, said).toBeGreaterThan(0)
      expect(got[got.length - 1], said).toMatch(new RegExp(`^AICC-RESULT ${N} end `))
      expect(got, said).toEqual(answers(before.stdout))
      expect(now.status, said).toBe(before.status)
    }, 120_000)
  }

  for (const reader of READERS) {
    it(`${reader} -s: a start of the text, cut anywhere, prints no answer (the brace group is not closed)`, () => {
      for (const k of startCuts(60, 40)) {
        const r = run(reader, ['-s', ...VALUES], TEXT.slice(0, k))
        const where = `cut at ${k}: ${JSON.stringify(TEXT.slice(Math.max(0, k - 30), k))}`
        expect(r.stdout, where).not.toContain('AICC-RESULT')
        expect(parserStopped('start', r.status, r.stderr), where).toBeNull()
      }
    }, 120_000)
    it(`${reader} -s: the rest of the text from any of its reads prints no answer (a closing brace with none open)`, () => {
      for (const k of restCuts()) {
        const r = run(reader, ['-s', ...VALUES], TEXT.slice(k))
        const where = `from ${k}: ${JSON.stringify(TEXT.slice(k, k + 30))}`
        expect(r.stdout, where).not.toContain('AICC-RESULT')
        expect(parserStopped('rest', r.status, r.stderr), where).toBeNull()
      }
    }, 120_000)
  }
})

if (WIN) describe('the probe on a Windows machine\'s ssh shells (lane L19)', () => {
  const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
  const CMD = path.join(SYSTEM_ROOT, 'System32', 'cmd.exe')
  const PROGRAM_FILES = process.env.ProgramFiles ?? 'C:\\Program Files'
  const GIT_BASH = path.join(PROGRAM_FILES, 'Git', 'bin', 'bash.exe')
  const GIT_SH = path.join(PROGRAM_FILES, 'Git', 'usr', 'bin', 'sh.exe')
  /** cmd.exe's environment: the system's folders only, so a piece of the line before can reach no other program. */
  const cmdEnv = (): Record<string, string> => ({ SystemRoot: SYSTEM_ROOT, windir: SYSTEM_ROOT, ComSpec: CMD, PATH: `${path.join(SYSTEM_ROOT, 'System32')};${SYSTEM_ROOT}`, PATHEXT: '.COM;.EXE;.BAT;.CMD', TEMP: base, TMP: base })
  /** cmd.exe given the line as ssh's server gives it (`cmd.exe /c <line>`; /d: no AutoRun of the runner's). */
  const cmdRun = (line: string, input: Buffer): SpawnSyncReturns<string> =>
    spawnSync(CMD, [`/d /c ${line}`], { cwd: base, env: cmdEnv(), input, encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true, argv0: `"${CMD}"`, timeout: 60_000 })

  it('cmd.exe: the line as sent now, its text on standard input, runs none of it: nothing printed, no word not recognized, /bin/sh\'s path not found, an exit other than 0, its folder as it was', () => {
    const was = fs.readdirSync(base).sort()
    const r = cmdRun(LINE, INPUT)
    const said = `${r.stdout}${r.stderr}`
    expect(r.error, said).toBeUndefined()
    expect(r.stdout, said).toBe('')
    expect(notRecognized(said), said).toEqual([])
    expect(r.stderr).toMatch(/The system cannot find the path specified\./)
    expect(r.status, said).not.toBe(0)
    expect(r.status, said).not.toBeNull()
    expect(fs.readdirSync(base).sort()).toEqual(was)
  }, 120_000)

  it('cmd.exe, the control: the line before lane L19, its text on the command line, names a word of the probe\'s text as not recognized', () => {
    const r = cmdRun(BEFORE, Buffer.alloc(0))
    const said = `${r.stdout}${r.stderr}`
    expect(notRecognized(said), said.slice(0, 600)).not.toEqual([])
    expect(notRecognized(said)).not.toContain('/bin/sh')
  }, 120_000)

  if (fs.existsSync(GIT_BASH)) {
    it('Git Bash as the ssh shell: the probe with its text on standard input gives the same answers as its text run by sh from a file, to its end line', () => {
      const file = path.join(base, 'probe-before.sh')
      fs.writeFileSync(file, scriptText('probe'))
      try {
        const env = { ...process.env, HOME: base } as Record<string, string>
        const opts = { cwd: base, env, encoding: 'utf8' as const, windowsHide: true, timeout: 120_000 }
        const before = spawnSync(GIT_BASH, ['-c', `/bin/sh probe-before.sh ${VALUES.join(' ')}`], { ...opts, input: Buffer.alloc(0) })
        const now = spawnSync(GIT_BASH, ['-c', LINE], { ...opts, input: INPUT })
        const said = `${now.stdout}${now.stderr}`
        expect(now.error, said).toBeUndefined()
        const got = answers(now.stdout)
        expect(got.length, said).toBeGreaterThan(0)
        expect(got[got.length - 1], said).toMatch(new RegExp(`^AICC-RESULT ${N} end `))
        expect(got, said).toEqual(answers(before.stdout))
      } finally {
        fs.rmSync(file, { force: true })
      }
    }, 300_000)
  }

  if (fs.existsSync(GIT_SH)) {
    it('Git for Windows\' sh -s: a start of the text, and the rest from a read, print no answer', () => {
      const env = { ...process.env, HOME: base } as Record<string, string>
      const pieces: Array<[Cut, string, string]> = [
        ...startCuts(12, 8).map((k): [Cut, string, string] => ['start', TEXT.slice(0, k), `cut at ${k}`]),
        ...restCuts().slice(0, 12).map((k): [Cut, string, string] => ['rest', TEXT.slice(k), `from ${k}`]),
      ]
      for (const [cut, piece, where] of pieces) {
        const r = spawnSync(GIT_SH, ['-s', ...VALUES], { cwd: base, env, input: piece, encoding: 'utf8', windowsHide: true, timeout: 60_000 })
        expect(r.stdout, where).not.toContain('AICC-RESULT')
        expect(parserStopped(cut, r.status, r.stderr), where).toBeNull()
      }
    }, 300_000)
  }
})
