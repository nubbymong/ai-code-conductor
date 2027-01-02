#!/usr/bin/env node
// Vision's browser on a hosted runner (2.1.3-beta.42, MACU42 PR 2): what it costs
// while it runs, and, on macOS, what it does to the user's own Google Chrome.
//
// Run by the `vision-browser-probe` job of ci.yml, on a dispatch that names
// `vision_browser_probe`, on GitHub's own macOS, Windows and Ubuntu runners and
// never on a person's computer. It starts the runner's own Chrome the way the
// app does (the same arguments as src/main/vision-manager.ts buildBrowserLaunchArgs,
// the program started directly, detached, headless, with a profile folder of its
// own), then reads:
//
//  every system
//   - how many processes the browser is and how much memory they hold, bare and
//     after one session's page (the state a first vision call makes), so the
//     saving of starting it only when a tool is used is a number. Two figures:
//     the resident size summed over the processes (shared pages counted once for
//     each process: an upper bound), and what is the processes' own (Windows:
//     the private working set, as Task Manager's Memory column; Linux: the
//     proportional set size; macOS: the footprint the system tool reports);
//   - that nothing of it is left once it is ended (the end the app makes, by
//     the processes of its own profile folder).
//  macOS, for each way of starting it (the program directly, as the app does
//  now; open -n -g -j; Microsoft Edge in place of Chrome, when it is installed)
//   (a) whether macOS lists it as an app (lsappinfo: Foreground is what the
//       Dock shows; UIElement and BackgroundOnly are not shown there);
//   (b) what `open -a "Google Chrome"` does while it runs: starts the user's
//       own browser (a second main process that is not ours), or only wakes
//       ours, which has no window to show; and how the system lists ours after
//       it (the wake can turn it into a Foreground app);
//   (c) what is left of it when the user's own Chrome is ended the way
//       Command-Q ends it (SIGTERM to its main process): does ours still answer.
//
// It prints a table, writes it to the job summary and writes the readings to
// <out>/readings.json. A step that cannot be read says so in its cell; the
// script itself fails only on a mistake of its own. Nothing is read from or
// sent to any host but the runner's own loopback.
//
// The parsers are pure and exported: tests/unit/scripts/vision-browser-probe.test.ts
// holds them to recorded output.
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

// ── Pure parts ─────────────────────────────────────────────────────────────

/** The arguments the app starts its browser with (buildBrowserLaunchArgs, headless, no url). */
export function launchArgs(profileDir) {
  return [
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new', '--disable-gpu', '--window-position=-32000,-32000',
  ]
}

/** `ps -axo pid=,ppid=,rss=,command=`: one row per process (rss in KB). */
export function parsePs(text) {
  const rows = []
  for (const line of String(text).split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*\S)\s*$/.exec(line)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), rssKb: Number(m[3]), command: m[4] })
  }
  return rows
}

/** The Windows reading: Get-CimInstance Win32_Process as JSON (an object when there is one process). */
export function parseWin(text) {
  let v
  try { v = JSON.parse(String(text).trim() || '[]') } catch { return [] }
  const list = Array.isArray(v) ? v : [v]
  return list.filter((p) => p && typeof p.ProcessId === 'number').map((p) => ({
    pid: p.ProcessId, ppid: Number(p.ParentProcessId) || 0, rssKb: Math.round(Number(p.WorkingSetSize || 0) / 1024), command: String(p.CommandLine || ''),
  }))
}

/** The root process and all it started, by parent; plus any process whose command names `mark` (a crash handler reparented). */
export function treeOf(rows, rootPid, mark) {
  const keep = new Set([rootPid])
  let grew = true
  while (grew) {
    grew = false
    for (const r of rows) if (!keep.has(r.pid) && keep.has(r.ppid)) { keep.add(r.pid); grew = true }
  }
  return rows.filter((r) => keep.has(r.pid) || (mark && r.command.includes(mark)))
}

/** What a set of processes costs: how many, and their resident memory in MB (shared pages counted once for each process: an upper bound). */
export function costOf(rows) {
  return { processes: rows.length, megabytes: Math.round(rows.reduce((n, r) => n + r.rssKb, 0) / 1024) }
}

/** `footprint -p <pid>`: the process's footprint in MB ("Footprint: 25 MB", KB, GB), or null. */
export function parseFootprint(text) {
  const m = /Footprint:\s+([\d.,]+)\s*(KB|MB|GB)\b/i.exec(String(text))
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  if (!Number.isFinite(n)) return null
  const unit = m[2].toUpperCase()
  return unit === 'KB' ? n / 1024 : unit === 'GB' ? n * 1024 : n
}

