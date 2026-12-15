// beta.32 lane L3, D23 to D28: a direct start of Claude Code
// on Windows. Which way a start goes (an npm install, the switch, no profile
// reading, off Windows: through PowerShell, with the reason); the command
// line, read back by the two rules a Windows program splits it by (the C
// runtime's and CommandLineToArgvW's, models validated against the real
// readers in agents-env-launch.test.ts and spawn-claude-agents-powershell
// .test.ts), equals the arguments on every route (new, exact resume, the
// resume list, Ask Conductor, agent templates, the user's words) with paths
// in a folder holding a space, an accent, an apostrophe and brackets; the
// program in front of it as node-pty (and so the session helper's frame,
// manager.ts nodePtyCommandLine) writes it; the refusals. Pure: no process
// starts. The real readers on Windows: claude-direct-launch-windows.test.ts.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createRequire } from 'node:module'

const h = vi.hoisted(() => ({ node: null as string | null, skipped: null as string | null, infos: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.infos.push(String(m)) }, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/providers/claude/launch-line', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/providers/claude/launch-line')>()
  return { ...actual, pickerNodeFor: () => ({ node: h.node, skipped: h.skipped }) }
})

import {
  CLAUDE_NOT_FULL_PATH, CLAUDE_NOT_NATIVE, DIRECT_COMMAND_LINE_LIMIT, START_IN_POWERSHELL_ON,
  buildClaudeDirectLaunch, claudeDirectStart, claudeShellLine, claudeStartWay, optionArguments, profileReadWantedAtStart, windowsArgument, type ClaudeDirectLaunchOptions,
} from '../../../src/main/providers/claude/direct-launch'
import { AGENTS_ENV } from '../../../src/main/terminal-launch-line'
import { AGENTS_LAUNCHER_ROOM, CLAUDE_BIN_ENV, CLAUDE_RESUME_LIST_SKIPPED_NO_NODE, buildClaudeLaunchCommand, quoteArgForShell } from '../../../src/main/providers/claude/launch-line'
import { PROFILE_NOT_READ_YET, type ProfileReading } from '../../../src/main/login-env'

const BS = '\\'

/** Arguments after the program name as a program splits them (the model in
 *  agents-env-launch.test.ts): 2n backslashes and a quote give n and turn the
 *  quote state, 2n+1 give n and a literal quote, other backslashes are
 *  literal, spaces and tabs outside quotes separate. A doubled quote inside
 *  quotes: the C runtime stays inside, CommandLineToArgvW leaves. */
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

/** The program name as CommandLineToArgvW reads the first word: up to the
 *  next quote when it starts with one, otherwise up to a space or tab. And the
 *  rest of the line after it. */
function firstWord(line: string): { program: string; rest: string } {
  if (line.startsWith('"')) {
    const end = line.indexOf('"', 1)
    return { program: line.slice(1, end), rest: line.slice(end + 1) }
  }
  const m = /^[^ \t]*/.exec(line)![0]
  return { program: m, rest: line.slice(m.length) }
}

/** node-pty's own command line for a program and a string line. */
const { argsToCommandLine } = createRequire(import.meta.url)('node-pty/lib/windowsPtyAgent.js') as { argsToCommandLine: (f: string, a: string | string[]) => string }

/** Every program reads the whole line back to the program and the arguments. */
function expectReadBack(file: string, line: string, args: string[]): void {
  const whole = argsToCommandLine(file, line)
  const { program, rest } = firstWord(whole)
  expect(program).toBe(file)
  for (const [name, read] of Object.entries(PARSERS)) expect(read(rest), name).toEqual(args)
  expect(whole.length).toBeLessThanOrEqual(DIRECT_COMMAND_LINE_LIMIT)
}

