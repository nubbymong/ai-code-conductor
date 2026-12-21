// HOST QUARANTINE: starts real processes (node as the stand-in program, and tasklist.exe or ps to name a parent). [CI] only -- never run on the owner's machine.
// 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1), CI conformance: does the real
// Claude Code CLI start a command hook that names a program and a list of
// arguments (`command` and `args`, no shell), as the app writes the helper's
// hook mode for a Claude Code at HOOK_ARGS_MIN_CLAUDE or later (helper-hook-commands.ts
// helperHookEntry)?
//
// claude-cli-conformance.test.ts writes a settings file with the app's own
// entries (nine kinds, the program a copy of this process's node named for the
// helper, in a folder whose name holds a space, an accent, an apostrophe, $ and
// %), runs one tool call of the CLI against the stand-in model
// (helper/probes/p20-model-stand-in.cjs), and reads what the program was given:
// the RECORDER below is the program's script, and it writes, for each event it
// is started for, the arguments it was given, the event on its input, its
// program and its parent (the process that started it, by pid and name).
// The judgement (hookProgramProblems) is PURE and tried on records written by
// hand (hook-program-lib.test.ts).
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import fs from 'node:fs'
import path from 'node:path'

/** What the recorder wrote for one start. */
export interface HookRecord {
  /** `hook_event_name` of the input, `unknown` when it could not be read. */
  event: string
  /** The arguments after the script's own: what the helper would be given. */
  args: string[]
  /** The program the process ran (process.execPath). */
  execPath: string
  /** The pid of the process that started it, and that process's name. */
  ppid: number
  parent: string
  /** The input as it arrived (at most 20000 characters). */
  stdin: string
}

/** The recorder's script, writing one JSON file per start into `recordDir`:
 *  reads its input to the end, always exits 0 (as the helper's hook mode does:
 *  a hook that exits 2 refuses a tool call), and prints nothing, except that
 *  with `promptLine` it prints that one line for a UserPromptSubmit and for no
 *  other event (as the helper's hook mode prints the context it hands over:
 *  hook-handover-lib.ts). Its one lookup of the parent's name starts a system
 *  program with a constant argument list and no shell. */
export function hookRecorderSource(recordDir: string, promptLine?: string): string {
  return [
    "'use strict'",
    "const fs = require('fs')",
    "const path = require('path')",
    "const cp = require('child_process')",
    `const DIR = ${JSON.stringify(recordDir)}`,
    `const PROMPT_LINE = ${JSON.stringify(promptLine ?? '')}`,
    'function nameOf(pid) {',
    '  try {',
    "    if (process.platform === 'linux') return fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim()",
    "    if (process.platform === 'darwin') return path.basename(cp.execFileSync('/bin/ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8', timeout: 8000 }).trim())",
    "    if (process.platform === 'win32') {",
    "      const t = cp.execFileSync(path.join(process.env.SystemRoot || 'C:\\\\Windows', 'System32', 'tasklist.exe'), ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 8000, windowsHide: true })",
    "      const m = /^\"([^\"]+)\"/.exec(t.trim())",
    "      return m ? m[1] : 'unknown: ' + t.trim().slice(0, 60)",
    '    }',
    '  } catch (e) {',
    "    return 'unknown: ' + String((e && e.message) || e).slice(0, 80)",
    '  }',
    "  return 'unknown: ' + process.platform",
    '}',
    "let input = ''",
    'let done = false',
    'function finish() {',
    '  if (done) return',
    '  done = true',
    "  let event = 'unknown'",
    "  try { const j = JSON.parse(input); if (j && typeof j.hook_event_name === 'string') event = j.hook_event_name } catch (e) { /* not JSON: recorded as it is */ }",
    '  const rec = { event, args: process.argv.slice(2), execPath: process.execPath, ppid: process.ppid, parent: nameOf(process.ppid), stdin: input.slice(0, 20000) }',
    "  try { fs.writeFileSync(path.join(DIR, Date.now() + '-' + process.pid + '-' + event.replace(/[^A-Za-z0-9_-]/g, '_') + '.json'), JSON.stringify(rec)) } catch (e) { /* the test finds no record */ }",
    "  if (PROMPT_LINE && event === 'UserPromptSubmit') {",
    '    setTimeout(() => process.exit(0), 3000)',
    '    process.stdout.write(PROMPT_LINE, () => process.exit(0))',
    '    return',
    '  }',
    '  process.exit(0)',
    '}',
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', (d) => { input += d })",
    "process.stdin.on('end', finish)",
    "process.stdin.on('error', finish)",
    'setTimeout(finish, 5000)',
    '',
  ].join('\n')
}

