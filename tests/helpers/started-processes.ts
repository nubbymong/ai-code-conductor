/**
 * Ending a process a test started, and never another process that has its pid
 * by then. Every test that ends a process it started goes through here; no
 * test ends a process by a bare pid (started-processes.test.ts checks).
 *
 * Windows gives a freed pid to a new process within seconds on a busy machine,
 * so "the pid answers" does not mean "the process is ours". Measured on the
 * Windows CI runner (diag run 45140445533, part 2 of the unit suite, 18 runs):
 * pids the installer probes had freed were held 3 to 21 s later by node.exe,
 * conhost.exe and powershell.exe, and installer-nsis-behaviour.test.ts's old
 * "if the pid answers, end it" ended a conhost.exe that way. A vitest worker
 * (a node.exe) ended that way is "Worker exited unexpectedly" and its file is
 * never reported: Windows part 2, runs 45046712982 and 45123495761.
 *
 * So a test ends:
 *  - a process it spawned through its ChildProcess (endSpawned). Node ends it
 *    through its process handle, and Windows gives no other process that pid
 *    while a handle to it is open; once Node has seen it exit, nothing is sent.
 *  - a process it knows only by a pid read from a file, and whose program it
 *    wrote, by asking it to end itself (askToStop): the program watches a stop
 *    file (stopWhen) and exits when it appears. Nothing is ended by number.
 *  - a process it knows only by number and did not write (a fake CLI's ping.exe
 *    "browser"), by number only while that number runs that program, read
 *    right before (endIfImage). node.exe is refused there: a vitest worker is
 *    a node.exe.
 * It tells whether one still runs the same way: a spawned one through its
 * ChildProcess (runs), one known only by number through its program (runsImage).
 *
 * A number a program wrote to a file is read through writtenPid, which takes it
 * only once all of it is there (tests/unit/meta/pid-files-through-the-helper
 * fails on the usual forms of a read by hand). Whether a number answers at all is asked through
 * pidAnswers, which refuses a number that names no one process.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, win32 } from 'node:path'

/** What a test keeps of a process it spawned: a ChildProcess fits. */
export interface SpawnedProcess {
  readonly pid?: number
  readonly exitCode: number | null
  readonly signalCode: NodeJS.Signals | null
  kill(): boolean
}

/** A process the test knows only by a pid read from a file, running a program that ends itself once `stopFile` exists (stopWhen). */
export interface StoppableProcess {
  readonly pid: number
  readonly stopFile: string
  /** Its image name (the program file's name, as tasklist shows it). */
  readonly image: string
}

/** What ending a process reads and does; the defaults are the real ones. */
export interface EndDeps {
  /** Whether a process with this pid runs (any process). */
  pidAnswers: (pid: number) => boolean
  /** The image name of the process with this pid now, or undefined when none has it. Throws when it cannot read. */
  imageOf: (pid: number) => string | undefined
  /** Ends the process with this pid. Only endIfImage calls it, after reading the image. */
  killPid: (pid: number) => void
  /** Creates the stop file. */
  touch: (file: string) => void
  pause: (ms: number) => Promise<void>
}

/** One run of a program, as imageOf reads it (what spawnSync gives back). */
export interface ProgramRun {
  status: number | null
  stdout?: string | null
  error?: Error
}
export type RunProgram = (file: string, args: string[]) => ProgramRun

const runProgram: RunProgram = (file, args) => spawnSync(file, args, { encoding: 'utf-8', windowsHide: true, timeout: 30_000 })

const ran = (r: ProgramRun) => !r.error && r.status === 0
const why = (r: ProgramRun) => (r.error ? r.error.message : `exit code ${r.status}`)

/**
 * The image name of process `pid` now, or undefined when no process has that
 * pid. Throws when it cannot read, so a failed read is never taken for "gone".
 * On Windows it reads with tasklist. Over a non-interactive sign-in (SSH, a
 * scheduled task) tasklist answers "Access denied" (measured on the VM; see
 * build/installer.nsh), so a tasklist run that did not succeed is read again
 * through Windows PowerShell's Get-Process, which does not use WMI. Elsewhere
 * it reads with ps.
 */
