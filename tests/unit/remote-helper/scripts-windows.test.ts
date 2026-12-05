/**
 * The Windows table (2.1.3-beta.30, plan lane L5, step L5.1; plan sections
 * 4.3 C1, C2 and C3; planning #492): the command every outer shell takes, its
 * fixed first statement and pinned base64 start, the values line and its
 * allow-lists, the closing step and its status line, the statement order, no
 * cmdlet named, the length budget, the form table, and the dispatcher that
 * picks the table by a machine's flavour.
 *
 * PURE: texts and functions only; no process starts.
 */
import { describe, it, expect } from 'vitest'
import { NONCE_RE } from '../../../src/main/session-helper/protocol'
import { DID_RE, INSTALL_ID_RE, SCRIPT_NAMES, scriptCommand } from '../../../src/main/remote-helper/scripts'
import {
  WINDOWS_COMMAND_PREFIX, WINDOWS_FIRST_STATEMENT, WINDOWS_SCRIPT_MAX, WINDOWS_COMMAND_LIMIT, WINDOWS_VALUE_RE,
  WINDOWS_FORMS, WINDOWS_FORM_UNREAD, WINDOWS_LATER, WINDOWS_SCRIPT_NAMES, WINDOWS_OUT_HELPERS, WINDOWS_FIRST_VALUES,
  windowsForm, buildWindowsScript, encodeWindowsScript, windowsCommandOf, windowsValuesLine, windowsScriptText,
  windowsScriptCommand, windowsScriptSpec, hasWindowsScript, statusLineOf, type WindowsScriptSpec, type WindowsScriptName,
} from '../../../src/main/remote-helper/scripts-windows'
import { hostScriptCommand } from '../../../src/main/remote-helper/host-scripts'
import { WINDOWS_OUTER_SHELLS } from '../../../src/main/remote-helper/host-flavour'

const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const OTHER = 'fedcba9876543210fedcba9876543210'

/** A script of the table's shape, for the parts every script shares. */
const SAMPLE: WindowsScriptSpec = {
  values: [{ name: 'label', variable: 'L', re: /^[a-z]{1,8}$/ }],
  body: [...WINDOWS_OUT_HELPERS, "AiccOut 'x' (AiccHex 'y')", 'AiccOut end ok'],
}
const sampleText = (values: string[] = [N, D, I, 'abc']): string => buildWindowsScript('sample', SAMPLE, values)

/** The values every table script is given here: the first three, then each
 *  of its own as the shortest text its pattern takes, found from a list. */
const decode = (command: string): string => Buffer.from(command.slice(WINDOWS_COMMAND_PREFIX.length), 'base64').toString('utf16le')

/** A script's text with its single-quoted strings emptied (`''` inside one
 *  is a quote). */
const bare = (text: string): string => text.replace(/'(?:[^']|'')*'/g, "''")

const KEYWORDS = new Set(['if', 'elseif', 'else', 'foreach', 'function', 'trap', 'try', 'catch', 'finally', 'exit', 'return', 'continue', 'break'])

/** What C3 forbids, as found in a script: a pipeline, the call operator, a
 *  backtick or a double-quoted string (which runs what `$( )` holds); a
 *  Verb-Noun name; and a command that is not a keyword or one of the
 *  script's own `Aicc...` functions (an alias of a cmdlet is one). */
