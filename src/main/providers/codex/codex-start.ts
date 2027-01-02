/**
 * How a found Codex is started on Windows (#876). The codex.cmd npm or pnpm
 * writes is started as node with the package's own entry, so its arguments stay
 * a list cmd.exe never reads. It is known by its exact text and by the Codex
 * package standing where that points, both read from disk, never run. Any other
 * file is started as it is.
 */
import * as fs from 'fs'
import * as path from 'path'

export interface CodexStart {
  file: string
  args: string[]
  /** NODE_PATH as pnpm's launcher sets it for Codex; absent: not set. */
  nodePath?: string
}

/** A launcher as its writer makes it (lines trimmed, blank ones left out):
 *  `{T}` is where it points, from its own folder; `{P}` is pnpm's NODE_PATH. */
function launcherForm(lines: readonly string[]): RegExp {
  const text = lines.join('\n')
    .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
    .replace(/ /g, ' +')
    .replace('{T}', '(?<t>[^"%*?<>|\\n]*node_modules\\\\@openai\\\\codex\\\\bin\\\\codex\\.js)')
    .replace('{T}', '\\k<t>')
    .replace('{P}', '(?<p>[^"%\\n]+)')
    .replace('{P}', '\\k<p>')
  return new RegExp(`^${text}$`)
}

const RUN_BESIDE = '"%~dp0\\node.exe" "%~dp0\\{T}" %*'
const RUN_ON_PATH = 'node "%~dp0\\{T}" %*'
const NO_JS = '@SET PATHEXT=%PATHEXT:;.JS;=;%'
/** pnpm's (@zkochan/cmd-shim), with and without its NODE_PATH block. */
const pnpm = (nodePath: readonly string[]): string[] => ['@SETLOCAL', ...nodePath, '@IF EXIST "%~dp0\\node.exe" (', RUN_BESIDE, ') ELSE (', NO_JS, RUN_ON_PATH, ')']

const LAUNCHERS: readonly RegExp[] = [
  // npm 7 and later (cmd-shim).
  [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    'IF EXIST "%dp0%\\node.exe" (', 'SET "_prog=%dp0%\\node.exe"', ') ELSE (', 'SET "_prog=node"', 'SET PATHEXT=%PATHEXT:;.JS;=;%', ')',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%dp0%\\{T}" %*',
  ],
  // Yarn's, and older npm's.
  ['@IF EXIST "%~dp0\\node.exe" (', RUN_BESIDE, ') ELSE (', '@SETLOCAL', NO_JS, RUN_ON_PATH, ')'],
  pnpm([]),
  pnpm(['@IF NOT DEFINED NODE_PATH (', '@SET "NODE_PATH={P}"', ') ELSE (', '@SET "NODE_PATH={P};%NODE_PATH%"', ')']),
].map(launcherForm)

/** A launcher is under 1 KB but for pnpm's NODE_PATH. */
const LAUNCHER_MAX_BYTES = 64 * 1024

function readSmall(p: string): string | null {
  try {
    return fs.statSync(p).size <= LAUNCHER_MAX_BYTES ? fs.readFileSync(p, 'utf8') : null
  } catch {
    return null
  }
}

function isFile(p: string): boolean {
  try { return fs.statSync(p).isFile() } catch { return false }
}

/** True when the package two folders above `script` is Codex's and names it
 *  as its program. */
function isCodexEntry(script: string): boolean {
  try {
    const pkg = JSON.parse(readSmall(path.win32.join(script, '..', '..', 'package.json')) ?? '') as { name?: unknown; bin?: unknown }
    const bin = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin as { codex?: unknown } | undefined)?.codex
    return pkg.name === '@openai/codex' && typeof bin === 'string' && path.posix.normalize(bin) === 'bin/codex.js' && isFile(script)
  } catch {
    return false
  }
}

/** How `executable` is started with `env`, the session's own environment. The
 *  node is the launcher's own choice: beside it, else on the session's PATH.
 *  Without a known form, a whole package and a node: the file itself. */
export function codexStartOf(executable: string, env: Readonly<Record<string, string | undefined>>, nodeOnPath: () => string | null, platform: NodeJS.Platform = process.platform): CodexStart {
  const itself: CodexStart = { file: executable, args: [] }
  if (platform !== 'win32' || path.win32.basename(executable).toLowerCase() !== 'codex.cmd') return itself
  const text = readSmall(executable)?.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
  const found = text === undefined ? null : LAUNCHERS.map((form) => form.exec(text)).find(Boolean)
  if (!found?.groups) return itself
  const folder = path.win32.dirname(executable)
  const script = path.win32.join(folder, found.groups.t)
  const beside = path.win32.join(folder, 'node.exe')
  const node = isFile(beside) ? beside : nodeOnPath()
  if (!node || !isCodexEntry(script)) return itself
  const set = found.groups.p
  if (set === undefined) return { file: node, args: [script] }
  const had = Object.entries(env).find(([name]) => name.toUpperCase() === 'NODE_PATH')?.[1]
  return { file: node, args: [script], nodePath: had ? `${set};${had}` : set }
}
