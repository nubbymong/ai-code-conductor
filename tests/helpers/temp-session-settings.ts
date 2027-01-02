// A stand-in for src/main/hooks/per-session-settings for tests that spawn a
// local Claude session through pty-manager. The real module writes each
// session's settings-<sid>.json, mcp-<sid>.json and ccc-status-<sid>.url into
// os.homedir()/.claude -- the REAL Claude config folder of whoever runs the
// test, since the suite redirects only the temp directory (test-tmp.ts), not
// the home. This one has the same functions and file names, writing into a
// temp folder it makes under the per-worker temp root, removed by dispose().
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export function tempSessionSettings() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-session-settings-'))
  const safe = (sessionId: string) => sessionId.replace(/[^a-zA-Z0-9_-]/g, '_')
  const settingsPath = (sessionId: string) => path.join(dir, `settings-${safe(sessionId)}.json`)
  const mcpPath = (sessionId: string) => path.join(dir, `mcp-${safe(sessionId)}.json`)
  const statusPath = (sessionId: string) => path.join(dir, `ccc-status-${safe(sessionId)}.url`)
  const write = (p: string, text: string) => { fs.writeFileSync(p, text); return p }
  const remove = (p: string) => { fs.rmSync(p, { force: true }) }
  // The settings this stand-in writes carry no status line, so a session it
  // wrote them for counts as launched without the app's, until they are removed.
  const withoutStatusLine = new Set<string>()
  return {
    /** The folder every file goes to. */
    dir,
    getLocalSessionSettingsPath: settingsPath,
    getLocalSessionMcpConfigPath: mcpPath,
    getLocalSessionStatusUrlPath: statusPath,
    writeLocalSessionSettings: (sessionId: string) => {
      withoutStatusLine.add(sessionId)
      return write(settingsPath(sessionId), '{}\n')
    },
    sessionLaunchedWithoutAppStatusLine: (sessionId: string) => withoutStatusLine.has(sessionId),
    /** The settings this stand-in writes turn no hook off. */
    sessionHooksDisabled: () => false,
    /** A kept session taken over (2.1.3-beta.17): the settings this stand-in
     *  writes carry no status line, so it reads as launched without the app's. */
    noteKeptLaunchStatusLine: (sessionId: string) => { withoutStatusLine.add(sessionId) },
    writeLocalSessionMcpConfig: (sessionId: string) => write(mcpPath(sessionId), '{"mcpServers":{}}\n'),
    writeLocalSessionStatusUrl: (sessionId: string) => write(statusPath(sessionId), 'http://127.0.0.1/status\n'),
    removeLocalSessionSettings: (sessionId: string) => {
      withoutStatusLine.delete(sessionId)
      remove(settingsPath(sessionId))
    },
    removeLocalSessionMcpConfig: (sessionId: string) => remove(mcpPath(sessionId)),
    removeLocalSessionStatusUrl: (sessionId: string) => remove(statusPath(sessionId)),
    /** The MCP config this stand-in writes holds no `conductor` entry, so the
     *  real switch to the session helper's relay would leave it as it is. */
    switchMcpConfigToHelper: () => 'no-conductor' as const,
    /** Removes the folder and everything in it. */
    dispose: () => { fs.rmSync(dir, { recursive: true, force: true }) },
  }
}
