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
import { createHash } from 'crypto'
import { scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_CONTAINER_FRAME, WINDOWS_SCRIPT_NAMES, WINDOWS_STATUS_MARKER, windowsContainerExecText, windowsScriptLoaded, windowsScriptSpec, windowsScriptText, type WindowsScriptName } from '../../../src/main/remote-helper/scripts-windows'
import type { SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { FakeSsh, type FakeChild, type FakeHost } from './fake-ssh'

/** 2.1.3-beta.39 (containers under machines, PR 4): the exec of a posix script inside a container, run from a Windows machine
 *  (scripts-windows.ts windowsContainerExecText), read back to the script, the posix values and the engine and id it names.
 *  Null for any other text; throws for a text that holds the frame and is not the one the app makes. */
export function readContainerExec(text: string): { script: ScriptName; values: string[]; engine: string; id: string } | null {
  if (!text.includes(WINDOWS_CONTAINER_FRAME)) return null
  const line = text.split('\n').find((l) => l.startsWith('$N = '))
  if (!line) throw new Error('a Windows container exec with no values line')
  const v: Record<string, string> = {}
  for (const m of line.matchAll(/\$([A-Z]) = '([^']*)'/g)) v[m[1]] = m[2]
  if (windowsContainerExecText([v.N, v.D, v.I, v.E, v.K, v.S, v.Q]) !== text) throw new Error('a container exec text the app does not make')
  return { script: v.S as ScriptName, values: Buffer.from(v.Q, 'base64url').toString('utf8').split('\n'), engine: v.E, id: v.K }
}

/** The script, values and form a Windows table command runs, or null for
 *  any other command. Throws for an encoded command no script of the table
 *  gives. A container exec (PR 4) is read as the posix script it runs, with the engine and id (`container`). */
export function readWindowsCommand(command: string): { script: ScriptName; values: string[]; form: 1 | 2; loader?: string; container?: { engine: string; id: string } } | null {
  const b64 = /-EncodedCommand ([A-Za-z0-9+/=]+)$/.exec(command)
  if (!b64) return null
  const text = Buffer.from(b64[1], 'base64').toString('utf16le')
  const exec = readContainerExec(text)
  if (exec) return { script: exec.script, values: exec.values, form: 2, container: { engine: exec.engine, id: exec.id } }
  const line =text.split('\n').find((l) => l.startsWith('$N = '))
  if (!line) throw new Error('a Windows command with no values line')
  const values = [...line.matchAll(/\$[A-Z] = '([^']*)'/g)].map((m) => m[1])
  for (const name of WINDOWS_SCRIPT_NAMES) {
    if (windowsScriptSpec(name).values.length + 3 !== values.length) continue
    for (const form of [1, 2] as const) {
      try { if (windowsScriptText(name, values, form) === text) return { script: name, values, form } } catch { break }
    }
  }
  // Lane L8 part 1's fix round: a loaded script's loader (C3). Which script
  // it runs is read from its text, on standard input (readLoadedScript).
  if (values.length === 4 && text.includes("AiccNo 'bad-text'")) {
    const form = text.includes('function AiccGo') ? 2 : 1
    return { script: WINDOWS_SCRIPT_NAMES.find((n) => windowsScriptLoaded(n))!, values, form, loader: text }
  }
  throw new Error('an unknown Windows script')
}

/**
 * Lane L8 part 1's fix round: a loaded script's exec read back from its
 * loader's text and its standard input (its own text as base64 lines,
 * C3): the text must hash to the loader's `J`, and the loader must be the one
 * the table makes for its script with the text's own values (its first
 * line). Its script, the sh table's values and the bytes the sh script would
 * take on standard input: for the host reads, the nonce, the device id and
 * the install id, and their input value (`Q`) decoded; lane L8 part 2's
 * account scripts, those and their own values, `account`'s settings bytes
 * (the value before its last, `X`: base64url, `-` for none) as its input. Throws for
 * any other.
 */
export function readLoadedScript(loader: string, values: readonly string[], form: 1 | 2, stdin: Buffer): { script: WindowsScriptName; values: string[]; input: Buffer; text: string } {
  const text = Buffer.from(stdin.toString('ascii').replace(/\n/g, ''), 'base64').toString('ascii')
  if (createHash('sha256').update(text, 'ascii').digest('hex') !== values[3]) throw new Error('a loaded text whose hash is not its loader\'s')
  const own = [...(text.split('\n')[0] ?? '').matchAll(/\$[A-Z]+ = '([^']*)'/g)].map((m) => m[1])
  if (own.length === 0) throw new Error('a loaded text with no values')
  const head = values.slice(0, 3)
  for (const name of WINDOWS_SCRIPT_NAMES.filter((n) => windowsScriptLoaded(n))) {
    if (windowsScriptSpec(name).values.length !== own.length) continue
    let made: string
    try { made = windowsScriptText(name, [...head, ...own], form) } catch { continue }
    if (made !== loader) continue
    const vars = windowsScriptSpec(name).values.map((v) => v.variable)
    if (vars.length === 1 && vars[0] === 'Q') return { script: name, values: head, input: Buffer.from(own[0], 'base64url'), text }
    // (2.1.3-beta.44: the settings bytes are the one before the last value, the first run.)
    if (name === 'account') return { script: name, values: [...head, ...own.slice(0, -2), own[own.length - 1]], input: own[own.length - 2] === '-' ? Buffer.alloc(0) : Buffer.from(own[own.length - 2], 'base64url'), text }
    return { script: name, values: [...head, ...own], input: Buffer.alloc(0), text }
  }
  throw new Error('an unknown loaded script')
}

export class FakeWindowsSsh extends FakeSsh {
  /** Whether each of `calls`, in order, came from the Windows table. */
  readonly windows: boolean[] = []
  /** The form of each Windows exec (C1's form table), else null. */
  readonly forms: Array<1 | 2 | null> = []
  /** PR 4: for each call that is a container exec run from the Windows machine, the first line of its input (the script's text, which the
   *  container's shell reads before the script runs; `calls[i].stdin` is what follows it, as the sh table's exec would get it), else null. */
  readonly heads: Array<Buffer | null> = []

  constructor(host: FakeHost) {
    super(host)
    const shSpawn = this.spawn
    this.spawn = ((file: string, args: readonly string[], opts?: { env?: Record<string, string> }): ChildProcess => {
      const read = readWindowsCommand(args[args.length - 1])
      this.windows.push(read !== null)
      this.forms.push(read?.form ?? null)
      this.heads.push(null)
      if (!read) return shSpawn(file, args, opts)
      // The same exec as the sh table's, for the host's answers (a container exec: the engine's own words round it).
      const sh = `/bin/sh -c '${scriptText(read.script)}' aicc ${read.values.join(' ')}`
      const child = shSpawn(file, [...args.slice(0, -1), read.container ? `${read.container.engine} exec -i ${read.container.id} ${sh}` : sh], opts) as unknown as FakeChild
      if (read.container) {
        const call = this.calls[this.calls.length - 1]
        const at = this.heads.length - 1
        Object.assign(call, { command: args[args.length - 1], container: { ...call.container!, frame: true as const } })
        child.stdin.on('finish', () => {
          const text = Buffer.from(`${scriptText(read.script)}\n`, 'ascii')
          if (call.stdin.subarray(0, text.length).equals(text)) { this.heads[at] = text; call.stdin = call.stdin.subarray(text.length) }
        })
      }
      // A loaded script (C3): once its text has come on standard input, the
      // call is the sh table's script with its input, as the host answers one
      // (this runs after FakeSsh's own finish, before its answer).
      if (read.loader !== undefined) {
        const call = this.calls[this.calls.length - 1]
        const loader = read.loader
        child.stdin.on('finish', () => {
          const got = readLoadedScript(loader, read.values, read.form, call.stdin)
          Object.assign(call, { script: got.script, values: got.values, stdin: got.input })
        })
      }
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