// A user folder with a space, an accent, an apostrophe (straight and curly) and brackets.
const HOME = "C:\\Users\\Zo\u00eb O'Neil (x) [dev] O\u2019Brien"
const CLAUDE = `${HOME}\\.local\\bin\\claude.exe`
const NODE = 'C:\\Program Files\\nodejs\\node.exe'
const SETTINGS = `${HOME}\\AppData\\Roaming\\ai-code-conductor\\sessions\\settings-abc.json`
const MCP = `${HOME}\\AppData\\Roaming\\ai-code-conductor\\sessions\\mcp-abc.json`
const PLUGIN = `${HOME}\\AppData\\Roaming\\ai-code-conductor\\canvas plugin\\`
const PICKER = `${HOME}\\AppData\\Roaming\\ai-code-conductor\\scripts\\resume-picker.js`
const UUID = '0123abcd-4567-89ab-cdef-0123456789ab'

/** The app's own options as pty-manager writes them for PowerShell. */
const EXTRA = ` --effort high --model ${quoteArgForShell('opus[1m]', true)} --permission-mode plan --settings ${quoteArgForShell(SETTINGS, true)} --mcp-config ${quoteArgForShell(MCP, true)} --plugin-dir ${quoteArgForShell(PLUGIN, true)}`
const EXTRA_ARGS = ['--effort', 'high', '--model', 'opus[1m]', '--permission-mode', 'plan', '--settings', SETTINGS, '--mcp-config', MCP, '--plugin-dir', PLUGIN]
const AGENTS = {
  reviewer: { description: 'Reviews "everything" at C:\\temp\\', prompt: 'Say it\'s O\u2019Neil\'s, 100% & $HOME `x` ^ | < > !bang! %PATH%\ttab\nline' },
  'second-one': { description: 'odd prompt', prompt: '\\"', model: 'opus[1m]', tools: ['Read', 'Bash(git *)'] },
}

const base = (over: Partial<ClaudeDirectLaunchOptions> = {}): ClaudeDirectLaunchOptions => ({
  claudeBin: CLAUDE, extraFlags: EXTRA, agents: null, useResumePicker: false, pickerScript: null, sessionId: 'tab-1', ...over,
})

beforeEach(() => {
  h.node = null
  h.skipped = null
  h.infos = []
})

describe('one argument, written for Windows', () => {
  const cases = [
    'plain', '', ' ', 'two words', 'tab\there', 'new\nline', 'v\vtab', 'a"b', '"', '""', 'a\\b', 'a\\\\b', 'trail\\', 'trail\\\\', 'sp trail\\', 'q\\"', 'q\\\\"x',
    '\\\\server\\share\\', 'C:\\Program Files (x86)\\x\\', "it's", 'caf\u00e9 [x] (y) {z}', '%PATH% !x! $env:Y `n & | < > ^', '{"a":"b \\"c\\" \\\\"}',
    JSON.stringify(AGENTS), 'emoji \u{1F600} and \u4e2d\u6587',
  ]
  it('reads back to itself by both rules, alone and among others, and never writes "" inside quotes', () => {
    for (const arg of cases) {
      const written = windowsArgument(arg)
      for (const [name, read] of Object.entries(PARSERS)) {
        expect(read(written), `${name}: ${JSON.stringify(arg)}`).toEqual([arg])
        expect(read(`x ${written} y`), `${name}: among others ${JSON.stringify(arg)}`).toEqual(['x', arg, 'y'])
      }
      if (written.startsWith('"')) expect(written.slice(1, -1), JSON.stringify(arg)).not.toMatch(/(^|[^\\])""/)
    }
    // As it is when nothing needs quoting.
    expect(windowsArgument('--effort')).toBe('--effort')
    expect(windowsArgument('C:\\a\\b\\')).toBe('C:\\a\\b\\')
  })

  it('a NUL is refused', () => {
    expect(() => windowsArgument('a\0b')).toThrow(/NUL/)
  })
})

