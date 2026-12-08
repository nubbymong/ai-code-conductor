/**
 * 2.1.3-beta.32 (plan D34, D55; planning #535): the tools reading, the
 * virtual machine and container tools a machine holds, as counts only, from
 * the session helper's `tools` mode (helper/src/tools.rs, protocol section 4).
 *
 * readToolsLine takes that mode's one line of JSON strictly: version 1, only
 * the tools known for the machine's system (shared/machine-tools.ts
 * MACHINE_TOOLS_BY_SYSTEM), each once, three booleans and bounded counts. A
 * line that breaks any of it gives no reading, never a part of one. A remote
 * Check reads it through the launcher (machines.ts); This computer's is read
 * here (ThisComputerTools).
 *
 * This computer's read (D55) runs the bundled helper's file with `tools`
 * alone, within the mode's own outer bound (about 8.3 s) and a margin
 * (TOOLS_MODE_TIMEOUT_MS). It needs no helper manager and never installs,
 * checks or fails the helper: a file that is missing, a mode that fails, a
 * line that does not read, or a mode that runs out of time answers Not read
 * (`tools-not-read`). One read at a time; an answer is kept for
 * THIS_COMPUTER_TOOLS_FRESH_MS, and a refresh always reads again. Nothing
 * else waits for it (the helper's status, End, Re-attach and the self-test
 * have their own calls).
 */
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import {
  HELPER_TOOLS_LINE_FIELDS, HELPER_TOOL_ENTRY_FIELDS, MACHINE_TOOLS_BY_SYSTEM, MACHINE_TOOLS_LINE_MAX, MACHINE_TOOL_COUNT_MAX,
  type MachineToolId, type MachineToolStamp, type MachineToolsReading,
} from '../shared/machine-tools'
import { THIS_COMPUTER_TOOLS_FRESH_MS, type ThisComputerToolsAnswer } from '../shared/machines'

/** The mode's own outer bound is about 8.3 s (tools.rs MODE_LIMIT and its
 *  drain); this is that and a margin, for This computer's run. */
export const TOOLS_MODE_TIMEOUT_MS = 12_000
/** A remote Check's run of the mode: the ssh connection and the launcher's
 *  hash check, then the mode's bound. */
export const REMOTE_TOOLS_TIMEOUT_MS = 30_000

export type ToolsSystem = keyof typeof MACHINE_TOOLS_BY_SYSTEM

/** The tools list a machine's system has, by its `uname -s` answer, a
 *  record's `os`, or this computer's platform; null for any other. */
export function toolsSystemOf(os: string): ToolsSystem | null {
  if (os === 'Windows' || os === 'win32') return 'windows'
  if (os === 'Linux' || os === 'linux') return 'linux'
  if (os === 'Darwin' || os === 'darwin') return 'macos'
  return null
}

function count(v: unknown): number | null | undefined {
  if (v === undefined) return undefined
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MACHINE_TOOL_COUNT_MAX ? v : null
}

/**
 * The mode's line, read strictly for `system`'s tools, stamped `at`; null
 * when it does not read. `text`: what the mode printed (its last line that
 * holds anything is the line; a line over MACHINE_TOOLS_LINE_MAX does not
 * read). A tool not counted keeps no count; one counted keeps its counts,
 * the running one never over the whole.
 */
export function readToolsLine(text: string, system: ToolsSystem, at: number): MachineToolsReading | null {
  const line = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '').pop() ?? ''
  if (line === '' || line.length > MACHINE_TOOLS_LINE_MAX) return null
  let v: unknown
  try { v = JSON.parse(line) } catch { return null }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (!Object.keys(o).every((k) => (HELPER_TOOLS_LINE_FIELDS as readonly string[]).includes(k))) return null
  if (o.v !== 1 || !Array.isArray(o.tools)) return null
  const known = MACHINE_TOOLS_BY_SYSTEM[system] as readonly string[]
  if (o.tools.length > known.length) return null
  const byTool = new Map<MachineToolId, MachineToolStamp>()
  for (const e of o.tools as unknown[]) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null
    const t = e as Record<string, unknown>
    if (!Object.keys(t).every((k) => (HELPER_TOOL_ENTRY_FIELDS as readonly string[]).includes(k))) return null
    if (typeof t.tool !== 'string' || !known.includes(t.tool) || byTool.has(t.tool as MachineToolId)) return null
    if (typeof t.installed !== 'boolean' || typeof t.running !== 'boolean' || typeof t.counted !== 'boolean') return null
    const n = count(t.count)
    const r = count(t.running_count)
    if (n === null || r === null) return null
    if (n !== undefined && r !== undefined && r > n) return null
    byTool.set(t.tool as MachineToolId, {
      tool: t.tool as MachineToolId, installed: t.installed, running: t.running, counted: t.counted,
      ...(t.counted && n !== undefined ? { count: n } : {}),
      ...(t.counted && r !== undefined ? { runningCount: r } : {}),
    })
  }
  const tools = (MACHINE_TOOLS_BY_SYSTEM[system] as readonly MachineToolId[]).map((id) => byTool.get(id)).filter((s): s is MachineToolStamp => s !== undefined)
  return { at, tools }
}

