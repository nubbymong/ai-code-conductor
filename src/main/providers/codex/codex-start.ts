/**
 * How a found Codex is started on Windows (#876): a program, and the arguments
 * that go before Codex's own.
 *
 * codex.exe is itself. The codex.cmd that npm or pnpm writes runs node with the
 * package's own entry, so that is what is started: the arguments stay a list,
 * cmd.exe reads none of them, and a held session's Conductor tools can go
 * through its holder. The launcher is known by its exact text (the forms npm's
 * and pnpm's writers make) and by the Codex package standing where that text
 * points, both read from disk; it is never run to find out. Any other batch
 * file (a hand-written wrapper, or Volta's, which starts cmd.exe itself) is
 * answered as it is, and the caller starts it through cmd.exe.
 */
import * as fs from 'fs'
import * as path from 'path'

export interface CodexStart {
  file: string
  args: string[]
  /** What the launcher itself set for Codex, to set as it did. */
  env: Record<string, string>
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

/**
 * How `executable` (the Codex the session's account proved) is started with
 * `env`, the session's own environment. The node is the one the launcher would
 * take: node.exe beside it, else the first on the session's PATH
 * (`nodeOnPath`). Where the launcher is not one of the known ones, the package
 * is not whole or no node is found, the file itself is answered.
 */
export function codexStartOf(executable: string, env: Readonly<Record<string, string | undefined>>, nodeOnPath: () => string | null, platform: NodeJS.Platform = process.platform): CodexStart {
  const itself: CodexStart = { file: executable, args: [], env: {} }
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
  if (set === undefined) return { file: node, args: [script], env: {} }
  const had = Object.entries(env).find(([name]) => name.toUpperCase() === 'NODE_PATH')?.[1]
  return { file: node, args: [script], env: { NODE_PATH: had ? `${set};${had}` : set } }
}
