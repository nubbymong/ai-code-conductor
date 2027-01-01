// HOST QUARANTINE: starts real processes (Windows PowerShell 5.1, cmd.exe, node). [CI] [VM] only -- never run on the owner's machine.
// A percent sign in a Windows session's opening text stays as written instead
// of being read as a variable's name, and so does an exclamation mark, in the
// tab's name too. The app's own values (askPromptEnvValue, sessionNameEnvValue)
// go in the environment and the app's own launch line
// (buildClaudeLaunchCommand) is run by Windows PowerShell 5.1, the session
// shell. Claude Code is present only as a stand-in: a claude.cmd, read by
// cmd.exe, that starts node on a script writing the arguments it got. No
// Claude Code, no app, no network; a fresh environment (isolatedProbeEnv).
// Windows only. The values' own rules: ask-conductor-prompt.test.ts and
// session-name-launch.test.ts.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterAll, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { askPromptEnvValue } from '../../../src/main/terminal-launch-line'
import { buildClaudeLaunchCommand } from '../../../src/main/providers/claude/launch-command'
import { SESSION_NAME_ENV, sessionNameEnvValue } from '../../../src/main/session-name-launch'
import { startFromText } from '../../../src/shared/logs-export'
import { isolatedProbeEnv } from '../../helpers/home-guard-core.mjs'

const BS = String.fromCharCode(92)
const SYSROOT = process.env.SystemRoot || process.env.SYSTEMROOT || `C:${BS}Windows`
const POWERSHELL = path.join(SYSROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const onWindows = process.platform === 'win32' && fs.existsSync(POWERSHELL)
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-opening-percent-'))
afterAll(() => { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }) })

/** The arguments the stand-in got from the app's line, with `text` as the opening text and `tab` as the tab's name.
 *  `v`: the stand-in is read by a cmd.exe started with /v:on. */
function argvOf(name: string, text: string, { tab, v = false }: { tab?: string; v?: boolean } = {}): string[] {
  const dir = path.join(ROOT, name)
  const bin = path.join(dir, 'bin (x)')
  const proj = path.join(dir, 'proj')
  for (const d of [bin, proj]) fs.mkdirSync(d, { recursive: true })
  const mark = path.join(dir, 'mark.json')
  const script = path.join(bin, 'cli.cjs')
  fs.writeFileSync(script, "require('fs').writeFileSync(process.env.CCC_TEST_MARK, JSON.stringify(process.argv.slice(2)))\n")
  const claudeBin = path.join(bin, 'claude.cmd')
  const inner = v ? path.join(bin, 'inner.cmd') : claudeBin
  fs.writeFileSync(inner, `@"${process.execPath}" "${script}" %*\r\n`)
  if (v) fs.writeFileSync(claudeBin, `@"${path.join(SYSROOT, 'System32', 'cmd.exe')}" /d /v:on /s /c ""${inner}" %*"\r\n`)
  const value = askPromptEnvValue(text, true, claudeBin)
  const nameValue = tab === undefined ? null : sessionNameEnvValue(tab, true, claudeBin)
  const line = buildClaudeLaunchCommand({ platform: 'win32', cwd: proj, claudeBin, extraFlags: '', agentsFlag: '', useResumePicker: false, pickerScript: null, askPrompt: value !== '', nameFromEnv: nameValue !== null })
  const env = {
    ...isolatedProbeEnv(path.join(dir, 'home')), CCC_TEST_MARK: mark, CCC_ASK_PROMPT: value, CCC_TEST_DEFINED: 'the variable was read',
    ...(nameValue === null ? {} : { [SESSION_NAME_ENV]: nameValue }),
  } as Record<string, string>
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

describe.runIf(onWindows)('Windows: an exclamation mark in the opening text and the tab\'s name stays as written', () => {
  it('a defined variable\'s name between two arrives as text, however the line is read', () => {
    const want = ['--name', 'see ！CCC_TEST_DEFINED！', '--', 'what is ！CCC_TEST_DEFINED！ for? It works！ 100％ ']
    for (const v of [false, true]) {
      expect(argvOf(`mark-${v}`, 'what is !CCC_TEST_DEFINED! for? It works! 100%', { tab: 'see !CCC_TEST_DEFINED!', v }), String(v)).toEqual(want)
    }
  }, 300_000)
})
