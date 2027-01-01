// beta.32 lane L3, plan section 5, the held path: a direct
// start held by the session helper. pty-manager hands spawnAgentPty the
// program and node-pty's arguments (buildClaudeDirectLaunch ptyArgs); the
// session helper's manager turns them into the launch frame (manager.ts
// agentSpec, called here as it is, on a Windows manager). For every route,
// with paths in a folder holding a space, an accent, an apostrophe and
// brackets: the frame carries ONE program, alone in argv, and the exact
// command line node-pty would have written (nodePtyCommandLine), which reads
// back to the program and the arguments; the holder takes it (protocol.ts
// checkLaunch, as the app checks before a holder starts). A start with no
// arguments at all goes as an argument list of the program alone, with no
// line. Pure: no process and no helper start. Mutations to prove this can
// fail: hand the helper an empty string line; quote the line twice.
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'

vi.mock('node-pty', () => ({ spawn: vi.fn() }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))
vi.mock('../../../src/main/providers/claude/launch-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/providers/claude/launch-command')>()
  return { ...actual, pickerNodeFor: () => ({ node: 'C:\\Program Files\\nodejs\\node.exe', skipped: null }) }
})

import { buildClaudeDirectLaunch, type ClaudeDirectLaunchOptions } from '../../../src/main/providers/claude/direct-launch'
import { quoteArgForShell } from '../../../src/main/providers/claude/launch-command'
import { SessionHelperManager, nodePtyCommandLine } from '../../../src/main/session-helper/manager'
import { checkLaunch, type LaunchSpec } from '../../../src/main/session-helper/protocol'

const HOME = "C:\\Users\\Zo\u00eb O'Neil (x) [dev] O\u2019Brien"
const CLAUDE = `${HOME}\\.local\\bin\\claude.exe`
const SETTINGS = `${HOME}\\AppData\\Roaming\\app\\settings-abc.json`
const PLUGIN = `${HOME}\\AppData\\Roaming\\app\\canvas plugin\\`
const PICKER = `${HOME}\\AppData\\Roaming\\app\\scripts\\resume-picker.js`
const FOLDER = `${HOME}\\My Work [x]`
const AGENTS = { reviewer: { description: 'Reviews "everything" at C:\\temp\\', prompt: `It's O\u2019Neil's: 100% & $HOME ^ | < > !bang! %PATH%\nline \\"q\\\\"` } }
const EXTRA = ` --effort high --model ${quoteArgForShell('opus[1m]', true)} --settings ${quoteArgForShell(SETTINGS, true)} --plugin-dir ${quoteArgForShell(PLUGIN, true)}`
const base = (over: Partial<ClaudeDirectLaunchOptions> = {}): ClaudeDirectLaunchOptions => ({ claudeBin: CLAUDE, extraFlags: EXTRA, agents: null, useResumePicker: false, pickerScript: null, sessionId: 'tab-1', ...over })

/** The Windows manager's own frame builder, as spawnAgentPty calls it. */
const manager = Object.assign(Object.create(SessionHelperManager.prototype), { os: 'windows' }) as unknown as {
  agentSpec: (file: string, args: string | string[], opts: { cwd: string; env: Record<string, string>; cols: number; rows: number; name: string }) => LaunchSpec
}
const frameOf = (file: string, args: string | string[]): LaunchSpec =>
  manager.agentSpec(file, args, { cwd: FOLDER, env: { SystemRoot: 'C:\\Windows' }, cols: 120, rows: 30, name: 'xterm-256color' })

/** CommandLineToArgvW's reading (claude-direct-launch.test.ts has the model, and the real reader on Windows in claude-direct-launch-windows.test.ts). */
function argvOf(line: string): string[] {
  const BS = '\\'
  let i = 0
  const n = line.length
  let program = ''
  if (line[0] === '"') { const end = line.indexOf('"', 1); program = line.slice(1, end); i = end + 1 } else { while (i < n && line[i] !== ' ' && line[i] !== '\t') program += line[i++] }
  const out = [program]
  for (;;) {
    while (i < n && (line[i] === ' ' || line[i] === '\t')) i++
    if (i >= n) break
    let arg = ''
    let quoted = false
    for (;;) {
      let slashes = 0
      while (i < n && line[i] === BS) { slashes++; i++ }
      let copy = true
      if (i < n && line[i] === '"') {
        if (slashes % 2 === 0) {
          if (quoted && line[i + 1] === '"') { i++; quoted = false } else { copy = false; quoted = !quoted }
        }
        slashes = Math.floor(slashes / 2)
      }
      arg += BS.repeat(slashes)
      if (i >= n || (!quoted && (line[i] === ' ' || line[i] === '\t'))) break
      if (copy) arg += line[i]
      i++
    }
    out.push(arg)
  }
  return out
}

const { argsToCommandLine } = createRequire(import.meta.url)('node-pty/lib/windowsPtyAgent.js') as { argsToCommandLine: (f: string, a: string | string[]) => string }

describe('a direct start held by the session helper: the launch frame', () => {
  it.each<[string, ClaudeDirectLaunchOptions]>([
    ['a new session, with the user\'s words', base({ userArgs: '--verbose --add-dir C:\\x\\y\\' })],
    ['an exact resume, with templates', base({ resumeUuid: '0123abcd-4567-89ab-cdef-0123456789ab', agents: AGENTS })],
    ['the resume list, with templates', base({ useResumePicker: true, pickerScript: PICKER, agents: AGENTS })],
    ['Ask Conductor', base({ askQuestion: `why does O\u2019Neil's [x] fail? 100% \\ ` })],
  ])('%s: one program alone in argv, the exact line node-pty would write, which reads back; the holder takes it', (_name, opts) => {
    const d = buildClaudeDirectLaunch(opts)
    const frame = frameOf(d.file, d.ptyArgs)
    expect(frame.argv).toEqual([d.file])
    expect(frame.line).toBe(nodePtyCommandLine(d.file, d.line))
    expect(frame.line).toBe(argsToCommandLine(d.file, d.ptyArgs))
    expect(argvOf(frame.line!)).toEqual([d.file, ...d.args])
    expect(frame.cwd).toBe(FOLDER)
    expect(checkLaunch(frame, 'windows')).toBeNull()
  })

  it('no arguments at all: the program alone as an argument list, with no line', () => {
    const d = buildClaudeDirectLaunch(base({ extraFlags: '' }))
    expect(d.ptyArgs).toEqual([])
    const frame = frameOf(d.file, d.ptyArgs)
    expect(frame.argv).toEqual([CLAUDE])
    expect(frame.line).toBeUndefined()
    expect(checkLaunch(frame, 'windows')).toBeNull()
  })

  it('templates far over 8192 characters still go: the line is one field, not an argument', () => {
    const big = { reviewer: { description: 'd', prompt: 'x'.repeat(20_000) } }
    const d = buildClaudeDirectLaunch(base({ agents: big }))
    const frame = frameOf(d.file, d.ptyArgs)
    expect(frame.line!.length).toBeGreaterThan(20_000)
    expect(checkLaunch(frame, 'windows')).toBeNull()
  })
})
