// fake-mode.js: the performance harness's switch for the fake Claude CLI
// (scripts/perf/gen-sessions.cjs writes `mode`, idle, busy or fill, into the
// fake-stage.json beside fake-claude.js, and with --load its `load` knobs;
// seed.js copies this file there too). fake-claude.js requires it only when
// that file holds a mode, so the README pipeline never loads it.
//
// The load knobs (the beta.33 probes, scripts/perf/README.md): each is off
// unless fake-stage.json's `load` sets it, so a CLI with no `load` runs
// exactly as it did before them.
//   statusPerSec         busy: the status file written this many times a
//                        second, its duration and token figures changing on
//                        every write
//   chunksPerSec         busy: this many output chunks a second (chunkKind)
//   profileJsonBytes     busy: the profile home's .claude.json rewritten at
//   profileJsonEverySec  about this size once every this many seconds
//                        (profileJsonText), and only while that file is
//   root                 inside this folder (the staging root). Every CLI
//                        on a profile shares its file: the first of them
//                        in each period writes it and the rest leave it
//                        (profileJsonRewriter), so each profile's file
//                        changes once a period whatever N is.
//   fillLines            fill: the lines printed once on entering the mode
//   hooksPerSec          busy: hook events sent this many times a second
//                        (hookTarget, hookEvent), as Claude Code sends them: a
//                        POST to the http hook of its own settings file
//                        (--settings), or, for a session the session helper
//                        holds, one start of the helper's hook command with the
//                        event on its stdin; a 6 KB event each, PreToolUse then
//                        PostToolUse, with one event in forty a rare kind
//                        (UserPromptSubmit, Stop, SubagentStart, SubagentStop,
//                        in turn), each sent by the entry its own kind has in
//                        the file. A command hook is started as Claude Code
//                        starts it (hookStart): the shell form through Git's
//                        bash (-c) on Windows and /bin/sh elsewhere, so a
//                        Windows event costs four processes; the program form
//                        (Claude Code 2.1.139 and later: `command` and `args`)
//                        directly, two.
// The mode busy-nohooks is busy with no hook event sent: the hooks off of
// a hooks off/on pair (scripts/perf/run-matrix.cjs, kind hooks).
'use strict'

const fs = require('fs')
const path = require('path')

/** The modes a harness CLI knows. */
const MODES = Object.freeze(['idle', 'busy', 'fill', 'busy-nohooks'])
/** Whether a mode is busy: busy-nohooks is busy with its hook events held. */
const isBusyMode = (m) => m === 'busy' || m === 'busy-nohooks'
/** The lines fill prints when no knob says otherwise. */
const FILL_LINES = 10000
/** The most chunks one tick of the busy loop writes when it is behind. */
const MAX_CHUNKS_PER_TICK = 4
/** One hook event's body, in bytes (OPT40 PR 1: the size the 8 KB bound keeps). */
const HOOK_BYTES = 6144

/**
 * A reader of the mode in `file`: each call returns 'idle', 'busy' or
 * 'fill'. It reads the file again only when its modification time or size
 * changed, and keeps the mode it last read when the file cannot be read or
 * parsed (a write caught half way), trying again on the next call. `initial`
 * is the mode the CLI started with (busy when it is none of them). fsx (for
 * the unit suite) stands in for fs.
 */
function modeReader(file, initial = 'busy', fsx = fs) {
  let mode = MODES.includes(initial) ? initial : 'busy'
  let stamp = null
  return () => {
    let st
    try { st = fsx.statSync(file) } catch { return mode }
    const now = `${st.mtimeMs}:${st.size}`
    if (now === stamp) return mode
    try {
      const m = JSON.parse(fsx.readFileSync(file, 'utf8')).mode
      if (MODES.includes(m)) mode = m
      stamp = now
    } catch { /* half written: keep the last mode, read again next time */ }
    return mode
  }
}

/**
 * The load knobs from fake-stage.json's `load` (anything else: all off). A
 * value outside its range is off (0), never clamped into the range: a typo
 * must not load the VM differently from what the run records.
 */