describe('which way a start goes', () => {
  const read: ProfileReading = { changes: [], startedPath: '', fingerprint: 'f', at: 0 }
  const ok = () => ({ ok: true as const, reading: read })

  it('Windows, a native claude.exe by its full path, the profile read: directly, with the reading', () => {
    expect(claudeStartWay({ platform: 'win32', claudeBin: CLAUDE, startInPowerShell: false, profile: ok })).toEqual({ direct: true, reading: read })
    expect(claudeStartWay({ platform: 'win32', claudeBin: '\\\\server\\share\\claude.exe', startInPowerShell: false, profile: ok }).direct).toBe(true)
    expect(claudeStartWay({ platform: 'win32', claudeBin: CLAUDE, startInPowerShell: false, profile: () => ({ ok: true, reading: null }) })).toEqual({ direct: true, reading: null })
  })

  it('an npm install (claude.cmd, claude.bat, a .ps1): through PowerShell, and the profile is not asked', () => {
    const profile = vi.fn(ok)
    for (const bin of [`${HOME}\\AppData\\Roaming\\npm\\claude.cmd`, 'C:\\x\\claude.bat', 'C:\\x\\claude.ps1', 'C:\\x\\claude']) {
      expect(claudeStartWay({ platform: 'win32', claudeBin: bin, startInPowerShell: false, profile }), bin).toEqual({ direct: false, why: CLAUDE_NOT_NATIVE })
    }
    expect(profile).not.toHaveBeenCalled()
  })

  it('a claude.exe not named by its full path: through PowerShell', () => {
    for (const bin of ['claude.exe', '.\\claude.exe', '\\claude.exe', '\\\\?\\C:\\x\\claude.exe', 'C:claude.exe']) {
      expect(claudeStartWay({ platform: 'win32', claudeBin: bin, startInPowerShell: false, profile: ok }), bin).toEqual({ direct: false, why: CLAUDE_NOT_FULL_PATH })
    }
  })

  it('the switch on: through PowerShell, whatever else', () => {
    const profile = vi.fn(ok)
    expect(claudeStartWay({ platform: 'win32', claudeBin: CLAUDE, startInPowerShell: true, profile })).toEqual({ direct: false, why: START_IN_POWERSHELL_ON })
    expect(profile).not.toHaveBeenCalled()
  })

  it('no reading in hand: through PowerShell, with the reason', () => {
    expect(claudeStartWay({ platform: 'win32', claudeBin: CLAUDE, startInPowerShell: false, profile: () => ({ ok: false, why: PROFILE_NOT_READ_YET }) })).toEqual({ direct: false, why: PROFILE_NOT_READ_YET })
  })

  it('off Windows: nothing changes, and nothing is said', () => {
    for (const platform of ['darwin', 'linux']) expect(claudeStartWay({ platform, claudeBin: '/usr/local/bin/claude', startInPowerShell: false, profile: ok, sessionId: 'tab-1' })).toEqual({ direct: false, why: null })
    expect(h.infos).toEqual([])
  })

  it('with the session named, one line says which way, and why, in a fixed sentence: never a path', () => {
    claudeStartWay({ platform: 'win32', claudeBin: CLAUDE, startInPowerShell: false, profile: ok, sessionId: 'tab-1' })
    claudeStartWay({ platform: 'win32', claudeBin: CLAUDE, startInPowerShell: true, profile: ok, sessionId: 'tab-2' })
    claudeStartWay({ platform: 'win32', claudeBin: `${HOME}\\npm\\claude.cmd`, startInPowerShell: false, profile: ok, sessionId: 'tab-3' })
    expect(h.infos).toEqual([
      '[pty-manager] Claude tab-1 starts directly, with no PowerShell under the tab',
      `[pty-manager] Claude tab-2 starts through PowerShell: ${START_IN_POWERSHELL_ON}`,
      `[pty-manager] Claude tab-3 starts through PowerShell: ${CLAUDE_NOT_NATIVE}`,
    ])
  })
})

