/**
 * The Windows table (2.1.3-beta.30, plan lane L5, step L5.1; plan sections
 * 4.3 C1, C2 and C3): the command every outer shell takes, its
 * fixed first statement and pinned base64 start, the values line and its
 * allow-lists, the closing step and its status line, the statement order, no
 * cmdlet named, the length budget, the form table, and the dispatcher that
 * picks the table by a machine's flavour.
 *
 * PURE: texts and functions only; no process starts.
 */
import { describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { NONCE_RE } from '../../../src/main/session-helper/protocol'
import { ANCHOR_HELD, DID_RE, INSTALL_ID_RE, REMOTE_AWAY_SECS, SCRIPT_NAMES, scriptCommand, scriptText } from '../../../src/main/remote-helper/scripts'
import {
  WINDOWS_COMMAND_PREFIX, WINDOWS_FIRST_STATEMENT, WINDOWS_SCRIPT_MAX, WINDOWS_COMMAND_LIMIT, WINDOWS_VALUE_RE,
  WINDOWS_FORMS, WINDOWS_FORM_UNREAD, WINDOWS_LATER, WINDOWS_SCRIPT_NAMES, WINDOWS_OUT_HELPERS, WINDOWS_FIRST_VALUES,
  windowsForm, buildWindowsScript, encodeWindowsScript, windowsCommandOf, windowsValuesLine, windowsScriptText,
  windowsScriptCommand, windowsScriptSpec, hasWindowsScript, statusLineOf, type WindowsScriptSpec, type WindowsScriptName,
  WINDOWS_FORM1_LAUNCH, WINDOWS_FORM2_START, WINDOWS_FORM2_LAUNCH, WINDOWS_LAUNCH_MARK, WINDOWS_ARG_QUOTE, WINDOWS_HELPER_FILES,
  WINDOWS_PRIVATE_DROP, WINDOWS_PRIVATE_LEFT, WINDOWS_FOLDER_MAX, WINDOWS_UPLOAD_LINE_BYTES, WINDOWS_IN_USE_WAIT_MS, WINDOWS_CLI_READ_SECS, WINDOWS_FILES_LAYOUT_MAX, WINDOWS_FILES_LAYOUT_RE,
  windowsArgQuote, windowsLaunchHash, windowsLaunchLines, windowsScriptLaunches, windowsUploadLines,
  WINDOWS_INPUT_MAX_BYTES, WINDOWS_INPUT_RE, windowsInputValue, windowsLoadedExec, windowsLoadedText, windowsScriptLoaded,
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

/** Every function's parameter names in a text, lower case (PowerShell names have no case). */
const paramsOf = (text: string): string[] =>
  [...text.matchAll(/function\s+[\w-]+\s*\(([^)]*)\)/gi)].flatMap((m) => m[1].split(',').map((p) => p.replace(/^\s*(\[[^\]]*\])?\s*\$/, '').trim().toLowerCase()).filter((p) => p !== ''))

const KEYWORDS = new Set(['if', 'elseif', 'else', 'foreach', 'while', 'function', 'trap', 'try', 'catch', 'finally', 'exit', 'return', 'continue', 'break'])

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

/** Part 2's sample values: a helper folder, a launch hash, a session, a
 *  label and a staging key; and the longest each pattern takes. */
const F = '0.1.0-0123456789ab'
const H = 'c'.repeat(64)
const X = 'session-0001'
const K = 'fedcba9876543210fedcba9876543210'
const LONG_F = `1.2.3-${'r'.repeat(WINDOWS_FOLDER_MAX - 19)}-abcdefabcdef`
const LONG_X = `s${'x'.repeat(31)}`
const LONG_L = `L${'y'.repeat(127)}`
/** The host reads' input as the sh table takes it, as a loaded script's value (`Q`). */
const READS_INPUT = 'C:\\work\\proj\nhome .claude/settings.json\ncwd .claude/settings.local.json\ncheckout .claude/settings.json\n'
const READS_Q = windowsInputValue(READS_INPUT)
/** The account read's own values after the helper folder and launch hash, as Claude Code's package names them. */
const ACCOUNTS_OWN = ['.claude.json', '.claude/.credentials.json', '.claude.json', '.credentials.json', 'oauthAccount.emailAddress', 'claudeAiOauth.subscriptionType,claudeAiOauth.rateLimitTier,claudeAiOauth.expiresAt']
/** A review's read of named files, as review.ts readHostReviewMaterial asks for it. */
const REVIEW_Q = windowsInputValue('C:\\work\\proj\npaths\nsrc/a.ts\nREADME.md\n')

/** Each table script's values: sample ones, and its longest. */
const VALUES: Record<WindowsScriptName, string[]> = {
  probe: [N, D, I, 'claude,tool'],
  // 2.1.3-beta.42 (lane MACP41, stage 7): what the PC needs, three values only.
  setup: [N, D, I],
  install: [N, D, I, '1024', 'aicc-helper.exe', K], commit: [N, D, I, F, K], discard: [N, D, I, K],
  version: [N, D, I, F, H], selftest: [N, D, I, F, H], remove: [N, D, I], list: [N, D, I, F, H],
  // 2.1.3-beta.32 (plan D34): the tools mode, through the launcher.
  tools: [N, D, I, F, H],
  // 2.1.3-beta.34 (lane MB): the memory mode, through the launcher as tools is.
  memory: [N, D, I, F, H],
  hold: [N, D, I, F, H, X, 'tab-1', 'away'], anchor: [N, D, I, F, H, X, 'tab-1'], bridge: [N, D, I, F, H, X],
  unsession: [N, D, I, X], sweep: [N, D, I, F],
  run: [N, D, I, F, H, '330'], cliread: [N, D, I, F, H, 'TOOL_HOME'], files: [N, D, I, X, 'settings.json:120,mcp.json:64'],
  // 2.1.3-beta.42 (PARI42 PR 6, D45): the session's plugin tree, from the four files `files` wrote flat.
  plugin: [N, D, I, X, 'plugin.json,sk-canvas.md,sk-plan.md,sk-vision.md'],
  // LEFT44 (c): the skills of a CLI that lists them only from its own folder.
  homeskills: [N, D, I, X, '.codex', 'sk-canvas.md,sk-plan.md,sk-vision.md'],
  // Lane L8 part 1's fix round: a loaded script's one value, its input (C3).
  reads: [N, D, I, READS_Q], reviewread: [N, D, I, REVIEW_Q],
  // Lane L8 part 2: the field read (G1) and the account scripts (L8.1), these three loaded.
  field: [N, D, I, F, H, '.aicc/accounts/p1/.claude.json', 'oauthAccount.emailAddress'],
  accounts: [N, D, I, F, H, ...ACCOUNTS_OWN],
  account: [N, D, I, 'p1', 'make', '.claude', 'projects,memory', 'CLAUDE.md', 'settings.json', '8', 'any', 'eyJhIjoxfQo', '-'],
  signout: [N, D, I, 'list', 'p1,p2', 'CLAUDE_CONFIG_DIR', 'claude', 'auth,logout'],
  // 2.1.3-beta.33: a switched conversation's journals, loaded.
  journals: [N, D, I, '.claude', 'C--work-proj', '7399b534-0d3c-4b55-9f2a-0123456789ab', '8043ebbf-1e2d-4c3b-8a79-ba9876543210'],
  // 2.1.3-beta.39 (containers under machines, PR 4): the machine-side facts of a container, the Windows machine's engine.
  container: [N, D, I, 'inspect', 'docker', 'plain', 'maps-dev'],
  // 2.1.3-beta.44: Switch account's MCP servers, loaded (two sign-ins, the settings file, the folder as base64url).
  carryservers: [N, D, I, '-', 'p1', '.claude.json', 'QzpcV29yaw'],
}
const LONGEST: Record<WindowsScriptName, string[]> = {
  probe: [N, D, I, Array.from({ length: 4 }, (_, i) => `${'abcd'[i]}${'x'.repeat(15)}`).join(',')],
  setup: [N, D, I],
  install: [N, D, I, '999999999', 'OpenConsole.exe', K], commit: [N, D, I, LONG_F, K], discard: [N, D, I, K],
  version: [N, D, I, LONG_F, H], selftest: [N, D, I, LONG_F, H], remove: [N, D, I], list: [N, D, I, LONG_F, H],
  tools: [N, D, I, LONG_F, H],
  memory: [N, D, I, LONG_F, H],
  hold: [N, D, I, LONG_F, H, LONG_X, LONG_L, 'until-ended'], anchor: [N, D, I, LONG_F, H, LONG_X, LONG_L], bridge: [N, D, I, LONG_F, H, LONG_X],
  unsession: [N, D, I, LONG_X], sweep: [N, D, I, LONG_F],
  run: [N, D, I, LONG_F, H, '900'], cliread: [N, D, I, LONG_F, H, `C${'O'.repeat(63)}`],
  // Exactly WINDOWS_FILES_LAYOUT_MAX characters (review NIT, lane L8 part 1's fix round): the first name is one longer.
  files: [N, D, I, LONG_X, Array.from({ length: 4 }, (_, i) => `${'abcd'[i]}${'n'.repeat(i === 0 ? 29 : 28)}:999999999`).join(',')],
  // The four names the script takes, with the longest session.
  plugin: [N, D, I, LONG_X, 'plugin.json,sk-canvas.md,sk-plan.md,sk-vision.md'],
  homeskills: [N, D, I, LONG_X, `.${'c'.repeat(32)}`, 'sk-canvas.md,sk-plan.md,sk-vision.md'],
  // A loaded script's command is its loader, the same length for any input.
  reads: [N, D, I, READS_Q], reviewread: [N, D, I, REVIEW_Q],
  // The longest field file and key the Windows `field` takes (WINDOWS_FIELD_FILE_MAX, WINDOWS_FIELD_KEY_MAX).
  field: [N, D, I, LONG_F, H, `a${'f'.repeat(89)}/b${'f'.repeat(88)}`, `a${'k'.repeat(47)}.b${'k'.repeat(46)}`],
  accounts: [N, D, I, LONG_F, H, ...ACCOUNTS_OWN],
  account: [N, D, I, `p${'1'.repeat(127)}`, 'refresh', '.claude', 'projects,memory,agents,skills,commands,plugins', 'CLAUDE.md', 'settings.json', 'keep', 'a'.repeat(64), '-', `.${'f'.repeat(32)}:${'k'.repeat(64)}`],
  signout: [N, D, I, 'list', Array.from({ length: 64 }, (_, i) => `p${String(i).padStart(127, '0')}`).join(','), `C${'O'.repeat(63)}`, `c${'l'.repeat(63)}`, Array.from({ length: 8 }, () => `w${'o'.repeat(63)}`).join(',')],
  journals: [N, D, I, `c${'h'.repeat(127)}`, `C${'-'.repeat(254)}`, '7399B534-0D3C-4B55-9F2A-0123456789AB', '8043ebbf-1e2d-4c3b-8a79-ba9876543210'],
  carryservers: [N, D, I, `p${'1'.repeat(127)}`, `q${'2'.repeat(127)}`, `c${'h'.repeat(127)}`, 'a'.repeat(5000)],
  // The longest container name (255) and the longer engine word.
  container: [N, D, I, 'inspect', 'podman', 'plain', `a${'-'.repeat(254)}`],
}

