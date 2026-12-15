// HOST QUARANTINE: starts real sh-family shells (POSIX only) running stub programs. [CI] [VM] only -- never run on the owner's machine.
// 2.1.3-beta.34 (lane NS): the tab's name reaches Claude Code's `--name`
// intact, as data, on every transport (src/main/session-name-launch.ts):
//  - a line typed into this computer's shell carries only a reference to the
//    session's variable (buildClaudeLaunchCommand): on Windows PowerShell
//    expands it into one argument that every reader after it (Windows
//    PowerShell 5.1's binder, PowerShell 7's Legacy binder, cmd.exe for an
//    npm launcher, the C runtime's rule and CommandLineToArgvW's) reads back
//    to the name's Windows form; in a sh-family shell `"$CCC_SESSION_NAME"`
//    is one word, exactly the name (real shells, off Windows);
//  - a direct start on Windows (buildClaudeDirectLaunch): its own argument,
//    exactly the name;
//  - a legacy SSH line (sshSessionNameFlag): a single-quoted word the host's
//    sh-family shell reads back exactly, bare and inside the tmux wrapper's
//    quoted command; a double-quoted value cmd.exe reads as text on a Windows
//    host;
//  - the session helper's launch (remoteSessionNameArgs): arguments, exactly
//    the name on a POSIX host, its Windows form on a Windows host.
// Each with hostile names: spaces, quotes, apostrophes, accents, shell and
// cmd.exe characters, a trailing backslash, control characters. Pure but for
// the real-shell block, which runs stub programs only, off Windows.
import { describe, it, expect, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { spawnSync } from 'child_process'
import { createRequire } from 'node:module'

vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return { ...actual, findOnWindowsPath: (...a: Parameters<typeof actual.findOnWindowsPath>) => (a[0].length === 1 && a[0][0] === 'node.exe' ? 'C:\\nodejs\\node.exe' : actual.findOnWindowsPath(...a)) }
})

import { SESSION_NAME_ENV, launchSessionName, remoteSessionNameArgs, sessionNameEnvValue, sessionNameRef, sshSessionNameFlag } from '../../../src/main/session-name-launch'
import { buildClaudeLaunchCommand, quoteArgForShell } from '../../../src/main/providers/claude/launch-line'
import { buildClaudeDirectLaunch } from '../../../src/main/providers/claude/direct-launch'
import { buildClaudeLocalSpawn } from '../../../src/main/providers/claude/spawn'
import { buildTmuxLaunchCommand } from '../../../src/main/ssh-tmux'
import { cleanSessionName, sessionNameForWindowsShell } from '../../../src/shared/session-name'

const BS = String.fromCharCode(92)
const EXE = `C:${BS}Users${BS}Jo Smith${BS}.local${BS}bin${BS}claude.exe`
const CMD = `C:${BS}Users${BS}Jo Smith (x)${BS}AppData${BS}Roaming${BS}npm${BS}claude.cmd`
const PICKER = `C:${BS}Users${BS}Jo Smith${BS}AppData${BS}Roaming${BS}ai-code-conductor${BS}scripts${BS}resume-picker.js`
const SETTINGS = `C:${BS}Users${BS}Jo Smith${BS}settings-x.json`
const UUID = '0123abcd-4567-89ab-cdef-0123456789ab'

/** Names a user can give a tab, each hostile to some reader on the way. */
const NAMES = [
  'fix login bug',
  "Zo\u00eb O'Neil's \"big\" fix",
  '$(touch pwned) `id` ; rm -rf ~ && echo $HOME | cat > out < in',
  '100% done ^& !x! (paren) %PATH% [glob*?] {a,b}',
  'a&calc|b^c<d>e(f)', // cmd.exe's characters with no space, so no binder adds quotes
  `C:${BS}temp${BS}`,
  `a${BS} ${BS}`, // review finding 3: a backslash, whitespace, a backslash at the end
  `a${BS}${String.fromCharCode(0x3000)}${BS}`,
  `quote at end "`,
  `${BS}"; calc; "`,
  "'",
  "''''''''''''''''''''''''''''''''''''''''''''''''''", // fifty apostrophes
  'tab\there\r\nnew line\u001b[31m red\u202e bidi',
  '\u4e2d\u6587 \u540d\u524d \ud83d\ude80 -- --settings x',
  '-n --dangerously-skip-permissions',
]