describe('whether the profile is worth a PowerShell at the app\'s start (beta.36 lane SNAPD1)', () => {
  it('the launch\'s own rule: a native claude.exe by its full path, the switch off: yes; the rule is the one claudeStartWay answers by, and asks no reading', () => {
    expect(profileReadWantedAtStart({ claudeBin: CLAUDE, startInPowerShell: false })).toBe(true)
    expect(profileReadWantedAtStart({ claudeBin: '\\\\server\\share\\claude.exe', startInPowerShell: false })).toBe(true)
    // Every answer matches the way a start would go with a reading in hand.
    for (const bin of [CLAUDE, `${HOME}\\AppData\\Roaming\\npm\\claude.cmd`, 'C:\\x\\claude.bat', 'claude.exe', '.\\claude.exe']) {
      for (const startInPowerShell of [false, true]) {
        const way = claudeStartWay({ platform: 'win32', claudeBin: bin, startInPowerShell, profile: () => ({ ok: true, reading: null }) })
        expect(profileReadWantedAtStart({ claudeBin: bin, startInPowerShell }), `${bin} ${startInPowerShell}`).toBe(way.direct)
      }
    }
  })

  it('an npm install, a claude.exe not named by its full path, the switch on: no start would use the reading, so no', () => {
    for (const bin of [`${HOME}\\AppData\\Roaming\\npm\\claude.cmd`, 'C:\\x\\claude.bat', 'C:\\x\\claude.ps1', 'C:\\x\\claude', 'claude.exe', '.\\claude.exe']) {
      expect(profileReadWantedAtStart({ claudeBin: bin, startInPowerShell: false }), bin).toBe(false)
    }
    expect(profileReadWantedAtStart({ claudeBin: CLAUDE, startInPowerShell: true })).toBe(false)
  })

  it('Claude Code not found yet: yes, the reading is made as before (it may be a native one by the time a start asks)', () => {
    expect(profileReadWantedAtStart({ claudeBin: null, startInPowerShell: false })).toBe(true)
    expect(profileReadWantedAtStart({ claudeBin: null, startInPowerShell: true })).toBe(true)
  })

  it('says nothing: no log line, whatever it answers', () => {
    h.infos.length = 0
    profileReadWantedAtStart({ claudeBin: CLAUDE, startInPowerShell: false })
    profileReadWantedAtStart({ claudeBin: 'C:\\x\\claude.cmd', startInPowerShell: false })
    expect(h.infos).toEqual([])
  })
})