/** Every script text the table makes, with sample values, in both launch forms. */
const tableTexts = (): Array<[string, string]> => WINDOWS_SCRIPT_NAMES.flatMap((n) => [[n, windowsScriptText(n, VALUES[n])] as [string, string], [`${n} form 2`, windowsScriptText(n, VALUES[n], 2)] as [string, string]])
/** A table text's script name (its form left off). */
const nameOf = (label: string): WindowsScriptName => label.split(' ')[0] as WindowsScriptName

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
      const own = name === 'sample' ? SAMPLE.values : windowsScriptSpec(nameOf(name)).values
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
    // The one call operator: form 1's helper start, a whole line of its own (C1), once for each launch mark.
    for (const [name, text] of [['sample', sampleText()] as [string, string], ...tableTexts()]) {
      const lines = text.split('\n')
      const starts = lines.filter((l) => l === WINDOWS_FORM1_LAUNCH).length
      // A loaded script's command is the loader, which starts nothing (its text's starts are looked at in the loaded tests).
      const marks = name === 'sample' || name.endsWith('form 2') || windowsScriptLoaded(nameOf(name)) ? 0 : windowsScriptSpec(nameOf(name)).body.filter((l) => l === WINDOWS_LAUNCH_MARK).length
      expect(starts, name).toBe(marks)
      expect(callProblems(lines.filter((l) => l !== WINDOWS_FORM1_LAUNCH).join('\n')), name).toEqual([])
    }
  })

  it('the exception for form 1\'s start is that line alone: a call operator anywhere else is still found', () => {
    expect(callProblems(WINDOWS_FORM1_LAUNCH)).toHaveLength(1)
    expect(callProblems(`${WINDOWS_FORM1_LAUNCH};& $x`)).toHaveLength(1)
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

  it('every script of the table is within the budget with its longest values, in both launch forms', () => {
    for (const n of WINDOWS_SCRIPT_NAMES) {
      expect(LONGEST[n].every((v, i) => [...WINDOWS_FIRST_VALUES, ...windowsScriptSpec(n).values][i].re.test(v)), n).toBe(true)
      for (const form of [1, 2] as const) expect(windowsScriptText(n, LONGEST[n], form).length, `${n} form ${form}`).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
    }
  })

  it('the longest values are the longest their patterns take: one character more is refused', () => {
    expect(LONG_F).toHaveLength(WINDOWS_FOLDER_MAX)
    expect(() => windowsScriptText('version', [N, D, I, `1.2.3-${'r'.repeat(WINDOWS_FOLDER_MAX - 18)}-abcdefabcdef`, H])).toThrow(/the helper folder is not one/)
    expect(() => windowsScriptText('anchor', [N, D, I, F, H, X, `${LONG_L}y`])).toThrow(/the label is not one/)
    expect(() => windowsScriptText('anchor', [N, D, I, F, H, `${LONG_X}x`, 'tab'])).toThrow(/the session id is not one/)
    expect(() => windowsScriptText('install', [N, D, I, '1000000000', 'aicc-helper.exe', K])).toThrow(/the size is not one/)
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
    // A plan step: lane L8 part 2 added the field read and the account scripts (L8.1). Lane MACP41 (stage 6, 2.1.3-beta.42) took the
    // two paste stand-in scripts out of the sh table (the holder makes what a picture needs), so no script is left for later.
    // 2.1.3-beta.39 (containers under machines, PR 4): the container script has its Windows entry (Docker Desktop's engine).
    expect(Object.keys(WINDOWS_LATER)).toEqual([])
    expect(SCRIPT_NAMES).not.toContain('standin')
    expect(SCRIPT_NAMES).not.toContain('wlsock')
    expect(WINDOWS_SCRIPT_NAMES).toContain('container')
    for (const n of ['field', 'accounts', 'account', 'signout']) expect(WINDOWS_SCRIPT_NAMES, n).toContain(n)
    // Part 2 (L5.3, L5.5) has its entries.
    for (const n of ['install', 'commit', 'discard', 'version', 'selftest', 'remove', 'list', 'hold', 'anchor', 'bridge', 'unsession', 'sweep']) expect(WINDOWS_SCRIPT_NAMES, n).toContain(n)
    for (const n of SCRIPT_NAMES) expect(hasWindowsScript(n), n).toBe(WINDOWS_SCRIPT_NAMES.includes(n as never))
  })
})

describe('the dispatcher: the table by the machine\'s flavour', () => {
  it('a machine with no flavour, or a POSIX one, gets the sh command and ssh\'s own status, as before', () => {
    for (const host of [undefined, {}, { flavour: 'posix' as const }, { flavour: 'posix' as const, outerShell: 'pwsh' as const }]) {
      expect(hostScriptCommand('remove', [N, D, I], host)).toEqual({ command: scriptCommand('remove', [N, D, I]), status: { kind: 'posix' } })
      // The first contact's script goes on the input (2.1.3-beta.43).
      expect(hostScriptCommand('probe', [N, D, I], host)).toEqual({ command: scriptCommand('probe', [N, D, I]), status: { kind: 'posix' }, stdinHead: Buffer.from(`${scriptText('probe')}\n`, 'ascii') })
    }
  })

  it('a Windows machine asked for a script its table does not have yet is refused before ssh starts, naming the step', () => {
    for (const [n, why] of Object.entries(WINDOWS_LATER)) {
      expect(() => hostScriptCommand(n as never, [N, D, I], { flavour: 'windows' }), n).toThrow(`remote-helper script ${n} has no Windows script in this build (${why})`)
    }
    // None is left for later since stage 6 of lane MACP41, so a name the sh table lacks is the case that is left.
    expect(() => hostScriptCommand('standin' as never, [N, D, I], { flavour: 'windows' })).toThrow('remote-helper script standin has no Windows script in this build (unknown)')
  })

  it('a Windows machine gets the Windows command, and the status by its outer shell\'s carrier with the exec\'s nonce', () => {
    for (const n of WINDOWS_SCRIPT_NAMES) {
      for (const outerShell of [undefined, ...WINDOWS_OUTER_SHELLS]) {
        const got = hostScriptCommand(n, VALUES[n], { flavour: 'windows', ...(outerShell ? { outerShell } : {}) })
        expect(got.command).toBe(windowsScriptCommand(n, VALUES[n], windowsForm(outerShell).form))
        expect(got.command).toBe(windowsScriptCommand(n, VALUES[n], 1))
        expect(got.status).toEqual({ kind: 'windows', nonce: N, carrier: 'line' })
      }
      expect(() => hostScriptCommand(n, ['x', ...VALUES[n].slice(1)], { flavour: 'windows' })).toThrow(/nonce/)
    }
  })
})

/**
 * Part 2 (2.1.3-beta.30, steps L5.3 and L5.5): the install,
 * its commit and discard, the launchers (version, selftest, list, hold,
 * anchor, bridge), unsession, remove and the sweep. Their texts are pinned,
 * so any change to one is a change seen in review; the local Windows
 * PowerShell 5.1 run of each (parse, privacy, launch hash, reader, both forms'
 * starts, the whole flow in a scratch folder) is recorded in the beta.30
 * CONTEXT.d fragment, and the CI leg (#519) runs them on a Windows host.
 */