// ---- the readers between a value and Claude Code on Windows ----------------
// The same models agents-env-launch.test.ts validates against the real
// readers (spawn-claude-agents-powershell.test.ts).

/** A binder's choice for one value: wrapped in quotes when it holds whitespace
 *  at an even count of quotes, otherwise as it is. Windows PowerShell 5.1
 *  counts every `"`; PowerShell 7's Legacy binder skips one right after a `\`. */
function binder(skipAfterBackslash: boolean): (v: string) => string {
  return (v) => {
    let count = 0
    let afterBs = false
    let need = false
    for (const c of v) {
      if (c === '"' && !(skipAfterBackslash && afterBs)) count++
      else if (/\s/u.test(c) && count % 2 === 0) need = true
      afterBs = c === BS
    }
    return need ? `"${v}"` : v
  }
}
const BINDERS = { 'Windows PowerShell 5.1': binder(false), 'PowerShell 7, Legacy': binder(true) }

/** Arguments split as a program splits them (the C runtime when a doubled
 *  quote inside quotes stays quoted, CommandLineToArgvW when it does not). */
function splitter(doubledStaysQuoted: boolean): (text: string) => string[] {
  return (text) => {
    const out: string[] = []
    let i = 0
    const n = text.length
    for (;;) {
      while (i < n && (text[i] === ' ' || text[i] === '\t')) i++
      if (i >= n) break
      let arg = ''
      let quoted = false
      for (;;) {
        let slashes = 0
        while (i < n && text[i] === BS) { slashes++; i++ }
        let copy = true
        if (i < n && text[i] === '"') {
          if (slashes % 2 === 0) {
            if (quoted && text[i + 1] === '"') { i++; if (!doubledStaysQuoted) quoted = false }
            else { copy = false; quoted = !quoted }
          }
          slashes = Math.floor(slashes / 2)
        }
        arg += BS.repeat(slashes)
        if (i >= n || (!quoted && (text[i] === ' ' || text[i] === '\t'))) break
        if (copy) arg += text[i]
        i++
      }
      out.push(arg)
    }
    return out
  }
}
const PARSERS = { 'the C runtime': splitter(true), CommandLineToArgvW: splitter(false) }

/** What cmd.exe reads as more than text on a line: `& | < > ^ ( )` outside
 *  its quotes (the quote state turns at every `"`), a `%` anywhere (expanded
 *  inside quotes too) and any control character. A `!` is not counted: its
 *  expansion is off unless the registry turns it on, and comes after the line
 *  is read, so what it gives is text. */
function cmdSyntaxIn(line: string): string[] {
  const found: string[] = []
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') { quoted = !quoted; continue }
    if (c === '%') found.push(`% at ${i}`)
    else if (/\p{Cc}/u.test(c)) found.push(`control at ${i}`)
    else if (!quoted && '&|<>^()'.includes(c)) found.push(`${c} at ${i}`)
  }
  return found
}

// ---- a sh-family shell, as far as these lines go -------------------------

/** One shell word of `line` from `i`: single quotes, double quotes (with `$`
 *  forbidden inside, which no line here expands there but the local
 *  reference), backslash escapes and plain characters, up to a blank or an
 *  operator. Returns the word and where it ended. */