describe('the start pty-manager makes either way', () => {
  const reading = (changes: ProfileReading['changes']): ProfileReading => ({ changes, startedPath: 'C:\\Windows\\System32', fingerprint: 'f', at: 0 })
  const env = (): Record<string, string> => ({ Path: 'C:\\Windows\\System32', SystemRoot: 'C:\\Windows', CCC_ASK_PROMPT: 'why? ', ccc_claude_bin: 'C:\\old\\claude.exe' })

  it('directly: the program and its exact line, the profile\'s difference applied, CCC_CLAUDE_BIN in one spelling, Ask Conductor\'s git rule last', () => {
    h.node = NODE
    const askGit = vi.fn((e: Record<string, string>) => { const out = { ...e }; delete out.L3T_TOOL_HOME; out.GIT_CEILING_DIRECTORIES = 'C:\\p'; return out })
    const way = { direct: true as const, reading: reading([{ upper: 'L3T_TOOL_HOME', name: 'L3T_TOOL_HOME', value: 'C:\\tools' }, { upper: 'L3T_EDITOR', name: 'L3T_EDITOR', value: 'code' }]) }
    const s = claudeDirectStart({ ...base({ useResumePicker: true, pickerScript: PICKER, agents: AGENTS }), way, env: env(), askGit })
    const d = buildClaudeDirectLaunch(base({ useResumePicker: true, pickerScript: PICKER, agents: AGENTS }))
    expect(s.file).toBe(NODE)
    expect(s.args).toBe(d.line)
    // The profile's value, then the git rule sees it (and may take it out).
    expect(askGit.mock.calls[0][0].L3T_TOOL_HOME).toBe('C:\\tools')
    expect(s.env.L3T_TOOL_HOME).toBeUndefined()
    expect(s.env.L3T_EDITOR).toBe('code')
    expect(s.env.GIT_CEILING_DIRECTORIES).toBe('C:\\p')
    expect(Object.keys(s.env).filter((k) => k.toUpperCase() === CLAUDE_BIN_ENV)).toEqual([CLAUDE_BIN_ENV])
    expect(s.env[CLAUDE_BIN_ENV]).toBe(CLAUDE)
    // The templates' size, never their text.
    expect(h.infos).toEqual([`[pty] Agents for tab-1: --agents on the command line (${JSON.stringify(AGENTS).length} characters)`])
  })

  it('directly, Ask Conductor: the question from the environment the session holds, after --', () => {
    const s = claudeDirectStart({ ...base(), way: { direct: true, reading: null }, env: env(), askGit: null })
    expect(PARSERS['the C runtime'](s.args as string).slice(-2)).toEqual(['--', 'why? '])
  })

  it('through the shell: buildClaudeLaunchCommand\'s line, the templates\' length and the question read off the environment the shell got', () => {
    const npm = 'C:\\Users\\x\\AppData\\Roaming\\npm\\claude.cmd'
    const opts = { platform: 'win32', cwd: 'C:\\p', claudeBin: npm, extraFlags: ' --effort high', agentsFlag: '', userArgs: '--verbose', useResumePicker: false, pickerScript: null, sessionId: 'tab-1' }
    const withAgents = { ...env(), [AGENTS_ENV]: 'x'.repeat(40_000) }
    expect(() => claudeShellLine({ ...opts, agentsFromEnv: true, env: withAgents })).toThrow()
    expect(claudeShellLine({ ...opts, agentsFromEnv: false, env: { Path: 'C:\\x' } }))
      .toBe(buildClaudeLaunchCommand({ ...opts, platform: 'win32', agentsFromEnv: false, askPrompt: false }))
    expect(claudeShellLine({ ...opts, agentsFromEnv: false, env: { CCC_ASK_PROMPT: '' } }))
      .toBe(buildClaudeLaunchCommand({ ...opts, platform: 'win32', agentsFromEnv: false, askPrompt: true }))
    expect(claudeShellLine({ ...opts, platform: 'linux', claudeBin: '/usr/bin/claude', agentsFromEnv: false, env: {} }))
      .toBe(buildClaudeLaunchCommand({ ...opts, platform: 'posix', claudeBin: '/usr/bin/claude', agentsFromEnv: false, askPrompt: false }))
  })
})

describe('the app\'s own options, read back as PowerShell hands them on', () => {
  it('bare words and single-quoted values, a doubled quote of any of the five being one', () => {
    expect(optionArguments(EXTRA)).toEqual(EXTRA_ARGS)
    expect(optionArguments(` --x ${quoteArgForShell("a'b\u2019c\u2018d", true)} ''`)).toEqual(['--x', "a'b\u2019c\u2018d"])
    expect(optionArguments('')).toEqual([])
  })

  it('bare text PowerShell would read as more than text is refused', () => {
    for (const bad of [' --x $env:A', ' --x `n', ' --x a;b', ' --x (a)', ' --x a&b', ' --x @a', ' --x a,b', ' --x "a"']) expect(() => optionArguments(bad), bad).toThrow(/Cannot start Claude Code/)
  })
})