/** Windows' Win32_PerfFormattedData_PerfProc_Process as JSON: the private working set (bytes) of each process, by pid. */
export function parsePrivateWin(text) {
  let v
  try { v = JSON.parse(String(text).trim() || '[]') } catch { return new Map() }
  const out = new Map()
  for (const p of Array.isArray(v) ? v : [v]) if (p && typeof p.IDProcess === 'number') out.set(p.IDProcess, Number(p.WorkingSetPrivate) || 0)
  return out
}

/** /proc/<pid>/smaps_rollup: the proportional set size in kB, or null. */
export function parsePss(text) {
  const m = /^Pss:\s+(\d+)\s+kB/m.exec(String(text))
  return m ? Number(m[1]) : null
}

/** A browser's main process: not one of its helpers (`--type=`), not the crash handler. */
export function isMainBrowser(command) {
  return !/--type=/.test(command) && !/crashpad|chrome_crashpad_handler/i.test(command) && /Contents\/MacOS\/(Google Chrome|Microsoft Edge)( |$)/.test(command)
}

/** `lsappinfo list`: one entry per app, with its name, pid and type (Foreground, UIElement or BackgroundOnly). */
export function parseLsappinfo(text) {
  const apps = []
  let cur = null
  for (const line of String(text).split('\n')) {
    const head = /^\s*\d+\)\s+"(.*)"\s+ASN:/.exec(line)
    if (head) { cur = { name: head[1], pid: null, type: null }; apps.push(cur); continue }
    if (!cur) continue
    const m = /pid\s*=\s*(\d+)\s+type="(\w+)"/.exec(line)
    if (m) { cur.pid = Number(m[1]); cur.type = m[2] }
  }
  return apps
}

/** How a Chrome main process was started, from its command: ours (it names our profile folder) or someone else's. */
export function isOurs(command, profileDir) {
  return command.includes(`--user-data-dir=${profileDir}`)
}

/** The port the system gave a browser started with port 0: line 1 of DevToolsActivePort in its profile folder, or null. */
function portIn(profileDir) {
  try {
    const port = Number(fs.readFileSync(path.join(profileDir, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim())
    return Number.isInteger(port) && port > 0 ? port : null
  } catch { return null }
}

// ── The runner ─────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

function getJson(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => { try { resolve(JSON.parse(body)) } catch (e) { reject(e) } })
    })
    req.on('error', reject)
    req.on('timeout', () => { req.destroy(new Error('timeout')) })
  })
}

async function waitCdp(profileDir, ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const port = portIn(profileDir)
    if (port !== null) {
      try { return { port, version: await getJson(`http://127.0.0.1:${port}/json/version`) } } catch { /* not answering yet */ }
    }
    await sleep(250)
  }
  return null
}

async function answers(port) {
  try { await getJson(`http://127.0.0.1:${port}/json/version`, 1500); return true } catch { return false }
}

/** One session's page, as a first vision call makes it: an isolated context and a target in it (src/main/vision-manager.ts). */
async function makeSessionPage(version) {
  const ws = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('websocket')) })
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data))
    const p = pending.get(m.id)
    if (p) { pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) }
  }
  const call = (method, params) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })) })
  const { browserContextId } = await call('Target.createBrowserContext', { disposeOnDetach: false })
  await call('Target.createTarget', { url: 'about:blank', browserContextId })
  return () => { try { ws.close() } catch { /* gone */ } }
}

function psRows() {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,CommandLine | ConvertTo-Json -Compress"], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 60000 })
    return parseWin(out)
  }
  return parsePs(execFileSync('ps', ['axww', '-o', 'pid=,ppid=,rss=,command='], { encoding: 'utf8', maxBuffer: 1 << 27 }))
}

function chromePath(which) {
  if (process.platform === 'darwin') {
    return which === 'edge' ? '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  }
  if (process.platform === 'win32') return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  return '/usr/bin/google-chrome'
}

/** End everything that runs from `profile`, as the app's end does (by its profile folder), and wait for it to go. */
async function endProfile(profile) {
  const mine = () => psRows().filter((r) => r.command.includes(profile))
  for (const sig of ['TERM', 'KILL']) {
    for (const r of mine()) {
      try {
        if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(r.pid)], { stdio: 'ignore' })
        else process.kill(r.pid, sig === 'TERM' ? 'SIGTERM' : 'SIGKILL')
      } catch { /* already gone */ }
    }
    for (let i = 0; i < 20 && mine().length > 0; i++) await sleep(250)
    if (mine().length === 0) return true
  }
  return mine().length === 0
}

