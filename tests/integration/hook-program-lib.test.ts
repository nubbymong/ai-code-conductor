// HOST QUARANTINE: starts real processes (node as the stand-in program, and tasklist.exe or ps to name a parent). [CI] only -- never run on the owner's machine.
// 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1): the pure parts of the CI case
// that starts the real Claude Code CLI with the hook mode as a program and its
// arguments (hook-program-lib.ts). Nothing here starts a CLI: the recorder is
// run once on this process's own node, as a hook program would be, and the
// judgement is tried on records written by hand.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterEach, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hookRecorderSource, readHookRecords, hookProgramProblems, isShellName, type HookRecord } from './hook-program-lib'
import { HANDOVER_MARKER, handOverLine } from './hook-handover-lib'

const ARGS = ['hook', '--store', "/tmp/Zoë O'Brien $x %y%/store", '--session', 'agconf0123456789abcdef']
const PROGRAM = process.execPath

function record(over: Partial<HookRecord> = {}): HookRecord {
  return { event: 'PreToolUse', args: ARGS, execPath: PROGRAM, ppid: 4242, parent: 'claude', stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Read' }), ...over }
}
const good = (): HookRecord[] => [record(), record({ event: 'PostToolUse', stdin: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Read' }) })]
const expected = { args: ARGS, program: PROGRAM, cliPid: 4242 }

let dirs: string[] = []
afterEach(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); dirs = [] })
const scratch = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-hook-program-lib-')); dirs.push(d); return d }

describe('the hook recorder (the program the CLI starts)', () => {
  it('writes the arguments it was started with, the event it read on its input, its own program and its parent, one file a run, and exits 0 with nothing printed', () => {
    const dir = scratch()
    const script = path.join(dir, 'rec.cjs')
    const records = path.join(dir, 'records')
    fs.mkdirSync(records)
    fs.writeFileSync(script, hookRecorderSource(records))
    const input = JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: 'x' } })
    const r = spawnSync(PROGRAM, [script, ...ARGS], { input, encoding: 'utf8', windowsHide: true, shell: false, timeout: 30_000 })
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
    expect(r.stderr).toBe('')
    const got = readHookRecords(records)
    expect(got).toHaveLength(1)
    expect(got[0].event).toBe('PostToolUse')
    expect(got[0].args).toEqual(ARGS)
    expect(got[0].execPath).toBe(PROGRAM)
    expect(got[0].ppid).toBe(process.pid)
    expect(JSON.parse(got[0].stdin)).toMatchObject({ hook_event_name: 'PostToolUse', tool_name: 'Read' })
    expect(typeof got[0].parent).toBe('string')
    expect(got[0].parent.startsWith('unknown')).toBe(false)
    // A second run is a second file.
    spawnSync(PROGRAM, [script, ...ARGS], { input: JSON.stringify({ hook_event_name: 'Stop' }), encoding: 'utf8', windowsHide: true, shell: false, timeout: 30_000 })
    expect(readHookRecords(records).map((x) => x.event).sort()).toEqual(['PostToolUse', 'Stop'])
  })

  it('an input that is not JSON is still recorded, with the event named unknown', () => {
    const dir = scratch()
    const script = path.join(dir, 'rec.cjs')
    const records = path.join(dir, 'records')
    fs.mkdirSync(records)
    fs.writeFileSync(script, hookRecorderSource(records))
    spawnSync(PROGRAM, [script, ...ARGS], { input: 'not json', encoding: 'utf8', windowsHide: true, shell: false, timeout: 30_000 })
    expect(readHookRecords(records).map((x) => [x.event, x.stdin])).toEqual([['unknown', 'not json']])
  })

  // Review finding (HOOK40 PR 1, promise P8): the recorder printed nothing in any form, so nothing showed that the CLI reads what a program prints.
  it('prints the line it was given for a UserPromptSubmit and nothing for any other event, always exits 0, and records them all', () => {
    const dir = scratch()
    const script = path.join(dir, 'rec.cjs')
    const records = path.join(dir, 'records')
    fs.mkdirSync(records)
    const line = handOverLine(HANDOVER_MARKER)
    fs.writeFileSync(script, hookRecorderSource(records, line))
    const run = (event: string) => spawnSync(PROGRAM, [script, ...ARGS], { input: JSON.stringify({ hook_event_name: event }), encoding: 'utf8', windowsHide: true, shell: false, timeout: 30_000 })
    const prompt = run('UserPromptSubmit')
    expect(prompt.status).toBe(0)
    expect(prompt.stdout).toBe(line)
    expect(prompt.stderr).toBe('')
    for (const event of ['PreToolUse', 'PostToolUse', 'Stop', 'SessionStart']) {
      const r = run(event)
      expect([event, r.status, r.stdout, r.stderr]).toEqual([event, 0, '', ''])
    }
    expect(readHookRecords(records).map((x) => x.event).sort()).toEqual(['PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit'])
  })

  it('prints nothing for a prompt when it was given no line', () => {
    const dir = scratch()
    const script = path.join(dir, 'rec.cjs')
    const records = path.join(dir, 'records')
    fs.mkdirSync(records)
    fs.writeFileSync(script, hookRecorderSource(records))
    const r = spawnSync(PROGRAM, [script, ...ARGS], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit' }), encoding: 'utf8', windowsHide: true, shell: false, timeout: 30_000 })
    expect([r.status, r.stdout]).toEqual([0, ''])
  })

  it('the script names the folder it writes to, and starts nothing else but the one lookup of its parent\'s name', () => {
    const src = hookRecorderSource('/tmp/r x/"q"')
    expect(src).toContain(JSON.stringify('/tmp/r x/"q"'))
    expect(src.match(/execFileSync\(/g)).toHaveLength(2)
    expect(src).not.toMatch(/\bspawn\(|(?<!\.)\bexec\(|shell: true/)
  })

  it('a folder that does not exist reads as no records, and a record that is not one is left out', () => {
    const dir = scratch()
    expect(readHookRecords(path.join(dir, 'nope'))).toEqual([])
    fs.writeFileSync(path.join(dir, 'a.json'), 'not json')
    fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ event: 7 }))
    fs.writeFileSync(path.join(dir, 'c.txt'), JSON.stringify(record()))
    expect(readHookRecords(dir)).toEqual([])
    fs.writeFileSync(path.join(dir, 'd.json'), JSON.stringify(record()))
    expect(readHookRecords(dir)).toEqual([record()])
  })
})

