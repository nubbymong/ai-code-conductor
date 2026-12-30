// README staging: the ONE throwaway staging root every staging script works in
// (WP2 PR 4, P4.11 review C-1, C-2, C-6). Plain CommonJS with no dependencies:
// seed.js, launch.js, scripts/guide-walks and scripts/perf require it, and the
// unit suite reads it directly (tests/unit/scripts/readme-stage.test.ts).
//
// The rules, all checked before anything is written, renamed or deleted, and
// failing closed (a StageRefusal; the scripts exit 2):
//  - CCC_STAGE_ROOT names the root. It is resolved to its real path first
//    (fs.realpathSync.native of its deepest existing part: system links above
//    it, such as macOS's /var -> /private/var, 8.3 short names, subst and
//    mapped drives are resolved), and from then on only that real path is
//    used. The root itself may not be a link, nor UNC or a device path, and no
//    folder below it that the scripts use may be a link. It carries this
//    tool's marker file: the seed makes the marker only in a folder that is
//    absent or empty, so a folder with other content is never taken as a root.
//  - The root is never the real home, nor a folder holding it, nor inside the
//    real ~/.claude or ~/.codex, the app data folders under %LOCALAPPDATA% and
//    %APPDATA% (the app's, the npm prefix, Anthropic's), the installed app's
//    data or resources folder (as the installer recorded them in the
//    registry), or C:\dev.
//  - Every other CCC_STAGE_* folder is inside the root (default: the layout
//    the training tool's launch environment uses, capture-env.ts), with no
//    link between the root and it.
//  - The project folders the fictional configs name live under C:\dev (or
//    CCC_STAGE_DEV, inside the root). The seed makes only folders that do not
//    exist yet, marks each one, records it, and never overwrites a file; a
//    folder that exists without its mark stops the run. --restore removes only
//    recorded entries that are still exactly one of those marked folders.
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const MARKER = '.ccc-readme-stage'
const MARKER_TEXT = 'ccc-readme-stage v1: a throwaway staging root made by scripts/readme-shots/stage. Safe to delete.\n'
const DEV_MARKER = '.ccc-readme-stage-project'
/** The top-level project folders the fictional configs name (content.js). */
const DEV_TOPS = Object.freeze(['web', 'platform', 'data', 'notes'])
const REAL_DEV = 'C:\\dev'

class StageRefusal extends Error {}
const refuse = (msg) => { throw new StageRefusal(msg) }

const isWin = (platform) => platform === 'win32'
function pathApi(platform) { return isWin(platform) ? path.win32 : path.posix }
/** A comparable spelling: resolved, no trailing separator, case-folded on
 *  Windows (an overlap check that errs refuses, never allows). */
function cmp(p, platform) {
  const P = pathApi(platform)
  let s = P.resolve(p)
  while (s.length > P.parse(s).root.length && /[\\/]$/.test(s)) s = s.slice(0, -1)
  return isWin(platform) ? s.toLowerCase() : s
}
function inside(child, parent, platform = process.platform) {
  const P = pathApi(platform)
  const rel = P.relative(cmp(parent, platform), cmp(child, platform))
  return rel !== '' && !rel.startsWith('..') && !P.isAbsolute(rel)
}
const same = (a, b, platform = process.platform) => cmp(a, platform) === cmp(b, platform)
const sameOrInside = (a, b, platform = process.platform) => same(a, b, platform) || inside(a, b, platform)

/** A link (symbolic link or junction) at `p`, if `p` exists. */
function isLink(p) {
  let st
  try { st = fs.lstatSync(p) } catch { return false }
  if (st.isSymbolicLink()) return true
  if (st.isDirectory()) { try { fs.readlinkSync(p); return true } catch { return false } }
  return false
}

/** No link at `p` or on the way down to it from `root` (`root` itself
 *  included), for the parts that exist. Links ABOVE `root` are not looked
 *  at: the root is already its real path (resolveStage). */
function noLinkBelow(root, p, platform = process.platform, deps = {}) {
  const P = pathApi(platform)
  const linked = deps.isLink || isLink
  const exists = deps.exists || fs.existsSync
  const rel = P.relative(P.resolve(root), P.resolve(p))
  if (rel.startsWith('..') || P.isAbsolute(rel)) return false
  let cur = P.resolve(root)
  if (exists(cur) && linked(cur)) return false
  for (const part of rel.split(/[\\/]/).filter(Boolean)) {
    cur = P.join(cur, part)
    if (!exists(cur)) return true
    if (linked(cur)) return false
  }
  return true
}