function shWord(line: string, i: number, env: Record<string, string> = {}): { word: string; end: number } {
  let word = ''
  while (i < line.length && !' \t\n;&|<>()'.includes(line[i])) {
    const c = line[i]
    if (c === "'") {
      const close = line.indexOf("'", i + 1)
      if (close < 0) throw new Error(`an unterminated single quote at ${i}`)
      word += line.slice(i + 1, close)
      i = close + 1
    } else if (c === '"') {
      i++
      while (line[i] !== '"') {
        if (i >= line.length) throw new Error('an unterminated double quote')
        if (line[i] === BS && '$`"\\\n'.includes(line[i + 1])) { word += line[i + 1]; i += 2; continue }
        if (line[i] === '`') throw new Error(`a command substitution at ${i}`)
        // The one command substitution a name's SSH word holds (review
        // finding 7): printf of octal escapes only, its bytes as UTF-8.
        const printf = /^\$\(printf ((?:\\\\[0-7]{3})+)\)/.exec(line.slice(i))
        if (printf) {
          word += Buffer.from(printf[1].match(/[0-7]{3}/g)!.map((o) => parseInt(o, 8))).toString('utf8')
          i += printf[0].length
          continue
        }
        if (line[i] === '$') {
          const m = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/.exec(line.slice(i))
          if (!m) throw new Error(`an expansion at ${i}`)
          word += env[m[1] ?? m[2]] ?? ''
          i += m[0].length
          continue
        }
        word += line[i]
        i++
      }
      i++
    } else if (c === BS) {
      word += line[i + 1]
      i += 2
    } else if (c === '$' || c === '`') {
      throw new Error(`an unquoted expansion at ${i}`)
    } else {
      word += c
      i++
    }
  }
  return { word, end: i }
}

/** The words of a simple command line; throws at an operator. */
function shWords(line: string, env: Record<string, string> = {}): string[] {
  const out: string[] = []
  let i = 0
  while (i < line.length) {
    if (' \t'.includes(line[i])) { i++; continue }
    if (';&|<>()\n'.includes(line[i])) throw new Error(`an operator ${JSON.stringify(line[i])} at ${i} of ${line}`)
    const { word, end } = shWord(line, i, env)
    out.push(word)
    i = end
  }
  return out
}

const after = (words: string[], flag: string): string | undefined => {
  const at = words.indexOf(flag)
  return at < 0 ? undefined : words[at + 1]
}

// ---- what a launch is handed --------------------------------------------

describe('launchSessionName: the name a Claude Code launch is handed', () => {
  it('the tab\'s name, cleaned, for a Claude Code tab', () => {
    expect(launchSessionName({ configLabel: '  my  tab\t' })).toBe('my tab')
    for (const name of NAMES) expect(launchSessionName({ configLabel: name })).toBe(cleanSessionName(name))
  })

  // Mutation to prove this can fail: hand an Ask Conductor tab its name.
  it('none for an Ask Conductor tab, a terminal, an empty name or no options', () => {
    expect(launchSessionName({ configLabel: 'Ask', isAsk: true })).toBeNull()
    expect(launchSessionName({ configLabel: 'Terminal', shellOnly: true })).toBeNull()
    expect(launchSessionName({ configLabel: ' \t ' })).toBeNull()
    expect(launchSessionName({})).toBeNull()
    expect(launchSessionName(undefined)).toBeNull()
  })

  // Review finding 10 (fixer round): TerminalView sends `customName || label
  // || 'default'`, so a tab with neither started Claude Code as `--name
  // default`. Main already reads that literal as "no name" (canvas-session-
  // link.ts canvasConfigNameForSession). Mutation to prove this can fail:
  // hand the literal over.
  it('none for TerminalView\'s literal \'default\', its word for a tab with no name', () => {
    expect(launchSessionName({ configLabel: 'default' })).toBeNull()
    expect(launchSessionName({ configLabel: ' default ' })).toBeNull()
    expect(launchSessionName({ configLabel: 'Default work' })).toBe('Default work')
  })

  it('at most pty:spawn\'s bound of 100 characters', () => {
    expect(launchSessionName({ configLabel: 'x'.repeat(250) })).toHaveLength(100)
  })

  // Review finding 5 (fixer round): a config whose Advanced extra arguments
  // already name the session (the owner's way before this lane) launched with
  // two names; the user's came last and won, so the tab never matched it and
  // neither direction synced. Mutation to prove this can fail: ignore extraArgs.
  it('none when the user\'s own extra arguments name the session (--name, --name=, -n), so theirs is the only one', () => {
    for (const extraArgs of ['--name mine', '--name=mine', '-n mine', '--verbose --name mine', '--add-dir /x -n mine']) {
      expect(launchSessionName({ configLabel: 'tab', extraArgs }), extraArgs).toBeNull()
    }
    for (const extraArgs of ['', '--verbose', '--named x', '--no-name', '--names', '-- --name x', '--team-name x']) {
      expect(launchSessionName({ configLabel: 'tab', extraArgs }), extraArgs).toBe('tab')
    }
  })
})

