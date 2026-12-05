/**
 * 2.1.3-beta.30, plan lane L6: the fake ssh of ./fake-ssh.ts, answering a
 * Windows machine too. A command of the Windows table (C1: `powershell.exe
 * ... -EncodedCommand <base64>`) is read back to its script and values (the
 * table's script whose text, with the values its values line holds, is the
 * same text) and answered by the same host as an sh one; its end status goes
 * on standard error as the closing step's line (`AICC-EXIT <nonce> <status>`)
 * whenever the host's side ends it, and never when ssh is ended on this
 * computer. `windows[i]` says whether `calls[i]` came from the Windows
 * table, so a test reads which table each exec used.
 */
import type { ChildProcess } from 'child_process'
import { scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_SCRIPT_NAMES, WINDOWS_STATUS_MARKER, windowsScriptSpec, windowsScriptText } from '../../../src/main/remote-helper/scripts-windows'
import type { SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { FakeSsh, type FakeChild, type FakeHost } from './fake-ssh'

/** The script, values and form a Windows table command runs, or null for
 *  any other command. Throws for an encoded command no script of the table
 *  gives. */
export function readWindowsCommand(command: string): { script: ScriptName; values: string[]; form: 1 | 2 } | null {
  const b64 = /-EncodedCommand ([A-Za-z0-9+/=]+)$/.exec(command)
  if (!b64) return null
  const text = Buffer.from(b64[1], 'base64').toString('utf16le')
  const line = text.split('\n').find((l) => l.startsWith('$N = '))
  if (!line) throw new Error('a Windows command with no values line')
  const values = [...line.matchAll(/\$[A-Z] = '([^']*)'/g)].map((m) => m[1])
  for (const name of WINDOWS_SCRIPT_NAMES) {
    if (windowsScriptSpec(name).values.length + 3 !== values.length) continue
    for (const form of [1, 2] as const) {
      try { if (windowsScriptText(name, values, form) === text) return { script: name, values, form } } catch { break }
    }
  }
  throw new Error('an unknown Windows script')
}

export class FakeWindowsSsh extends FakeSsh {
  /** Whether each of `calls`, in order, came from the Windows table. */
  readonly windows: boolean[] = []
  /** The form of each Windows exec (C1's form table), else null. */
  readonly forms: Array<1 | 2 | null> = []

  constructor(host: FakeHost) {
    super(host)
    const shSpawn = this.spawn
    this.spawn = ((file: string, args: readonly string[], opts?: { env?: Record<string, string> }): ChildProcess => {
      const read = readWindowsCommand(args[args.length - 1])
      this.windows.push(read !== null)
      this.forms.push(read?.form ?? null)
      if (!read) return shSpawn(file, args, opts)
      // The same exec as the sh table's, for the host's answers.
      const child = shSpawn(file, [...args.slice(0, -1), `/bin/sh -c '${scriptText(read.script)}' aicc ${read.values.join(' ')}`], opts) as unknown as FakeChild
      const status = (code: number) => `${WINDOWS_STATUS_MARKER} ${read.values[0]} ${code}\n`
      const ended = () => child.exitCode !== null || child.signalCode !== null
      const finish = child.finish.bind(child)
      child.finish = (code: number | null, signal: string | null = null) => {
        if (!ended() && signal === null && code !== null && !child.stderr.writableEnded) child.stderr.write(status(code))
        finish(code, signal)
      }
      const afterOutput = child.finishAfterOutput.bind(child)
      child.finishAfterOutput = (code: number, gapMs?: number) => {
        if (!ended() && !child.stderr.writableEnded) child.stderr.write(status(code))
        afterOutput(code, gapMs)
      }
      return child as unknown as ChildProcess
    }) as SshRunner['spawn']
  }
}