describe('part 2\'s scripts (L5.3, L5.5)', () => {
  const sha = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex')

  it('each new script\'s text, in both forms, is the one reviewed', () => {
    const pinned: Record<string, [string, string]> = {
      install: ['7291cc429ef8fa8574e944b4c2abf8b04d192d950e716c73407eff76997a574a', '7291cc429ef8fa8574e944b4c2abf8b04d192d950e716c73407eff76997a574a'],
      commit: ['504d278b7746d0ce94941085d92f0cf2e13a798a10d40692d43efb85e7593054', '504d278b7746d0ce94941085d92f0cf2e13a798a10d40692d43efb85e7593054'],
      discard: ['08e5fa68cfa375d1a56476f207ea510890239b004ba88cc1a627ba35303fe43e', '08e5fa68cfa375d1a56476f207ea510890239b004ba88cc1a627ba35303fe43e'],
      version: ['60294c59ddbdad8eb6ad0b89cae38b2e152a1ccc3bf57fae589a680bad192851', '660b4f00056ab8a529bab27f29bb6d051ae7833cd7b1a2405e589fc0d87486f2'],
      selftest: ['d935c95c7278640309c44e8043e9adadd9872a30d56ce08df77cde60cb488a5d', '37761ab9b66772733612bcdb0b7b23b0ef2b665342ab43522f59e94003ab51fa'],
      remove: ['386e8fa6cd490619e0fb777877ae539a48798134b9298d93e02d0d5e2ec1ce34', '386e8fa6cd490619e0fb777877ae539a48798134b9298d93e02d0d5e2ec1ce34'],
      list: ['4b224e9e1b5b0136ef08df606059ac57baf3ab876ae3409bdc81a44cbb5e6483', '42763fea99750d4bb7e880e06bc3279cb3e51d3ff8ab088ccc18dd15fd4c4e9a'],
      hold: ['9f1d987151332af6d7ef93332b25db14cdcb6655a10bed9473e13db5fe30c642', '043bda71e608957f07e4a3f02a60e520a34fd3f04229e2fef03c7f938c47dd4e'],
      anchor: ['827bae61c29f4cfda4ae58c67df732206fb82d943abf7b3b5cb13bdc5039ced3', '2ba5c698bc38941bf9f65db849aa3395a1bc96e01208adb887fdea49e8a2d636'],
      bridge: ['4db9aa009f669943b7ed74d3b40108300db34c6bbeee42c626db870a8d528db5', 'bcf467ae0f08b8364a43cfa3e6da06ce14df5d0b470bf5ae477c8775e179dd10'],
      unsession: ['ca5d6c3167be99f57277b4eb5e7c0456094d9d41b1519fc492432373c04beae9', 'ca5d6c3167be99f57277b4eb5e7c0456094d9d41b1519fc492432373c04beae9'],
      sweep: ['0d039f205fcffc5df8256aba52074a73b596840ff9a7af8205ca6dc3f0187dfc', '0d039f205fcffc5df8256aba52074a73b596840ff9a7af8205ca6dc3f0187dfc'],
      // Lane L8 part 1 (step L8.2).
      run: ['d2f3cc1f187ab8973a0ddb1bdf29869589a6982cacb855972bd961fb19dd25fc', '67c181f07fbde9897da9b66acb691c182f967bb21db2aee85500a1e98aefb622'],
      // Its fix round: cliread's folder goes on every path (review MINOR 6), files replaces in one step (review NIT 7).
      cliread: ['548938b11ed65515ce43333cdcb227bf16517764461b5c2fa135651fcdc5a8e4', 'f106ffaf4b2d27e5ebf140f780503da9b7534650d59681ad6651dbc9ebeabbd1'],
      files: ['5ab8e906e52149b82a4ee20b1d317cf4e5fefce80fd6ec795e88f14feb3a2634', '5ab8e906e52149b82a4ee20b1d317cf4e5fefce80fd6ec795e88f14feb3a2634'],
      // 2.1.3-beta.42 (PARI42 PR 6, D45): the session's plugin tree, from the files `files` wrote flat; it starts no helper, so both forms are one text.
      // 2.1.3-beta.44 (LEFT44 (c)): the one delete, of a skill file an earlier start was given and this one was not.
      plugin: ['0bfed0543aec5919f8e58433d5f8ddaa816456eb3d2dece01b445650d68e5677', '0bfed0543aec5919f8e58433d5f8ddaa816456eb3d2dece01b445650d68e5677'],
      // LEFT44 (c): the skills of a CLI that lists them only from its own folder; loaded, so this pins the loader with its text's hash; it
      // starts no helper, so both forms are one text. It takes away every skill not named before it places one.
      homeskills: ['30e4388ebaca1f4c0e1fea1acf8c6a51e289776fc98a7578fa16f9608fcdb3ba', '30e4388ebaca1f4c0e1fea1acf8c6a51e289776fc98a7578fa16f9608fcdb3ba'],
      // Its fix round (review MAJOR 1): the loader, whose `J` pins the loaded text too.
      // 2.1.3-beta.42 (SETC42 PR 4): a file that is there and cannot be opened or read is skipped as `mode`, never read as empty.
      // A followed read of a project's settings: through a link or junction, no owner asked, up to 2 MiB.
      reads: ['2334a372279849adac666801f40df11ea4f3d995c3b8ce3596f8d2715c81af19', '2334a372279849adac666801f40df11ea4f3d995c3b8ce3596f8d2715c81af19'],
      // Its fix round (review MAJOR 2): a review's read, loaded too.
      reviewread: ['0ed52ad158b8792fbabf65b084b09d361c6549c8568ee7d106734c5f9a0c6edd', '0ed52ad158b8792fbabf65b084b09d361c6549c8568ee7d106734c5f9a0c6edd'],
      // Lane L8 part 2: the field read (part 1's open point G1) and the account scripts (step L8.1), these three loaded.
      field: ['929aa3587761a23db8bc57e2cdc68c436a1e5d7328ca9e22aebe287a11182950', '5fb55de0be2f9fe86924a078a6d1bfe2d774d22a35b5636ca52e1c26e296f5dd'],
      accounts: ['a0b7518f43135c98e30caf42157781dbc9610d3eb2bee2047fda03075b105ef6', 'a0b7518f43135c98e30caf42157781dbc9610d3eb2bee2047fda03075b105ef6'],
      // Its fix round (review MAJOR): each shared file a copy, its hash recorded beside it; its NIT round: a copy that fails refuses as `cannot-copy`.
      // 2.1.3-beta.42 (SETC42 PR 4, ADR-068): the settings file is written or removed only while it is still what was read (`YH`, AiccWas).
      // 2.1.3-beta.44: the first run mark a setup token's start asks for (`FR`), written only where no file for it stands.
      account: ['6c6b09b9d275ab8a2d9edc2962de73d622ac14e8b0abea4bfc427be02b4e7f21', '6c6b09b9d275ab8a2d9edc2962de73d622ac14e8b0abea4bfc427be02b4e7f21'],
      // Its fix round (review MINOR): a .cmd path refused as the host launch refuses it.
      signout: ['36d1ea9ea69cdd55bbac40ef35d178ec71b2fff058861914b65b7aa0744bf803', '36d1ea9ea69cdd55bbac40ef35d178ec71b2fff058861914b65b7aa0744bf803'],
      // 2.1.3-beta.32 (plan D34): the tools mode, through the launcher as version is.
      tools: ['28338e89b31323f4322937da9f7e0cafd1735c9815b7c50cc85256d71163ffd9', 'c9947ff837a13f27c25d9c65242f8398fe3569b3ae96eb54eb70781278b5d89d'],
      // 2.1.3-beta.33: a switched conversation's journals, loaded.
      // The review round: a file to a temporary name, then moved to its own; a folder not made, refused as unwritable.
      journals: ['b9ef3d6431df84a0ab3eeef01e2e361a51dd685457d59ff5a0cf1df1159c69fb', 'b9ef3d6431df84a0ab3eeef01e2e361a51dd685457d59ff5a0cf1df1159c69fb'],
      // 2.1.3-beta.44: Switch account's MCP servers, loaded.
      carryservers: ['f5eb235d5299d421a482fb761d6cf11c3213bc2879e8373d5e096274e55703fa', 'f5eb235d5299d421a482fb761d6cf11c3213bc2879e8373d5e096274e55703fa'],
      // 2.1.3-beta.34 (lane MB): the memory mode, through the launcher as tools is.
      memory: ['75d7a71ee7b74820a5240fc6267802622490901e6e73b90d8dd478a90f466106', '8c274ac74c4cedd0e3a5c3d8c7f2a517645cf9db5a078946c1ddd93d78052b25'],
      // 2.1.3-beta.39 (containers under machines, PR 4): the machine-side facts of a container; it starts no helper, so both forms are one text.
      // The review's fix: a state the engine cannot read is no-container (as the sh table's), checked by the read's exit.
      // 2.1.3-beta.39 (lane CPC39): one more fact line, `mac 0` (a Windows machine is never a Mac).
      container: ['2fd15a5d59d90d6a7aa3abc6e67ffbc922ba0ef8d177c7f73c71403b38ce3f71', '2fd15a5d59d90d6a7aa3abc6e67ffbc922ba0ef8d177c7f73c71403b38ce3f71'],
      // 2.1.3-beta.42 (lane MACP41, stage 7): what the PC needs (the sshd service's start type and whether it runs, powercfg's sleep and hibernate timeouts); it starts no helper, so both forms are one text.
      // Its review round: the sshd process count, the hibernate timer, and powercfg run by one function for both.
      setup: ['463be0779cc27552ef268cccbda83483ff35e5fa858985963b8e59e4a1dad2ba', '463be0779cc27552ef268cccbda83483ff35e5fa858985963b8e59e4a1dad2ba'],
    }
    expect(Object.keys(pinned).sort()).toEqual(WINDOWS_SCRIPT_NAMES.filter((n) => n !== 'probe').sort())
    for (const [n, [one, two]] of Object.entries(pinned)) {
      expect(sha(windowsScriptText(n as WindowsScriptName, VALUES[n as WindowsScriptName], 1)), `${n} form 1`).toBe(one)
      expect(sha(windowsScriptText(n as WindowsScriptName, VALUES[n as WindowsScriptName], 2)), `${n} form 2`).toBe(two)
    }
  })

  it('every launcher checks the folders, hashes the three files and prints the hash line before it starts the helper, and ends with the helper\'s status', () => {
    // A loaded script that starts the helper (lane L8 part 2: accounts) is looked at with the loaded ones.
    const launchers = WINDOWS_SCRIPT_NAMES.filter((n) => windowsScriptLaunches(n) && !windowsScriptLoaded(n))
    // 2.1.3-beta.32 (plan D34): and tools; 2.1.3-beta.34 (lane MB): and memory.
    expect(launchers.sort()).toEqual(['anchor', 'bridge', 'cliread', 'field', 'hold', 'list', 'memory', 'run', 'selftest', 'tools', 'version'])
    for (const n of launchers) {
      for (const form of [1, 2] as const) {
        const lines = windowsScriptText(n, VALUES[n], form).split('\n')
        const at = (re: RegExp): number => lines.findIndex((l) => re.test(l))
        const pv = at(/AiccNo 'folder-not-private'/), files = at(/^foreach\(\$t in \$P,/), hashLine = at(/WriteLine\('AICC-HASH '/)
        const start = at(form === 1 ? /^& \$P \$g;\$c=\$LASTEXITCODE$/ : /^\$c=AiccGo$/)
        expect(pv, `${n} ${form}`).toBeGreaterThan(7)
        expect(files, `${n} ${form}`).toBeGreaterThan(pv)
        expect(hashLine, `${n} ${form}`).toBeGreaterThan(files)
        expect(start, `${n} ${form}`).toBeGreaterThan(hashLine)
        // A hash that is not the app's ends with 97 before any start.
        expect(lines[hashLine], n).toMatch(/if\(\$v -eq 'ok' -and \$y -cne \$H\)\{\$v='mismatch'\}/)
        expect(lines[hashLine], n).toMatch(/if\(\$v -ne 'ok'\)\{AiccEnd 97\}$/)
        // The three files, each a plain file (no folder, no reparse point: 16 + 1024).
        expect(lines[files], n).toContain(String.raw`$P,($q+'conpty\conpty.dll'),($q+'conpty\OpenConsole.exe')`)
        expect(lines[files], n).toContain('.Attributes -band 1040){$v=\'missing\'}')
      }
    }
  })

  it('the launch hash is the SHA-256 of the three files\' hashes as .NET writes them, joined by commas', () => {
    const three = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)]
    const dotNet = (h: string): string => h.toUpperCase().match(/../g)!.join('-')
    expect(windowsLaunchHash(three)).toBe(createHash('sha256').update(three.map(dotNet).join(','), 'ascii').digest('hex'))
    expect(windowsLaunchHash(three)).toBe('88581215ee7bbb10de76f0abdcd447c0d673afc61c1401893887de0007921c3d')
    // A change to any one file changes it; the order counts.
    expect(windowsLaunchHash(['a'.repeat(64), 'b'.repeat(64), 'd'.repeat(64)])).not.toBe(windowsLaunchHash(three))
    expect(windowsLaunchHash([three[1], three[0], three[2]])).not.toBe(windowsLaunchHash(three))
    expect(() => windowsLaunchHash(three.slice(0, 2))).toThrow(/three files/)
    expect(() => windowsLaunchHash(['A'.repeat(64), ...three.slice(1)])).toThrow(/three files/)
    expect(WINDOWS_HELPER_FILES).toEqual(['aicc-helper.exe', 'conpty\\conpty.dll', 'conpty\\OpenConsole.exe'])
  })

  it('form 1 starts the helper with the call operator at each launch mark; form 2 defines its one function once and starts it at each; no form 3', () => {
    expect(windowsLaunchLines(1, 0)).toEqual([WINDOWS_FORM1_LAUNCH])
    expect(windowsLaunchLines(1, 1)).toEqual([WINDOWS_FORM1_LAUNCH])
    expect(windowsLaunchLines(2, 0)).toEqual([WINDOWS_FORM2_START, WINDOWS_FORM2_LAUNCH])
    expect(windowsLaunchLines(2, 1)).toEqual([WINDOWS_FORM2_LAUNCH])
    // The anchor starts the helper twice: the hold, then the wait.
    const two = windowsScriptText('anchor', VALUES.anchor, 2).split('\n')
    expect(two.filter((l) => l.startsWith('function AiccGo'))).toHaveLength(1)
    expect(two.filter((l) => l === WINDOWS_FORM2_LAUNCH)).toHaveLength(2)
    expect(two.findIndex((l) => l.startsWith('function AiccGo'))).toBeLessThan(two.indexOf(WINDOWS_FORM2_LAUNCH))
    // Form 2 starts it by .NET with no shell and nothing redirected (F2's measured form).
    expect(WINDOWS_FORM2_START).toContain('[Diagnostics.ProcessStartInfo]::new($P,')
    expect(WINDOWS_FORM2_START).toContain('$o.UseShellExecute=0;')
    expect(WINDOWS_FORM2_START).not.toMatch(/Redirect/)
    expect(WINDOWS_FORM2_START).toContain(`foreach($v in $g){${WINDOWS_ARG_QUOTE}}`)
  })

  /** The rules a Windows program's runtime splits its command line by
   *  (CommandLineToArgvW, as the C runtime reads it after the program name). */
  function splitCommandLine(line: string): string[] {
    const out: string[] = []
    let i = 0
    while (i < line.length) {
      while (line[i] === ' ' || line[i] === '\t') i++
      if (i >= line.length) break
      let arg = ''
      let quoted = false
      let any = false
      while (i < line.length && (quoted || (line[i] !== ' ' && line[i] !== '\t'))) {
        any = true
        if (line[i] === '\\') {
          let n = 0
          while (line[i] === '\\') { n++; i++ }
          if (line[i] === '"') { arg += '\\'.repeat(Math.floor(n / 2)); if (n % 2 === 1) { arg += '"'; i++ } } else arg += '\\'.repeat(n)
        } else if (line[i] === '"') {
          if (quoted && line[i + 1] === '"') { arg += '"'; i += 2 } else { quoted = !quoted; i++ }
        } else { arg += line[i]; i++ }
      }
      if (any) out.push(arg)
    }
    return out
  }

  it('form 2\'s one quoting rule gives each argument back as it was, by the rules a program splits its command line by', () => {
    const args = ['hold', 'C:\\Users\\aicc sp\\AppData\\Local\\aicc\\d\\store', 'C:\\Users\\aicc-élève\\AppData\\Local\\aicc\\d\\store', 'C:\\Users\\aicc-prøf\\x\\', 'tr sp\\', 'q"uote', 'b\\"q', 'two\\\\', '', '--label']
    expect(splitCommandLine(args.map(windowsArgQuote).join(' '))).toEqual(args)
    // A trailing backslash is doubled (it stands before the closing quote); a quote is escaped.
    expect(windowsArgQuote('C:\\x\\')).toBe('"C:\\x\\\\"')
    expect(windowsArgQuote('a"b')).toBe('"a\\"b"')
    expect(windowsArgQuote('é ø')).toBe('"é ø"')
  })

  it('the PowerShell quoting text is the app\'s rule: its two replacements, run here, give windowsArgQuote\'s answers', () => {
    const m = /^'"'\+\(\$v -replace '([^']+)','([^']+)' -replace '([^']+)','([^']+)'\)\+'"'$/.exec(WINDOWS_ARG_QUOTE)
    expect(m).not.toBeNull()
    const [, re1, by1, re2, by2] = m!
    // .NET's and JavaScript's regular expressions read these two the same; so do their `$1` replacements.
    const ps = (v: string): string => `"${v.replace(new RegExp(re1, 'g'), by1).replace(new RegExp(re2, 'g'), by2)}"`
    for (const v of ['plain', 'a b', 'tr\\', 'tr sp\\\\', 'q"u"ote', 'b\\"q', '\\\\"', 'é-ø ü', '']) expect(ps(v), v).toBe(windowsArgQuote(v))
  })

  it('the privacy check reads a folder\'s owner and access list: the account, SYSTEM, the Administrators group, the built-in administrator and CREATOR OWNER only', () => {
    // The account's own SID is first written LA (`-creplace $u,'LA'`).
    const priv = (sddl: string): boolean => new RegExp(WINDOWS_PRIVATE_LEFT).test(sddl.replace(new RegExp(WINDOWS_PRIVATE_DROP, 'g'), ''))
    const yes = ['O:LAD:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;LA)', 'O:BAD:PAI(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)(A;OICIIO;FA;;;CO)', 'O:SYD:(D;;FA;;;WD)(A;;FA;;;SY)', 'O:LAD:']
    const no = [
      'O:LAD:NO_ACCESS_CONTROL', 'O:LAD:AI(A;;FA;;;WD)', 'O:LAD:AI(A;OICIID;0x1301bf;;;S-1-5-21-1-2-3-1002)', 'O:S-1-5-21-1-2-3-1002D:AI(A;;FA;;;LA)',
      'O:LAD:AI(A;;FA;;;LA0)', 'O:LAD:AI(XA;;FA;;;WD;(@User.x == 1))', 'O:LAD:AI(A;;FA;;;AU)', 'O:LAD:AI(A;;FA;;;BU)', 'O:LAD:AI(A;;FA;;;S-1-1-0)',
    ]
    for (const s of yes) expect(priv(s), s).toBe(true)
    for (const s of no) expect(priv(s), s).toBe(false)
    // Every script that reads a folder reads it so, with the account's SID written LA first, and a reparse point never.
    const pv = windowsScriptText('version', VALUES.version).split('\n').find((l) => l.startsWith('function AiccPv'))!
    expect(pv).toBe(`function AiccPv($p){$o=[IO.DirectoryInfo]$p;($o.Attributes -band 1040) -eq 16 -and ($o.GetAccessControl().GetSecurityDescriptorSddlForm(6) -creplace $u,'LA' -creplace '${WINDOWS_PRIVATE_DROP}') -cmatch '${WINDOWS_PRIVATE_LEFT}'}`)
  })

  it('the upload: base64 lines of WINDOWS_UPLOAD_LINE_BYTES each, every line ended, the bytes whole again when joined', () => {
    const bytes = Buffer.from(Array.from({ length: WINDOWS_UPLOAD_LINE_BYTES * 2 + 5 }, (_, i) => i % 251))
    const text = windowsUploadLines(bytes).toString('ascii')
    const lines = text.split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[3]).toBe('')
    expect(Buffer.from(lines[0], 'base64')).toHaveLength(WINDOWS_UPLOAD_LINE_BYTES)
    expect(Buffer.from(lines.join(''), 'base64').equals(bytes)).toBe(true)
    expect(windowsUploadLines(new Uint8Array(0)).length).toBe(0)
  })

  it('install reads its file with the overlapped reader (F4), checks its length and reports the written file\'s hash; it makes folders only under a device folder that is this install\'s', () => {
    const lines = windowsScriptText('install', VALUES.install).split('\n')
    const reader = lines.findIndex((l) => l.startsWith("$v=[Object].Assembly.GetType('Microsoft.Win32.Win32Native')"))
    expect(reader).toBeGreaterThan(0)
    // Fix round (review MINOR): no such type, or no such member on it, refuses before anything is read.
    expect(lines[reader]).toBe("$v=[Object].Assembly.GetType('Microsoft.Win32.Win32Native');if($v){$v=$v.GetMethod('GetStdHandle',40)};if(!$v){AiccNo 'no-stdin-reader'};$m=[IntPtr]$v.Invoke($null,@(-10))")
    expect(lines[reader + 1]).toBe("try{$r=[IO.FileStream]::new($m,'Read',0,4096,1)}catch{$r=[IO.FileStream]::new($m,'Read',0,4096,0)};$r=[IO.StreamReader]::new($r).ReadToEnd()")
    // Never the console stream.
    expect(lines.join('\n')).not.toMatch(/OpenStandardInput|\[Console\]::In/)
    // The device folder is checked as this install's before anything is made under it.
    const mine = lines.findIndex((l) => l === "if([IO.Directory]::Exists($A) -and !(AiccMk)){AiccNo 'not-this-install'}")
    const made = lines.findIndex((l) => l.includes('CreateDirectory') || l.includes('WriteAllText'))
    expect(mine).toBeGreaterThan(0)
    expect(made).toBeGreaterThan(mine)
    expect(made).toBeLessThan(reader)
    // Fix round (review MINOR): one level at a time, as the sh table's install: each folder, from the aicc
    // folder down, is made only when missing and checked private before the next is made in it, and the
    // owner file is written only once its device folder is checked. One line holds every make and write.
    expect(lines.filter((l) => l.includes('CreateDirectory') || l.includes('WriteAllText'))).toEqual([lines[made]])
    expect(lines[made]).toBe(String.raw`foreach($v in $B,$A,($A+'\helper'),$G,($G+'\conpty')){try{$q=[IO.Directory]::CreateDirectory($v)}catch{AiccNo 'cannot-make-folder'};if(!(AiccPv $v)){AiccNo 'folder-not-private'};if($v -eq $A -and !(AiccMk)){try{[IO.File]::WriteAllText(($A+'\owner'),'aicc-owner 1 '+$D+' '+$I)}catch{AiccNo 'cannot-make-folder'}}};if(!(AiccMk)){AiccNo 'not-this-install'}`)
    const make = lines[made].indexOf('CreateDirectory($v)'), check = lines[made].indexOf('AiccPv $v'), owner = lines[made].indexOf('WriteAllText')
    expect(make).toBeGreaterThan(0)
    expect(check).toBeGreaterThan(make)
    expect(owner).toBeGreaterThan(check)
    expect(lines.join('\n')).toContain("if($j.Length -ne [long]$Z){AiccNo 'short-upload'}")
    expect(lines[lines.length - 2]).toMatch(/^\[IO\.File\]::WriteAllBytes\(\$t,\$j\);.*AiccOut hash /)
  })

  it('commit keeps a folder of the same files, waits once for a file in use, and refuses file-in-use after it', () => {
    const text = windowsScriptText('commit', VALUES.commit)
    expect(text).toContain("if((AiccHs $Q) -ceq (AiccHs $G)){try{[IO.Directory]::Delete($G,1)}catch{};AiccOut end ok;AiccEnd 0}")
    expect(text).toContain(`if(!(AiccMv)){[Threading.Thread]::Sleep(${WINDOWS_IN_USE_WAIT_MS});if(!(AiccMv)){AiccNo 'file-in-use'}}`)
    expect(text.match(/Sleep/g)).toHaveLength(1)
    expect(WINDOWS_IN_USE_WAIT_MS).toBeLessThanOrEqual(5000)
    // Fix round (review NIT): a helper folder that is not private is refused in those words.
    expect(text).toContain("if([IO.Directory]::Exists($Q)){if(!(AiccPv $Q)){AiccNo 'folder-not-private'};")
    expect(text).not.toContain('helper-folder-not-a-folder')
  })

  // Fix round (review MAJOR): .NET Framework's recursive delete goes on past a file it cannot delete, so
  // the owner file goes last, after one bounded wait for a file in use; a refused Remove keeps it, and
  // Remove can be pressed again (the local PowerShell 5.1 run in the lane's fragment ran this).
  it('remove deletes everything but the owner file first, waits once for a file in use and refuses file-in-use, then the owner file and the folder', () => {
    const lines = windowsScriptText('remove', VALUES.remove).split('\n')
    const dl = lines.findIndex((l) => l.startsWith('function AiccDl{'))
    expect(lines[dl]).toBe(String.raw`function AiccDl{try{foreach($v in [IO.Directory]::GetDirectories($A)){[IO.Directory]::Delete($v,1)};foreach($v in [IO.Directory]::GetFiles($A)){if($v -cne $A+'\owner'){[IO.File]::Delete($v)}};1}catch{0}}`)
    expect(lines[dl + 1]).toBe(`if(!(AiccDl)){[Threading.Thread]::Sleep(${WINDOWS_IN_USE_WAIT_MS});if(!(AiccDl)){AiccNo 'file-in-use'}}`)
    expect(lines[dl + 2]).toBe(String.raw`try{[IO.File]::Delete($A+'\owner');[IO.Directory]::Delete($A)}catch{AiccNo 'cannot-remove'};try{[IO.Directory]::Delete($B)}catch{};if([IO.Directory]::Exists($A)){AiccNo 'still-there'};AiccOut end ok`)
    // The marker is read as this install's before anything goes, and nothing deletes the device folder with what it holds.
    expect(lines.findIndex((l) => l.includes("AiccNo 'not-this-install'"))).toBeLessThan(dl)
    expect(lines.join('\n')).not.toContain('Delete($A,1)')
  })

  it('hold gives its kind as the sh table\'s does; the anchor holds with the away clock, says so, and waits on the helper\'s own reader of its input', () => {
    const hold = windowsScriptText('hold', VALUES.hold).split('\n')
    expect(hold).toContain(String.raw`$g='hold','--store',($A+'\store'),'--session',$X,'--label',$L,('--'+$K);if('away' -ceq $K){$g+='${REMOTE_AWAY_SECS}'};$g+='--detach'`)
    const anchor = windowsScriptText('anchor', VALUES.anchor).split('\n')
    const held = anchor.findIndex((l) => l.includes(ANCHOR_HELD))
    expect(anchor[held - 2]).toBe(String.raw`$g='hold','--store',($A+'\store'),'--session',$X,'--label',$L,'--away','${REMOTE_AWAY_SECS}','--detach'`)
    expect(anchor[held - 1]).toBe(WINDOWS_FORM1_LAUNCH)
    expect(anchor[held]).toBe(`if($c){AiccEnd $c};$o.WriteLine('AICC-RESULT '+$N+' ${ANCHOR_HELD}');$g='wait'`)
    expect(anchor[held + 1]).toBe(WINDOWS_FORM1_LAUNCH)
    expect(anchor[held + 2]).toBe('AiccEnd 0')
  })

  it('the sweep removes only earlier helper folders and session folders it reads, named with their sizes, and none while the store holds a record', () => {
    const text = windowsScriptText('sweep', VALUES.sweep)
    // Fix round (review MAJOR): a record (`<sid>.json`) or one being written (`<sid>.json.<pid>.tmp`) keeps
    // them, as the sh sweep counts; the helper's own `.lock`, there for good once a holder ran, does not;
    // a store that does not read keeps them all.
    expect(text).toContain(String.raw`$S=$A+'\store';$k=0;if([IO.Directory]::Exists($S)){$k=1;try{$k=[IO.Directory]::GetFiles($S,'*.json*').Length}catch{}}`)
    expect(text).not.toContain('GetFileSystemEntries')
    expect(text).toContain("if($t -cne $F -and $t -cmatch '")
    expect(text).toContain("if($k){$j+=' '+$t}else{$r+=AiccRm $V}")
    expect(text).toContain("AiccOut 'helpers-removed' $r;AiccOut 'helpers-kept' $j")
    expect(text).toContain("AiccOut 'sessions-removed' $e;AiccOut 'sessions-kept' $w;AiccOut end ok")
    // Starts no program: the app runs list first, in its own exec.
    expect(windowsScriptLaunches('sweep')).toBe(false)
  })
})

