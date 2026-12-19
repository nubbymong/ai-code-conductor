/**
 * LOGS40: a folder's spelling for comparing two of them: absolute, forward
 * slashes, no trailing slash, lower case on Windows. The conversation index
 * keys its project groups and joins a file to a conversation by it, so it lives
 * in a module of its own that names no harness; the Claude folder keys (the
 * binder's, the indexing gaps') are made of the same function.
 *
 * No default export (project convention).
 */
import * as path from 'path'

export function normaliseFolder(dir: string, platform: NodeJS.Platform = process.platform): string {
  const abs = platform === 'win32' ? path.win32.resolve(dir) : path.posix.resolve(dir)
  const slashed = abs.replace(/\\/g, '/').replace(/\/+$/, '')
  return platform === 'win32' ? slashed.toLowerCase() : slashed
}
