/**
 * Drive an app that is RUNNING and that Playwright did not start (an installed
 * build: the one a person starts, and the one Setup starts after an update).
 * Its main process's inspector is switched on by process id
 * (process._debugProcess, which answers on 127.0.0.1:9229) and spoken to over
 * the inspector's own protocol, so the app is started with no switch of ours.
 * Only for the update-keeps-sessions check on a GitHub-hosted runner.
 *
 * Also the two process readings that check takes: the list of processes with
 * their parents and start times, and the end of one process tree by its id.
 */
import { execFile, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { groupAnswers, pidAnswers } from '../../helpers/started-processes'

const SYSTEM32 = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const PORT = 9229

export interface Proc { pid: number; ppid: number; name: string; exe: string; cmd: string; started: string }

const LIST = "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{pid=[int]$_.ProcessId;ppid=[int]$_.ParentProcessId;name=$_.Name;exe=$_.ExecutablePath;cmd=$_.CommandLine;started=$(if($_.CreationDate){$_.CreationDate.ToUniversalTime().ToString('o')}else{''})} } | ConvertTo-Json -Compress"

/** Every process of the runner, with its parent, command line and start time. */
export function processes(): Promise<Proc[]> {
  return new Promise((resolve, reject) => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', LIST], { windowsHide: true, timeout: 60_000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(new Error(`the process list could not be read: ${err.message}`))
      try {
        const rows = JSON.parse(stdout) as Array<Partial<Proc>>
        resolve(rows.map((r) => ({ pid: Number(r.pid), ppid: Number(r.ppid), name: String(r.name ?? ''), exe: String(r.exe ?? ''), cmd: String(r.cmd ?? ''), started: String(r.started ?? '') })))
      } catch (e) {
        reject(new Error(`the process list did not parse: ${(e as Error).message}`))
      }
    })
  })
}

/** Everything under `root`, nearest first. A child counts only where it started after its parent (a parent id can be used again). */
export function under(all: readonly Proc[], root: number): Proc[] {
  const out: Proc[] = []
  const seen = new Set<number>([root])
  const queue = all.filter((p) => p.pid === root)
  while (queue.length) {
    const parent = queue.shift()!
    for (const p of all) {
      if (p.ppid !== parent.pid || seen.has(p.pid) || (p.started && parent.started && p.started < parent.started)) continue
      seen.add(p.pid)
      out.push(p)
      queue.push(p)
    }
  }
  return out
}

/** End one process and its tree, by its id. */
export function endTree(pid: number): void {
  if (!pid) return
  spawnSync(path.join(SYSTEM32, 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 })
}

/** Whether a process is there. A number below 0 names the process group its leader leads (the app's own tree, waited for on Linux and macOS). */
export const alive = (id: number): boolean => (id < 0 ? groupAnswers(-id) : pidAnswers(id))

/** The main process of the app at `exe`: not one of its Electron children (--type=) and not the app's program used as node (a script argument). */
export function mainProcessesOf(all: readonly Proc[], exe: string): Proc[] {
  const want = exe.toLowerCase()
  return all.filter((p) => p.exe.toLowerCase() === want && !/\s--type=/.test(p.cmd) && !/\.(c|m)?js(["'\s]|$)/i.test(p.cmd))
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function inspectorUrl(): Promise<string | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(2_000) })
    const list = await res.json() as Array<{ webSocketDebuggerUrl?: string }>
    return list[0]?.webSocketDebuggerUrl ?? null
  } catch {
    return null
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void }

export interface RunningApp {
  pid: number
  /** Evaluate an expression in the app's main process (a promise is awaited). */
  main<T>(expression: string): Promise<T>
  /** Run a self-contained function in the app's window, as page.evaluate does. */
  page<A, T>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>
  screenshot(file: string): Promise<void>
  /** Close this connection only. Done before the app is made to exit: a process with a debugger attached waits for it. */
  detach(): void
}

/** The expression that finds the app's main window and leaves its webContents in `wc`. */
const WINDOW = "const { BrowserWindow } = process.mainModule.require('electron');"
  + "const wc = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).map((w) => w.webContents).find((c) => /\\/renderer\\/index\\.html/.test(c.getURL()));"

export async function attachApp(pid: number, ms = 90_000): Promise<RunningApp> {
  if (await inspectorUrl()) throw new Error(`port ${PORT} already answers: another debugger is there, so none was switched on`)
  const end = Date.now() + ms
  let url: string | null = null
  let why = ''
  while (!url) {
    try { (process as unknown as { _debugProcess: (p: number) => void })._debugProcess(pid) } catch (e) { why = (e as Error).message }
    await sleep(1_000)
    url = await inspectorUrl()
    if (!url && Date.now() > end) throw new Error(`the app (pid ${pid}) opened no inspector in ${ms} ms ${why}`)
  }
  const ws = new WebSocket(url)
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true })
    ws.addEventListener('error', () => reject(new Error('the inspector connection did not open')), { once: true })
  })
  const pending = new Map<number, Pending>()
  let next = 0
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message?: string } }
    const p = m.id === undefined ? undefined : pending.get(m.id)
    if (!p) return
    pending.delete(m.id!)
    if (m.error) p.reject(new Error(m.error.message ?? 'inspector error'))
    else p.resolve(m.result)
  })
  ws.addEventListener('close', () => {
    for (const p of pending.values()) p.reject(new Error('the inspector connection closed'))
    pending.clear()
  })
  const send = (method: string, params: unknown, timeout = 30_000): Promise<unknown> => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new Error('the inspector connection is closed'))
    const id = ++next
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} did not answer in ${timeout} ms`)) }, timeout)
    pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v) }, reject: (e) => { clearTimeout(timer); reject(e) } })
    ws.send(JSON.stringify({ id, method, params }))
  })
  async function main<T>(expression: string): Promise<T> {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true }) as { result?: { value?: T }; exceptionDetails?: { exception?: { description?: string }; text?: string } }
    if (r.exceptionDetails) throw new Error(`the app answered with an error: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
    return r.result?.value as T
  }
  const seen = await main<number>('process.pid')
  if (seen !== pid) { ws.close(); throw new Error(`the inspector on ${PORT} is process ${seen}, not ${pid}`) }
  return {
    pid,
    main,
    page: <A, T>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T> => {
      const code = `(${fn.toString()})(${JSON.stringify(arg === undefined ? null : arg)})`
      return main<T>(`(async () => { ${WINDOW} if (!wc || wc.isLoading()) throw new Error('the app has no window yet'); return await wc.executeJavaScript(${JSON.stringify(code)}, true) })()`)
    },
    screenshot: async (file: string) => {
      const png = await main<string>(`(async () => { ${WINDOW} if (!wc) return ''; return (await wc.capturePage()).toPNG().toString('base64') })()`)
      if (png) fs.writeFileSync(file, Buffer.from(png, 'base64'))
    },
    detach: () => { try { ws.close() } catch { /* closed */ } },
  }
}