describe('a line typed into this computer\'s shell: the name rides the session\'s variable', () => {
  const win = (over: Partial<Parameters<typeof buildClaudeLaunchCommand>[0]> = {}): string => buildClaudeLaunchCommand({
    platform: 'win32', cwd: `C:${BS}proj`, claudeBin: EXE, extraFlags: ` --settings ${quoteArgForShell(SETTINGS, true)}`, agentsFlag: '',
    userArgs: '--verbose', useResumePicker: false, pickerScript: null, nameFromEnv: true, ...over,
  })

  // Mutation to prove this can fail: write the name itself on the line.
  it('Windows: --name and the reference after the app\'s options, before the user\'s words, on every route', () => {
    const lines = {
      fresh: win(),
      'an exact resume': win({ resumeUuid: UUID }),
      'the resume list': win({ useResumePicker: true, pickerScript: PICKER }),
      'an npm launcher': win({ claudeBin: CMD }),
    }
    for (const [route, line] of Object.entries(lines)) {
      expect(line, route).toContain(`--settings ${quoteArgForShell(SETTINGS, true)} --name ${sessionNameRef(true)} '--verbose'`)
      expect(line.startsWith("$PSNativeCommandArgumentPassing = 'Legacy'; "), route).toBe(true)
      expect(line.split(' --name ')).toHaveLength(2)
    }
    expect(lines['an exact resume']).toContain(`--resume ${UUID} `)
  })

  it('without a name the line is as before', () => {
    const named = win({ nameFromEnv: true })
    const plain = win({ nameFromEnv: false })
    expect(plain).not.toContain('--name')
    expect(plain.startsWith('$PSNativeCommandArgumentPassing')).toBe(false)
    expect(named.replace("$PSNativeCommandArgumentPassing = 'Legacy'; ", '').replace(` --name ${sessionNameRef(true)}`, '')).toBe(plain)
  })

  // Mutation to prove this can fail: check the reference with the npm launcher's refusal.
  it('an npm launcher is not refused for the reference', () => {
    expect(() => win({ claudeBin: CMD })).not.toThrow()
  })

  it('POSIX: --name "$CCC_SESSION_NAME" after the app\'s options, before the user\'s words', () => {
    const line = buildClaudeLaunchCommand({
      platform: 'linux', cwd: '/home/u/proj', claudeBin: 'claude', extraFlags: ` --settings '/tmp/s.json'`, agentsFlag: '',
      userArgs: '--verbose', useResumePicker: false, pickerScript: null, nameFromEnv: true,
    })
    expect(line).toContain(` --settings '/tmp/s.json' --name "$${SESSION_NAME_ENV}" --verbose`)
  })

  for (const [binderName, bind] of Object.entries(BINDERS)) {
    for (const [parserName, parse] of Object.entries(PARSERS)) {
      // Mutation to prove this can fail: leave the value's quotes off.
      it(`Windows, ${binderName}, read by ${parserName}: every name arrives as its Windows form, one argument`, () => {
        for (const name of NAMES) {
          const value = sessionNameEnvValue(name, true)
          const want = sessionNameForWindowsShell(cleanSessionName(name)!)
          if (want === null) { expect(value, name).toBeNull(); continue }
          // PowerShell expands ${env:...} into one argument, which the binder writes.
          const rest = `--name ${bind(value!)} --verbose`
          expect(parse(rest), `${name} -> ${rest}`).toEqual(['--name', want, '--verbose'])
          // An npm launcher's line, as cmd.exe reads it first: nothing but text.
          expect(cmdSyntaxIn(rest), rest).toEqual([])
        }
      })
    }
  }

  it('the value off Windows is the clean name; none for a name with nothing left', () => {
    for (const name of NAMES) expect(sessionNameEnvValue(name, false)).toBe(cleanSessionName(name))
    expect(sessionNameEnvValue('\t', false)).toBeNull()
    expect(sessionNameEnvValue(BS, true)).toBeNull()
  })

  it('the resume list hands the value on to an npm launcher unchanged and unrefused', () => {
    const require = createRequire(import.meta.url)
    const picker = require('../../../scripts/resume-picker.js') as {
      buildSpawnTarget: (cmd: string, args: string[], platform?: string, env?: Record<string, string | undefined>) => { file: string; argv: string[]; verbatim: boolean } | null
    }
    const env = { SystemRoot: `C:${BS}Windows`, ComSpec: `C:${BS}Windows${BS}System32${BS}cmd.exe` }
    for (const name of NAMES) {
      const value = sessionNameEnvValue(name, true)
      if (value === null) continue
      // node (the C runtime) reads the value the line handed it.
      const got = PARSERS['the C runtime'](`--name ${BINDERS['Windows PowerShell 5.1'](value)}`)[1]
      const target = picker.buildSpawnTarget(CMD, ['--name', got], 'win32', env)
      expect(target, name).not.toBeNull()
      const line = target!.argv[target!.argv.length - 1]
      expect(cmdSyntaxIn(line.slice(1, -1).replace(/^"[^"]*"/, '')), line).toEqual([])
    }
  })
})

describe('a direct start on Windows: the name as its own argument', () => {
  // Mutation to prove this can fail: put the name after the user's words.
  it('exactly the name, after the app\'s options and before the user\'s words, on every route', () => {
    for (const name of NAMES) {
      const clean = cleanSessionName(name)!
      for (const over of [{}, { resumeUuid: UUID }]) {
        const d = buildClaudeDirectLaunch({ claudeBin: EXE, extraFlags: ` --settings ${quoteArgForShell(SETTINGS, true)}`, userArgs: '--verbose', agents: null, name: clean, useResumePicker: false, pickerScript: null, ...over })
        for (const [parserName, parse] of Object.entries(PARSERS)) {
          const got = parse(d.line)
          expect(after(got, '--name'), `${parserName}: ${name}`).toBe(clean)
          expect(got.slice(-3)).toEqual(['--name', clean, '--verbose'])
        }
      }
    }
  })

  it('no name, no option', () => {
    const d = buildClaudeDirectLaunch({ claudeBin: EXE, extraFlags: '', agents: null, name: null, useResumePicker: false, pickerScript: null })
    expect(d.args).not.toContain('--name')
  })
})

describe('buildClaudeLocalSpawn: an inherited value reaches no session', () => {
  const source = { SystemRoot: `C:${BS}Windows`, PATH: `C:${BS}Windows${BS}System32`, SHELL: '/bin/bash', CCC_SESSION_NAME: 'inherited', ccc_session_name: 'x', Ccc_Session_Name: 'y', KEEP: '1' }
  // Mutation to prove this can fail: drop the strip.
  it('a terminal tab', () => {
    const { env } = buildClaudeLocalSpawn({ sessionId: 's1', shellOnly: true, cols: 80, rows: 24 }, source)
    expect(Object.keys(env).filter((k) => k.toUpperCase() === SESSION_NAME_ENV)).toEqual([])
    expect(env.KEEP).toBe('1')
  })
  it.runIf(process.platform === 'win32')('a Claude session (Windows): pty-manager sets the value', () => {
    const { env } = buildClaudeLocalSpawn({ sessionId: 's2', cols: 80, rows: 24 }, source)
    expect(Object.keys(env).filter((k) => k.toUpperCase() === SESSION_NAME_ENV)).toEqual([])
  })
})

describe('a legacy SSH line: the name quoted for the host\'s shell', () => {
  const SID = 'sshname0000000000000001'
  const bare = (flag: string): string => `claude --settings ~/.claude/settings-${SID}.json --mcp-config ~/.claude/mcp-${SID}.json ${flag} --verbose`

  // Mutation to prove this can fail: quote the name with double quotes.
  it('POSIX host, bare: the shell reads back exactly the name', () => {
    for (const name of NAMES) {
      const words = shWords(bare(sshSessionNameFlag(name, false)))
      expect(after(words, '--name'), name).toBe(cleanSessionName(name))
      expect(words.slice(-1)).toEqual(['--verbose'])
    }
  })

  // Review finding 7 (fixer round): the line is typed into the host's
  // interactive shell, where bash's readline in the C or POSIX locale reads
  // a byte past 0x7f as a Meta key (the second byte of a-tilde is M-#, which
  // comments the line out). Mutation to prove this can fail: single-quote
  // the name as it is.
  it('POSIX host: the line holds printable ASCII only, whatever the name', () => {
    for (const name of [...NAMES, 'S\u00e3o Paulo', '\u4e2d'.repeat(100), String.fromCodePoint(0x1f680).repeat(100)]) {
      const flag = sshSessionNameFlag(name, false)
      expect(flag, name).toMatch(/^[\x20-\x7e]+$/)
    }
    expect(sshSessionNameFlag('S\u00e3o Paulo', false)).toBe(`--name 'S'"$(printf ${BS}${BS}303${BS}${BS}243)"'o Paulo'`)
    expect(sshSessionNameFlag("it's", false)).toBe(`--name 'it'"$(printf ${BS}${BS}047)"'s'`)
  })

  it('a long name past ASCII is cut from its end until its word fits, so the line keeps its length; the start of the name arrives exactly', () => {
    for (const name of ['\u4e2d'.repeat(100), String.fromCodePoint(0x1f680).repeat(100), "'".repeat(100), `${'x'.repeat(60)}${'\u00e9'.repeat(40)}`]) {
      const flag = sshSessionNameFlag(name, false)
      const word = flag.slice('--name '.length)
      expect(word.length + 3 * (word.split("'").length - 1), name).toBeLessThanOrEqual(400)
      const got = after(shWords(bare(flag)), '--name')!
      expect(got.length, name).toBeGreaterThan(0)
      expect(cleanSessionName(name)!.startsWith(got), name).toBe(true)
    }
  })

  it('POSIX host, inside the tmux wrapper\'s quoted command: the same bare line, every time it is carried', () => {
    for (const name of NAMES) {
      const inner = bare(sshSessionNameFlag(name, false))
      const line = buildTmuxLaunchCommand({ sessionId: SID, innerCmd: inner, continueCmd: inner.replace(' --verbose', ' --continue --verbose'), staged: false, reconnect: false })
      const marker = `new-session -s ccc-${SID} `
      let at = line.indexOf(marker)
      let creates = 0
      while (at >= 0) {
        const { word } = shWord(line, at + marker.length)
        expect(word.endsWith(`; ${inner}`), word).toBe(true)
        creates++
        at = line.indexOf(marker, at + 1)
      }
      expect(creates).toBeGreaterThan(0)
      expect(line.length, name).toBeLessThanOrEqual(4096)
    }
  })

  it('a name of many apostrophes keeps the line short: one printf of their bytes, no quote to nest', () => {
    expect(sshSessionNameFlag("'".repeat(50), false)).toBe(`--name "$(printf ${`${BS}${BS}047`.repeat(50)})"`)
  })

  it('inside the tmux wrapper with every flag and 512 characters of the user\'s words, the worst name keeps the line inside the terminal\'s 4096 bytes', () => {
    const extra = `--add-dir /${'x'.repeat(500)}`
    for (const name of ['\u4e2d'.repeat(100), "'".repeat(100), String.fromCodePoint(0x1f680).repeat(100)]) {
      const inner = `CCC_X=1 claude --settings ~/.claude/settings-${SID}.json --mcp-config ~/.claude/mcp-${SID}.json --effort high --model 'claude-opus-4-1[1m]' --permission-mode acceptEdits ${sshSessionNameFlag(name, false)} ${extra}`
      const line = buildTmuxLaunchCommand({ sessionId: SID, innerCmd: inner, continueCmd: inner.replace(` ${extra}`, ` --continue ${extra}`), staged: true, reconnect: true })
      expect(Buffer.byteLength(line), name).toBeLessThanOrEqual(4096)
    }
  })

  // Mutation to prove this can fail: leave a `"` in the Windows host's value.
  it('Windows host: a double-quoted value cmd.exe reads as text, which the program reads back as the Windows form', () => {
    for (const name of NAMES) {
      const flag = sshSessionNameFlag(name, true)
      const want = sessionNameForWindowsShell(cleanSessionName(name)!)
      if (want === null) { expect(flag).toBe(''); continue }
      const line = `claude --settings "%USERPROFILE%\\.claude\\settings-x.json" ${flag} --verbose`
      expect(cmdSyntaxIn(flag), flag).toEqual([])
      for (const parse of Object.values(PARSERS)) expect(after(parse(line), '--name'), name).toBe(want)
    }
  })

  it('no name, no option', () => {
    expect(sshSessionNameFlag(null, false)).toBe('')
    expect(sshSessionNameFlag(' ', true)).toBe('')
  })
})

describe('the session helper\'s launch: arguments', () => {
  it('a POSIX host gets exactly the name; a Windows host its Windows form, which its launch never refuses', () => {
    for (const name of NAMES) {
      const clean = cleanSessionName(name)!
      expect(remoteSessionNameArgs(name, false)).toEqual(['--name', clean])
      const win = remoteSessionNameArgs(name, true)
      const want = sessionNameForWindowsShell(clean)
      if (want === null) { expect(win).toEqual([]); continue }
      expect(win).toEqual(['--name', want])
      expect(win[1]).not.toMatch(/["%\p{Cc}]/u)
      expect(win[1].endsWith(BS)).toBe(false)
    }
  })

  it('no name, no arguments', () => {
    for (const v of [undefined, null, '', '\r\n']) expect(remoteSessionNameArgs(v, false)).toEqual([])
  })
})

// ---- the same lines in real shells, stub programs only ---------------------

const SHELLS = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash', '/bin/ksh'].filter((s) => process.platform !== 'win32' && fs.existsSync(s))
describe.skipIf(SHELLS.length === 0)('real sh-family shells, stub programs only', () => {
  const stub = '#!/bin/sh\nfor a in "$@"; do printf \'[%s]\' "$a"; done\n'
  const shown = (args: string[]): string => args.map((a) => `[${a}]`).join('')
  for (const shell of SHELLS) {
    it(`${shell}: the local line hands Claude Code exactly the name`, () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-name-line-'))
      try {
        const bin = path.join(tmp, 'claude-stub')
        fs.writeFileSync(bin, stub, { mode: 0o755 })
        const line = buildClaudeLaunchCommand({
          platform: 'linux', cwd: tmp, claudeBin: bin, extraFlags: ` --settings '/tmp/s.json'`, agentsFlag: '',
          userArgs: '--verbose', useResumePicker: false, pickerScript: null, nameFromEnv: true,
        })
        for (const name of NAMES) {
          const value = sessionNameEnvValue(name, false)!
          const out = spawnSync(shell, ['-c', line], { env: { PATH: '/usr/bin:/bin', [SESSION_NAME_ENV]: value }, encoding: 'utf8', timeout: 10_000 }).stdout
          expect(out, name).toBe(shown(['--settings', '/tmp/s.json', '--name', cleanSessionName(name)!, '--verbose']))
        }
      } finally {
        if (path.basename(tmp).startsWith('ccc-name-line-')) fs.rmSync(tmp, { recursive: true, force: true })
      }
    })

    it(`${shell}: the SSH flag, bare and inside a quoted command run by another shell`, () => {
      for (const name of NAMES) {
        const flag = sshSessionNameFlag(name, false)
        const inner = `set -- ${flag}; printf '[%s]' "$2"`
        const quoted = `'${inner.replace(/'/g, `'\\''`)}'`
        const want = after(shWords(`x ${flag}`), '--name')
        for (const cmd of [inner, `${shell} -c ${quoted}`]) {
          const out = spawnSync(shell, ['-c', cmd], { env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 10_000 }).stdout
          expect(out, `${name}: ${cmd}`).toBe(`[${want}]`)
        }
      }
    })
  }
})