/** The installed app's data and resources folders as its installer recorded
 *  them (HKCU), on Windows; empty elsewhere or when unrecorded. */
function registryFolders(platform = process.platform) {
  if (!isWin(platform)) return []
  const out = []
  for (const key of ['HKCU\\Software\\AI Code Conductor', 'HKCU\\Software\\Claude Command Center', 'HKCU\\Software\\Claude Conductor']) {
    for (const name of ['DataDirectory', 'ResourcesDirectory']) {
      try {
        const text = execFileSync('reg', ['query', key, '/v', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 5000 })
        const m = text.match(new RegExp(`${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+)`))
        if (m && m[1].trim()) out.push(m[1].trim())
      } catch { /* not recorded */ }
    }
  }
  return out
}

/** The real folders a staging root must keep clear of. `env` is the
 *  operator's environment; the real home also comes from the account itself
 *  (os.userInfo), which no variable can redirect. */
function protectedFolders(env = process.env, platform = process.platform, deps = {}) {
  const P = pathApi(platform)
  const homes = new Set()
  const add = (s, v) => { if (typeof v === 'string' && v && P.isAbsolute(v)) s.add(P.resolve(v)) }
  add(homes, (deps.userHome || (() => { try { return os.userInfo().homedir } catch { return '' } }))())
  add(homes, (deps.osHome || os.homedir)())
  for (const k of ['USERPROFILE', 'HOME']) add(homes, env[k])
  const appRoots = new Set()
  for (const h of homes) { add(appRoots, P.join(h, 'AppData', 'Local')); add(appRoots, P.join(h, 'AppData', 'Roaming')) }
  for (const k of ['LOCALAPPDATA', 'APPDATA']) add(appRoots, env[k])
  const within = new Set() // the root may not be in any of these
  for (const h of homes) for (const d of ['.claude', '.codex', '.config/ai-code-conductor', '.ai-code-conductor', '.claude-conductor', 'Library/Application Support/AI Code Conductor', 'Library/Application Support/Claude Conductor']) add(within, P.join(h, d))
  for (const a of appRoots) {
    for (const d of ['AI Code Conductor', 'Claude Command Center', 'Claude Conductor', 'ai-code-conductor', 'claude-conductor', 'npm', 'Anthropic', P.join('Programs', 'AI Code Conductor')]) add(within, P.join(a, d))
  }
  for (const f of (deps.registryFolders || registryFolders)(platform)) add(within, f)
  if (isWin(platform)) add(within, REAL_DEV)
  return { homes: [...homes], appRoots: [...appRoots], within: [...within] }
}

/** A UNC (`\\server\share`) or device (`\\?\`, `\\.\`) spelling, on Windows. */
const uncOrDevice = (p, platform) => isWin(platform) && /^[\\/]{2}/.test(String(p))

/** `p` as the file system names it (P4.11 review V-1): the real path of its
 *  deepest existing ancestor (fs.realpathSync.native resolves 8.3 short
 *  names, subst drives and drives mapped to a share), with the parts that do
 *  not exist yet joined on. A spelling the overlap checks would otherwise
 *  miss (C:\Users\EXAMPL~1\.codex, S:\.codex for a subst onto the home)
 *  becomes the folder it is. */
function canonicalPath(p, platform = process.platform, deps = {}) {
  const P = pathApi(platform)
  const exists = deps.exists || fs.existsSync
  const real = deps.realpath || ((x) => fs.realpathSync.native(x))
  let cur = P.resolve(p)
  const rest = []
  for (;;) {
    if (exists(cur)) {
      let r = cur
      try { r = real(cur) } catch { /* unreadable: keep the spelling */ }
      return rest.length ? P.join(r, ...rest.reverse()) : r
    }
    const parent = P.dirname(cur)
    if (parent === cur) return P.resolve(p)
    rest.push(P.basename(cur))
    cur = parent
  }
}

/** Resolve the staging layout from `env` and check every rule except the
 *  marker. Throws StageRefusal. Pure apart from reading the file system. */