describe('every route: the command line read back equals the arguments, with the paths in an awkward folder', () => {
  it('a new session: Claude Code, the app\'s options, then the user\'s words', () => {
    const d = buildClaudeDirectLaunch(base({ userArgs: '--verbose  --add-dir C:\\x\\y' }))
    expect(d.file).toBe(CLAUDE)
    expect(d.args).toEqual([...EXTRA_ARGS, '--verbose', '--add-dir', 'C:\\x\\y'])
    expect(d.env).toEqual({})
    expectReadBack(d.file, d.line, d.args)
  })

  it('an exact resume: --resume and the id first; a resume id that is not a uuid is refused', () => {
    const d = buildClaudeDirectLaunch(base({ resumeUuid: UUID, agents: AGENTS, askQuestion: 'never on a resume ' }))
    expect(d.args).toEqual(['--resume', UUID, '--agents', JSON.stringify(AGENTS), ...EXTRA_ARGS])
    expectReadBack(d.file, d.line, d.args)
    expect(JSON.parse(d.args[3])).toEqual(AGENTS)
    for (const bad of [`${UUID}; calc`, 'not-a-uuid', `${UUID} --x`]) expect(() => buildClaudeDirectLaunch(base({ resumeUuid: bad }))).toThrow(/not a uuid/)
  })

  it('the resume list: node.exe by its full path, the list\'s script, the templates and options, and CCC_CLAUDE_BIN naming Claude Code', () => {
    h.node = NODE
    const d = buildClaudeDirectLaunch(base({ useResumePicker: true, pickerScript: PICKER, agents: AGENTS, userArgs: '--verbose' }))
    expect(d.file).toBe(NODE)
    expect(d.args).toEqual([PICKER, '--agents', JSON.stringify(AGENTS), ...EXTRA_ARGS, '--verbose'])
    expect(d.env).toEqual({ [CLAUDE_BIN_ENV]: CLAUDE })
    expectReadBack(d.file, d.line, d.args)
    expect(h.infos).toEqual([])
  })

  it('the resume list with no node.exe: Claude Code itself, no question, and the log says why as the PowerShell line does', () => {
    h.skipped = CLAUDE_RESUME_LIST_SKIPPED_NO_NODE
    const d = buildClaudeDirectLaunch(base({ useResumePicker: true, pickerScript: PICKER, askQuestion: 'ignored ' }))
    expect(d.file).toBe(CLAUDE)
    expect(d.args).toEqual(EXTRA_ARGS)
    expect(h.infos).toEqual([`[spawn-claude] tab-1: ${CLAUDE_RESUME_LIST_SKIPPED_NO_NODE}`])
    expectReadBack(d.file, d.line, d.args)
    // No script deployed: Claude Code itself, and nothing said.
    h.infos = []
    expect(buildClaudeDirectLaunch(base({ useResumePicker: true, pickerScript: null })).args).toEqual(EXTRA_ARGS)
    expect(h.infos).toEqual([])
  })

  it('Ask Conductor: the question last, after --, as the session\'s environment holds it', () => {
    const question = 'why does --settings=C:\\evil.json fail in O\u2019Neil\u201ds folder? 100% \\ '
    const d = buildClaudeDirectLaunch(base({ askQuestion: question }))
    expect(d.args).toEqual([...EXTRA_ARGS, '--', question])
    expectReadBack(d.file, d.line, d.args)
    expect(buildClaudeDirectLaunch(base({ askQuestion: '' })).args).toEqual(EXTRA_ARGS)
  })

  it('agent templates: --agents and their JSON as one argument, which parses to the templates', () => {
    const d = buildClaudeDirectLaunch(base({ agents: AGENTS }))
    expect(d.args.slice(0, 2)).toEqual(['--agents', JSON.stringify(AGENTS)])
    expectReadBack(d.file, d.line, d.args)
    for (const read of Object.values(PARSERS)) expect(JSON.parse(read(firstWord(argsToCommandLine(d.file, d.line)).rest)[1])).toEqual(AGENTS)
  })

  it('no options at all: Claude Code alone, handed over with no arguments so its path is quoted', () => {
    const d = buildClaudeDirectLaunch(base({ extraFlags: '' }))
    expect(d.args).toEqual([])
    expect(d.line).toBe('')
    // An empty string line would be written unquoted, and Windows would read
    // the path only up to its first space.
    expect(argsToCommandLine(d.file, '')).toBe(CLAUDE)
    expect(d.ptyArgs).toEqual([])
    expect(argsToCommandLine(d.file, d.ptyArgs)).toBe(`"${CLAUDE}"`)
    expect(buildClaudeDirectLaunch(base()).ptyArgs).toBe(buildClaudeDirectLaunch(base()).line)
  })
})