function callProblems(text: string): string[] {
  const b = bare(text)
  const problems: string[] = []
  if (/[|&`"]/.test(b)) problems.push('a pipeline, a call operator, a backtick or a double-quoted string')
  for (const m of b.matchAll(/(?<![\w$.:-])([A-Za-z]+-[A-Za-z]+)/g)) problems.push(`a Verb-Noun name: ${m[1]}`)
  for (const piece of b.split(/[\n;{}(]/)) {
    const first = /^\s*([A-Za-z][\w-]*)/.exec(piece)?.[1]
    if (first && !KEYWORDS.has(first.toLowerCase()) && !/^Aicc[A-Z][a-z]+$/.test(first)) problems.push(`a command: ${first}`)
  }
  return problems
}

/** Every script text the table makes, with sample values. */
/** Each table script's values: sample ones, and its longest. */
const VALUES: Record<WindowsScriptName, string[]> = { probe: [N, D, I, 'claude,tool'] }
const LONGEST: Record<WindowsScriptName, string[]> = { probe: [N, D, I, Array.from({ length: 4 }, (_, i) => `${'abcd'[i]}${'x'.repeat(15)}`).join(',')] }

const tableTexts = (): Array<[string, string]> => WINDOWS_SCRIPT_NAMES.map((n) => [n, windowsScriptText(n, VALUES[n])])

describe('the Windows command (C1)', () => {
  it('is powershell.exe with no profile, no prompt, no input format and the script as base64 of its UTF-16LE text', () => {
    const command = windowsCommandOf(sampleText())
    expect(command.startsWith('powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand ')).toBe(true)
    expect(decode(command)).toBe(sampleText())
    expect(encodeWindowsScript('AB')).toBe('QQBCAA==')
  })

  it('holds only letters, digits, + / =, dashes, dots and spaces, so no outer shell reads anything in it', () => {
    for (const text of [sampleText(), ...tableTexts().map(([, t]) => t)]) expect(windowsCommandOf(text)).toMatch(/^[A-Za-z0-9+/=. -]+$/)
  })

  it('every script starts with the one fixed statement, so every base64 starts with the same 16 letters, never with /', () => {
    expect(WINDOWS_FIRST_STATEMENT).toBe("$ErrorActionPreference = 'Stop'")
    for (const text of [sampleText(), ...tableTexts().map(([, t]) => t)]) {
      expect(text.split('\n')[0]).toBe(WINDOWS_FIRST_STATEMENT)
      const b64 = windowsCommandOf(text).slice(WINDOWS_COMMAND_PREFIX.length)
      expect(b64.slice(0, 16)).toBe('JABFAHIAcgBvAHIA')
    }
    for (const n of WINDOWS_SCRIPT_NAMES) expect(windowsScriptCommand(n, VALUES[n]).slice(WINDOWS_COMMAND_PREFIX.length, WINDOWS_COMMAND_PREFIX.length + 16), n).toBe('JABFAHIAcgBvAHIA')
  })
})

describe('the values line (C2)', () => {
  it('holds each value as a single-quoted literal, in order, after the nonce, device id and install id', () => {
    expect(windowsValuesLine('sample', SAMPLE, [N, D, I, 'abc'])).toBe(`$N = '${N}'; $D = '${D}'; $I = '${I}'; $L = 'abc'`)
    expect(WINDOWS_FIRST_VALUES.map((v) => v.variable)).toEqual(['N', 'D', 'I'])
  })

  it('a value that breaks its own pattern, a missing or extra value, is refused before any text is made', () => {
    expect(() => sampleText(['x'.repeat(32), D, I, 'abc'])).toThrow(/nonce/)
    expect(() => sampleText([N, '../x', I, 'abc'])).toThrow(/device id/)
    expect(() => sampleText([N, D, 'Z'.repeat(32), 'abc'])).toThrow(/install id/)
    expect(() => sampleText([N, D, I, 'ab9'])).toThrow(/label/)
    expect(() => sampleText([N, D, I])).toThrow(/takes 4 values, not 3/)
    expect(() => sampleText([N, D, I, 'abc', 'x'])).toThrow(/takes 4 values, not 5/)
  })

  it('a value its own pattern takes is refused too when it holds a character outside the fixed ASCII set: a quote, a look-alike of one, a space', () => {
    const open: WindowsScriptSpec = { values: [{ name: 'loose', variable: 'L', re: /^.{1,16}$/su }], body: [] }
    for (const v of ["a'b", 'a’b', 'aʼb', 'a＇b', 'a`b', 'a b', 'a"b', 'a$b', 'a;b', 'a\nb', 'aéb']) {
      expect(() => buildWindowsScript('open', open, [N, D, I, v]), JSON.stringify(v)).toThrow(/the loose is not one the session helper takes/)
    }
    expect(buildWindowsScript('open', open, [N, D, I, 'a.b_c-,:/'])).toContain("$L = 'a.b_c-,:/'")
  })

  it('the fixed ASCII set is letters, digits and . _ - , : / alone', () => {
    const taken: string[] = []
    for (let c = 0; c < 0x80; c++) if (WINDOWS_VALUE_RE.test(String.fromCharCode(c))) taken.push(String.fromCharCode(c))
    expect(taken.join('')).toBe(',-./0123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz')
    expect(WINDOWS_VALUE_RE.test('’')).toBe(false)
  })

  it('the first values\' patterns admit no character outside that set, whatever is put in a value they take', () => {
    const samples: Array<[RegExp, string]> = [[NONCE_RE, N], [DID_RE, D], [INSTALL_ID_RE, I]]
    const odd = [...Array.from({ length: 0x80 }, (_, c) => String.fromCharCode(c)), '‘', '’', '‚', '‛', 'ʼ', '＇', '´', ' ', 'é']
    for (const [re, good] of samples) {
      expect(re.test(good)).toBe(true)
      for (const c of odd) {
        if (WINDOWS_VALUE_RE.test(c)) continue
        for (let at = 0; at <= good.length; at++) {
          expect(re.test(good.slice(0, at) + c + good.slice(at)), `${re} ${JSON.stringify(c)} inserted`).toBe(false)
          if (at < good.length) expect(re.test(good.slice(0, at) + c + good.slice(at + 1)), `${re} ${JSON.stringify(c)} in place`).toBe(false)
        }
      }
    }
  })
})