function loadKnobs(raw) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : 0)
  return Object.freeze({
    statusPerSec: num(o.statusPerSec, 0.1, 20),
    chunksPerSec: num(o.chunksPerSec, 1, 240),
    hooksPerSec: num(o.hooksPerSec, 0.1, 20),
    profileJsonBytes: Math.round(num(o.profileJsonBytes, 1024, 64 * 1024 * 1024)),
    profileJsonEverySec: num(o.profileJsonEverySec, 1, 3600),
    root: typeof o.root === 'string' ? o.root : '',
    fillLines: Math.round(num(o.fillLines, 1, 200000)) || FILL_LINES,
  })
}

/** How many chunks are due now: `perSec` a second since the loop began
 *  `elapsedMs` ago, less the `emitted` ones, at most `max` (a loop that fell
 *  far behind does not burst). Never negative. */
function chunksDue(elapsedMs, perSec, emitted, max = MAX_CHUNKS_PER_TICK) {
  if (!(perSec > 0) || !(elapsedMs >= 0)) return 0
  return Math.max(0, Math.min(max, Math.floor((elapsedMs * perSec) / 1000) - emitted))
}

/** What chunk `i` of the busy loop draws, in Claude Code's shapes: every
 *  30th a tool call with its result lines, every 3rd a streamed line of the
 *  reply above the bottom block, the rest the working line updated in place.
 *  At 30 a second: 1 tool call, 9 lines and 20 spinner updates a second. */
function chunkKind(i) {
  if (i % 30 === 0) return 'tool'
  if (i % 3 === 0) return 'text'
  return 'spinner'
}

/** Whether `child` is inside the folder `root` (not the folder itself),
 *  compared resolved and, on Windows, case-folded. An empty root holds
 *  nothing. */
function insideRoot(child, root, platform = process.platform) {
  if (!root || !child) return false
  const P = platform === 'win32' ? path.win32 : path.posix
  const fold = (p) => (platform === 'win32' ? P.resolve(p).toLowerCase() : P.resolve(p))
  const rel = P.relative(fold(root), fold(child))
  return rel !== '' && !rel.startsWith('..') && !P.isAbsolute(rel)
}

/** The filler a rewritten .claude.json carries, under a key of its own so
 *  nothing the app reads there (projects, oauthAccount) changes: made-up
 *  entries shaped like a project's prompt history, at least `bytes` long as
 *  JSON. Built once per size. */
const fillerCache = new Map()
function profileFiller(bytes) {
  if (fillerCache.has(bytes)) return fillerCache.get(bytes)
  const parts = []
  let size = 2
  for (let i = 0; size < bytes; i++) {
    const n = String(i).padStart(5, '0')
    const entry = JSON.stringify({
      project: `C:\\perf-fill\\project-${n}`,
      lastSessionId: `00000000-0000-4000-8000-0000000${n}`,
      lastCost: (i % 97) / 10,
      history: [
        { display: `Synthetic prompt ${n}: read the module, then check the tests that cover it.`, pastedContents: {} },
        { display: `Synthetic prompt ${n}b: keep the change small and say what moved.`, pastedContents: {} },
      ],
    })
    parts.push(entry)
    size += entry.length + 1
  }
  const text = '[' + parts.join(',') + ']'
  fillerCache.set(bytes, text)
  return text
}

/**
 * What a rewrite of .claude.json writes: the file as it is now (`baseText`)
 * with every key kept, `perfFillAt` set to `stamp` (so every rewrite changes
 * the file) and `perfFill` to filler, about `bytes` in all. Null when the
 * base is not a JSON object (missing, or caught half written): nothing is
 * written then.
 */
function profileJsonText(baseText, bytes, stamp) {
  let base
  try { base = JSON.parse(baseText) } catch { return null }
  if (!base || typeof base !== 'object' || Array.isArray(base)) return null
  const rest = { ...base }
  delete rest.perfFill
  delete rest.perfFillAt
  const head = JSON.stringify({ ...rest, perfFillAt: stamp })
  const filler = profileFiller(Math.max(2, bytes - head.length - 12))
  return head.slice(0, -1) + ',"perfFill":' + filler + '}'
}