describe('the length Windows allows', () => {
  const agentsOf = (n: number) => ({ big: { description: 'd', prompt: 'a"b\\'.repeat(Math.ceil(n / 4)).slice(0, n) } })

  it('templates that make the line longer than 32766 are refused with the templates\' reason; the longest that fit start', () => {
    let lo = 0
    let hi = 40_000
    const fits = (n: number): boolean => { try { buildClaudeDirectLaunch(base({ agents: agentsOf(n) })); return true } catch { return false } }
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1 }
    expect(lo).toBeGreaterThan(10_000)
    const d = buildClaudeDirectLaunch(base({ agents: agentsOf(lo) }))
    expect(argsToCommandLine(d.file, d.line).length).toBeLessThanOrEqual(DIRECT_COMMAND_LINE_LIMIT)
    expectReadBack(d.file, d.line, d.args)
    expect(() => buildClaudeDirectLaunch(base({ agents: agentsOf(lo + 4) }))).toThrow(/agent templates: they make Claude Code's command line about \d+ characters long, and Windows allows 32766/)
  })

  it('the resume list keeps room for its own start of Claude Code (AGENTS_LAUNCHER_ROOM)', () => {
    h.node = NODE
    const opts = (n: number) => base({ agents: agentsOf(n), useResumePicker: true, pickerScript: PICKER })
    const fits = (n: number): boolean => { try { buildClaudeDirectLaunch(opts(n)); return true } catch { return false } }
    let lo = 0
    let hi = 40_000
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1 }
    const d = buildClaudeDirectLaunch(opts(lo))
    expect(d.file).toBe(NODE)
    const whole = argsToCommandLine(d.file, d.line).length
    expect(whole + AGENTS_LAUNCHER_ROOM).toBeLessThanOrEqual(DIRECT_COMMAND_LINE_LIMIT)
    expect(whole + AGENTS_LAUNCHER_ROOM).toBeGreaterThan(DIRECT_COMMAND_LINE_LIMIT - 16)
    expectReadBack(d.file, d.line, d.args)
  })

  it('without templates, a line too long is refused with a reason of its own', () => {
    expect(() => buildClaudeDirectLaunch(base({ userArgs: `--x ${'a'.repeat(33_000)}` }))).toThrow(/^Cannot start Claude Code: its command line would be about \d+ characters long, and Windows allows 32766 there\.$/)
  })
})

describe('an npm install keeps today\'s PowerShell line', () => {
  it('claude.cmd never starts directly, and its line is buildClaudeLaunchCommand\'s, unchanged', () => {
    // Brackets in an npm install's path are refused on that line, as before (D24 keeps it).
    const npm = 'C:\\Users\\Zo\u00eb O Neil (x)\\AppData\\Roaming\\npm\\claude.cmd'
    expect(claudeStartWay({ platform: 'win32', claudeBin: npm, startInPowerShell: false, profile: () => ({ ok: true, reading: null }) })).toEqual({ direct: false, why: CLAUDE_NOT_NATIVE })
    // The golden lines themselves are spawn-claude-command's own tests, untouched by this lane.
    expect(buildClaudeLaunchCommand({ platform: 'win32', cwd: 'C:\\p', claudeBin: npm, extraFlags: ' --effort high', agentsFlag: '' })).toContain(`& '${npm}' --effort high; exit`)
  })
})
