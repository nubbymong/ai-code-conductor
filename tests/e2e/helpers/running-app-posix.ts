/**
 * The process readings of tests/e2e/update-mac-linux.spec.ts: the macOS and
 * Linux counterpart of running-app.ts's process list and tree end (that file's
 * are PowerShell and taskkill). Each process carries its working folder too,
 * which is how a tab's processes are told apart: every tab has its own folder.
 *
 * The parsers take text and give records, so
 * tests/unit/scripts/update-mac-linux.test.ts runs them; the readings that
 * start a program or read /proc run on a GitHub-hosted runner only.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { alive, under, type Proc } from './running-app'

export interface UnixProc extends Proc { cwd: string }

/** One /proc/<pid>/stat: the name sits in brackets and may hold spaces and brackets of its own. */
export function parseProcStat(text: string): { pid: number; ppid: number; comm: string; started: string } | null {
  const open = text.indexOf('(')
  const close = text.lastIndexOf(')')
  if (open < 0 || close < open) return null
  const pid = Number(text.slice(0, open).trim())
  // After the name: state, ppid, ... and the start time (in ticks) as the twentieth field.
  const rest = text.slice(close + 1).trim().split(/\s+/)
  const ppid = Number(rest[1])
  const ticks = rest[19]
  if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(ppid) || !ticks) return null
  return { pid, ppid, comm: text.slice(open + 1, close), started: ticks.padStart(20, '0') }
}

/** Whether /proc/<pid>/status says the process has a handler for SIGUSR1 (signal 10). Without one the signal ends it. */
export function catchesSigUsr1(status: string): boolean {
  const mask = /^SigCgt:\s*([0-9a-fA-F]+)/m.exec(status)?.[1]
  return mask ? (BigInt(`0x${mask}`) & (BigInt(1) << BigInt(9))) !== BigInt(0) : false
}

/** One line of `ps -o pid=,ppid=,lstart=,command=` (macOS). */
export function parsePsLine(line: string): { pid: number; ppid: number; started: string; cmd: string } | null {
  const m = /^\s*(\d+)\s+(\d+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.*)$/.exec(line)
  if (!m) return null
  const at = Date.parse(m[3].replace(/\s+/g, ' '))
  if (Number.isNaN(at)) return null
  return { pid: Number(m[1]), ppid: Number(m[2]), started: new Date(at).toISOString(), cmd: m[4] }
}

/** `ps -o pid=,comm=` (macOS): each process's program, a path that may hold spaces. */
export function parsePsComm(text: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\s+(.+?)\s*$/.exec(line)
    if (m) out.set(Number(m[1]), m[2])
  }
  return out
}

/** `lsof -a -d cwd -F pn` (macOS): each process's working folder. */
export function parseLsofCwd(text: string): Map<number, string> {
  const out = new Map<number, string>()
  let pid = 0
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid) out.set(pid, line.slice(1))
  }
  return out
}

const read = (file: string): string => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
const link = (file: string): string => { try { return fs.readlinkSync(file).replace(/ \(deleted\)$/, '') } catch { return '' } }

function linuxProcesses(): UnixProc[] {
  const out: UnixProc[] = []
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue
    const stat = parseProcStat(read(`/proc/${name}/stat`))
    if (!stat) continue
    const exe = link(`/proc/${name}/exe`)
    const cmd = read(`/proc/${name}/cmdline`).split('\0').filter(Boolean).join(' ')
    out.push({ pid: stat.pid, ppid: stat.ppid, name: exe ? path.basename(exe) : stat.comm, exe, cmd, started: stat.started, cwd: link(`/proc/${name}/cwd`) })
  }
  return out
}

/** A command's output. lsof ends with 1 where it could not read some process: what it did read is used. */
const output = (file: string, args: string[]): Promise<string> => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 60_000, maxBuffer: 32 * 1024 * 1024, env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C' } }, (err, stdout) => {
    if (err && !stdout) reject(new Error(`${file} could not be read: ${err.message}`))
    else resolve(stdout)
  })
})

async function macProcesses(): Promise<UnixProc[]> {
  const list = await output('/bin/ps', ['-axww', '-o', 'pid=,ppid=,lstart=,command='])
  const comm = parsePsComm(await output('/bin/ps', ['-axww', '-o', 'pid=,comm=']))
  const cwd = parseLsofCwd(await output('/usr/sbin/lsof', ['-n', '-P', '-a', '-d', 'cwd', '-F', 'pn']))
  return list.split('\n').map(parsePsLine).filter((p): p is NonNullable<typeof p> => p !== null).map((p) => {
    const exe = comm.get(p.pid) ?? ''
    return { ...p, name: path.basename(exe), exe, cwd: cwd.get(p.pid) ?? '' }
  })
}