/**
 * The profile home's .claude.json rewriter: each call reads `file`, writes
 * profileJsonText of it beside it and renames that over it. It writes only
 * when `file` is inside `root` and already holds a JSON object; a write that
 * fails (a reader holds the file) is dropped until the next call.
 *
 * Every CLI on a profile shares that profile's file and calls its own
 * rewriter every `everyMs`, so with `everyMs` the file is rewritten once in
 * each everyMs period of the clock, however many CLIs share it: the first
 * call in a period writes, and a call that finds the file's modification time
 * already in the current period leaves it ('recent'). The written file's
 * modification time is set back to when its call began, so a single CLI's
 * next call (one period later) lands in the next period, whatever the write
 * took. Returns what it did: 'written', 'recent',
 * 'outside', 'no-base' or 'failed'. fsx stands in for fs and `now` for the
 * clock.
 */
function profileJsonRewriter({ file, root, bytes, everyMs = 0, fsx = fs, now = () => Date.now(), platform = process.platform, pid = process.pid }) {
  const period = Number.isFinite(everyMs) && everyMs > 0 ? everyMs : 0
  return () => {
    if (!insideRoot(file, root, platform)) return 'outside'
    const at = now()
    if (period) {
      let st
      try { st = fsx.statSync(file) } catch { return 'no-base' }
      if (Math.floor(st.mtimeMs / period) === Math.floor(at / period)) return 'recent'
    }
    let base
    try { base = fsx.readFileSync(file, 'utf8') } catch { return 'no-base' }
    const text = profileJsonText(base, bytes, at)
    if (text === null) return 'no-base'
    const tmp = `${file}.${pid}.perf-tmp`
    try {
      fsx.writeFileSync(tmp, text)
      fsx.renameSync(tmp, file)
    } catch {
      try { fsx.unlinkSync(tmp) } catch { /* never written */ }
      return 'failed'
    }
    // Stamped with the call's own time (seconds, as utimes takes them); a stamp that fails leaves
    // the rename's time, which at worst skips one period.
    if (period) { try { fsx.utimesSync(file, at / 1000, at / 1000) } catch { /* the rename's time stands */ } }
    return 'written'
  }
}

/** A character a shell does something with outside quotes (a variable, a substitution, a pipe, a redirect, a list, a glob, a home folder, a comment), or a control one. */
const SHELL_ACTIVE = /[\x00-\x1f\x7f$`;&|<>(){}*?[\]~#!]/

/**
 * A command line as a POSIX shell reads it into words (Git Bash's and /bin/sh's reading, which the app
 * writes its hook command for: single quotes, double quotes, a backslash, runs of them joined into one
 * word), or null for anything a shell would act on: a variable, a substitution, a pipe, a redirect, a
 * list, a glob, a quote left open, a trailing backslash, a control character. Nothing is run.
 */
function shellWords(command) {
  const s = String(command)
  const words = []
  let cur = null
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch === ' ' || ch === '\t') { if (cur !== null) { words.push(cur); cur = null } i++; continue }
    if (cur === null) cur = ''
    if (ch === "'") {
      const j = s.indexOf("'", i + 1)
      if (j < 0) return null
      cur += s.slice(i + 1, j)
      i = j + 1
    } else if (ch === '"') {
      let j = i + 1
      let inner = ''
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '$' || s[j] === '`' || /[\x00-\x1f\x7f]/.test(s[j])) return null
        if (s[j] === '\\' && (s[j + 1] === '"' || s[j + 1] === '\\')) { inner += s[j + 1]; j += 2; continue }
        inner += s[j++]
      }
      if (j >= s.length) return null
      cur += inner
      i = j + 1
    } else if (ch === '\\') {
      if (i + 1 >= s.length || /[\x00-\x1f\x7f]/.test(s[i + 1])) return null
      cur += s[i + 1]
      i += 2
    } else {
      if (SHELL_ACTIVE.test(ch)) return null
      cur += ch
      i++
    }
  }
  if (cur !== null) words.push(cur)
  return words
}

