// HOST QUARANTINE: starts the real powershell.exe and the .NET Framework's C# compiler (csc.exe, to make a stand-in container engine in a temporary folder), and a stand-in engine program. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * A container on a Windows machine (2.1.3-beta.39, containers under machines, PR 4), the Windows machine's own half, run as
 * a Windows machine runs it: the exact commands the app sends (hostScriptCommand, a Windows machine's table), started with no
 * shell by the real powershell.exe, standard input as the app writes it, against a STAND-IN engine: a small program named
 * docker.exe, put first on the Path the commands read. No runner has Docker Desktop with Linux containers, so a real
 * Windows engine is NOT shown by this file (nor by any job): what it shows is that the PowerShell the app sends parses, finds
 * an engine by name in the Path's drive folders, asks it for a container by the engine's own words, reads its answers into the
 * sh script's result lines, starts the engine's exec with the frame as one argument whole (its double quotes intact), writes
 * the script's text as the first input line and the rest after it, and ends with the engine's status in the status line.
 *
 * The stand-in prints what it was asked and what it read: its arguments, the first line of its input and the rest. It stands
 * for the engine in everything these commands do; it is not the engine's behaviour (a container's own start, a daemon).
 *
 * Runs on the windows-2025 and windows-11-arm Test legs (ci.yml `windows_tests`, and every pull request labelled ci-run);
 * skipped everywhere else. On CI without the compiler the file fails, never skips.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { hostScriptCommand } from '../../../src/main/remote-helper/host-scripts'
import { readScriptResult } from '../../../src/main/remote-helper/ssh-exec'
import { WINDOWS_CONTAINER_FRAME, statusLineOf } from '../../../src/main/remote-helper/scripts-windows'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_OUTER_SHELLS, type WindowsOuterShell } from '../../../src/main/remote-helper/host-flavour'

const WIN = process.platform === 'win32'
const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const POWERSHELL = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const CSC = ['Framework64', 'Framework'].map((f) => path.join(SYSTEM_ROOT, 'Microsoft.NET', f, 'v4.0.30319', 'csc.exe')).find((p) => fs.existsSync(p))
if (WIN && process.env.CI && !CSC) throw new Error('the .NET Framework\'s csc.exe is needed on CI: the stand-in engine of the Windows container test is compiled with it')

const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const ID = 'ab'.repeat(32)

/** The stand-in engine: `inspect --type container --format <f> <name or id>`, `ps -q`, `start <id>`, and `exec ...` (prints its arguments, the first line of its input and the rest, ends 7). */
const STAND_IN = String.raw`
using System;
using System.IO;
using System.Text;
public static class P {
  public static int Main(string[] a) {
    if (a.Length >= 6 && a[0] == "inspect" && a[1] == "--type" && a[3] == "--format") {
      string f = a[4]; string n = a[5];
      if (f == "{{.Id}}") { if (n == "maps-dev") { Console.Out.WriteLine(new string('a', 64)); return 0; } Console.Error.WriteLine("no such container"); return 1; }
      if (f == "{{.State.Status}}") { if (Environment.GetEnvironmentVariable("STANDIN_STATE_FAIL") != null) { Console.Error.WriteLine("no such container"); return 1; } Console.Out.WriteLine(Environment.GetEnvironmentVariable("STANDIN_STATE") ?? "running"); return 0; }
      if (f == "{{.Platform}}") { Console.Out.WriteLine(Environment.GetEnvironmentVariable("STANDIN_PLATFORM") ?? "linux"); return 0; }
    }
    if (a.Length >= 2 && a[0] == "ps") { Console.Out.WriteLine(new string('a', 64)); return 0; }
    if (a.Length >= 2 && a[0] == "start") return 0;
    if (a.Length >= 1 && a[0] == "exec") {
      var o = Console.OpenStandardOutput(); var i = Console.OpenStandardInput();
      var sb = new StringBuilder();
      for (int k = 0; k < a.Length; k++) sb.Append("ARG" + k + "=" + a[k] + "\n");
      var line = new StringBuilder(); int b;
      while ((b = i.ReadByte()) >= 0 && b != 10) line.Append((char)b);
      sb.Append("HEAD=" + line + "\n");
      var rest = new MemoryStream(); i.CopyTo(rest);
      sb.Append("REST=" + Encoding.ASCII.GetString(rest.ToArray()).Replace("\n", "|") + "\n");
      var bytes = Encoding.UTF8.GetBytes(sb.ToString()); o.Write(bytes, 0, bytes.Length); o.Flush();
      return 7;
    }
    Console.Error.WriteLine("unknown request");
    return 2;
  }
}
`

interface Ran { code: number | null; stdout: string; stderr: string }