describe('what is a shell', () => {
  it('the shells a hook command string would go through', () => {
    for (const n of ['bash', 'bash.exe', 'sh', 'dash', 'zsh', '-zsh', 'ksh', 'fish', 'cmd.exe', 'CMD.EXE', 'powershell.exe', 'pwsh', 'pwsh.exe', 'busybox', 'git-bash.exe', 'sh.exe']) expect(isShellName(n), n).toBe(true)
  })
  it('the CLI and its runtimes are not', () => {
    for (const n of ['claude', 'claude.exe', 'node', 'node.exe', 'bun', 'bun.exe', 'Claude Code', 'conhost.exe', '']) expect(isShellName(n), n).toBe(false)
  })
})

describe('the verdict on what the CLI did', () => {
  it('a CLI that started the program itself, with the arguments as written, for the tool call\'s two events: no problem', () => {
    expect(hookProgramProblems(good(), expected)).toEqual([])
  })

  it('the parent is the CLI by its pid, or by a name that is the CLI\'s or its runtime\'s', () => {
    expect(hookProgramProblems(good().map((r) => ({ ...r, ppid: 7, parent: 'node.exe' })), expected)).toEqual([])
    expect(hookProgramProblems(good().map((r) => ({ ...r, ppid: 4242, parent: 'something-else' })), expected)).toEqual([])
    expect(hookProgramProblems(good().map((r) => ({ ...r, ppid: 7, parent: 'Claude.exe' })), expected)).toEqual([])
    expect(hookProgramProblems(good().map((r) => ({ ...r, ppid: 7, parent: 'something-else' })), expected).join('\n')).toMatch(/not the CLI/)
  })

  // Mutation to prove this can fail: ignore the parent's name.
  it('a shell between the CLI and the program is a problem, however the pid reads', () => {
    for (const parent of ['bash', 'bash.exe', 'sh', 'cmd.exe', 'powershell.exe']) {
      const problems = hookProgramProblems(good().map((r) => ({ ...r, parent })), expected)
      expect(problems.join('\n'), parent).toMatch(/a shell/)
    }
  })

  it('a parent whose name could not be read is a problem (it would hide a shell)', () => {
    expect(hookProgramProblems(good().map((r) => ({ ...r, parent: 'unknown: nope' })), expected).join('\n')).toMatch(/not read/)
  })

  // Mutation to prove this can fail: compare the arguments loosely, or not at all.
  it('arguments that differ in any way are a problem: one less, one more, changed, quoted, split at the space, reordered', () => {
    const variants: string[][] = [
      ARGS.slice(1), [...ARGS, 'extra'], ['hook', '--store', ARGS[2].replace('Zoë', 'Zoe'), ...ARGS.slice(3)],
      ['hook', '--store', `"${ARGS[2]}"`, ...ARGS.slice(3)], ['hook', '--store', ...ARGS[2].split(' '), ...ARGS.slice(3)],
      ['--store', ARGS[2], 'hook', '--session', ARGS[4]], ['hook', '--store', ARGS[2].replace('$x', ''), ...ARGS.slice(3)], ['hook', '--store', ARGS[2].replace('%y%', ''), ...ARGS.slice(3)],
    ]
    for (const args of variants) expect(hookProgramProblems(good().map((r) => ({ ...r, args })), expected).join('\n'), JSON.stringify(args)).toMatch(/arguments/)
  })

  it('a program that is not the one named is a problem (the path compared as the system names it, case aside on Windows)', () => {
    expect(hookProgramProblems(good().map((r) => ({ ...r, execPath: '/somewhere/else/node' })), expected).join('\n')).toMatch(/program/)
  })

  it('the event on the input: it must be the one the file says, and a tool call\'s must name the tool the stand-in asked for', () => {
    expect(hookProgramProblems([record({ stdin: JSON.stringify({ hook_event_name: 'Stop' }) }), good()[1]], expected).join('\n')).toMatch(/PreToolUse.*Stop|input/)
    expect(hookProgramProblems([record({ stdin: 'not json' }), good()[1]], expected).join('\n')).toMatch(/input/)
    expect(hookProgramProblems([record({ stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }) }), good()[1]], expected).join('\n')).toMatch(/Read/)
  })

  it('both events of the tool call must have reached the program: none, or one of them, is a problem', () => {
    expect(hookProgramProblems([], expected).join('\n')).toMatch(/no hook event/)
    expect(hookProgramProblems([good()[0]], expected).join('\n')).toMatch(/PostToolUse/)
    expect(hookProgramProblems([good()[1]], expected).join('\n')).toMatch(/PreToolUse/)
  })
})