/** The session helper's session id pattern (src/main/session-helper/protocol.ts SID_RE). */
const HELPER_SID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,31}$/
/** The most seconds a hook command is given, as the app writes it (HELPER_HOOK_TIMEOUT_SECS). */
const HOOK_TIMEOUT_MAX_SEC = 10

const isHelperProgram = (program) => /^aicc-helper(\.exe)?$/i.test(program.slice(Math.max(program.lastIndexOf('/'), program.lastIndexOf('\\')) + 1))

/**
 * The helper's hook command, as the app writes it for a session the session helper holds, in either form:
 *  - the shell form (hooks/helper-hook-commands.ts helperHookCommand: '<helper>' hook --store '<store>'
 *    --session <id>), as the program and arguments Claude Code's shell would end up starting: { form: 'shell' };
 *  - the program form, for a Claude Code of 2.1.139 or later (helperHookEntry: `command` is the helper's path and
 *    `args` are hook --store <store> --session <id>, no shell reads them): { form: 'program' }.
 * Only that shape, only a program called aicc-helper (.exe) inside the staging root, a store inside it and a
 * session id of the helper's own pattern. Null for anything else, so the stand-in never starts a program a
 * settings file merely names: both forms are held to the same guard.
 */
function commandTarget(entry, root, platform) {
  if (!root || typeof entry.command !== 'string') return null
  const sec = Number(entry.timeout)
  const timeoutMs = (Number.isFinite(sec) && sec >= 1 && sec <= HOOK_TIMEOUT_MAX_SEC ? sec : HOOK_TIMEOUT_MAX_SEC) * 1000
  if (entry.args !== undefined) {
    const a = entry.args
    if (!Array.isArray(a) || a.length !== 5 || !a.every((x) => typeof x === 'string')) return null
    const [mode, storeFlag, store, sessionFlag, sid] = a
    if (mode !== 'hook' || storeFlag !== '--store' || sessionFlag !== '--session' || !HELPER_SID.test(sid)) return null
    if (!isHelperProgram(entry.command) || !insideRoot(entry.command, root, platform) || !insideRoot(store, root, platform)) return null
    return { kind: 'command', form: 'program', program: entry.command, args: ['hook', '--store', store, '--session', sid], timeoutMs }
  }
  const w = shellWords(entry.command)
  if (!w || w.length !== 6) return null
  const [program, mode, storeFlag, store, sessionFlag, sid] = w
  if (mode !== 'hook' || storeFlag !== '--store' || sessionFlag !== '--session') return null
  if (!isHelperProgram(program)) return null
  if (!HELPER_SID.test(sid) || !insideRoot(program, root, platform) || !insideRoot(store, root, platform)) return null
  return { kind: 'command', form: 'shell', program, args: ['hook', '--store', store, '--session', sid], timeoutMs }
}

/** One hook of a settings file as a target: the helper's command (commandTarget), or an http hook to this machine. */
function targetOfHook(h, root, platform) {
  if (!h || typeof h !== 'object') return null
  if (h.type === 'command') return commandTarget(h, root, platform)
  if (h.type !== 'http' || typeof h.url !== 'string') return null
  let u
  try { u = new URL(h.url) } catch { return null }
  if (u.protocol !== 'http:' || u.username || u.password || !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return null
  const headers = {}
  for (const [k, v] of Object.entries(h.headers && typeof h.headers === 'object' ? h.headers : {})) if (typeof v === 'string') headers[k] = v
  return { kind: 'http', url: h.url, headers }
}

/** The settings file's hooks as [event kind, hook] pairs in the order the file gives them; none for a file that holds none. */
function hookPairs(text) {
  let doc
  try { doc = JSON.parse(text) } catch { return [] }
  const hooks = doc && typeof doc === 'object' ? doc.hooks : null
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return []
  const out = []
  for (const [kind, entries] of Object.entries(hooks)) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) for (const h of entry && Array.isArray(entry.hooks) ? entry.hooks : []) out.push([kind, h])
  }
  return out
}