describe.skipIf(!WIN)('a container on a Windows machine, in the real powershell.exe against a stand-in engine', () => {
  let dir = ''
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'aicc-wincont-'))
    fs.writeFileSync(path.join(dir, 'docker.cs'), STAND_IN)
    const r = spawnSync(CSC!, ['-nologo', `-out:${path.join(dir, 'docker.exe')}`, path.join(dir, 'docker.cs')], { encoding: 'utf8', timeout: 120_000 })
    if (r.status !== 0) throw new Error(`the stand-in engine did not compile: ${r.stdout} ${r.stderr}`)
  }, 180_000)
  afterAll(() => { if (dir && path.basename(dir).startsWith('aicc-wincont-')) fs.rmSync(dir, { recursive: true, force: true }) })

  /** One exec: the command the app sends, started with no shell, the stand-in's folder first on Path, `stdin` as the app writes it. */
  function ps(command: string, stdin: Buffer | string = '', env: Record<string, string> = {}): Promise<Ran> {
    const args = command.slice('powershell.exe '.length).split(' ')
    return new Promise((resolve, reject) => {
      // The stand-in's folder first on the Path, under whatever case this machine spells the variable in (one key only).
      const base: Record<string, string | undefined> = { ...process.env }
      const pathKey = Object.keys(base).find((k) => k.toLowerCase() === 'path') ?? 'Path'
      base[pathKey] = `${dir};${base[pathKey] ?? ''}`
      const child = spawn(POWERSHELL, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...base, ...env } })
      const out: Buffer[] = []
      const err: Buffer[] = []
      child.stdout.on('data', (b: Buffer) => out.push(b))
      child.stderr.on('data', (b: Buffer) => err.push(b))
      child.on('error', reject)
      child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }))
      child.stdin.on('error', () => {})
      child.stdin.end(stdin)
    })
  }
  const facts = (operation: string, engine: string, name: string, shell: WindowsOuterShell = 'cmd') => hostScriptCommand('container', [N, D, I, operation, engine, 'plain', name], { flavour: 'windows', outerShell: shell }).command

  it('the facts of a container: its id, state and system as the sh script prints them, and the status line says 0', async () => {
    for (const shell of WINDOWS_OUTER_SHELLS) {
      const r = await ps(facts('inspect', 'docker', 'maps-dev', shell))
      const res = readScriptResult(r.stdout, N)
      expect(res?.ok, `${shell}: ${r.stdout} ${r.stderr}`).toBe(true)
      expect(res?.values.get('id')).toBe('a'.repeat(64))
      expect(res?.values.get('state')).toBe('running')
      expect(res?.values.get('platform')).toBe('linux')
      expect(res?.values.get('sudo')).toBe('plain')
      // 2.1.3-beta.39 (lane CPC39): the fixed `mac` fact, 0 on a Windows machine (never a Mac).
      expect(res?.values.get('mac')).toBe('0')
      expect(statusLineOf(r.stderr, N), r.stderr).toBe(0)
    }
  }, 120_000)

  it('a name the engine has not is no-container, an engine program that is not there is no-engine, a Windows container reads as windows, a stopped one as its state', async () => {
    const none = await ps(facts('inspect', 'docker', 'nope'))
    expect(none.stdout, none.stderr).toContain(`AICC-RESULT ${N} end refused no-container`)
    expect(statusLineOf(none.stderr, N)).toBe(0)
    const noEngine = await ps(facts('inspect', 'podman', 'maps-dev'))
    expect(noEngine.stdout, noEngine.stderr).toContain(`AICC-RESULT ${N} end refused no-engine`)
    const win = await ps(facts('inspect', 'docker', 'maps-dev'), '', { STANDIN_PLATFORM: 'windows', STANDIN_STATE: 'exited' })
    const res = readScriptResult(win.stdout, N)
    expect(res?.values.get('platform'), win.stdout).toBe('windows')
    expect(res?.values.get('state')).toBe('exited')
    const start = await ps(facts('start', 'docker', 'maps-dev'))
    expect(readScriptResult(start.stdout, N)?.ok, `${start.stdout} ${start.stderr}`).toBe(true)
  }, 180_000)

  it('a container the engine has gone from between its id\'s read and its state\'s read is no-container, as the sh script says, not a stopped one', async () => {
    for (const shell of WINDOWS_OUTER_SHELLS) {
      const gone = await ps(facts('inspect', 'docker', 'maps-dev', shell), '', { STANDIN_STATE_FAIL: '1' })
      expect(gone.stdout, `${shell}: ${gone.stderr}`).toContain(`AICC-RESULT ${N} end refused no-container`)
      expect(gone.stdout).not.toContain(`AICC-RESULT ${N} state`)
      expect(statusLineOf(gone.stderr, N)).toBe(0)
    }
  }, 120_000)

  it('the exec: the engine is started with the frame as one argument, double quotes whole; the script\'s text is the first input line and the rest follows; the status is the engine\'s', async () => {
    const values = [N, D, I, '0.1.0-cccccccccccc', 'c'.repeat(64), 'session-0001', 'tab-1', 'away']
    for (const shell of WINDOWS_OUTER_SHELLS) {
      const { command, stdinHead, status } = hostScriptCommand('hold', values, { flavour: 'posix', container: { engine: 'docker', id: ID, sudo: 'plain', via: { outerShell: shell } } })
      expect(status).toEqual({ kind: 'windows', nonce: N, carrier: 'line' })
      const r = await ps(command, Buffer.concat([stdinHead!, Buffer.from('rest line one\nrest two')]))
      const lines = r.stdout.split(/\r?\n/)
      expect(lines.slice(0, 8), `${shell}: ${r.stdout} ${r.stderr}`).toEqual(['ARG0=exec', 'ARG1=-i', `ARG2=${ID}`, 'ARG3=/bin/sh', 'ARG4=-c', `ARG5=${WINDOWS_CONTAINER_FRAME}`, 'ARG6=aicc', `ARG7=${N}`])
      expect(lines.filter((l) => l.startsWith('ARG')).length).toBe(7 + values.length)
      expect(lines).toContain(`HEAD=${scriptText('hold')}`)
      expect(lines).toContain('REST=rest line one|rest two')
      expect(statusLineOf(r.stderr, N), r.stderr).toBe(7)
      expect(r.code).toBe(7)
    }
  }, 180_000)
})