/** A reading kept in a record, read back strictly (a record from before this beta has none). */
export function readStoredTools(v: unknown, system: ToolsSystem | null): MachineToolsReading | null {
  if (!system || !v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at < 0 || !Array.isArray(o.tools)) return null
  const line = JSON.stringify({
    v: 1,
    tools: o.tools.map((s) => {
      const t = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>
      return { tool: t.tool, installed: t.installed, running: t.running, counted: t.counted, ...(t.count !== undefined ? { count: t.count } : {}), ...(t.runningCount !== undefined ? { running_count: t.runningCount } : {}) }
    }),
  })
  return readToolsLine(line, system, o.at)
}

/** One run of the mode: its exit code (null when it did not exit by itself), what it printed, and whether it ran out of time. */
export interface ToolsRun { code: number | null; stdout: string; timedOut: boolean }

export interface ThisComputerToolsDeps {
  /** The bundled helper's file (install.ts bundledHelperPath). */
  helperPath: () => string
  /** This computer's system (process.platform). */
  platform: NodeJS.Platform
  exists?: (file: string) => boolean
  run?: (file: string, args: readonly string[], timeoutMs: number) => Promise<ToolsRun>
  now?: () => number
  log?: (message: string) => void
}

/** The names a helper run keeps from this process's environment (manager.ts runs the helper with the same). */
const TOOLS_ENV_NAMES = ['SystemRoot', 'SYSTEMROOT', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'TMPDIR', 'LOCALAPPDATA', 'PATH', 'Path', 'LANG', 'LC_ALL', 'USER', 'LOGNAME']

function toolsEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const name of TOOLS_ENV_NAMES) {
    const v = process.env[name]
    if (typeof v === 'string' && !Object.keys(env).some((k) => k.toLowerCase() === name.toLowerCase())) env[name] = v
  }
  return env
}

/** The mode run by execFile, ended at `timeoutMs`, its output bounded. */
export function runToolsMode(file: string, args: readonly string[], timeoutMs: number): Promise<ToolsRun> {
  return new Promise((resolve) => {
    try {
      execFile(file, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * MACHINE_TOOLS_LINE_MAX, env: toolsEnv(), encoding: 'utf8' }, (err, stdout) => {
        const e = err as (NodeJS.ErrnoException & { killed?: boolean; signal?: string | null; code?: unknown }) | null
        const timedOut = !!e && (e.killed === true || e.signal === 'SIGTERM')
        resolve({ code: e ? (typeof e.code === 'number' ? e.code : null) : 0, stdout: String(stdout ?? ''), timedOut })
      })
    } catch {
      resolve({ code: null, stdout: '', timedOut: false })
    }
  })
}

export const TOOLS_NOT_READ: ThisComputerToolsAnswer = Object.freeze({ ok: false, code: 'tools-not-read' }) as ThisComputerToolsAnswer

/** This computer's tools reading (D55). */
export class ThisComputerTools {
  private kept: { at: number; answer: ThisComputerToolsAnswer } | null = null
  private running: Promise<ThisComputerToolsAnswer> | null = null

  constructor(private readonly deps: ThisComputerToolsDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now() }

  /** The reading: from memory while fresh, unless `refresh`; one run at a time (a call during a run gets that run's answer). */
  read(refresh = false): Promise<ThisComputerToolsAnswer> {
    if (this.running) return this.running
    const k = this.kept
    if (!refresh && k && this.now() - k.at < THIS_COMPUTER_TOOLS_FRESH_MS) return Promise.resolve(k.answer)
    const run = this.readNow().catch((): ThisComputerToolsAnswer => TOOLS_NOT_READ).then((answer) => {
      this.kept = { at: this.now(), answer }
      return answer
    })
    this.running = run.finally(() => { this.running = null })
    return this.running
  }

  private async readNow(): Promise<ThisComputerToolsAnswer> {
    const system = toolsSystemOf(this.deps.platform)
    if (!system) return TOOLS_NOT_READ
    const file = this.deps.helperPath()
    if (!(this.deps.exists ?? existsSync)(file)) return TOOLS_NOT_READ
    const r = await (this.deps.run ?? runToolsMode)(file, ['tools'], TOOLS_MODE_TIMEOUT_MS)
    if (r.timedOut || r.code !== 0) {
      this.deps.log?.(`[machine-tools] this computer's tools mode ${r.timedOut ? 'ran out of time' : `ended with ${r.code === null ? 'no exit code' : `exit ${r.code}`}`}: not read`)
      return TOOLS_NOT_READ
    }
    const reading = readToolsLine(r.stdout, system, this.now())
    if (!reading) {
      this.deps.log?.('[machine-tools] this computer\'s tools line did not read: not read')
      return TOOLS_NOT_READ
    }
    return { ok: true, reading }
  }
}
