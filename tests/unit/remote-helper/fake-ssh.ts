/**
 * A fake ssh for remote step 1's unit tests (plan 2.1.3-beta.17, section A2):
 * an SshRunner whose spawn answers each fixed script (src/main/remote-helper/
 * scripts.ts) as a Linux host would, with no process started. Each exec is
 * recorded (its script, values, argv and what it got on standard input), so a
 * test reads which execs ran and in what order.
 *
 * The bridge exec (A1's `bridge` mode) is answered by `bridge`, which a test
 * sets to hand back the holder's end of a connection (a FakeHolder's), after
 * the launcher's hash line, as the real bridge would. A bridge that finds no
 * holder ends as ssh does: its output closes first, its exit status after.
 *
 * The first contact's command (`/bin/sh -s <values>`, 2.1.3-beta.43) takes its
 * script from the input: the input's last line has to be that script, which is
 * taken off `stdin` as the shell takes it (what is left is what came before:
 * the sudo password's line, in a container). Without it the exec ends as a
 * shell given no script does, with nothing printed.
 *
 * The anchored hold's exec (`anchor`) is answered by `answer`
 * at once, as the host prints while the exec runs: an answer that ends 0 and
 * carries the anchor's line (scripts.ts ANCHOR_HELD) keeps the exec open
 * until its standard input ends (the app's close), and any other ends it
 * with its code. A test ends it from the host's side by its child
 * (`children[i]` for `calls[i]`).
 */
import { EventEmitter } from 'events'
import { PassThrough, type Duplex } from 'stream'
import type { ChildProcess } from 'child_process'
import { scriptOnInput, scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { HELPER_FOLDER_RE, SID_RE } from '../../../src/main/session-helper/protocol'
import type { SshRunner, SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { SshSignIn } from '../../../src/main/remote-helper/askpass'
import { ENGINE_PATH_HEAD, SUDO_STDIN_HEAD } from '../../../src/main/remote-helper/host-scripts'

export interface ExecCall {
  script: ScriptName
  values: string[]
  args: string[]
  stdin: Buffer
  /** The environment ssh was started with (2.1.3-beta.26: the askpass variables). */
  env?: Record<string, string>
  /** 2.1.3-beta.39 (lane LEG39, PR 5): ssh was started detached, with no controlling terminal (an ssh older than 8.4 reads its askpass only then). */
  detached?: true
  /** 2.1.3-beta.39 (containers under machines): the exec ran inside a container, through the engine's own exec: which engine, which id and how the machine runs it. Absent: on the machine itself. */
  container?: {
    engine: string
    id: string
    sudo: 'plain' | 'n' | 'stdin'
    /** 2.1.3-beta.39 (PR 4): the engine's usual folders were put on the exec's PATH (a Mac's). */
    folders?: true
    /** 2.1.3-beta.39 (PR 4): the engine is run from a Windows machine, so the exec's input starts with the script's text, one line. */
    frame?: true
  }
  /** The whole command line ssh was given (a container exec's words included). */
  command?: string
}

/** What one exec prints and how it exits. */
export interface FakeAnswer {
  stdout?: string
  stderr?: string
  code?: number
}

const NAMES: ScriptName[] = ['probe', 'setup', 'install', 'commit', 'discard', 'remove', 'version', 'selftest', 'list', 'hold', 'anchor', 'bridge', 'reads', 'files', 'plugin', 'homeskills', 'unsession', 'sweep', 'field', 'accounts', 'account', 'signout', 'run', 'reviewread', 'cliread', 'tools', 'journals', 'carryservers', 'memory', 'container']

/** Which script and values a command line runs. */
export function parseCommand(command: string): { script: ScriptName; values: string[]; onInput?: true; container?: { engine: string; id: string; sudo: 'plain' | 'n' | 'stdin'; folders?: true } } {
  // 2.1.3-beta.39: a container exec wraps the same command (host-scripts.ts containerExecCommand): [sudo ]<engine> exec -i <id> <command>.
  // The password read by the machine's own shell, then `sudo -n` (host-scripts.ts SUDO_STDIN_HEAD), is the third way.
  // PR 4: a Mac's exec starts with the engine's usual folders put on PATH (host-scripts.ts ENGINE_PATH_HEAD: a single-quoted /bin/sh head).
  const folders = command.startsWith(ENGINE_PATH_HEAD)
  const bare = folders ? command.slice(ENGINE_PATH_HEAD.length) : command
  const stdinWay = bare.startsWith(SUDO_STDIN_HEAD)
  const w = /^(sudo -n )?(docker|podman) exec -i ([0-9a-f]{64}) (\/bin\/sh (?:-c '[^']*' aicc|-s) .*)$/.exec(stdinWay ? bare.slice(SUDO_STDIN_HEAD.length) : bare)
  const inner = w ? w[4] : command
  const fromInput = /^\/bin\/sh -s (.*)$/.exec(inner)
  const m = /^\/bin\/sh -c '([^']*)' aicc (.*)$/.exec(inner)
  if (!m && !fromInput) throw new Error(`not a fixed-script command: ${command.slice(0, 80)}`)
  const script = fromInput ? NAMES.find((n) => scriptOnInput(n)) : NAMES.find((n) => scriptText(n) === m![1])
  if (!script) throw new Error('an unknown script text')
  const sudo = w ? (stdinWay ? 'stdin' : w[1] === undefined ? 'plain' : 'n') as 'plain' | 'n' | 'stdin' : undefined
  return { script, values: (fromInput ? fromInput[1] : m![2]).split(' '), ...(fromInput ? { onInput: true as const } : {}), ...(w && sudo ? { container: { engine: w[2], id: w[3], sudo, ...(folders ? { folders: true as const } : {}) } } : {}) }
}

/** The input of an exec that takes its script from it, less that script's line: what a shell finds before it, or null when the input does not end with the line. */
export function beforeScriptLine(script: ScriptName, input: Buffer): Buffer | null {
  const line = Buffer.from(`${scriptText(script)}\n`, 'ascii')
  const at = input.length - line.length
  return at >= 0 && input.subarray(at).equals(line) ? input.subarray(0, at) : null
}

export class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough()
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly pid: number
  exitCode: number | null = null
  signalCode: string | null = null
  killed = false
  constructor(pid: number) {
    super()
    this.pid = pid
  }
  kill(): boolean {
    if (this.exitCode !== null || this.signalCode !== null) return false
    this.killed = true
    this.finish(null, 'SIGTERM')
    return true
  }
  /** As ssh ends once the host's side has ended: its standard output closes
   *  first, and its exit status (the host's) comes a moment later
   *  (2.1.3-beta.19 section 1.2, the Rocky host line's finding 1). Ended on
   *  this computer meanwhile (kill), it keeps the kill's. */
  finishAfterOutput(code: number, gapMs = 20): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.stdout.end()
    this.stderr.end()
    setTimeout(() => this.finish(code), gapMs)
  }
  finish(code: number | null, signal: string | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    this.exitCode = code
    this.signalCode = signal
    this.stdout.end()
    this.stderr.end()
    setImmediate(() => this.emit('close', code, signal))
  }
}

