import os from 'node:os'
import path from 'node:path'

/**
 * The folder every local session's per-session files are written into:
 * ~/.claude (hooks/per-session-settings.ts). A module of its own, with no
 * imports of the app's, so the start can name the folder without loading the
 * writers' graph.
 *
 * 2.1.3-beta.35 (planning #579): the app no longer makes this folder
 * owner-only. It is the user's own Claude Code folder, and its access list is
 * left as the user and their other tools set it. Each token-bearing file the
 * app writes here is protected on its own instead (session-token-files.ts):
 * its bytes are first written inside the app's own owner-only folder below
 * (localSessionStagingDir), then moved into place, keeping that access list.
 */
export function localSessionFilesDir(): string {
  return path.join(os.homedir(), '.claude')
}

/**
 * The app's own folder inside ~/.claude where a session's token-bearing file
 * is written before it is moved into place (session-token-files.ts). The app
 * makes it, and makes it owner-only once a run, off the main thread
 * (spawn-folders-ahead.ts). Inside ~/.claude, so the move stays on one volume
 * whatever ~/.claude points at: a move there keeps the file's access list. It
 * holds a file only while that file is written.
 */
export function localSessionStagingDir(): string {
  return path.join(localSessionFilesDir(), 'ccc-session-staging')
}