const isRecord = (r: unknown): r is HookRecord => {
  const o = r as Partial<HookRecord> | null
  return !!o && typeof o === 'object' && typeof o.event === 'string' && Array.isArray(o.args) && o.args.every((a) => typeof a === 'string')
    && typeof o.execPath === 'string' && typeof o.ppid === 'number' && typeof o.parent === 'string' && typeof o.stdin === 'string'
}

/** The records in `dir`, in the order they were written; none for a folder that is not there. */
export function readHookRecords(dir: string): HookRecord[] {
  let names: string[]
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort() } catch { return [] }
  const out: HookRecord[] = []
  for (const n of names) {
    try {
      const r: unknown = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))
      if (isRecord(r)) out.push(r)
    } catch { /* not a record */ }
  }
  return out
}

/** Whether a process name is a shell a hook command string would go through. */
export function isShellName(name: string): boolean {
  return /^(?:-?(?:ba|z|da|k|fi|a|tc|c)?sh|cmd|powershell|pwsh|busybox|git-bash)(?:\.exe)?$/i.test(name)
}

const CLI_NAME = /^(?:claude|node|bun)(?:\.exe)?$/i

function samePath(a: string, b: string): boolean {
  const real = (p: string): string => { try { return fs.realpathSync.native(p) } catch { return p } }
  const norm = (p: string): string => (process.platform === 'win32' ? real(p).toLowerCase() : real(p))
  return norm(a) === norm(b)
}

/**
 * What is wrong with what the CLI did, as sentences; none: it started the named
 * program itself, with exactly the arguments written, for the stand-in's tool
 * call (`Read`) before and after it, through no shell. `cliPid` is the pid the
 * test started the CLI with (a parent named claude, node or bun is the CLI too:
 * a CLI that is a launcher has a child that does the work).
 */
export function hookProgramProblems(records: readonly HookRecord[], expected: { args: readonly string[]; program: string; cliPid: number | undefined }): string[] {
  const problems: string[] = []
  if (records.length === 0) return ['no hook event reached the program']
  const want = JSON.stringify(expected.args)
  for (const r of records) {
    const at = `the ${r.event} event`
    if (JSON.stringify(r.args) !== want) problems.push(`${at}: the program was given the arguments ${JSON.stringify(r.args)}, not ${want}`)
    if (!samePath(r.execPath, expected.program)) problems.push(`${at}: the program that ran is ${r.execPath}, not the one named (${expected.program})`)
    let input: unknown = null
    try { input = JSON.parse(r.stdin) } catch { input = null }
    const named = input && typeof input === 'object' ? (input as Record<string, unknown>) : null
    if (!named) problems.push(`${at}: the input was not JSON`)
    else {
      if (named.hook_event_name !== r.event) problems.push(`${at}: the input says ${String(named.hook_event_name)}`)
      if ((r.event === 'PreToolUse' || r.event === 'PostToolUse') && named.tool_name !== 'Read') problems.push(`${at}: the input names the tool ${String(named.tool_name)}, not Read`)
    }
    if (r.parent.startsWith('unknown')) problems.push(`${at}: the parent's name was not read (${r.parent})`)
    else {
      if (isShellName(r.parent)) problems.push(`${at}: a shell (${r.parent}) started the program`)
      if (r.ppid !== expected.cliPid && !CLI_NAME.test(r.parent)) problems.push(`${at}: the parent (${r.parent}, pid ${r.ppid}) is not the CLI`)
    }
  }
  for (const kind of ['PreToolUse', 'PostToolUse']) {
    if (!records.some((r) => r.event === kind)) problems.push(`the ${kind} event did not reach the program`)
  }
  return problems
}