export interface FakeHost {
  /** Answers a one-shot exec; called once its standard input has ended. */
  answer: (call: ExecCall) => FakeAnswer
  /** Answers a bridge exec: the holder's end of the connection, or null for
   *  none, when the bridge exits `bridgeExit` (3, no holder, unless set). */
  bridge?: (call: ExecCall, child: FakeChild) => Duplex | null
  bridgeExit?: number
  /** A bridge exec whose ssh ends on this computer before the launcher's
   *  hash line (a cut link: ssh killed), with this exit code or signal, and
   *  the words ssh said on this computer before it ended (stderr);
   *  undefined: the bridge runs as `bridge` says. */
  bridgeCut?: (call: ExecCall) => { code: number | null; signal?: string; stderr?: string } | undefined
  /** A bridge exec whose launcher refuses before its hash line (scripts.ts
   *  EXISTING: a folder that is not private, an install that is not this
   *  one's): the script's own end line with this word, then the exec ends
   *  with exit 0, as the launcher's `no` does; undefined: the bridge runs
   *  as `bridge` says. */
  bridgeRefused?: (call: ExecCall) => string | undefined
  /** A one-shot exec the host never answers: its ssh runs on until it is
   *  ended on this computer (the exec's own time out kills it). */
  hang?: (call: ExecCall) => boolean
  /** 2.1.3-beta.26: ssh's sign-in before the
   *  host answers a one-shot exec, given the call (its environment carries
   *  the askpass's variables): an answer ends that ssh there (a Permission
   *  denied), null lets the host answer as `answer` says. */
  signIn?: (call: ExecCall) => Promise<FakeAnswer | null>
  /** The same for a bridge's own ssh, before the launcher says anything: an
   *  answer ends that ssh there, null lets the bridge run as `bridge` says. */
  bridgeSignIn?: (call: ExecCall) => Promise<FakeAnswer | null>
}

