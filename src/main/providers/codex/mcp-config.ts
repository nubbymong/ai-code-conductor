import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { logInfo, logError } from '../../debug-logger'
import { readTomlStatements, type TomlStatement } from '../../toml-statements'

/**
 * Codex MCP TOML injection -- conductor config.toml support.
 *
 * Codex stores MCP server config in `[mcp_servers.<name>]` tables in
 * `~/.codex/config.toml` (or `$CODEX_HOME/config.toml`). The same HTTP/SSE
 * MCP endpoint Claude consumes via ~/.claude.json is exposed to Codex
 * via this file -- Codex speaks the same MCP protocol.
 *
 * P7.7.5: server identifier renamed from 'conductor-vision' to 'conductor'.
 * The strip path now matches BOTH names so re-injection cleans up any
 * legacy block in addition to the current one.
 *
 * Spec: docs/superpowers/specs/2026-04-29-codex-integration-design.md sec 12.2.
 */

/** The names our table has had under `mcp_servers`: now, and in older builds. */
export const MANAGED_SERVERS = ['conductor', 'conductor-vision']
const MARKER_COMMENT = '# Managed by Claude Command Center -- do not edit directly.'

function getCodexHome(): string {
  return process.env.CODEX_HOME ?? join(homedir(), '.codex')
}

function getCodexConfigPath(): string {
  return join(getCodexHome(), 'config.toml')
}

/** A name of ours that holds nothing but tools' approval_mode, with no table of its own, so no command and no url: what
 *  an earlier release left when it cut its block at the next header. Codex loads no file with such an entry (invalid
 *  transport), so it goes with the block. */
function onlyToolApprovals(name: string, statements: readonly TomlStatement[]): boolean {
  const under = (p: readonly string[]) => p[0] === 'mcp_servers' && p[1] === name
  const mine = statements.filter((s) => under(s.path))
  return mine.some((s) => s.kind === 'table') && mine.every((s) => !s.inArray && (s.kind === 'key'
    ? under(s.table) && s.path.length === 5 && s.path[2] === 'tools' && s.path[4] === 'approval_mode'
    : s.kind === 'table' && s.path.length >= 3 && s.path.length <= 4 && s.path[2] === 'tools'))
}

/**
 * The text without our managed block(s): each table the app's TOML reader finds
 * by its path, and every table under it, each with its keys, our comment above
 * it and one blank line before that. Every other character stays as it is.
 * Codex adds such tables (a tool allowed for good), and one left alone is a
 * server with no command and no url, which Codex does not load.
 */
function withoutManagedBlocks(content: string, statements: readonly TomlStatement[]): string {
  const lineStart = (at: number) => (at > 0 ? content.lastIndexOf('\n', at - 1) + 1 : 0)
  const lineEnd = (at: number) => content.indexOf('\n', at) + 1 || content.length
  /** `from`, or the start of the line before it when that line reads `text`. */
  const above = (from: number, text: string) => {
    const start = lineStart(from - 1)
    return from > 0 && content.slice(start, from).trim() === text ? start : from
  }
  const afterMark = content.startsWith('\ufeff') ? 1 : 0
  // Our names that have a table of their own here: what stands under one goes
  // with it. Under a name with no such table it is the user's own entry, unless
  // it is one no Codex can load.
  const ours = new Set([
    ...statements
      .filter((s) => s.kind === 'table' && !s.inArray && s.path.length === 2 && s.path[0] === 'mcp_servers' && MANAGED_SERVERS.includes(s.path[1]))
      .map((s) => s.path[1]),
    ...MANAGED_SERVERS.filter((n) => onlyToolApprovals(n, statements)),
  ])
  let out = content
  // The last block first, so the offsets before it still hold.
  for (let i = statements.length - 1; i >= 0; i--) {
    const s = statements[i]
    if (s.kind === 'key' || s.path[0] !== 'mcp_servers' || !ours.has(s.path[1])) continue
    let end = s.end
    for (let k = i + 1; k < statements.length && statements[k].kind === 'key'; k++) end = statements[k].end
    const start = above(above(lineStart(s.start), MARKER_COMMENT), '')
    out = out.slice(0, Math.max(start, afterMark)) + out.slice(lineEnd(end))
  }
  return out
}

/**
 * Remove the conductor block (current AND legacy conductor-vision) from
 * the Codex config.toml. No-op when the file or block is absent.
 */
export function removeConductorVisionFromCodexConfig(): void {
  const tomlPath = getCodexConfigPath()
  if (!existsSync(tomlPath)) return

  let bytes: Buffer
  try {
    bytes = readFileSync(tomlPath)
  } catch (err: any) {
    logError(`[codex-mcp] failed to read ${tomlPath}: ${err?.message}`)
    return
  }
  const content = bytes.toString('utf8')
  if (!content.includes('conductor')) return

  // The user's own file: one the app cannot read is left as it is, and so is
  // one that is not UTF-8, which writing it back as text would change.
  const read = readTomlStatements(content)
  if (!read.ok || !Buffer.from(content, 'utf8').equals(bytes)) {
    const why = read.ok ? 'it is not UTF-8 text' : `line ${read.line} cannot be read`
    logError(`[codex-mcp] config.toml left as it is: ${why}`)
    return
  }

  const stripped = withoutManagedBlocks(content, read.statements)
  if (stripped === content) return
  try {
    writeFileSync(tomlPath, stripped, 'utf-8')
    logInfo(`[codex-mcp] removed conductor from ${tomlPath}`)
  } catch (err: any) {
    logError(`[codex-mcp] failed to write ${tomlPath}: ${err?.message}`)
  }
}