/**
 * Lane L8 part 1 (2.1.3-beta.30, plan step L8.2 with L4.5): the run mode, a
 * CLI read through it, and a session's own files. Their texts are pinned
 * above with the others.
 */
describe('lane L8 part 1\'s scripts (L8.2)', () => {
  it('run starts the helper\'s run mode with the nonce and the timeout, after the hash line, in the form its shell\'s row names', () => {
    for (const form of [1, 2] as const) {
      const lines = windowsScriptText('run', VALUES.run, form).split('\n')
      const hashLine = lines.findIndex((l) => l.includes("WriteLine('AICC-HASH '"))
      const args = lines.indexOf("$g='run','--nonce',$N,'--timeout',$M")
      expect(args, `form ${form}`).toBeGreaterThan(hashLine)
      expect(lines[args + (form === 1 ? 1 : 2)]).toBe(form === 1 ? WINDOWS_FORM1_LAUNCH : WINDOWS_FORM2_LAUNCH)
      expect(lines.slice(-2)).toEqual(['AiccEnd $c', 'AiccEnd 0'])
    }
    // The timeout is the run mode's: whole seconds, 30 to 900.
    expect(() => windowsScriptText('run', [N, D, I, F, H, '29'])).toThrow(/run timeout/)
    expect(() => windowsScriptText('run', [N, D, I, F, H, '901'])).toThrow(/run timeout/)
  })

  it('cliread makes a fresh private config folder in the device folder after the hash line, names it to the CLI, runs the run mode within its least timeout, and removes the folder', () => {
    const lines = windowsScriptText('cliread', VALUES.cliread).split('\n')
    const hashLine = lines.findIndex((l) => l.includes("WriteLine('AICC-HASH '"))
    const folder = lines.findIndex((l) => l.startsWith(String.raw`$T=$A+'\cli-'+$N;`))
    expect(folder).toBeGreaterThan(hashLine)
    expect(lines[folder]).toContain('if([IO.Directory]::Exists($T)){AiccNo busy}')
    expect(lines[folder]).toContain("if(!(AiccPv $T)){AiccNo 'folder-not-private'}")
    expect(lines[folder]).toContain(String.raw`$y=$T+'\home';`)
    expect(lines[folder]).toMatch(/\[Environment\]::SetEnvironmentVariable\(\$E,\$y\)$/)
    expect(WINDOWS_CLI_READ_SECS).toBe(30)
    expect(lines[folder + 1]).toBe("$g='run','--nonce',$N,'--timeout',30")
    expect(lines[folder + 2]).toBe(WINDOWS_FORM1_LAUNCH)
    expect(lines[folder + 3]).toBe('}finally{try{$z.Parent.Delete(1)}catch{}};AiccEnd $c')
    // The config variable is a name, never a path or a value with a quote.
    for (const bad of ['tool_home', 'TOOL HOME', "C'X", 'C:\\X', '']) expect(() => windowsScriptText('cliread', [N, D, I, F, H, bad]), bad).toThrow(/config variable/)
  })

  // Lane L8 part 1's fix round (review MINOR 6): the sh table's cliread
  // removes its folder on every exit (`trap cl EXIT`); the Windows one did
  // only on its normal path, so a refusal or the error trap left `cli-<N>`.
  it('cliread removes its folder on every path once it is made: a refusal, the error trap and the helper\'s end all leave through one finally', () => {
    for (const form of [1, 2] as const) {
      const text = windowsScriptText('cliread', VALUES.cliread, form)
      const lines = text.split('\n')
      const folder = lines.findIndex((l) => l.startsWith(String.raw`$T=$A+'\cli-'+$N;`))
      const at = (s: string): number => lines[folder].indexOf(s)
      // Its own folder only: a busy one (another read's) is refused before the try, and left.
      expect(at('{AiccNo busy}'), `form ${form}`).toBeGreaterThan(-1)
      expect(at('try{'), `form ${form}`).toBeGreaterThan(at('{AiccNo busy}'))
      expect(at('CreateDirectory'), `form ${form}`).toBeGreaterThan(at('try{'))
      expect(at("AiccNo 'folder-not-private'"), `form ${form}`).toBeGreaterThan(at('try{'))
      const end = lines.indexOf('}finally{try{$z.Parent.Delete(1)}catch{}};AiccEnd $c')
      expect(end, `form ${form}`).toBeGreaterThan(lines.indexOf(form === 1 ? WINDOWS_FORM1_LAUNCH : WINDOWS_FORM2_LAUNCH))
      // One removal, and no other finally between the try and its own.
      expect(text.match(/Delete\(/g), `form ${form}`).toHaveLength(1)
      expect(bare(lines.slice(folder, end).join('\n')), `form ${form}`).not.toContain('finally')
    }
  })

  it('files makes and checks the session folders before it reads, decodes the whole upload and checks its length before it writes, then writes each file to a staging name and moves it over its own', () => {
    const lines = windowsScriptText('files', VALUES.files).split('\n')
    const at = (re: RegExp): number => lines.findIndex((l) => re.test(l))
    const existing = at(/AiccNo 'not-this-install'/), folders = at(/AiccNo 'session-folder-not-private'/), reader = at(/GetStdHandle/)
    const length = at(/AiccNo 'short-upload'/), write = at(/\[IO\.File\]::Move\(\$y,\$t\)/)
    expect(existing).toBeGreaterThan(0)
    expect(folders).toBeGreaterThan(existing)
    expect(reader).toBeGreaterThan(folders)
    expect(length).toBeGreaterThan(reader)
    expect(write).toBeGreaterThan(length)
    expect(lines[folders]).toContain(String.raw`$S=$A+'\sessions';$Q=$S+'\'+$X;foreach($v in $S,$Q)`)
    expect(lines[length]).toContain('[Convert]::FromBase64String($r)')
    expect(lines[write]).toContain(String.raw`$y=$Q+'\.'+$m+'.'+$N`)
    expect(lines[write]).toContain("if([IO.Directory]::Exists($t)){AiccNo 'file-is-a-folder'}")
    // Lane L8 part 1's fix round (review NIT 7): a file there already is
    // replaced in one step, never deleted first, and a file that is not
    // placed takes its staging file with it before the refusal.
    expect(lines[write]).toContain('if([IO.File]::Exists($t)){[IO.File]::Replace($y,$t,[NullString]::Value)}else{[IO.File]::Move($y,$t)}')
    expect(lines[write]).toContain("catch{[IO.File]::Delete($y);AiccNo 'cannot-place'}")
    expect(lines[write]).not.toContain('[IO.File]::Delete($t)')
    expect(lines.at(-2)).toBe("$o.WriteLine('AICC-RESULT '+$N+' end ok')")
    // No clipboard stand-in on Windows (step L8.3): the script takes none.
    expect(windowsScriptSpec('files').values.map((v) => v.variable)).toEqual(['X', 'L'])
  })

  it('files takes the sh layout in at most WINDOWS_FILES_LAYOUT_MAX characters, for the budget', () => {
    expect(WINDOWS_FILES_LAYOUT_MAX).toBe(160)
    for (const ok of ['settings.json:0', 'a:1,b.json:999999999', VALUES.files[4], LONGEST.files[4]]) expect(WINDOWS_FILES_LAYOUT_RE.test(ok), ok).toBe(true)
    expect(LONGEST.files[4]).toHaveLength(WINDOWS_FILES_LAYOUT_MAX)
    expect(WINDOWS_FILES_LAYOUT_RE.test(`n${LONGEST.files[4]}`), 'one character more').toBe(false)
    for (const bad of ['', '.x:1', 'a:01', 'a/b:1', 'a\\b:1', '..:1', 'a:1,', `${'n'.repeat(156)}:1234`]) expect(WINDOWS_FILES_LAYOUT_RE.test(bad), bad).toBe(false)
  })
})

/**
 * Lane L8 part 1's fix round (review MAJOR 1; plan C2 and C3): a script well
 * over the budget that starts no program on the exec's standard input is
 * LOADED. Its command is a fixed loader within the budget, whose values
 * line holds the nonce, the device id, the install id and `J`, the hash of
 * the script's text; the text comes on standard input as base64 lines, its
 * own input value (`Q`, the sh table's standard input as base64url) on its
 * first line, so the hash binds the input too. The text keeps every rule a
 * script keeps.
 */
describe('loaded scripts (C3): the fixed loader, and the text it runs', () => {
  const loaded = (): WindowsScriptName[] => WINDOWS_SCRIPT_NAMES.filter((n) => windowsScriptLoaded(n))
  const textOf = (n: WindowsScriptName): string => windowsLoadedText(n, windowsScriptSpec(n), VALUES[n])
  const sha256 = (t: string): string => createHash('sha256').update(t, 'ascii').digest('hex')

  it('the host reads are loaded; a loaded script starts the helper only in a mode that reads no standard input (the loader has read it)', () => {
    expect(loaded()).toContain('reads')
    // Lane L8 part 2: the account read starts the field mode, which reads its file and never its standard input.
    expect(loaded().filter((n) => windowsScriptLaunches(n))).toEqual(['accounts'])
    for (const n of loaded().filter((x) => windowsScriptLaunches(x))) {
      const args = windowsScriptSpec(n).body.filter((l) => l.startsWith('$g='))
      expect(args.length, n).toBeGreaterThan(0)
      for (const a of args) expect(a, n).toMatch(/^\$g='field',/)
    }
  })

  // Lane L8 part 2's fix round (review NIT): a loaded text starts the helper
  // in form 1 whatever the machine's row (windowsLoadedText: its hash `J`
  // pins one text), which is right only while every row of the form table is
  // form 1. A row moved to form 2 must take the loaded texts with it.
  it('a loaded text that starts the helper does so in form 1, and every row of the form table is form 1, so no machine\'s row disagrees with it', () => {
    const launching = loaded().filter((n) => windowsScriptLaunches(n))
    expect(launching.length).toBeGreaterThan(0)
    for (const n of launching) {
      const lines = textOf(n).split('\n')
      expect(lines.filter((l) => l === WINDOWS_FORM1_LAUNCH).length, n).toBe(windowsScriptSpec(n).body.filter((l) => l === WINDOWS_LAUNCH_MARK).length)
      expect(lines, n).not.toContain(WINDOWS_FORM2_START)
      expect(lines, n).not.toContain(WINDOWS_FORM2_LAUNCH)
    }
    for (const [shell, row] of Object.entries(WINDOWS_FORMS)) expect(row.form, `${shell}: a loaded text starts the helper in form 1 (windowsLoadedText); a form 2 row needs it in form 2`).toBe(1)
    expect(WINDOWS_FORM_UNREAD.form).toBe(1)
  })

  it('a loaded script that starts the helper checks the folders, hashes the three files and prints the hash line before its first start, and hashes them again before each start after it', () => {
    for (const n of loaded().filter((x) => windowsScriptLaunches(x))) {
      const lines = textOf(n).split('\n')
      const at = (re: RegExp, from = 0): number => lines.findIndex((l, i) => i >= from && re.test(l))
      const pv = at(/AiccNo 'folder-not-private'/), files = at(/^foreach\(\$t in \$P,/), hashLine = at(/WriteLine\('AICC-HASH '/)
      const starts = lines.flatMap((l, i) => (l === WINDOWS_FORM1_LAUNCH ? [i] : []))
      expect(pv, n).toBeGreaterThan(0)
      expect(files, n).toBeGreaterThan(pv)
      expect(hashLine, n).toBeGreaterThan(files)
      expect(starts.length, n).toBe(windowsScriptSpec(n).body.filter((l) => l === WINDOWS_LAUNCH_MARK).length)
      expect(starts[0], n).toBeGreaterThan(hashLine)
      // Each start is in the loop over the reads, after the three files are hashed again and compared with H (97 on any change).
      for (const st of starts) {
        const again = lines.slice(0, st).map((l, i) => [l, i] as const).filter(([l]) => /\$y -cne \$H\)\{AiccEnd 97\}$/.test(l)).pop()
        expect(again, `${n} ${st}`).toBeDefined()
        expect(lines.slice(again![1] - 2, again![1] + 1).join('\n'), n).toMatch(/^\$v='ok';\$y=@\(\);\$c=\[Security\.Cryptography\.SHA256\]::Create\(\)\nforeach\(\$t in \$P,/)
        expect(lines[st - 1], n).toMatch(/^\$g='field',/)
      }
    }
  })

  it('the loader reads the text with the stdin reader, refuses one whose hash is not J before any of it runs, then runs it in its own scope; the closing step after', () => {
    for (const n of loaded()) {
      for (const form of [1, 2] as const) {
        const lines = windowsScriptText(n, VALUES[n], form).split('\n')
        expect(lines[7], `${n} form ${form}`).toBe(`$N = '${N}'; $D = '${D}'; $I = '${I}'; $J = '${sha256(textOf(n))}'`)
        const reader = lines.findIndex((l) => l.includes('GetStdHandle'))
        const check = lines.findIndex((l) => l.includes("AiccNo 'bad-text'"))
        expect(reader, n).toBeGreaterThan(7)
        expect(check, n).toBeGreaterThan(reader)
        expect(lines[check], n).toContain('[Convert]::FromBase64String($r)')
        expect(lines[check], n).toContain('-cne $J)')
        expect(lines[check + 1], n).toBe('. ([ScriptBlock]::Create([Text.Encoding]::ASCII.GetString($r)))')
        expect(lines.slice(check + 2), n).toEqual(['AiccEnd 0'])
      }
    }
    // One loader for every loaded script: only J differs.
    const [first] = loaded()
    expect(windowsScriptText(first, VALUES[first]).replace(sha256(textOf(first)), 'J')).not.toContain(READS_Q)
  })

  it('its exec: the input as Q (base64url, so the fixed ASCII set holds it), and its text as base64 lines on standard input, which hash to J', () => {
    const input = Buffer.from(READS_INPUT, 'utf8')
    const exec = windowsLoadedExec('reads', [N, D, I], input)
    expect(exec.values).toEqual([N, D, I, input.toString('base64url')])
    const text = Buffer.from(exec.stdin.toString('ascii').replace(/\n/g, ''), 'base64').toString('ascii')
    expect(exec.stdin).toEqual(windowsUploadLines(Buffer.from(text, 'ascii')))
    expect(text).toBe(textOf('reads'))
    expect(text.split('\n')[0]).toBe(`$Q = '${input.toString('base64url')}'`)
    expect(windowsScriptText('reads', exec.values)).toContain(`$J = '${sha256(text)}'`)
    expect(WINDOWS_VALUE_RE.test(exec.values[3])).toBe(true)
    // The input's bound, and a value that is not base64url, are refused before any text is made.
    expect(() => windowsInputValue(Buffer.alloc(0))).toThrow(/not 1 to/)
    expect(() => windowsInputValue(Buffer.alloc(WINDOWS_INPUT_MAX_BYTES + 1))).toThrow(/not 1 to/)
    expect(WINDOWS_INPUT_RE.test(windowsInputValue(Buffer.alloc(WINDOWS_INPUT_MAX_BYTES, 0xfb)))).toBe(true)
    for (const bad of ["a'b", 'a+b', 'a/b', 'a=b', 'a b']) expect(() => windowsScriptText('reads', [N, D, I, bad]), bad).toThrow(/reads input is not one/)
  })

  it('the loaded text keeps every rule of a script: no cmdlet, pipeline, call operator or double-quoted string; no exit, return, break, throw or trap of its own; no value variable set again; printable ASCII', () => {
    for (const n of loaded()) {
      const text = textOf(n)
      // Form 1's start, a whole line of its own, is the one call operator (as in a command's text).
      expect(callProblems(text.split('\n').filter((l) => l !== WINDOWS_FORM1_LAUNCH).join('\n')), n).toEqual([])
      expect(bare(text), n).not.toMatch(/\bexit\b|\breturn\b|\bbreak\b|\bthrow\b|\btrap\b/i)
      expect(text, n).toMatch(/^[\n\x20-\x7e]*$/)
      // Its first line is its own values (the host reads': Q alone), each a single-quoted literal its pattern took.
      const own = windowsScriptSpec(n).values.map((x) => x.variable)
      expect(text.split('\n')[0], n).toMatch(new RegExp(`^${own.map((v) => `\\$${v} = '[A-Za-z0-9._,:/-]*'`).join('; ')}$`))
      if (n === 'reads' || n === 'reviewread') expect(text.split('\n')[0], n).toMatch(/^\$Q = '[A-Za-z0-9_-]+'$/)
      // It ends with its answer's last line, or that and the finally that removes its own folder.
      expect(text, n).toMatch(/\nAiccOut end ok(\n\}finally\{try\{\[IO\.Directory\]::Delete\(\$\w+,1\)\}catch\{\}\})?$/)
      const body = text.split('\n').slice(1).map(bare).join('\n')
      // Its own values (the host reads': Q; lane L8 part 2's account scripts have their own, and no Q).
      for (const v of ['N', 'D', 'I', 'J', ...windowsScriptSpec(n).values.map((x) => x.variable)]) {
        expect(body, `${n} ${v}`).not.toMatch(new RegExp(`\\$${v}\\s*[-+*/]?=(?!=)`, 'i'))
        expect(body, `${n} ${v}`).not.toMatch(new RegExp(`foreach\\s*\\(\\s*\\$${v}\\b`, 'i'))
        // No function takes one as a parameter, in any place of its list (an `if` whose condition starts with a value reads it: lane L8 part 2's account scripts test their mode first).
        expect(paramsOf(body), `${n} ${v}`).not.toContain(v.toLowerCase())
      }
    }
    // The parameter rule can fail: a value's name anywhere in a function's list, in any case, with a type or without.
    expect(paramsOf("function AiccX($a,[string]$Md){1}\nif($MD -ceq 'x'){1}")).toEqual(['a', 'md'])
  })

  // PowerShell names ignore case, so a script-scope `$a` is the device folder
  // `$A` (lane L8 part 1's second fix round, review NIT: two lines set `$a`).
  // The preamble's own variables are set by their own statements, spelled as
  // they are here; no other script-scope statement may set one under another
  // spelling, and no foreach may take one as its variable. A function's own
  // names are its own and are not looked at.
  const SCOPE_NAMES = ['A', 'B', 'u', 'h', 'w', 'o', 'tf'] as const
  const scriptScopeOf = (text: string): string => {
    const b = text.split('\n').map(bare).join('\n')
    const head = /function\s+[\w-]+\s*(?:\([^)]*\))?\s*\{/g
    let out = ''
    let at = 0
    for (let m = head.exec(b); m; m = head.exec(b)) {
      out += b.slice(at, m.index)
      let depth = 1
      let i = m.index + m[0].length
      while (i < b.length && depth > 0) {
        depth += b[i] === '{' ? 1 : b[i] === '}' ? -1 : 0
        i++
      }
      at = i
      head.lastIndex = i
    }
    return out + b.slice(at)
  }
  const scopeProblems = (text: string, names: readonly string[]): string[] => {
    const scope = scriptScopeOf(text)
    const found: string[] = []
    for (const name of names) {
      for (const m of scope.matchAll(new RegExp(`\\$(${name})(?!\\w)\\s*[-+*/]?=(?!=)`, 'gi'))) if (m[1] !== name) found.push(`$${m[1]} sets $${name}`)
      if (new RegExp(`foreach\\s*\\(\\s*\\$${name}(?!\\w)`, 'i').test(scope)) found.push(`foreach takes $${name}`)
    }
    return found
  }

  it('no script-scope statement of the loaded text sets the preamble\'s names (A, B, u, h, w, o, tf) under another spelling, and no foreach takes one', () => {
    for (const n of loaded()) {
      const text = textOf(n)
      // A name the text uses as the preamble spells it (lane L8 part 2: the account read has no `$h`, and its launch hash is `$H`).
      const used = SCOPE_NAMES.filter((v) => new RegExp(`\\$${v}(?!\\w)`).test(text))
      expect(scopeProblems(text, used), n).toEqual([])
    }
    // The rule looks at something: each the host reads set themselves is set at script scope, as spelled (`o` is the loader's writer, not set here).
    for (const n of ['reads', 'reviewread'] as const) {
      const scope = scriptScopeOf(textOf(n))
      for (const name of SCOPE_NAMES.filter((v) => v !== 'o' && (v !== 'tf' || n === 'reviewread'))) expect(scope, `${n} ${name}`).toMatch(new RegExp(`\\$${name}\\s*[-+*/]?=(?!=)`))
    }
    // And the account read's `$H` would be found had it a `$h`.
    expect(scopeProblems(`${textOf('accounts')}\n$h=1`, SCOPE_NAMES.filter((v) => v === 'h'))).toEqual(['$H sets $h'])
  })

  it('the rule finds each of those, so it can fail: a lower-case $a, a foreach over $o; a function\'s own names are left alone', () => {
    expect(scopeProblems("$A='x';$a=[int]1;if($a -eq 1){}", ['A'])).toEqual(['$a sets $A'])
    expect(scopeProblems("$o=1;$o+=2;foreach($O in $l){}", ['o'])).toEqual(['foreach takes $o'])
    expect(scopeProblems("$h=1;$H='y'", ['h'])).toEqual(['$H sets $h'])
    expect(scopeProblems("$A='x';function AiccX($a,$b){$a=2;if($a){$a=3}};$A+='y';$at=1", ['A'])).toEqual([])
  })

  // A path that is not there reads -1 as its attributes, a value the enum
  // does not define; it is compared with -1 only as a number, never as the
  // enum (whose comparison with a number would convert -1 to the enum).
  it('a file\'s attributes are read as a number wherever they are kept or compared with -1', () => {
    for (const n of loaded()) {
      const text = textOf(n)
      expect(text, n).toContain('[int]([IO.FileInfo]')
      expect(text, n).not.toMatch(/\$\w+=\(\[IO\.FileInfo\]/)
      expect(text, n).not.toMatch(/(?<!\[int\])\(\[IO\.FileInfo\][^;{}]*\)\.Attributes\s+-(eq|ne)\s+-1/)
    }
  })

  it('the host reads: the folders checked as every script checks them, the input read into lines, the session folder taken only as a drive path no link leads to and not the profile folder or above, the checkout root only when a read asks for it', () => {
    const lines = textOf('reads').split('\n')
    const at = (s: string): number => lines.findIndex((l) => l.includes(s))
    expect(at("AiccNo 'not-this-install'")).toBeGreaterThan(0)
    expect(at('FromBase64String($t)')).toBeGreaterThan(at("AiccNo 'not-this-install'"))
    const folder = lines[at("$w='';$c=$l[0];")]
    expect(folder).toContain("if($c -like '?:\\*')")
    expect(folder).toContain('!(AiccLk $c)')
    expect(folder).toContain('if($w -and (AiccAb $w $h)){$w=\'\'}')
    expect(lines[at("$ck='';")]).toBe("$ck='';if($w -and ($l -clike 'checkout *')){")
    expect(lines[at('AiccOne ($ix-1)')]).toContain("if($k -ceq 'home'){$bs=$h;$hm=1}elseif($k -ceq 'cwd'){$bs=$w}elseif($k -ceq 'checkout'){$bs=$ck}")
    // The profile folder by the enum, never by its name as a string (WP1's profile-home guard).
    expect(textOf('reads')).toContain('[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)')
  })

  it('a file that is there and cannot be opened or read is said to be there, as the sh table says it, never read as an empty one', () => {
    const one = textOf('reads').split('\n').find((l) => l.startsWith('function AiccOne('))!
    expect(one).toContain("}finally{$s.Dispose()}}catch{$y='mode'}};")
    // Fewer bytes than the size it told are not the file.
    expect(one).toContain("$z=$s.Read($b,0,$b.Length);if($z -ne $b.Length){$y='mode'}else{$v=")
    // A count that fails is no count: GNU wc prints 0 for a read that failed, and 0 bytes would match no hex.
    expect(scriptText('reads')).toContain('[ -r "$x" ] || { sk $j mode; return 0; }; n=$(wc -c < "$x") || n=;')
    // ...and there, a size that cannot be told, or bytes that are not that many, are said the same way.
    expect(scriptText('reads')).toContain('[ -n "$n" ] || { sk $j mode; return 0; }')
    expect(scriptText('reads')).toContain('[ ${#1} -eq $((n*2)) ] || { sk $j mode; return 0; }')
    // It reads one byte past that size at most, however long the file has become.
    expect(scriptText('reads')).toContain('od -A n -v -N $((n+1)) -t x1 "$x"')
  })

  // Lane L8 part 1's fix round (review MAJOR 2): a review's read, the sh
  // table's `reviewread` (scripts.ts REVIEW_PATHS, REVIEW_GIT, REVIEW_RANGE,
  // REVIEW_WORKING) on Windows.
  it('a review\'s read: the project folder a drive path to a real folder no link leads to, not the profile folder or above; one of the three modes; its own folder, rv-<N>, made private and removed on every path once made', () => {
    expect(loaded()).toContain('reviewread')
    const lines = textOf('reviewread').split('\n')
    const at = (s: string): number => lines.findIndex((l) => l.includes(s))
    const folder = lines[at("AiccNo 'no-project-folder'")]
    expect(folder).toContain("if($c -like '?:\\*')")
    expect(folder.indexOf("AiccNo 'project-through-link'")).toBeGreaterThan(folder.indexOf("AiccNo 'no-project-folder'"))
    expect(folder.indexOf("AiccNo 'project-is-home'")).toBeGreaterThan(folder.indexOf("AiccNo 'project-through-link'"))
    expect(lines[at("AiccNo 'bad-mode'")]).toBe("if($md -cnotin ('working','range','paths')){AiccNo 'bad-mode'}")
    // Its folder: refused while another read holds it, then made inside the try whose finally removes it.
    const made = at("$tf=$A+'\\rv-'+$N")
    expect(lines[made]).toBe("$tf=$A+'\\rv-'+$N;if([IO.Directory]::Exists($tf)){AiccNo busy}")
    expect(lines[made + 1]).toBe('try{')
    expect(lines[made + 2]).toBe("$z=[IO.Directory]::CreateDirectory($tf);if(!(AiccPv $tf)){AiccNo 'cannot-prepare'}")
    expect(lines.at(-2)).toBe('AiccOut end ok')
    expect(lines.at(-1)).toBe('}finally{try{[IO.Directory]::Delete($tf,1)}catch{}}')
  })

  it('a review\'s read runs git with the sh table\'s switches and diff words, by the absolute path the logon\'s Path finds, every run with no shell', () => {
    const sh = scriptText('reviewread')
    const words = (re: RegExp, t: string): string[] => (re.exec(t)?.[1] ?? '').trim().split(/\s+/)
    const text = textOf('reviewread')
    expect(words(/\$sw='([^']*)'/, text)).toEqual(words(/X="([^"]*)"/, sh))
    const diff = words(/\$ds='([^']*)'/, text)
    expect(diff.slice(0, 1)).toEqual(['diff'])
    for (const w of words(/Y="([^"]*)"/, sh)) expect(diff, w).toContain(w)
    expect(diff.at(-1)).toBe('--end-of-options')
    expect(text).toContain("if(!$gx){AiccNo 'no-git'}")
    // Every program is started by ProcessStartInfo with no shell (AiccPx), never by name through one.
    expect(text).toContain('$si.UseShellExecute=0')
    expect(text).not.toMatch(/cmd(\.exe)?\s*\/c|Start-Process|Invoke-Expression/i)
  })

  it('mode paths: each name only inside the project folder, no link or junction on the way, one name for the file, a device name never read; each refusal names the file', () => {
    const text = textOf('reviewread')
    for (const word of ['file-outside', 'file-not-a-file', 'file-through-link', 'file-link', 'file-not-found', 'file-folder', 'file-links-unread', 'file-hard-link', 'file-unreadable', 'file-changed', 'files-too-large']) {
      expect(text, word).toContain(`'${word}'`)
    }
    expect(text).toContain("function AiccFl($wd,$pa){AiccOut path (AiccSx $pa);AiccNo $wd}")
    // The names of a file, counted by fsutil from the system folder.
    expect(text).toContain("AiccPx ($env:SystemRoot+'\\System32\\fsutil.exe') ('hardlink list '+(AiccQt $p))")
    for (const name of ['CON', 'nul', 'Com1.txt', 'LPT9', 'conin$', 'aux.json']) expect(new RegExp(text.match(/if\(\$e -match '([^']+)'\)\{AiccFl 'file-not-a-file'/)![1], 'i').test(name), name).toBe(true)
    for (const name of ['console', 'nul2', 'con-x', 'a.json']) expect(new RegExp(text.match(/if\(\$e -match '([^']+)'\)\{AiccFl 'file-not-a-file'/)![1], 'i').test(name), name).toBe(false)
  })
})

// Lane L8 part 2's fix round (review MAJOR): the Windows `account` gives the
// account's folder each shared file (Claude Code's CLAUDE.md, the second
// CLI's AGENTS.md) as a copy, as the sh table's gives it a link; it never
// leaves one out with a `nolink` line. The real-PowerShell test runs it
// (windows-scripts-real-ps.test.ts, CI's Windows legs); this reads the text.
describe('lane L8 part 2\'s account scripts: what the texts do', () => {
  const textOf = (n: WindowsScriptName): string => windowsLoadedText(n, windowsScriptSpec(n), VALUES[n])

  it('account: each file of E is a copy of the shared one, read whole, written by a staging file moved over it, its hash recorded beside it; one the account changed is its own; none is left out', () => {
    const lines = textOf('account').split('\n')
    const files = lines.filter((l) => l.startsWith("foreach($nm in $E.Split(','))"))
    expect(files).toHaveLength(1)
    const f = files[0]
    expect(lines.join('\n')).not.toMatch(/nolink/)
    // The shared file, by its name in the CLI's own folder; read whole, a read that fails refused as a copy that cannot be made.
    expect(f).toContain("$tg=$G+'\\'+$nm;$ln=$qa+'\\'+$nm;$rc=$qa+'\\.aicc-copy.'+$nm")
    expect(f).toContain("$ty=[IO.File]::Exists($tg);if($ty){try{$bt=[IO.File]::ReadAllBytes($tg)}catch{AiccNo 'cannot-copy'};$th=AiccHb $bt}")
    // Written by a staging file moved over the copy (a Replace when there is one), then the hash recorded; never written through a link.
    expect(f).toContain('[IO.File]::WriteAllBytes($sw,$bt);if($hv){[IO.File]::Replace($sw,$ln,[NullString]::Value)}else{[IO.File]::Move($sw,$ln)}')
    expect(f).toContain("[IO.File]::Move($sw,$ln)}}catch{try{[IO.File]::Delete($sw)}catch{};AiccNo 'cannot-copy'}")
    expect(f).toContain("[IO.File]::WriteAllText($rc,$th)}catch{AiccNo 'cannot-copy'}")
    // NIT round: those three (the shared file's read, the copy's write, its record's write) are the copy's refusals, `cannot-copy`; the junction's make is the only `cannot-link` (the sh table's word for its link).
    expect(f.match(/AiccNo 'cannot-copy'/g)).toHaveLength(3)
    expect(f).not.toMatch(/cannot-link/)
    expect(lines.join('\n').match(/AiccNo 'cannot-link'/g)).toHaveLength(1)
    expect(lines.find((l) => l.startsWith("foreach($nm in $L.Split(','))"))).toContain("if($mn -and !(AiccJn $ln $tg)){AiccNo 'cannot-link'}")
    // Ours only when its bytes are the record's or the shared file's; anything else is the account's own, named and left.
    expect(f).toContain("if($hs -cne $th -and $hs -cne $rh){AiccOut own $nm;$mn=0}")
    // With no shared file the copy and its record go, as the sh table's link then leads nowhere.
    expect(f).toContain('}elseif($hv){try{[IO.File]::Delete($ln);[IO.File]::Delete($rc)}')
    expect(lines).toContain("function AiccHb($by){[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($by)).Replace('-','').ToLower()}")
    // No file link is made: no hard link and no symbolic link, by any program.
    expect(lines.join('\n')).not.toMatch(/mklink \/[HD]|CreateHardLink|SymbolicLink/i)
  })

  // Review MINOR: the sign-out refused only `%` and `"` in a `.cmd` path, a
  // narrower set than the host launch's, so it ran a shim the app itself does
  // not launch (an `&` in a profile folder's name splits npm's shim's
  // unquoted `SET dp0=%~dp0` line).
  it('signout: a .cmd CLI starts through cmd.exe only when its path holds none of the characters the host launch refuses; any of them gives 126', () => {
    const text = textOf('signout')
    const m = /if\(\$cf -like '\*\.cmd'\)\{if\(\$cf -notmatch '([^']+)'\)\{\$si=/.exec(text)
    expect(m, 'the .cmd test').not.toBeNull()
    const refused = new RegExp(m![1])
    // The host launch's set, read from session.ts (WINDOWS_CMD_ACTS_ON), and the sign-out's: the same for every character.
    const session = readFileSync(resolve(__dirname, '../../../src/main/remote-helper/session.ts'), 'utf8')
    const launch = new RegExp(/const WINDOWS_CMD_ACTS_ON = \/(.+)\/\r?\n/.exec(session)![1])
    for (let c = 0; c < 256; c++) expect(refused.test(String.fromCharCode(c)), `character ${c}`).toBe(launch.test(String.fromCharCode(c)))
    for (const ch of ['"', '%', '&', '^', '\u0001', '\u007f']) expect(refused.test(`C:\\Users\\a${ch}b\\AppData\\Roaming\\npm\\claude.cmd`), JSON.stringify(ch)).toBe(true)
    for (const ok of ['C:\\Users\\ops\\AppData\\Roaming\\npm\\claude.cmd', 'C:\\Program Files (x86)\\x\\claude.cmd', 'C:\\Users\\o\'b!c\\npm\\claude.cmd']) expect(refused.test(ok), ok).toBe(false)
    // A refused path starts nothing: the status stays 126, set before the test, and only the start info built inside it starts.
    expect(text).toContain("{$ec=126;$ar=$WD.Replace(',',' ');$si=$null;if($cf -like '*.cmd'){if($cf -notmatch")
  })
})
