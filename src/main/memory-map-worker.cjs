'use strict'
// The worker thread behind the Memory page's reading of this computer
// (2.1.3-beta.34, lane MB; src/main/memory-map.ts reads this file's text and
// runs it as a worker thread, so nothing here is loaded from the app archive
// at run time, and no file call of the reading runs on the main thread).
//
// One request, from the main process only (memory-map.ts builds it; nothing
// from a renderer reaches it): `claudeDir`, the folder Claude Code keeps its
// global rules and its project memory in, and `win`, whether paths are
// Windows paths. It answers exactly once: { ok: true, read } or { ok: false }.
//
// What it reads, and how:
//   - the global rules, <claudeDir>/CLAUDE.md: its lines and bytes;
//   - each project memory folder, <claudeDir>/projects/<key>/memory: its
//     MEMORY.md (lines, bytes), each note (*.md at the top of the folder, by
//     name and size) and whether MEMORY.md names it, and each folder in it
//     (its files and bytes, counted, never listed by name);
//   - the project folder the key stands for, found by matching the key
//     against the folder names on the way down from its drive or root (Claude
//     Code names the memory folder after the project's path with every
//     character that is not a letter or digit turned into `-`,
//     shared/project-key.ts); a key no folder matches is a project left
//     behind (moved or deleted). Its CLAUDE.md (or .claude/CLAUDE.md) and its
//     AGENTS.md: lines and bytes, and whether CLAUDE.md imports AGENTS.md;
//     whether it is a git repository's own folder (its .git is a folder), and
//     then its other worktrees' folders (each .git/worktrees/<name>/gitdir),
//     so the page can place a session where Claude Code keys its memory.
// Every call is asynchronous; a link is never followed inside the memory
// folders; every count, read and list has its bound (LIMITS below), and a
// reading cut by one says so (`truncated`).
const { workerData, parentPort } = require('node:worker_threads')
const fsp = require('node:fs').promises
const nodePath = require('node:path')

const LIMITS = Object.freeze({
  projects: 512,
  entriesPerFolder: 20000,
  notesListed: 5000,
  subFolders: 64,
  subFolderEntries: 50000,
  subFolderDepth: 8,
  resolveReads: 600,
  resolveDepth: 40,
  textRead: 4 * 1024 * 1024,
  concurrency: 16,
  // A repository's other worktrees named (shared/memory-map.ts
  // MEMORY_WORKTREES_MAX), and the bytes of each one's gitdir file read.
  worktrees: 32,
  gitdirRead: 4096,
})
/** Claude Code cuts a projects folder name over this length and adds a hash
 *  (shared/project-key.ts PROJECT_DIR_NAME_MAX); such a key is not walked. */
const KEY_MAX = 200