/** Every process of the runner, with its parent, command line, start time and working folder. */
export const unixProcesses = async (): Promise<UnixProc[]> => (process.platform === 'darwin' ? macProcesses() : linuxProcesses())

/** Whether a process is the program `program` (by its own name, or by the first word it was started as). */
export function isProgram(p: { name: string; cmd: string }, program: string): boolean {
  const first = p.cmd.split(' ')[0] ?? ''
  return p.name === program || first === program || first.endsWith(`/${program}`)
}

/** The processes of `list` that are `program` and do not run under another one that is: one for each session of it. */
export function topPrograms<T extends Proc>(all: readonly T[], list: readonly T[], program: string): T[] {
  const hits = new Set(list.filter((p) => isProgram(p, program)).map((p) => p.pid))
  const byPid = new Map(all.map((p) => [p.pid, p]))
  return list.filter((p) => {
    if (!hits.has(p.pid)) return false
    const seen = new Set<number>([p.pid])
    for (let up = byPid.get(p.ppid); up && !seen.has(up.pid); up = byPid.get(up.ppid)) {
      if (hits.has(up.pid)) return false
      seen.add(up.pid)
    }
    return true
  })
}

/** A tab's processes: those working in its folder, the holders recorded for it, and everything under each. */
export function tabProcesses(all: readonly UnixProc[], folder: string, holders: readonly number[]): UnixProc[] {
  const roots = all.filter((p) => p.cwd === folder || p.cwd.startsWith(`${folder}/`) || holders.includes(p.pid))
  const byPid = new Map(all.map((p) => [p.pid, p]))
  const out = new Map(roots.map((p) => [p.pid, p]))
  for (const r of roots) for (const c of under(all, r.pid)) out.set(c.pid, byPid.get(c.pid)!)
  return [...out.values()]
}

/** The app's main processes among those `isApp` names: not an Electron child (--type=), not the app's program used
 *  as node (a script argument), not its crash handler, and not one that runs under another of them. */
export function appMains<T extends Proc>(all: readonly T[], isApp: (p: T) => boolean): T[] {
  const found = all.filter((p) => isApp(p) && !/\s--type=/.test(p.cmd) && !/\.(c|m)?js(["'\s]|$)/i.test(p.cmd) && !/crashpad|chrome-sandbox/i.test(p.name))
  const ids = new Set(found.map((p) => p.pid))
  return found.filter((p) => !ids.has(p.ppid))
}

/** End one process and everything under it, by id: what this run started. */
export async function endUnixTree(pid: number): Promise<void> {
  if (!pid || !alive(pid)) return
  const ids = [...under(await unixProcesses(), pid).map((p) => p.pid), pid]
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    for (const id of ids) { try { process.kill(id, signal) } catch { /* gone */ } }
    await new Promise<void>((r) => setTimeout(r, 2_000))
  }
}

/** What a process left behind is doing: its state, parent, processor time and what it does with a hang-up. */
export async function processState(pid: number): Promise<Record<string, unknown>> {
  try {
    if (process.platform === 'darwin') return { pid, ps: (await output('/bin/ps', ['-o', 'state=,ppid=,time=', '-p', String(pid)])).trim() }
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    const rest = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8')
    // SIGHUP is signal 1, the lowest bit of each mask.
    const has = (name: string): boolean => (BigInt(`0x${new RegExp(`^${name}:\\s*([0-9a-fA-F]+)`, 'm').exec(status)?.[1] ?? '0'}`) & BigInt(1)) !== BigInt(0)
    // Where in the kernel it waits (a stopped process says so here too).
    let waitsIn = ''
    try { waitsIn = fs.readFileSync(`/proc/${pid}/wchan`, 'utf8') } catch { /* not given */ }
    return {
      pid, state: rest[0], ppid: Number(rest[1]), group: Number(rest[2]), session: Number(rest[3]), terminal: Number(rest[4]), terminalGroup: Number(rest[5]), waitsIn,
      cpuSeconds: (Number(rest[11]) + Number(rest[12])) / 100,
      hangUp: has('SigCgt') ? 'handled' : has('SigIgn') ? 'ignored' : 'ends it',
    }
  } catch { return { pid, gone: true } }
}
