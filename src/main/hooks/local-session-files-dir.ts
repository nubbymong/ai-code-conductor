import os from 'node:os'
import path from 'node:path'

/**
 * The folder every local session's per-session files are written into:
 * ~/.claude (hooks/per-session-settings.ts). Each writer makes it owner-only
 * and then writes its token-bearing file there; a session start makes it
 * owner-only ahead of the spawn, off the main thread (spawn-folders-ahead.ts,
 * aicc_planning#451), so the writers find it done. A module of its own, with
 * no imports of the app's, so the start can name the folder without loading
 * the writers' graph.
 */
export function localSessionFilesDir(): string {
  return path.join(os.homedir(), '.claude')
}