function lsapps() {
  try { return parseLsappinfo(execFileSync('lsappinfo', ['list'], { encoding: 'utf8', timeout: 20000 })) } catch (e) { return { error: String(e.message || e).slice(0, 120) } }
}

const typeOfPid = (apps, pid) => (Array.isArray(apps) ? (apps.find((a) => a.pid === pid)?.type ?? 'not listed') : `unread: ${apps.error}`)

async function startBrowser(variant, profile) {
  const args = launchArgs(profile)
  if (variant.via === 'open') {
    spawnSync('open', ['-n', '-g', '-j', '-a', variant.app, '--args', ...args], { stdio: 'ignore', timeout: 30000 })
  } else {
    const child = spawn(variant.exe, args, { detached: true, stdio: 'ignore' })
    child.on('error', () => { /* seen as no answer below */ })
    child.unref()
  }
  const up = await waitCdp(profile, 40000)
  if (!up) return { version: null, pid: null, port: null }
  await sleep(1500)
  const main = psRows().find((r) => isOurs(r.command, profile) && !/--type=/.test(r.command))
  return { version: up.version, port: up.port, pid: main ? main.pid : null }
}

/** What the processes hold of their own, in MB, where the system can say; null where it cannot. */
function privateMb(rows) {
  try {
    if (process.platform === 'linux') {
      let kb = 0
      for (const r of rows) { const v = parsePss(fs.readFileSync(`/proc/${r.pid}/smaps_rollup`, 'utf8')); if (v !== null) kb += v }
      return Math.round(kb / 1024)
    }
    if (process.platform === 'win32') {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Select-Object IDProcess,WorkingSetPrivate | ConvertTo-Json -Compress"], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 60000 })
      const by = parsePrivateWin(out)
      let bytes = 0
      for (const r of rows) bytes += by.get(r.pid) || 0
      return Math.round(bytes / 1048576)
    }
    if (process.platform === 'darwin') {
      let mb = 0
      let read = 0
      for (const r of rows) {
        let v = null
        try { v = parseFootprint(execFileSync('footprint', ['-p', String(r.pid)], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] })) } catch { /* not readable */ }
        if (v !== null) { mb += v; read++ }
      }
      return read === rows.length ? Math.round(mb) : null
    }
  } catch { /* not read */ }
  return null
}

/** The cost of the browser started from `profile`, bare and with one session's page. */
async function measure(profile, version, pid) {
  await sleep(3000)
  const bareRows = treeOf(psRows(), pid, profile)
  const bare = { ...costOf(bareRows), privateMb: privateMb(bareRows) }
  const closeWs = await makeSessionPage(version)
  await sleep(3000)
  const pageRows = treeOf(psRows(), pid, profile)
  const withPage = { ...costOf(pageRows), privateMb: privateMb(pageRows) }
  closeWs()
  return { bare, withPage }
}

async function probeVariant(variant, out) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vprobe-'))
  const profile = path.join(base, 'vision-profile')
  const userProfile = path.join(base, 'user-profile')
  const row = { id: variant.id, label: variant.label, ok: false }
  try {
    if (!fs.existsSync(variant.exe)) { row.note = 'not installed on the runner'; return row }
    const started = await startBrowser(variant, profile)
    if (!started.version || !started.pid) { row.note = 'the browser did not answer on its debug port within 40 s'; return row }
    const port = started.port
    row.ok = true
    row.version = String(started.version.Browser || '')
    Object.assign(row, await measure(profile, started.version, started.pid))
    if (process.platform === 'darwin') {
      // (a) listed as an app?
      const apps = lsapps()
      row.listed = typeOfPid(apps, started.pid)
      // (b) `open -a "Google Chrome"` while it runs.
      const before = psRows().filter((r) => isMainBrowser(r.command)).map((r) => r.pid)
      spawnSync('open', ['-a', 'Google Chrome'], { stdio: 'ignore', timeout: 30000 })
      await sleep(7000)
      const afterRows = psRows().filter((r) => isMainBrowser(r.command))
      const own = afterRows.filter((r) => /Google Chrome/.test(r.command) && !isOurs(r.command, profile) && !before.includes(r.pid))
      row.openA = own.length > 0 ? 'started a Google Chrome of its own' : 'started nothing new (it woke ours, or did nothing)'
      row.stillAnswersAfterOpen = await answers(port)
      row.listedAfterOpen = typeOfPid(lsapps(), started.pid)
      for (const r of own) { try { process.kill(r.pid, 'SIGTERM') } catch { /* gone */ } }
      await sleep(3000)
      // (c) the user's own Chrome, ended the way Command-Q ends it.
      spawnSync('open', ['-n', '-a', 'Google Chrome', '--args', `--user-data-dir=${userProfile}`, '--no-first-run', '--no-default-browser-check'], { stdio: 'ignore', timeout: 30000 })
      await sleep(7000)
      const userMain = psRows().find((r) => isMainBrowser(r.command) && r.command.includes(userProfile))
      if (!userMain) {
        row.quit = 'the user\'s Chrome did not start for the probe'
      } else {
        try { process.kill(userMain.pid, 'SIGTERM') } catch { /* gone */ }
        for (let i = 0; i < 40 && psRows().some((r) => r.pid === userMain.pid); i++) await sleep(250)
        await sleep(2000)
        const still = await answers(port)
        const appsAfter = lsapps()
        row.quit = still ? 'ours kept running and answering' : 'ours ended with it'
        row.listedAfterQuit = typeOfPid(appsAfter, started.pid)
      }
    }
    return row
  } catch (e) {
    row.note = `the probe stopped: ${String(e && e.message || e).slice(0, 160)}`
    return row
  } finally {
    // Ended as the app ends it, and checked: nothing of it may be left.
    try { await endProfile(userProfile) } catch { /* nothing */ }
    let left = -1
    try { await endProfile(profile); left = psRows().filter((r) => r.command.includes(profile)).length } catch { /* unread */ }
    row.leftAfterEnd = left
    try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* the runner is thrown away */ }
  }
}