;(function memoryMap() {
  const req = workerData && typeof workerData === 'object' && workerData.request && typeof workerData.request === 'object' ? workerData.request : null
  const answer = (m) => {
    try { parentPort.postMessage(m) } catch { /* the main process has gone */ }
    try { parentPort.close() } catch { /* already closed */ }
  }
  if (!req || typeof req.claudeDir !== 'string' || req.claudeDir === '') { answer({ ok: false }); return }
  const win = req.win === true
  const P = win ? nodePath.win32 : nodePath.posix
  const sep = win ? '\\' : '/'
  let truncated = false
  let resolveReads = 0

  /** Claude Code's rule for one name (shared/project-key.ts mangleCwdToProjectDir). */
  const enc = (s) => s.replace(/[^A-Za-z0-9]/g, '-')
  const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b)
  const startsWith = (s, head) => (win ? s.toLowerCase().startsWith(head.toLowerCase()) : s.startsWith(head))

  async function lstat(p) { try { return await fsp.lstat(p) } catch { return null } }
  async function stat(p) { try { return await fsp.stat(p) } catch { return null } }
  async function dirents(p) {
    try {
      const all = await fsp.readdir(p, { withFileTypes: true })
      if (all.length > LIMITS.entriesPerFolder) { truncated = true; return all.slice(0, LIMITS.entriesPerFolder) }
      return all
    } catch { return null }
  }
  /** At most `limit` workers at a time, results in input order. */
  async function pool(items, fn) {
    const out = new Array(items.length)
    let next = 0
    const run = async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i], i) } }
    await Promise.all(Array.from({ length: Math.min(LIMITS.concurrency, items.length) }, run))
    return out
  }
  /** Its lines: a last line with no line end counts; an empty file has none. */
  function lineCount(text) {
    if (text === '') return 0
    let n = 0
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) n++
    return text.endsWith('\n') ? n : n + 1
  }
  /** A plain file (not a link): its lines, bytes and text, read up to the bound. */
  async function textFile(p) {
    const st = await lstat(p)
    if (!st || !st.isFile()) return null
    let handle = null
    try {
      handle = await fsp.open(p, 'r')
      const size = Math.min(st.size, LIMITS.textRead)
      const buf = Buffer.alloc(size)
      const { bytesRead } = await handle.read(buf, 0, size, 0)
      const text = buf.subarray(0, bytesRead).toString('utf8')
      if (st.size > LIMITS.textRead) truncated = true
      return { lines: lineCount(text), bytes: st.size, text }
    } catch { return null } finally { if (handle) { try { await handle.close() } catch { /* closed */ } } }
  }
  /** A project's rules file: its own folder's, else the one in .claude (CLAUDE.md only). */
  async function rulesFile(dir, name, alsoInClaude) {
    const own = await textFile(P.join(dir, name))
    if (own || !alsoInClaude) return own ? { ...own, path: P.join(dir, name) } : null
    const inner = await textFile(P.join(dir, '.claude', name))
    return inner ? { ...inner, path: P.join(dir, '.claude', name) } : null
  }
  /** Does the index name this note? Its file name, not inside a longer name. */
  function named(index, name) {
    for (let at = index.indexOf(name); at !== -1; at = index.indexOf(name, at + 1)) {
      const before = at === 0 ? '' : index[at - 1]
      if (!/[A-Za-z0-9_.-]/.test(before)) return true
    }
    return false
  }
  /** Does CLAUDE.md import AGENTS.md (`@AGENTS.md`, `@./AGENTS.md`)? */
  function importsAgents(text) {
    return /(^|[\s(])@(\.[\\/])?AGENTS\.md(?![A-Za-z0-9_.-])/m.test(text)
  }
  /** A git repository's own folder: its .git is a folder (not a link, and
   *  not the .git file of a worktree or a submodule). Claude Code keys the
   *  memory of every folder in a repository, and of its other worktrees, by
   *  this folder. */
  async function gitRoot(dir) {
    const st = await lstat(P.join(dir, '.git'))
    return !!st && st.isDirectory()
  }
  /** Is it a full path of this system's kind, with no control character? */
  function fullPath(p) {
    if (/[\u0000-\u001f]/.test(p)) return false
    return win ? /^[A-Za-z]:\\/.test(p) : p.startsWith('/')
  }
  /** The folder of a repository's other worktree, from its
   *  .git/worktrees/<name>/gitdir (one full path to that worktree's .git
   *  file; git writes it with `/` on Windows too); null for anything else. */
  async function worktreeRoot(file) {
    const st = await lstat(file)
    if (!st || !st.isFile()) return null
    let handle = null
    try {
      handle = await fsp.open(file, 'r')
      const buf = Buffer.alloc(Math.min(st.size, LIMITS.gitdirRead))
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0)
      const first = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/)[0].trim()
      const line = win ? first.replace(/\//g, '\\') : first
      const tail = sep + '.git'
      if (line.length <= tail.length || !same(line.slice(-tail.length), tail)) return null
      const root = line.slice(0, -tail.length)
      return fullPath(root) ? root : null
    } catch { return null } finally { if (handle) { try { await handle.close() } catch { /* closed */ } } }
  }
  /** The folders of a repository's other worktrees, by their names under
   *  .git/worktrees, at most LIMITS.worktrees. */
  async function worktrees(dir) {
    const list = (await dirents(P.join(dir, '.git', 'worktrees'))) || []
    const names = list.filter((d) => d.isDirectory()).map((d) => d.name).sort()
    const out = []
    for (const name of names) {
      if (out.length >= LIMITS.worktrees) { truncated = true; break }
      const root = await worktreeRoot(P.join(dir, '.git', 'worktrees', name, 'gitdir'))
      if (root) out.push(root)
    }
    return out
  }
  /** A folder inside a memory folder: its files and bytes, counted, links never followed. */
  async function countTree(dir) {
    let files = 0
    let bytes = 0
    let seen = 0
    const walk = async (p, depth) => {
      if (depth > LIMITS.subFolderDepth) { truncated = true; return }
      const list = await dirents(p)
      if (!list) return
      for (const d of list) {
        if (++seen > LIMITS.subFolderEntries) { truncated = true; return }
        const child = P.join(p, d.name)
        if (d.isFile()) {
          const st = await lstat(child)
          if (st) { files++; bytes += st.size }
        } else if (d.isDirectory()) {
          await walk(child, depth + 1)
        }
      }
    }
    await walk(dir, 1)
    return { files, bytes }
  }

  // ---- The project folder a key stands for ---------------------------------
  const listed = new Map()
  async function subfolders(dir) {
    if (listed.has(dir)) return listed.get(dir)
    if (resolveReads >= LIMITS.resolveReads) { truncated = true; return null }
    resolveReads++
    const list = await dirents(dir)
    let names = null
    if (list) {
      names = []
      for (const d of list) {
        if (d.isDirectory()) names.push(d.name)
        else if (d.isSymbolicLink()) { const st = await stat(P.join(dir, d.name)); if (st && st.isDirectory()) names.push(d.name) }
      }
      names.sort()
    }
    listed.set(dir, names)
    return names
  }
  /** The deepest folder reached and what of the key is left past it; `rest`
   *  is '' when the whole key matched a folder. */
  async function walkKey(dir, rest, depth) {
    if (rest === '') return { dir, rest }
    if (depth > LIMITS.resolveDepth) return { dir, rest }
    const names = await subfolders(dir)
    let best = { dir, rest }
    if (!names) return best
    for (const name of names) {
      const e = enc(name)
      if (e === '') continue
      if (same(rest, e)) return { dir: P.join(dir, name), rest: '' }
    }
    for (const name of names) {
      const e = enc(name)
      if (e === '' || !startsWith(rest, e + '-')) continue
      const found = await walkKey(P.join(dir, name), rest.slice(e.length + 1), depth + 1)
      if (found.rest === '') return found
      if (found.rest.length < best.rest.length) best = found
    }
    return best
  }
  /** { path, name, gone, known }: `known` false where the key cannot be
   *  walked (a cut long name, a share): neither found nor left behind. */
  async function resolveKey(key) {
    let root = null
    let rest = ''
    if (win) {
      const m = /^([A-Za-z])--(.*)$/.exec(key)
      if (m) { root = m[1].toUpperCase() + ':\\'; rest = m[2] }
    } else if (key.startsWith('-')) {
      root = '/'
      rest = key.slice(1)
    }
    if (root === null || key.length > KEY_MAX) return { path: key, name: key, gone: false, known: false }
    const top = await stat(root)
    if (!top || !top.isDirectory()) return { path: rest ? root + rest : root, name: rest || root, gone: true, known: true }
    const found = await walkKey(root, rest, 0)
    if (found.rest === '') {
      const base = P.basename(found.dir)
      return { path: found.dir, name: base || found.dir, gone: false, known: true }
    }
    return { path: P.join(found.dir, found.rest), name: found.rest, gone: true, known: true }
  }

  // ---- One project memory folder --------------------------------------------
  async function project(projectsRoot, key) {
    const memoryDir = P.join(projectsRoot, key, 'memory')
    const st = await lstat(memoryDir)
    if (!st || !st.isDirectory()) return null
    const list = (await dirents(memoryDir)) || []
    const mdFiles = list.filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.md'))
    const indexEntry = mdFiles.find((d) => d.name === 'MEMORY.md')
    const index = indexEntry ? await textFile(P.join(memoryDir, 'MEMORY.md')) : null
    const notesIn = mdFiles.filter((d) => d !== indexEntry)
    const sized = await pool(notesIn, async (d) => {
      const s = await lstat(P.join(memoryDir, d.name))
      return s && s.isFile() ? { name: d.name, bytes: s.size } : null
    })
    const notes = sized.filter(Boolean).map((n) => ({ ...n, inIndex: index ? named(index.text, n.name) : false }))
    notes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const folders = list.filter((d) => d.isDirectory()).slice(0, LIMITS.subFolders)
    if (list.filter((d) => d.isDirectory()).length > LIMITS.subFolders) truncated = true
    const subFolders = []
    for (const d of folders) {
      const c = await countTree(P.join(memoryDir, d.name))
      subFolders.push({ name: d.name, files: c.files, bytes: c.bytes })
    }
    const where = await resolveKey(key)
    const out = {
      key,
      path: where.path,
      name: where.name,
      gone: where.gone,
      memoryDir,
      notes: notes.length,
      inIndex: notes.filter((n) => n.inIndex).length,
      noteBytes: notes.reduce((n, x) => n + x.bytes, 0),
      noteList: notes.slice(0, LIMITS.notesListed),
      subFolders,
    }
    if (notes.length > LIMITS.notesListed) truncated = true
    if (index) out.index = { lines: index.lines, bytes: index.bytes }
    if (where.known && !where.gone) {
      const claude = await rulesFile(where.path, 'CLAUDE.md', true)
      const agents = await rulesFile(where.path, 'AGENTS.md', false)
      if (claude) out.claude = { lines: claude.lines, bytes: claude.bytes, path: claude.path }
      if (agents) out.agents = { lines: agents.lines, bytes: agents.bytes, path: agents.path, load: !claude ? 'only' : importsAgents(claude.text) ? 'imported' : 'off' }
      if (await gitRoot(where.path)) {
        out.git = true
        const trees = await worktrees(where.path)
        if (trees.length > 0) out.worktrees = trees
      }
    }
    return out
  }

  async function read() {
    const claudeDir = req.claudeDir
    const globalPath = P.join(claudeDir, 'CLAUDE.md')
    const g = await textFile(globalPath)
    const projectsRoot = P.join(claudeDir, 'projects')
    const list = (await dirents(projectsRoot)) || []
    let keys = list.filter((d) => d.isDirectory()).map((d) => d.name).sort()
    if (keys.length > LIMITS.projects) { truncated = true; keys = keys.slice(0, LIMITS.projects) }
    const projects = []
    for (const key of keys) {
      const p = await project(projectsRoot, key)
      if (p) projects.push(p)
    }
    return { sep, globalPath, global: g ? { lines: g.lines, bytes: g.bytes } : null, projects, truncated }
  }

  read().then((r) => answer({ ok: true, read: r }), () => answer({ ok: false }))
})()