/**
 * Where Claude Code would send a hook event, from the text of the settings file it was started with
 * (--settings): the first hook, in any event and in the order the file gives them, that is
 *  - of type http, whose address is plain http to this machine (localhost, 127.0.0.1 or [::1]; no
 *    credentials in it): { kind: 'http', url, headers } (string header values only); or
 *  - the helper's hook command inside the staging root `root` (commandTarget), in the shell form or
 *    the program form: { kind: 'command', form, program, args, timeoutMs }.
 * Null for anything else: a file that is not JSON, another command, another host, no root.
 */
function hookTarget(text, root = '', platform = process.platform) {
  for (const [, h] of hookPairs(text)) {
    const t = targetOfHook(h, root, platform)
    if (t) return t
  }
  return null
}

/**
 * Each event kind's own target: Claude Code starts the hooks of the event that happened, so a file
 * that gives PreToolUse and Stop their own entries (a later step gives some kinds another route) is
 * read for each kind apart: the first hook of that kind that hookTarget would take. { [kind]: target }.
 */
function hookTargets(text, root = '', platform = process.platform) {
  const out = {}
  for (const [kind, h] of hookPairs(text)) {
    if (out[kind]) continue
    const t = targetOfHook(h, root, platform)
    if (t) out[kind] = t
  }
  return out
}

/** A word as a POSIX shell reads it whole: in single quotes, each quote of its own closed, escaped and opened again. */
const shellWord = (w) => `'${String(w).replace(/'/g, "'\\''")}'`

/** The Git for Windows bash a Windows Claude Code runs a shell-form hook through, or null (CLAUDE_CODE_GIT_BASH_PATH, then the two usual places). */
function gitBashPath(env, exists) {
  for (const p of [env && env.CLAUDE_CODE_GIT_BASH_PATH, 'C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe']) {
    if (typeof p === 'string' && p && exists(p)) return p
  }
  return null
}

/**
 * The process Claude Code starts for a command target, { program, args }, or null when it cannot be started
 * here: the shell form through the shell Claude Code uses (`bash -c <the command>`: Git for Windows' bash
 * on Windows, /bin/sh elsewhere, the command rebuilt from the words commandTarget checked, each in single
 * quotes), the program form directly, with no shell, as the file says.
 */
function hookStart(target, platform = process.platform, env = process.env, exists = () => false) {
  if (!target || target.kind !== 'command') return null
  if (target.form === 'program') return { program: target.program, args: target.args }
  const line = [target.program, ...target.args].map(shellWord).join(' ')
  if (platform === 'win32') {
    const bash = gitBashPath(env, exists)
    return bash ? { program: bash, args: ['-c', line] } : null
  }
  return { program: '/bin/sh', args: ['-c', line] }
}

/**
 * What the hook sender counts, kept per route (`shell`, `program` or `http`): the events sent, and how long
 * each took from its start to its end in milliseconds (the wait Claude Code would have made), as a histogram
 * of whole milliseconds; the events it dropped (eight of the helper's processes already running, or no shell
 * to start one through); and the events sent for each kind. `json(pid)` is the text written to its record file
 * (hookRecordFile); a build's windows read the files' sums (scripts/perf/lib/hook-record.cjs).
 */
function hookRecord() {
  const routes = {}
  let dropped = 0
  const byKind = {}
  let dirty = false
  const of = (route) => (routes[route] = routes[route] || { sent: 0, waits: {} })
  return {
    sent: (route, kind) => { of(route).sent++; byKind[kind] = (byKind[kind] || 0) + 1; dirty = true },
    waited: (route, ms) => { const w = of(route).waits; const k = String(Math.max(0, Math.min(HOOK_WAIT_CAP_MS, Math.round(ms)))); w[k] = (w[k] || 0) + 1; dirty = true },
    dropped: () => { dropped++; dirty = true },
    changed: () => dirty,
    wrote: () => { dirty = false },
    json: (pid) => JSON.stringify({ pid, routes, dropped, byKind }),
  }
}
/** The most milliseconds a wait is counted as: a start that took longer is counted at this. */
const HOOK_WAIT_CAP_MS = 10000