export class FakeSsh implements SshRunner {
  readonly calls: ExecCall[] = []
  readonly children: FakeChild[] = []
  private nextPid = 40000
  version: () => Promise<[number, number] | null> = async () => [9, 5]
  /** 2.1.3-beta.26: a test's password sign-in; none by default (key sign-in only). */
  signIn?: SshSignIn
  /** 2.1.3-beta.32 (step L5.5): a test's key file for each target (the runner's keyFile); none by default. */
  keyFile?: (target: SshTarget) => string | null
  constructor(public host: FakeHost) {}
  sshPath(): string { return 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' }
  env(): Record<string, string> { return { PATH: 'C:\\Windows' } }
  scripts(): ScriptName[] { return this.calls.map((c) => c.script) }

  spawn = ((_file: string, args: readonly string[], opts?: { env?: Record<string, string>; detached?: boolean }): ChildProcess => {
    const child = new FakeChild(this.nextPid++)
    this.children.push(child)
    const parsed = parseCommand(args[args.length - 1])
    const { script, values } = parsed
    const call: ExecCall = { script, values, args: [...args], stdin: Buffer.alloc(0), command: args[args.length - 1], ...(parsed.container ? { container: parsed.container } : {}), ...(opts?.env ? { env: { ...opts.env } } : {}), ...(opts?.detached ? { detached: true as const } : {}) }
    this.calls.push(call)
    if (script === 'bridge') {
      const nonce = values[0]
      const run = (): void => {
        const cut = this.host.bridgeCut?.(call)
        if (cut) { if (cut.stderr) child.stderr.write(cut.stderr); child.finish(cut.code, cut.signal ?? null); return }
        const refused = this.host.bridgeRefused?.(call)
        if (refused) {
          child.stdout.write(`some rc file text\nAICC-RESULT ${nonce} end refused ${refused}\n`)
          child.finishAfterOutput(0)
          return
        }
        const end = this.host.bridge?.(call, child) ?? null
        child.stdout.write(`some rc file text\nAICC-HASH ${nonce} ok ${values[4]}\n`)
        if (!end) { child.finishAfterOutput(this.host.bridgeExit ?? 3); return }
        // The link going down cuts the holder's connection; that is not news.
        end.on('error', () => { /* the link went down */ })
        end.on('data', (b: Buffer) => child.stdout.write(b))
        end.on('end', () => child.finish(0))
        end.on('close', () => child.finish(0))
        // A dead ssh carries nothing more to the host. 2.1.3-beta.39: behind the engine's `sudo -S` the first line is sudo's own (its password), never the program's.
        let sudoLine = call.container?.sudo === 'stdin' || call.container?.frame === true
        child.stdin.on('data', (chunk: Buffer) => {
          let b = chunk
          if (sudoLine) {
            const nl = b.indexOf(10)
            if (nl < 0) return
            sudoLine = false
            b = b.subarray(nl + 1)
            if (b.length === 0) return
          }
          if (child.exitCode === null && child.signalCode === null) end.write(b)
        })
        child.stdin.on('end', () => end.end())
        // ssh gone: the bridge's socket closes, so the holder sees its connection end.
        child.on('close', () => end.end())
      }
      setImmediate(() => {
        const signIn = this.host.bridgeSignIn
        if (!signIn) { run(); return }
        void signIn(call).then((refused) => {
          // Ended meanwhile (a password question cancelled): that ssh says nothing more.
          if (child.exitCode !== null || child.signalCode !== null) return
          if (!refused) { run(); return }
          if (refused.stderr) child.stderr.write(refused.stderr)
          child.finish(refused.code ?? 0)
        })
      })
      return child as unknown as ChildProcess
    }
    const chunks: Buffer[] = []
    child.stdin.on('data', (b: Buffer) => chunks.push(b))
    if (script === 'anchor') {
      setImmediate(() => {
        if (this.host.hang?.(call)) return
        const a = this.host.answer(call)
        if (a.stdout) child.stdout.write(a.stdout)
        if (a.stderr) child.stderr.write(a.stderr)
        const held = (a.code ?? 0) === 0 && (a.stdout ?? '').includes(`AICC-RESULT ${values[0]} anchored yes\n`)
        if (!held) { child.finish(a.code ?? 0); return }
        // Open until the app ends its standard input; then the host's side ends.
        const end = () => { call.stdin = Buffer.concat(chunks); child.finish(0) }
        if (child.stdin.writableFinished) end()
        else child.stdin.on('finish', end)
      })
      return child as unknown as ChildProcess
    }
    child.stdin.on('finish', () => {
      const input = Buffer.concat(chunks)
      const rest = parsed.onInput ? beforeScriptLine(script, input) : input
      call.stdin = rest ?? input
      setImmediate(() => {
        if (this.host.hang?.(call)) return
        // No script on the input of an exec that takes it from there: the shell has nothing to run.
        if (rest === null) { child.finish(0); return }
        const finish = (a: FakeAnswer) => {
          if (a.stdout) child.stdout.write(a.stdout)
          if (a.stderr) child.stderr.write(a.stderr)
          child.finish(a.code ?? 0)
        }
        const signIn = this.host.signIn
        if (signIn) { void signIn(call).then((refused) => finish(refused ?? this.host.answer(call))); return }
        finish(this.host.answer(call))
      })
    })
    return child as unknown as ChildProcess
  }) as SshRunner['spawn']
}

/** A result line block for a script answer. */
export function result(nonce: string, lines: Record<string, string>, end = 'ok'): string {
  return `${Object.entries(lines).map(([k, v]) => `AICC-RESULT ${nonce} ${k} ${v}`).join('\n')}${Object.keys(lines).length ? '\n' : ''}AICC-RESULT ${nonce} end ${end}\n`
}

/**
 * One machine's device folder (`~/.aicc/<did>`), as the paths under it (a
 * folder with nothing in it is `<path>/`), for the cases that read what a
 * Check or a Remove leaves there (2.1.3-beta.19: the earlier builds' helper
 * folders). `contents` holds the text of a file that has any (a session's
 * settings.json, a helper file's bytes); any other file is empty. `answer`
 * changes the tree as the install, commit, sweep and remove scripts do and
 * answers as they print; any other script gets null. The sweep removes the
 * earlier builds' folders only when its own text carries that step
 * (scripts.ts SWEEP_EARLIER_HELPERS: its loop, guarded by `helper/` being a
 * private real folder, then its `helpers-removed` and `helpers-kept` lines),
 * by the rule that text states (2.1.3-beta.24): each one
 * that no held session's own files name. Its session folders likewise
 * (2.1.3-beta.25): when its text carries SWEEP_GONE_FOLDERS'
 * named loop, each one of a session id's name whose holder has no record goes
 * and is printed with the bytes of its files (`sessions-removed`), and each
 * whose holder has one is printed as kept (`sessions-kept`), and when the
 * text stops its loop after a number of removals (`[ $c -lt <n> ] || break`,
 * the review of #475), it stops there too; with the text before it, they go
 * as that text removed them, counted (`swept <n>`). The
 * real scripts' run on sh is sweep-earlier-helpers-sh.test.ts's (CI) and
 * tests/live/remote-helper-device.live.ts's.
 */
export class DeviceTree {
  readonly paths: Set<string>
  readonly contents: Map<string, string>
  constructor(paths: string[], contents: Record<string, string> = {}) {
    this.paths = new Set(paths)
    this.contents = new Map(Object.entries(contents))
  }
  /** The names directly in `dir` (`''` for the device folder itself). */
  names(dir: string): string[] {
    const at = dir === '' ? '' : `${dir}/`
    const out = new Set<string>()
    for (const p of this.paths) if (p.startsWith(at) && p.length > at.length) out.add(p.slice(at.length).split('/')[0])
    return [...out].sort()
  }
  private drop(prefix: string): void {
    for (const p of [...this.paths]) if (p === prefix || p.startsWith(`${prefix}/`)) { this.paths.delete(p); this.contents.delete(p) }
  }
  /** Whether a held session's own folder names helper folder `v` as the
   *  sweep's grep reads it: a folder that is not there counts as naming it. */
  private namesHelper(sid: string, v: string): boolean {
    const files = [...this.paths].filter((p) => p.startsWith(`sessions/${sid}/`))
    if (files.length === 0) return true
    return files.some((p) => (this.contents.get(p) ?? '').includes(`/helper/${v}/`))
  }
  /** SWEEP_EARLIER_HELPERS, as its text states it: the folders removed (with
   *  their helper file's size) and kept. */
  private sweepEarlier(folder: string): { removed: string[]; kept: string[] } {
    // A store that is a file (`store`, not `store/`) is one that does not read.
    let keepAll = this.paths.has('store')
    const held: string[] = []
    for (const r of this.names('store')) {
      if (/\.json\./.test(r)) keepAll = true
      else if (r.endsWith('.json')) {
        const sid = r.slice(0, -'.json'.length)
        if (/^[A-Za-z0-9_-]+$/.test(sid)) held.push(sid)
        else keepAll = true
      }
    }
    const removed: string[] = []
    const kept: string[] = []
    for (const v of this.names('helper')) {
      if (v === folder || !HELPER_FOLDER_RE.test(v)) continue
      // Only a real folder holding its one helper file, and nothing else.
      if (this.names(`helper/${v}`).join(',') !== 'aicc-helper' || !this.paths.has(`helper/${v}/aicc-helper`)) continue
      if (keepAll || held.some((sid) => this.namesHelper(sid, v))) { kept.push(v); continue }
      const bytes = Buffer.byteLength(this.contents.get(`helper/${v}/aicc-helper`) ?? '')
      this.drop(`helper/${v}`)
      removed.push(`${v}:${bytes}`)
    }
    return { removed, kept }
  }
  /** SWEEP_GONE_FOLDERS, as its named text states it: the session folders
   *  removed (with the bytes of their files) and kept, the loop stopping once
   *  `cap` have gone. A name that is not a session id's is left and not
   *  named. */
  private sweepSessions(cap: number): { removed: string[]; kept: string[] } {
    const removed: string[] = []
    const kept: string[] = []
    for (const x of this.names('sessions')) {
      if (removed.length >= cap) break
      if (!SID_RE.test(x)) continue
      if (this.paths.has(`store/${x}.json`)) { kept.push(x); continue }
      const bytes = [...this.paths].filter((p) => p.startsWith(`sessions/${x}/`)).reduce((n, p) => n + Buffer.byteLength(this.contents.get(p) ?? ''), 0)
      this.drop(`sessions/${x}`)
      removed.push(`${x}:${bytes}`)
    }
    return { removed, kept }
  }
  answer(c: ExecCall): FakeAnswer | null {
    const n = c.values[0]
    switch (c.script) {
      case 'install': {
        this.paths.add(`helper/.new-${n}/aicc-helper`)
        return null
      }
      case 'commit': {
        const [, , , folder, staged] = c.values
        this.drop(`helper/${folder}`)
        this.drop(`helper/.new-${staged}`)
        this.paths.add(`helper/${folder}/aicc-helper`)
        return { stdout: result(n, {}) }
      }
      case 'sweep': {
        const folder = c.values[3]
        const lines: Record<string, string> = {}
        const t = scriptText('sweep')
        if (t.includes('; if pv "$A/helper"; then for V in $(ls -A "$A/helper" 2>/dev/null); do ') && t.includes('; done; fi; r helpers-removed $g; r helpers-kept $j; ')) {
          const { removed, kept } = this.sweepEarlier(folder)
          lines['helpers-removed'] = removed.join(' ')
          lines['helpers-kept'] = kept.join(' ')
        }
        if (t.includes('; if [ -e "$A/store/$X.json" ]; then w="$w $X"; continue; fi; ') && t.includes('; r sessions-removed $e; r sessions-kept $w; r end ok')) {
          const capped = /; do \[ \$c -lt ([0-9]+) \] \|\| break; /.exec(t)
          const { removed, kept } = this.sweepSessions(capped ? Number(capped[1]) : Infinity)
          lines['sessions-removed'] = removed.join(' ')
          lines['sessions-kept'] = kept.join(' ')
        } else {
          // The text before 2.1.3-beta.25: every folder whose holder has no record went, counted only.
          let swept = 0
          for (const x of this.names('sessions')) {
            if (this.paths.has(`store/${x}.json`)) continue
            this.drop(`sessions/${x}`)
            swept++
          }
          lines.swept = String(swept)
        }
        return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n${result(n, lines)}` }
      }
      case 'remove': {
        this.paths.clear()
        return { stdout: result(n, {}) }
      }
      default: return null
    }
  }
}