function resolveStage(env = process.env, platform = process.platform, deps = {}) {
  const P = pathApi(platform)
  const raw = env.CCC_STAGE_ROOT
  if (typeof raw !== 'string' || !raw || !P.isAbsolute(raw)) refuse('CCC_STAGE_ROOT must name the staging root (an absolute path)')
  if (uncOrDevice(raw, platform)) refuse(`the staging root ${raw} is a UNC or device path: give a local folder`)
  const GIVEN = P.resolve(raw)
  const linked = deps.isLink || isLink
  const exists = deps.exists || fs.existsSync
  // A root that is itself a link stays refused, wherever it points.
  if (exists(GIVEN) && linked(GIVEN)) refuse(`the staging root ${GIVEN} is a link`)
  // From here on, only the real path of the root (links above it resolved).
  const canon = (p) => canonicalPath(p, platform, deps)
  const ROOT = canon(GIVEN)
  if (uncOrDevice(ROOT, platform)) refuse(`the staging root ${GIVEN} is on a UNC or device path (${ROOT}): give a local folder`)
  if (same(ROOT, P.parse(ROOT).root, platform) || same(GIVEN, P.parse(GIVEN).root, platform)) refuse(`the staging root ${GIVEN} is a drive root`)
  // V-1: the protected folders in both spellings (as given and real); the
  // root in its given spelling too (it only adds refusals).
  const roots = [ROOT, GIVEN]
  const both = (list) => list.flatMap((x) => [x, canon(x)])
  const prot = protectedFolders(env, platform, deps)
  for (const h of both(prot.homes)) for (const r of roots) if (sameOrInside(h, r, platform)) refuse(`the staging root ${GIVEN} is or holds the home folder ${h}`)
  for (const a of both(prot.appRoots)) for (const r of roots) if (sameOrInside(a, r, platform)) refuse(`the staging root ${GIVEN} is or holds the app data folder ${a}`)
  for (const w of both(prot.within)) for (const r of roots) if (sameOrInside(r, w, platform) || inside(w, r, platform)) refuse(`the staging root ${GIVEN} overlaps ${w}`)

  // A staging folder: given in either spelling of the root, it is mapped onto
  // the real root (the same folder), must be strictly inside it, and no folder
  // from the root down to it may be a link.
  const sub = (name, fallback) => {
    const v = env[name]
    if (v && !P.isAbsolute(v)) refuse(`${name} must be an absolute path`)
    if (v && uncOrDevice(v, platform)) refuse(`${name} (${v}) is a UNC or device path`)
    let p = fallback
    if (v) {
      const given = P.resolve(v)
      if (inside(given, ROOT, platform)) p = given
      else if (inside(given, GIVEN, platform)) p = P.join(ROOT, P.relative(P.resolve(GIVEN), given))
      else refuse(`${name} (${given}) is not inside the staging root ${ROOT}`)
    }
    if (!noLinkBelow(ROOT, p, platform, deps)) refuse(`${name} (${p}) has a link on its path`)
    if (!inside(canon(p), ROOT, platform)) refuse(`${name} (${p}) is not inside the staging root ${ROOT} by its real path`)
    return p
  }
  const DATA = sub('CCC_STAGE_DATA', P.join(ROOT, 'data'))
  const stage = {
    ROOT,
    DATA,
    RES: sub('CCC_STAGE_RES', P.join(DATA, 'resources')),
    // The training tool's launch layout (capture-env.ts): home and fake CLIs in the data root.
    HOME: sub('CCC_STAGE_HOME', P.join(DATA, 'home')),
    NPM_BIN: sub('CCC_STAGE_NPM_BIN', P.join(DATA, 'fake-bin')),
    RUNNER: sub('CCC_STAGE_RUNNER', P.join(ROOT, 'runner')),
    DEV: env.CCC_STAGE_DEV ? sub('CCC_STAGE_DEV', '') : (isWin(platform) ? REAL_DEV : P.join(ROOT, 'dev')),
  }
  return stage
}

/** The marker: made only in a root that is absent or empty (`create`), else
 *  it must already be there with this tool's text. */
function ensureMarker(ROOT, { create }) {
  const m = path.join(ROOT, MARKER)
  let st = null
  try { st = fs.lstatSync(ROOT) } catch { /* absent */ }
  if (st && (!st.isDirectory() || isLink(ROOT))) refuse(`the staging root ${ROOT} is not a plain folder`)
  if (st) {
    let text = null
    try { text = fs.readFileSync(m, 'utf8') } catch { /* none */ }
    if (text !== null) {
      if (!text.startsWith('ccc-readme-stage v1')) refuse(`${m} is not this tool's marker`)
      return 'present'
    }
    if (!create) refuse(`the staging root ${ROOT} has no staging marker (run the seed first)`)
    if (fs.readdirSync(ROOT).length) refuse(`${ROOT} is not empty and has no staging marker: not a staging root of this tool`)
  } else if (!create) {
    refuse(`the staging root ${ROOT} does not exist`)
  }
  fs.mkdirSync(ROOT, { recursive: true })
  fs.writeFileSync(m, MARKER_TEXT, { flag: 'wx' })
  return 'made'
}

/** Before the seed writes anything: each project folder it would make under
 *  DEV is either absent or one this tool made (marked). */
