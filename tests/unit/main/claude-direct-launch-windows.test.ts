// HOST QUARANTINE: starts real processes (node.exe, and Windows PowerShell 5.1 whose Add-Type runs csc.exe). [CI] only -- never run on the owner's machine.
// beta.32 lane L3, plan A1: the command line a direct start
// builds, read back by the real readers. node.exe (the C runtime's rule, the
// resume list's program) and CommandLineToArgvW (called from Windows
// PowerShell through Add-Type) are each handed the whole command line as
// node-pty would write it, and each gives back exactly the program and the
// arguments on every route (new, exact resume, the resume list, Ask
// Conductor, agent templates with quotes and backslashes, the user's words),
// with paths in a folder holding a space, an accent, an apostrophe and
// brackets, a trailing backslash among them. No Claude Code, no app, no
// network; every process gets a fresh environment (isolatedProbeEnv).
// Windows only. Pure models of the same readers: claude-direct-launch.test.ts.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterAll, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

vi.mock('../../../src/main/providers/claude/launch-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/providers/claude/launch-command')>()
  // The resume list's node.exe: the node that runs this test.
  return { ...actual, pickerNodeFor: () => ({ node: process.execPath, skipped: null }) }
})

import { buildClaudeDirectLaunch, type ClaudeDirectLaunchOptions } from '../../../src/main/providers/claude/direct-launch'
import { quoteArgForShell } from '../../../src/main/providers/claude/launch-command'
import { isolatedProbeEnv } from '../../helpers/home-guard-core.mjs'

const BS = String.fromCharCode(92)
const SYSROOT = process.env.SystemRoot || process.env.SYSTEMROOT || `C:${BS}Windows`
const POWERSHELL = path.join(SYSROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const onWindows = process.platform === 'win32' && fs.existsSync(POWERSHELL)
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-direct-argv-'))
afterAll(() => { fs.rmSync(ROOT, { recursive: true, force: true }) })
const { argsToCommandLine } = createRequire(import.meta.url)('node-pty/lib/windowsPtyAgent.js') as { argsToCommandLine: (f: string, a: string | string[]) => string }

const HOME = `C:${BS}Users${BS}Zo\u00eb O'Neil (x) [dev] O\u2019Brien`
const CLAUDE = `${HOME}${BS}.local${BS}bin${BS}claude.exe`
const SETTINGS = `${HOME}${BS}AppData${BS}Roaming${BS}app${BS}settings-abc.json`
const PLUGIN = `${HOME}${BS}AppData${BS}Roaming${BS}app${BS}canvas plugin${BS}`
const PICKER = `${HOME}${BS}AppData${BS}Roaming${BS}app${BS}scripts${BS}resume-picker.js`
const EXTRA = ` --effort high --model ${quoteArgForShell('opus[1m]', true)} --settings ${quoteArgForShell(SETTINGS, true)} --plugin-dir ${quoteArgForShell(PLUGIN, true)}`
const AGENTS = { reviewer: { description: `Reviews "everything" at C:${BS}temp${BS}`, prompt: `It's O\u2019Neil's: 100% & $HOME \`x\` ^ | < > !bang! %PATH%\ttab\nline ${BS}"q${BS}${BS}"` } }
const base = (over: Partial<ClaudeDirectLaunchOptions> = {}): ClaudeDirectLaunchOptions => ({ claudeBin: CLAUDE, extraFlags: EXTRA, agents: null, useResumePicker: false, pickerScript: null, ...over })

const ROUTES: Array<[string, ClaudeDirectLaunchOptions]> = [
  ['new, with the user\'s words', base({ userArgs: '--verbose --add-dir C:\\x\\y\\' })],
  ['an exact resume, with templates', base({ resumeUuid: '0123abcd-4567-89ab-cdef-0123456789ab', agents: AGENTS })],
  ['the resume list, with templates', base({ useResumePicker: true, pickerScript: PICKER, agents: AGENTS })],
  ['Ask Conductor', base({ askQuestion: `why does --settings=C:${BS}evil.json fail in O\u2019Neil\u201ds [x] folder? 100% ${BS} ` })],
]

/** node.exe's argv for this whole command line (the C runtime's rule): a
 *  script that prints them, the script's path and the line after it. */
function nodeReads(line: string): string[] {
  const script = path.join(ROOT, "print argv O'k.cjs")
  fs.writeFileSync(script, "process.stdout.write(Buffer.from(JSON.stringify(process.argv.slice(2))).toString('base64'))\n")
  const quoted = (s: string) => `"${s}"`
  // No module the probe guard would load into this node: the script reads and writes no file.
  const env = isolatedProbeEnv(path.join(ROOT, 'home'))
  delete env.NODE_OPTIONS
  const r = spawnSync(process.execPath, [`${quoted(script)}${line === '' ? '' : ` ${line}`}`], {
    argv0: quoted(process.execPath), windowsVerbatimArguments: true, env, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  })
  expect(r.status, r.stderr).toBe(0)
  return JSON.parse(Buffer.from(r.stdout, 'base64').toString('utf8')) as string[]
}

/** CommandLineToArgvW's reading of a whole command line, the program first. */
function shellReads(whole: string): string[] {
  // Named with its module: a bare name sends Windows PowerShell 5.1 through every module of the runner first.
  const script = [
    "Microsoft.PowerShell.Utility\\Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class CccArgv { [DllImport(\"shell32.dll\", SetLastError = true)] static extern IntPtr CommandLineToArgvW([MarshalAs(UnmanagedType.LPWStr)] string line, out int n); [DllImport(\"kernel32.dll\")] static extern IntPtr LocalFree(IntPtr p); public static string[] Split(string line) { int n; IntPtr p = CommandLineToArgvW(line, out n); var a = new string[n]; for (int i = 0; i < n; i++) a[i] = Marshal.PtrToStringUni(Marshal.ReadIntPtr(p, i * IntPtr.Size)); LocalFree(p); return a; } }'",
    '$line = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CCC_TEST_LINE))',
    "[Console]::Out.Write((([CccArgv]::Split($line)) | ForEach-Object { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($_)) }) -join ';')",
  ].join('\n')
  const env = { ...isolatedProbeEnv(path.join(ROOT, 'home-ps')), CCC_TEST_LINE: Buffer.from(whole, 'utf8').toString('base64') }
  const r = spawnSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env, encoding: 'utf8', timeout: 120_000, windowsHide: true })
  expect(r.status, r.stderr).toBe(0)
  return r.stdout.trim() === '' ? [] : r.stdout.trim().split(';').map((b) => Buffer.from(b, 'base64').toString('utf8'))
}

describe.skipIf(!onWindows)('a direct start\'s command line, read back by the real readers', () => {
  it.each(ROUTES)('%s: node.exe and CommandLineToArgvW give back the program and the arguments', (_name, opts) => {
    const d = buildClaudeDirectLaunch(opts)
    expect(nodeReads(d.line)).toEqual(d.args)
    expect(shellReads(argsToCommandLine(d.file, d.ptyArgs))).toEqual([d.file, ...d.args])
  }, 180_000)

  it('the agent templates come back as JSON that parses to them', () => {
    const d = buildClaudeDirectLaunch(base({ agents: AGENTS }))
    const read = nodeReads(d.line)
    expect(JSON.parse(read[read.indexOf('--agents') + 1])).toEqual(AGENTS)
  }, 120_000)
})