export function imageOf(pid: number, run: RunProgram = runProgram, platform: NodeJS.Platform = process.platform): string | undefined {
  if (!Number.isInteger(pid) || pid <= 0) return undefined
  if (platform === 'win32') {
    const root = process.env.SystemRoot || 'C:\\Windows'
    const list = run(win32.join(root, 'System32', 'tasklist.exe'), ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])
    if (ran(list)) return parseTasklistImage(list.stdout ?? '', pid)
    const ps = run(win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { 'image:' + $p.ProcessName + '.exe' } else { 'image:' }`,
    ])
    const m = ran(ps) ? (ps.stdout ?? '').match(/^image:(.*)$/m) : null
    if (m) return m[1].trim() === '' ? undefined : m[1].trim()
    throw new Error(`could not read the image of pid ${pid}: tasklist ${why(list)}; Get-Process ${m === null && ran(ps) ? 'printed no answer' : why(ps)}`)
  }
  // ps exits 1 with nothing printed when no process has the pid.
  const r = run('ps', ['-o', 'comm=', '-p', String(pid)])
  if (r.error) throw new Error(`could not read the image of pid ${pid}: ps ${why(r)}`)
  const name = (r.stdout ?? '').trim()
  return name === '' ? undefined : basename(name)
}

/** The image name in tasklist's CSV line for `pid`, or undefined (tasklist prints a notice, not a line, when no process matches). */
export function parseTasklistImage(stdout: string, pid: number): string | undefined {
  const m = stdout.match(/^"([^"]*)","(\d+)"/m)
  return m && Number(m[2]) === pid ? m[1] : undefined
}

const signalZero = (target: number): boolean => {
  try {
    process.kill(target, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Whether a process with this number is there (signal 0 only asks; it sends
 * nothing). A number that is not a whole number above 0, or is larger than any
 * system gives, throws: 0 and the
 * negative numbers name groups of processes, this one's among them, and answer
 * "there" whatever runs, so a number read before it was written would pass for a
 * program still running.
 */
export function pidAnswers(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || pid > 0xffffffff) throw new Error(`no process has the number ${pid}, so nothing is asked about it`)
  return signalZero(pid)
}

/**
 * Whether any process of the group that `leader` leads is there (Linux and
 * macOS). Refuses a number that is not a whole number above 1: signal 0 to -1 asks
 * about every process.
 */
export function groupAnswers(leader: number): boolean {
  if (!Number.isInteger(leader) || leader <= 1) throw new Error(`no process group has the leader ${leader}, so nothing is asked about it`)
  return signalZero(-leader)
}

/**
 * The process number `text` holds, or undefined while the text is not all of it.
 *
 * A writer creates its file and then writes into it. In between, the file is
 * there and empty (Number('') is 0), and a number half written reads as a smaller
 * number. So the writer ends the number with a line end, which is the last thing
 * it writes, and the reader takes the number only with that line end there. A
 * Node program writes `String(pid) + '\n'`; `echo $$ >`, `echo $!` and
 * PowerShell's Set-Content end the line themselves.
 */
export function pidIn(text: string): number | undefined {
  const m = /^([1-9][0-9]*)\r?\n$/.exec(text)
  return m ? Number(m[1]) : undefined
}

/**
 * The process number `file` holds, once its writer is done with it (pidIn):
 * waited for up to `ms`. Throws, saying what the file held, when that time is over
 * or when `ended` says the writer is gone without having written it. The file must
 * not be there before its writer starts (a new folder, or removed first): an
 * earlier writer's number is a whole one too, and is taken.
 */
export async function writtenPid(file: string, o: { ms?: number; ended?: () => boolean } = {}): Promise<number> {
  const ms = o.ms ?? 10_000
  const end = Date.now() + ms
  for (;;) {
    // Asked before the read: a writer that ends in between has its number read.
    const gone = o.ended?.() ?? false
    const over = gone || Date.now() >= end
    let held: string
    try {
      const text = readFileSync(file, 'utf8')
      const pid = pidIn(text)
      if (pid !== undefined) return pid
      held = `the file holds ${JSON.stringify(text.slice(0, 80))}`
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      held = code === 'ENOENT' ? 'the file is not there' : `the file was not read (${code ?? (err as Error).message})`
    }
    if (over) throw new Error(`no process number in ${file} ${gone ? 'and its writer has ended' : `after ${ms} ms`}: ${held}`)
    await new Promise<void>((r) => setTimeout(r, 50))
  }
}

/**
 * The text of `file` once its writer is done with it, waited for up to `ms`: the
 * writer ends it with a line end, the last thing it writes (as for a number, above).
 * For a text written at once: one written line by line is taken at the end of any line.
 * Null when the file is still not there after that time. Throws, saying what it held,
 * when it is there without its line end, and when it still cannot be read.
 */
export async function wholeText(file: string, ms: number): Promise<string | null> {
  const end = Date.now() + ms
  for (;;) {
    const over = Date.now() >= end
    let text: string | null = null
    try {
      text = readFileSync(file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && over) throw err
    }
    if (text?.endsWith('\n')) return text
    if (over) {
      if (text === null) return null
      throw new Error(`${file} was not written to its end after ${ms} ms: it holds ${JSON.stringify(text.slice(0, 80))}`)
    }
    await new Promise<void>((r) => setTimeout(r, 50))
  }
}

const realDeps: EndDeps = {
  pidAnswers,
  imageOf,
  killPid: (pid) => process.kill(pid),
  touch: (file) => writeFileSync(file, ''),
  pause: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
}

const exited = (p: SpawnedProcess) => p.exitCode !== null || p.signalCode !== null

/**
 * Whether a process the test spawned still runs. Until Node has seen it exit,
 * Node holds its process handle, so its pid is still its own and "the pid
 * answers" is about it (an exited process held open does not answer); once
 * Node has seen the exit, it does not run, whatever has the pid now.
 */
export function runs(p: SpawnedProcess, deps: Partial<EndDeps> = {}): boolean {
  // No pid: it never started.
  if (exited(p) || p.pid === undefined) return false
  return (deps.pidAnswers ?? realDeps.pidAnswers)(p.pid)
}

/** Whether process `pid` runs the program named `image` now (case-blind, as Windows names files). */
export function runsImage(pid: number, image: string, deps: Partial<EndDeps> = {}): boolean {
  const now = (deps.imageOf ?? realDeps.imageOf)(pid)
  return now !== undefined && now.toLowerCase() === image.toLowerCase()
}

async function waitUntil(done: () => boolean, ms: number, pause: EndDeps['pause']): Promise<boolean> {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() >= end) return false
    await pause(100)
  }
  return true
}

/**
 * Ends a process the test spawned, through its ChildProcess, and waits up to
 * `ms` for Node to see it exit. Once Node has seen it exit, nothing is sent.
 * Returns whether it has exited.
 */
export async function endSpawned(p: SpawnedProcess, ms = 5000, deps: Partial<EndDeps> = {}): Promise<boolean> {
  const d: EndDeps = { ...realDeps, ...deps }
  if (exited(p)) return true
  try {
    p.kill()
  } catch {
    // it had exited
  }
  return waitUntil(() => exited(p), ms, d.pause)
}

/**
 * The script line a Node program a test starts runs to end itself once the
 * file named by its `process.argv[argIndex]` exists (askToStop creates it).
 */
export function stopWhen(argIndex: number): string {
  if (!Number.isInteger(argIndex) || argIndex < 1) throw new Error(`no such argument: ${argIndex}`)
  return `setInterval(() => { if (require('fs').existsSync(process.argv[${argIndex}])) process.exit(0) }, 100)`
}

/**
 * Asks a process the test knows only by number to end itself, by creating its
 * stop file, and waits up to `ms` for its pid to stop running its program.
 * Nothing is ended by number. A stop file that cannot be made (its folder is
 * gone) asks nothing; the wait still says whether it has gone. Returns whether
 * it has gone.
 */
export async function askToStop(p: StoppableProcess, ms = 5000, deps: Partial<EndDeps> = {}): Promise<boolean> {
  const d: EndDeps = { ...realDeps, ...deps }
  try {
    d.touch(p.stopFile)
  } catch {
    // its folder is gone: nothing to ask through
  }
  return waitUntil(() => !runsImage(p.pid, p.image, d), ms, d.pause)
}

/**
 * Ends process `pid` by number only while it runs the program named `image`,
 * read right before, and waits up to `ms` for it to stop running it. For a
 * process the test did not write and knows only by number; one the test wrote
 * watches a stop file instead (askToStop). Refuses node.exe: a vitest worker
 * runs node.exe, so a node.exe known only by number must watch a stop file.
 * Returns whether it ended one.
 */
export async function endIfImage(pid: number, image: string, ms = 5000, deps: Partial<EndDeps> = {}): Promise<boolean> {
  if (/^node(\.exe)?$/i.test(image)) throw new Error(`endIfImage refuses ${image}: a vitest worker is one too, so give that process a stop file (askToStop)`)
  const d: EndDeps = { ...realDeps, ...deps }
  if (!runsImage(pid, image, d)) return false
  try {
    d.killPid(pid)
  } catch {
    // it had exited
  }
  await waitUntil(() => !runsImage(pid, image, d), ms, d.pause)
  return true
}