function checkDevTargets(DEV, deps = {}) {
  const linked = deps.isLink || isLink
  // The projects folder itself may not be a link (links above it are its
  // real path's business, as for the root); nor may a project folder.
  if (fs.existsSync(DEV) && linked(DEV)) refuse(`the projects folder ${DEV} is a link`)
  for (const t of DEV_TOPS) {
    const p = path.join(DEV, t)
    if (!fs.existsSync(p)) continue
    if (linked(p) || !fs.lstatSync(p).isDirectory() || !fs.existsSync(path.join(p, DEV_MARKER))) {
      refuse(`${p} already exists and was not made by this tool: refusing to write into it`)
    }
  }
}

/** A recorded project folder still safe to remove: an absolute path that is
 *  exactly DEV\<one of DEV_TOPS>, a plain folder, and marked by this tool. */
function validDevEntry(entry, DEV, platform = process.platform) {
  const P = pathApi(platform)
  if (typeof entry !== 'string' || !entry || !P.isAbsolute(entry)) return false
  const abs = P.resolve(entry)
  if (same(abs, P.parse(abs).root, platform)) return false
  if (!same(P.dirname(abs), DEV, platform)) return false
  if (!DEV_TOPS.includes(P.basename(abs).toLowerCase())) return false
  if (isLink(abs)) return false
  try { if (!fs.lstatSync(abs).isDirectory()) return false } catch { return false }
  return fs.existsSync(P.join(abs, DEV_MARKER))
}

/** Remove `p` without ever entering a link (a link is removed as a link). */
function removeNoFollow(p) {
  let st
  try { st = fs.lstatSync(p) } catch { return }
  if (isLink(p)) { try { fs.unlinkSync(p) } catch { fs.rmdirSync(p) } return }
  if (st.isDirectory()) {
    for (const n of fs.readdirSync(p)) removeNoFollow(path.join(p, n))
    fs.rmdirSync(p)
    return
  }
  try { fs.unlinkSync(p) } catch { fs.chmodSync(p, 0o666); fs.unlinkSync(p) }
}

/** The launch record launch.js writes, by which a tool attaches to the app (scripts/perf). */
function launchRecordPath(stage) { return path.join(stage.RUNNER, 'launch.json') }
function readLaunchRecord(stage) {
  let rec
  try { rec = JSON.parse(fs.readFileSync(launchRecordPath(stage), 'utf8')) } catch { refuse('no launch record: start the app with launch.js first') }
  if (!rec || !Number.isInteger(rec.port) || rec.port <= 0 || !Number.isInteger(rec.pid)) refuse('the launch record is not readable')
  if (typeof rec.dataDir !== 'string' || !same(rec.dataDir, stage.DATA)) refuse('the launch record names another data folder')
  return rec
}

/** ps writes the start time in one form, whatever region the computer is set to
 *  (LC_TIME), and a path in its own letters: the character set stays the
 *  computer's (LC_CTYPE). LC_ALL would go before both, so it is emptied. */
const psLocale = (env) => ({ LC_ALL: '', LC_CTYPE: env.LC_ALL || env.LC_CTYPE || env.LANG || '', LC_TIME: 'C' })
const runCmd = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 20000, env: { ...process.env, ...psLocale(process.env) } })

/** Nothing has `pid`: told without starting a program for it. */
const nothingHas = (pid) => { try { process.kill(pid, 0); return false } catch (e) { return e.code === 'ESRCH' } }

/** What process `pid` is now: its executable (Windows) or command line
 *  (ps on macOS and Linux) and its start time; null when it is gone;
 *  undefined when it could not be told (the look failed or timed out, its
 *  answer could not be read, or the process does not say its program), which a
 *  caller that ends the app must never take as gone. On Windows the process
 *  itself is asked, not the management service, which can take longer than the
 *  look may on a busy computer; only "no such process" (ObjectNotFound) prints
 *  nothing and exits 0. It answers in UTF-8, so a path keeps its letters. A
 *  look starts a program, which can take long on a busy computer: a process
 *  that is gone is told first, without one (not where a caller gives its own
 *  runner: its pids are made up). */
