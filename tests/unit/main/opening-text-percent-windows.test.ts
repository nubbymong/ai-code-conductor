// HOST QUARANTINE: starts real processes (Windows PowerShell 5.1, cmd.exe, node). [CI] [VM] only -- never run on the owner's machine.
// A percent sign in a Windows session's opening text stays as written instead
// of being read as a variable's name. The app's own value (askPromptEnvValue)
// goes in the environment and the app's own launch line
// (buildClaudeLaunchCommand) is run by Windows PowerShell 5.1, the session
// shell. Claude Code is present only as a stand-in: a claude.cmd, read by
// cmd.exe, that starts node on a script writing the arguments it got. No
// Claude Code, no app, no network; a fresh environment (isolatedProbeEnv).
// Windows only. The value's own rule: ask-conductor-prompt.test.ts.
import { describe, it, expect, afterAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { askPromptEnvValue } from '../../../src/main/terminal-launch-line'
import { buildClaudeLaunchCommand } from '../../../src/main/spawn-claude-command'
import { startFromText } from '../../../src/shared/logs-export'
import { isolatedProbeEnv } from '../../helpers/home-guard-core.mjs'

const BS = String.fromCharCode(92)
const SYSROOT = process.env.SystemRoot || process.env.SYSTEMROOT || `C:${BS}Windows`
const POWERSHELL = path.join(SYSROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const onWindows = process.platform === 'win32' && fs.existsSync(POWERSHELL)
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-opening-percent-'))
afterAll(() => { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }) })

/** The arguments the stand-in got from the app's line, with `text` as the opening text. */
function argvOf(name: string, text: string): string[] {
  const dir = path.join(ROOT, name)
  const bin = path.join(dir, 'bin (x)')
  const proj = path.join(dir, 'proj')
  for (const d of [bin, proj]) fs.mkdirSync(d, { recursive: true })
  const mark = path.join(dir, 'mark.json')
  const script = path.join(bin, 'cli.cjs')
  fs.writeFileSync(script, "require('fs').writeFileSync(process.env.CCC_TEST_MARK, JSON.stringify(process.argv.slice(2)))\n")
  fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "${script}" %*\r\n`)
  const value = askPromptEnvValue(text, true)
  const line = buildClaudeLaunchCommand({ platform: 'win32', cwd: proj, claudeBin: path.join(bin, 'claude.cmd'), extraFlags: '', agentsFlag: '', useResumePicker: false, pickerScript: null, askPrompt: value !== '' })
  const env = { ...isolatedProbeEnv(path.join(dir, 'home')), CCC_TEST_MARK: mark, CCC_ASK_PROMPT: value, CCC_TEST_DEFINED: 'the variable was read' } as Record<string, string>
  const r = spawnSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(line, 'utf16le').toString('base64')],
    { cwd: dir, env, encoding: 'utf8', timeout: 120_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  expect(fs.existsSync(mark), `${r.status} ${r.stderr}`).toBe(true)
  return JSON.parse(fs.readFileSync(mark, 'utf8')) as string[]
}

describe.runIf(onWindows)('Windows: a percent sign in the opening text stays as written', () => {
  it('the name of a defined variable arrives as text', () => {
    expect(argvOf('plain', 'what is %CCC_TEST_DEFINED% for? 100% sure')).toEqual(['--', 'what is ％CCC_TEST_DEFINED％ for? 100％ sure '])
  }, 150_000)

  it('so does the text of Start from this', () => {
    const text = startFromText({ summary: 'It reads %CCC_TEST_DEFINED% at the start.', firstPrompt: null, lines: [] })
    expect(argvOf('start-from', text)).toEqual(['--', 'Continuing an earlier conversation. Its summary: It reads ％CCC_TEST_DEFINED％ at the start. '])
  }, 150_000)
})