export function tableOf(system, rows) {
  const lines = [`### Vision's browser on ${system}`, '']
  const cell = (v) => (v === undefined || v === null || v === '' ? '-' : String(v))
  const mac = system.startsWith('macOS')
  lines.push(mac
    ? '| Start | Version | Bare (processes, resident MB, own MB) | With a session page | (a) listed as | (b) open -a "Google Chrome" | (c) user quits Chrome | Left after end | Note |'
    : '| Start | Version | Bare (processes, resident MB, own MB) | With a session page | Left after end | Note |')
  lines.push(mac ? '|---|---|---|---|---|---|---|---|---|' : '|---|---|---|---|---|---|')
  for (const r of rows) {
    const figures = (c) => (c ? `${c.processes}, ${c.megabytes}${c.privateMb !== undefined ? `, ${c.privateMb === null ? 'not read' : c.privateMb}` : ''}` : '-')
    const bare = figures(r.bare)
    const page = figures(r.withPage)
    lines.push(mac
      ? `| ${cell(r.label)} | ${cell(r.version)} | ${bare} | ${page} | ${cell(r.listed)}${r.listedAfterQuit ? ` (after the quit: ${r.listedAfterQuit})` : ''} | ${cell(r.openA)}${r.listedAfterOpen ? ` (ours then: ${r.listedAfterOpen})` : ''}${r.stillAnswersAfterOpen === false ? '; ours stopped answering' : ''} | ${cell(r.quit)} | ${cell(r.leftAfterEnd)} | ${cell(r.note)} |`
      : `| ${cell(r.label)} | ${cell(r.version)} | ${bare} | ${page} | ${cell(r.leftAfterEnd)} | ${cell(r.note)} |`)
  }
  return lines.join('\n')
}

async function main() {
  const out = process.argv[2] || path.join(os.tmpdir(), 'vision-probe-out')
  fs.mkdirSync(out, { recursive: true })
  const system = process.platform === 'darwin' ? `macOS ${os.release()} ${os.arch()}` : process.platform === 'win32' ? `Windows ${os.release()} ${os.arch()}` : `Linux ${os.release()} ${os.arch()}`
  const variants = [{ id: 'direct', label: 'As the app starts it now: the program, detached, headless', exe: chromePath('chrome'), via: 'spawn', app: 'Google Chrome' }]
  if (process.platform === 'darwin') {
    variants.push({ id: 'open-n', label: 'open -n -g -j -a "Google Chrome"', exe: chromePath('chrome'), via: 'open', app: 'Google Chrome' })
    variants.push({ id: 'edge', label: 'Microsoft Edge, started as the app does', exe: chromePath('edge'), via: 'spawn', app: 'Microsoft Edge' })
  }
  const rows = []
  for (const v of variants) {
    log(`probing: ${v.label}`)
    rows.push(await probeVariant(v, out))
  }
  const table = tableOf(system, rows)
  log(table)
  fs.writeFileSync(path.join(out, 'readings.json'), JSON.stringify({ system, rows }, null, 2))
  fs.writeFileSync(path.join(out, 'table.md'), table + '\n')
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, table + '\n\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e); process.exit(1) })
}