/** Where a CLI writes its hook record: a folder of the staging root, one file for each CLI process. */
const hookRecordFile = (root, pid) => path.join(root, 'hook-record', `${pid}.json`)

/** Letters, digits and plain punctuation a JSON writer leaves as they are: the filler of a hook body. */
const HOOK_FILLER = 'const step = await runStep(context, options) // the module reads its callers; '

/** The kinds that make up one event in RARE_HOOK_EVERY (UserPromptSubmit, Stop and the subagents' two), in turn. The
 *  kinds that start toasts (Notification, SessionStart, StopFailure) are left out: a stand-in must not raise them. */
const RARE_HOOK_KINDS = Object.freeze(['UserPromptSubmit', 'Stop', 'SubagentStart', 'SubagentStop'])
const RARE_HOOK_EVERY = 40

/**
 * Hook event `i` (from 0): one in forty (the last of each forty) a rare kind (RARE_HOOK_KINDS, in turn, a small
 * body in Claude Code's shape); every other one a PreToolUse for an even `i`, the PostToolUse of the same tool
 * call for the odd one after it, each a JSON body of HOOK_BYTES (session id, transcript, working folder, event,
 * tool and its input, and for PostToolUse the response). { kind, body }.
 */
function hookEvent(i, { sessionId, cwd, transcriptPath }) {
  const common = { session_id: String(sessionId || ''), transcript_path: String(transcriptPath || ''), cwd: String(cwd || ''), permission_mode: 'default' }
  if (i % RARE_HOOK_EVERY === RARE_HOOK_EVERY - 1) {
    const kind = RARE_HOOK_KINDS[Math.floor(i / RARE_HOOK_EVERY) % RARE_HOOK_KINDS.length]
    const o = { ...common, hook_event_name: kind }
    if (kind === 'UserPromptSubmit') o.prompt = 'run the perf checks'
    else if (kind === 'Stop') o.stop_hook_active = false
    else { o.agent_id = `agent-${Math.floor(i / RARE_HOOK_EVERY)}`; o.agent_type = 'general-purpose' }
    return { kind, body: JSON.stringify(o) }
  }
  const kind = i % 2 === 0 ? 'PreToolUse' : 'PostToolUse'
  const call = Math.floor(i / 2)
  const n = String(call).padStart(5, '0')
  const o = {
    ...common, hook_event_name: kind,
    tool_name: 'Read', tool_use_id: `toolu_perf_${n}`, tool_input: { file_path: `src/perf/module-${n}.ts` },
  }
  if (kind === 'PostToolUse') o.tool_response = { type: 'text', content: '' }
  const bare = Buffer.byteLength(JSON.stringify(o))
  const pad = Math.max(0, HOOK_BYTES - bare)
  const filler = HOOK_FILLER.repeat(Math.ceil(pad / HOOK_FILLER.length)).slice(0, pad)
  if (kind === 'PostToolUse') o.tool_response.content = filler
  else o.tool_input.note = filler.slice(0, Math.max(0, pad - '"note":"",'.length))
  return { kind, body: JSON.stringify(o) }
}

/** Line `i` (from 1) of the fill: a numbered line of tool output, coloured
 *  as Claude Code colours a result, about 90 characters on the screen. */
function fillLine(i) {
  const n = String(i).padStart(5, '0')
  return `\x1b[2m${n}\x1b[0m \x1b[38;2;205;214;244msrc/perf/fill-${n}.ts: const value${n} = computeTheNextValue(previous, options) // filler\x1b[0m`
}

module.exports = { MODES, FILL_LINES, MAX_CHUNKS_PER_TICK, HOOK_BYTES, shellWords, modeReader, loadKnobs, chunksDue, chunkKind, insideRoot, profileFiller, profileJsonText, profileJsonRewriter, fillLine, hookTarget, hookTargets, hookStart, hookRecord, hookRecordFile, hookEvent, RARE_HOOK_KINDS, RARE_HOOK_EVERY, HOOK_WAIT_CAP_MS, isBusyMode }