describe('the statement order, the closing step and the one way out (C1, C3)', () => {
  const all = (): Array<[string, string]> => [['sample', sampleText()], ...tableTexts()]

  it('stop on error; the closing step\'s two functions; the one trap; progress off; the language check; the encoding; the values line; the body; the closing step last', () => {
    for (const [name, text] of all()) {
      const lines = text.split('\n')
      expect(lines[0], name).toBe(WINDOWS_FIRST_STATEMENT)
      expect(lines[1].startsWith('function AiccErr([string] $t) { try { '), name).toBe(true)
      expect(lines[2].startsWith('function AiccEnd([long] $s) { '), name).toBe(true)
      expect(lines[3], name).toBe("trap { AiccErr ('AICC-TRAP ' + $_); AiccEnd 1 }")
      expect(lines[4], name).toBe("$ProgressPreference = 'SilentlyContinue'")
      expect(lines[5].startsWith("if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { "), name).toBe(true)
      expect(lines[6], name).toBe('try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch { }')
      expect(lines[7].startsWith(`$N = '${N}'; $D = '${D}'; $I = '${I}'`), name).toBe(true)
      expect(lines[lines.length - 1], name).toBe('AiccEnd 0')
      // Nothing that runs before the language check calls .NET: its refusal must reach the app first (F8).
      for (const at of [0, 4]) expect(bare(lines[at]), `${name} line ${at}`).not.toContain('::')
      expect(bare(lines[5]).replace(/\$ExecutionContext\.SessionState\.LanguageMode/g, ''), name).not.toMatch(/::|\.[A-Za-z]+\(/)
      // Only the trap is a trap.
      expect(bare(text).match(/\btrap\b/g), name).toHaveLength(1)
    }
  })

  it('the language check prints the mode and its refusal as plain strings with the exec\'s nonce, then ends through the closing step with 0', () => {
    const line = sampleText().split('\n')[5]
    expect(line).toBe(`if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { 'AICC-RESULT ${N} language ' + $ExecutionContext.SessionState.LanguageMode; 'AICC-RESULT ${N} end refused language-mode'; AiccEnd 0 }`)
  })

  it('the closing step writes AICC-EXIT, the exec\'s nonce and the status to standard error with .NET inside a try, then exits, with 1 for a status outside 0 to 254', () => {
    const lines = sampleText().split('\n')
    expect(lines[1]).toBe('function AiccErr([string] $t) { try { $b = [Text.Encoding]::UTF8.GetBytes($t + [char]10); $w = [Console]::OpenStandardError(); $w.Write($b, 0, $b.Length); $w.Flush() } catch { } }')
    expect(lines[2]).toBe(`function AiccEnd([long] $s) { AiccErr ('AICC-EXIT ${N} ' + $s); if ($s -lt 0 -or $s -gt 254) { $s = 1 }; exit $s }`)
  })

  it('a script holds no exit but the closing step\'s, so every path that runs to its end carries the status line', () => {
    for (const [name, text] of all()) {
      const exits = text.split('\n').map((l, i) => [i, (bare(l).match(/\bexit\b/gi) ?? []).length] as const).filter(([, c]) => c > 0)
      expect(exits, name).toEqual([[2, 1]])
      expect(bare(text), name).not.toMatch(/\breturn\b|\bbreak\b|\bthrow\b/i)
    }
  })

  it('the body never sets a value\'s variable again (PowerShell names have no case)', () => {
    for (const [name, text] of all()) {
      const body = text.split('\n').slice(8).map(bare).join('\n')
      const own = name === 'sample' ? SAMPLE.values : windowsScriptSpec(name as WindowsScriptName).values
      for (const v of ['N', 'D', 'I', ...own.map((x) => x.variable)]) {
        expect(body, `${name} ${v}`).not.toMatch(new RegExp(`\\$${v}\\s*[-+*/]?=(?!=)`, 'i'))
        expect(body, `${name} ${v}`).not.toMatch(new RegExp(`foreach\\s*\\(\\s*\\$${v}\\b`, 'i'))
        expect(body, `${name} ${v}`).not.toMatch(new RegExp(`\\(\\[?[a-z]*\\]?\\s*\\$${v}\\b[^)]*\\)\\s*\\{`, 'i'))
      }
    }
  })
})

describe('what a script may call (C3)', () => {
  it('no cmdlet is named, no alias of one, no pipeline, no call operator and no double-quoted string, in any script', () => {
    for (const [name, text] of [['sample', sampleText()] as [string, string], ...tableTexts()]) expect(callProblems(text), name).toEqual([])
  })

  it('the rule finds each of those, so it can fail', () => {
    expect(callProblems("Get-Item 'x'")).toEqual(['a Verb-Noun name: Get-Item', 'a command: Get-Item'])
    expect(callProblems("echo 'x'")).toEqual(['a command: echo'])
    expect(callProblems("$x = (iex 'y')")).toEqual(['a command: iex'])
    expect(callProblems('$x | ForEach-Object { 1 }')[0]).toBe('a pipeline, a call operator, a backtick or a double-quoted string')
    expect(callProblems('$x = "$(whoami)"')[0]).toBe('a pipeline, a call operator, a backtick or a double-quoted string')
    expect(callProblems("& 'x.exe'")).toHaveLength(1)
    expect(callProblems("AiccOut 'a-b' (AiccHex $x)")).toEqual([])
  })
})

describe('the length budget (C3, fact F7)', () => {
  const sized = (chars: number): WindowsScriptSpec => {
    const base = buildWindowsScript('sized', { values: [], body: ['#'] }, [N, D, I]).length
    return { values: [], body: [`#${'x'.repeat(chars - base)}`] }
  }

  it('a script of the budget is taken, and its command is within what cmd.exe took from the host\'s ssh server', () => {
    const text = buildWindowsScript('sized', sized(WINDOWS_SCRIPT_MAX), [N, D, I])
    expect(text.length).toBe(WINDOWS_SCRIPT_MAX)
    expect(windowsCommandOf(text).length).toBe(7812)
    expect(windowsCommandOf(text).length).toBeLessThanOrEqual(WINDOWS_COMMAND_LIMIT)
    expect(WINDOWS_COMMAND_LIMIT).toBe(8152)
  })

  it('one character more is refused, before ssh starts', () => {
    expect(() => buildWindowsScript('sized', sized(WINDOWS_SCRIPT_MAX + 1), [N, D, I])).toThrow(/2901 characters, over the 2900/)
  })

  it('every script of the table is within the budget with its longest values', () => {
    for (const n of WINDOWS_SCRIPT_NAMES) {
      expect(LONGEST[n].every((v, i) => [...WINDOWS_FIRST_VALUES, ...windowsScriptSpec(n).values][i].re.test(v)), n).toBe(true)
      expect(windowsScriptText(n, LONGEST[n]).length, n).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
    }
  })
})

describe('the status line (C1)', () => {
  it('counts only the exec\'s own nonce, anywhere in a line, with nothing after its status but white space; the last one counts', () => {
    const cases: Array<[string, string, number | null]> = [
      ['alone', `AICC-EXIT ${N} 3\n`, 3],
      ['alone, CR LF', `AICC-EXIT ${N} 0\r\n`, 0],
      ['no line end', `AICC-EXIT ${N} 97`, 97],
      ['behind other words', `powershell.exe : AICC-EXIT ${N} 2\n`, 2],
      ['after other lines', `some rc text\nAICC-TRAP it failed\nAICC-EXIT ${N} 1\n`, 1],
      ['a large status, as written', `AICC-EXIT ${N} 70000\n`, 70000],
      ['a negative one', `AICC-EXIT ${N} -1073741819\n`, -1073741819],
      ['another exec\'s nonce', `AICC-EXIT ${OTHER} 0\n`, null],
      ['twice: the last counts', `AICC-EXIT ${N} 3\nAICC-EXIT ${N} 0\n`, 0],
      ['another nonce after the own one', `AICC-EXIT ${N} 3\nAICC-EXIT ${OTHER} 0\n`, 3],
      ['words after the status', `AICC-EXIT ${N} 0 and more\n`, null],
      ['no status', `AICC-EXIT ${N} \n`, null],
      ['a nonce that is not whole', `AICC-EXIT ${N.slice(1)} 0\n`, null],
      ['none', 'Permission denied\n', null],
      ['empty', '', null],
    ]
    for (const [what, text, want] of cases) expect(statusLineOf(text, N), what).toBe(want)
  })

  it('a nonce that is not one reads no line', () => {
    expect(statusLineOf('AICC-EXIT x 0\n', 'x')).toBeNull()
  })
})

describe('the form table (C1, facts F2 and F5.1)', () => {
  it('every outer shell reads the status line and starts a helper as a plain program statement; a shell not read yet reads the line', () => {
    expect(Object.keys(WINDOWS_FORMS).sort()).toEqual([...WINDOWS_OUTER_SHELLS].sort())
    for (const s of WINDOWS_OUTER_SHELLS) expect(windowsForm(s), s).toEqual({ carrier: 'line', form: 1 })
    expect(windowsForm()).toBe(WINDOWS_FORM_UNREAD)
    expect(WINDOWS_FORM_UNREAD).toEqual({ carrier: 'line', form: 1 })
    expect(windowsForm('toString' as never)).toBe(WINDOWS_FORM_UNREAD)
  })
})

describe('the table and the sh table', () => {
  it('every sh script has a Windows entry, or is named with the step that adds it; none is both', () => {
    const later = Object.keys(WINDOWS_LATER)
    expect([...WINDOWS_SCRIPT_NAMES, ...later].sort()).toEqual([...SCRIPT_NAMES].sort())
    for (const n of WINDOWS_SCRIPT_NAMES) expect(later, n).not.toContain(n)
    for (const [n, why] of Object.entries(WINDOWS_LATER)) expect(why, n).toMatch(/^(part 2 \(L5\.[35]\)|L5\.2|L8\.[123])$/)
    for (const n of SCRIPT_NAMES) expect(hasWindowsScript(n), n).toBe(WINDOWS_SCRIPT_NAMES.includes(n as never))
  })
})

describe('the dispatcher: the table by the machine\'s flavour', () => {
  it('a machine with no flavour, or a POSIX one, gets the sh command and ssh\'s own status, as before', () => {
    for (const host of [undefined, {}, { flavour: 'posix' as const }, { flavour: 'posix' as const, outerShell: 'pwsh' as const }]) {
      expect(hostScriptCommand('probe', [N, D, I], host)).toEqual({ command: scriptCommand('probe', [N, D, I]), status: { kind: 'posix' } })
    }
  })

  it('a Windows machine asked for a script its table does not have yet is refused before ssh starts, naming the step', () => {
    for (const [n, why] of Object.entries(WINDOWS_LATER)) {
      expect(() => hostScriptCommand(n as never, [N, D, I], { flavour: 'windows' }), n).toThrow(`remote-helper script ${n} has no Windows script in this build (${why})`)
    }
  })

  it('a Windows machine gets the Windows command, and the status by its outer shell\'s carrier with the exec\'s nonce', () => {
    for (const n of WINDOWS_SCRIPT_NAMES) {
      for (const outerShell of [undefined, ...WINDOWS_OUTER_SHELLS]) {
        const got = hostScriptCommand(n, VALUES[n], { flavour: 'windows', ...(outerShell ? { outerShell } : {}) })
        expect(got.command).toBe(windowsScriptCommand(n, VALUES[n]))
        expect(got.status).toEqual({ kind: 'windows', nonce: N, carrier: 'line' })
      }
      expect(() => hostScriptCommand(n, ['x', ...VALUES[n].slice(1)], { flavour: 'windows' })).toThrow(/nonce/)
    }
  })
})