function processIdentity(pid, platform = process.platform, exec = runCmd) {
  const n = Number(pid)
  if (!Number.isInteger(n) || n <= 0) return null
  if (exec === runCmd && nothingHas(n)) return null
  try {
    if (isWin(platform)) {
      const row = String(exec('powershell.exe', ['-NoProfile', '-Command', `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; try { $p = Get-Process -Id ${n} -ErrorAction Stop; if ($p.Path) { $p.Path + '|' + $p.StartTime.ToUniversalTime().ToString('o') } else { exit 1 } } catch { if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { exit 1 } }; exit 0`])).trim()
      if (!row) return null
      const i = row.lastIndexOf('|')
      const startedAt = Date.parse(row.slice(i + 1))
      return i > 0 && Number.isFinite(startedAt) ? { command: row.slice(0, i), startedAt } : undefined
    }
    // ps -o lstart: "Sat Oct  3 11:00:03 2026" (local time, whole seconds), then the command line.
    const row = String(exec('ps', ['-p', String(n), '-o', 'lstart=', '-o', 'command='])).trim()
    if (!row) return null
    const m = row.match(/^(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/)
    const startedAt = m ? Date.parse(m[1].replace(/\s+/g, ' ')) : NaN
    return Number.isFinite(startedAt) ? { command: m[2], startedAt } : undefined
  } catch (e) {
    // ps ends with 1 and says nothing where there is no such process.
    return !isWin(platform) && e && e.status === 1 ? null : undefined
  }
}

/** The process is the one launch.js recorded: the recorded executable (the
 *  command's start on macOS and Linux), started no earlier than the record
 *  (ps rounds to whole seconds). */
function isRecordedProcess(rec, ident, platform = process.platform) {
  if (!rec || !ident || !Number.isFinite(ident.startedAt) || typeof rec.exe !== 'string') return false
  const since = Date.parse(rec.startedAt)
  if (!Number.isFinite(since) || ident.startedAt < since - 2000) return false
  return isWin(platform) ? same(ident.command, rec.exe, platform) : ident.command === rec.exe || ident.command.startsWith(rec.exe + ' ')
}

/** The pid listening on `port` on the loopback; null when nothing listens;
 *  undefined when it could not be told (the check failed or timed out),
 *  which a caller must treat as busy, never as free. On Windows only the
 *  query's own "no match" (ObjectNotFound) prints nothing and exits 0; any
 *  other error of it (a CIM or WMI failure, the cmdlet missing) exits 1.
 *  The closing `exit 0` is needed: `powershell -Command` exits 1 after a
 *  caught error unless the script says otherwise. */
function portOwnerPid(port, platform = process.platform, exec = runCmd) {
  const n = Number(port)
  let out
  try {
    out = isWin(platform)
      ? String(exec('powershell.exe', ['-NoProfile', '-Command', `try { (Get-NetTCPConnection -State Listen -LocalPort ${n} -ErrorAction Stop | Select-Object -First 1).OwningProcess } catch { if ($_.CategoryInfo.Category -ne 'ObjectNotFound' -or $_.Exception -is [System.Management.Automation.CommandNotFoundException]) { exit 1 } }; exit 0`]))
      : String(exec('lsof', ['-nP', `-iTCP:${n}`, '-sTCP:LISTEN', '-t']))
  } catch (e) {
    // lsof exits 1, printing nothing, when nothing listens.
    if (!isWin(platform) && e && e.status === 1 && !String(e.stdout || '').trim()) return null
    return undefined
  }
  const pid = Number(out.trim().split(/\s+/)[0])
  return Number.isInteger(pid) && pid > 0 ? pid : null
}

/** Before a tool attaches: the recorded app is still the process launch.js
 *  started, and it is what holds the recorded debug port. */
function checkLaunchedApp(rec, deps = {}) {
  const platform = deps.platform || process.platform
  const exec = deps.exec || runCmd
  const ident = processIdentity(rec.pid, platform, exec)
  if (ident === undefined) refuse(`it could not be told whether the recorded app (pid ${rec.pid}) is running: the look for it failed`)
  if (!isRecordedProcess(rec, ident, platform)) refuse(`the recorded app (pid ${rec.pid}) is not running any more: start it with launch.js`)
  const owner = portOwnerPid(rec.port, platform, exec)
  if (owner !== rec.pid) refuse(`port ${rec.port} is not held by the recorded app (pid ${rec.pid}; held by ${owner === null ? 'nothing' : owner === undefined ? 'an unknown process: the port check failed' : 'pid ' + owner})`)
}

module.exports = {
  psLocale, nothingHas,
  canonicalPath, processIdentity, isRecordedProcess, portOwnerPid, checkLaunchedApp,
  MARKER, MARKER_TEXT, DEV_MARKER, DEV_TOPS, REAL_DEV, StageRefusal,
  inside, same, sameOrInside, isLink, noLinkBelow, protectedFolders, registryFolders,
  resolveStage, ensureMarker, checkDevTargets, validDevEntry, removeNoFollow, launchRecordPath, readLaunchRecord,
}
