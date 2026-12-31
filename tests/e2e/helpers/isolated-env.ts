/**
 * The environment an e2e app instance runs with (P3.16, M7).
 *
 * Each instance gets a home of its own inside its own mkdtemp data dir
 * (`<dataDir>/home`), so nothing the app writes under the user's home lands in
 * the runner's real home: a Claude session's `~/.claude/settings-<id>.json`
 * (and its MCP and status sidecars) is placed by os.homedir() and removed only
 * when the session's process exits, which a tree-killed test app never reports.
 * Removing the data dir (closeIsolatedApp) removes the home with it. Node's
 * os.homedir() reads USERPROFILE on Windows and HOME elsewhere, so both are
 * set. The runner's CLAUDE_CONFIG_DIR and CODEX_HOME name folders in the real
 * home, so they go; a spec that needs its own gives it in `extra`.
 *
 * CCC_FORCE_SPLASH is pinned off: the splash is gated out for e2e (the first
 * window must be the main window). One left exported in the dev shell (e.g.
 * after running the splash probe) would otherwise make the splash the first
 * window and time out every spec with no obvious cause.
 *
 * Every key is set whatever its case in the runner's environment: Windows keeps
 * one variable per name, case-insensitively (`Path`), and two spellings in one
 * environment block leave which one wins to chance. `undefined` removes one.
 *
 * The home also holds AppData\Local and AppData\Roaming (2.1.3-beta.40, lane
 * SNAPEND40). Windows finds a user's folders under %USERPROFILE%, and Chrome 159
 * started with a USERPROFILE that has neither never opens its debug port (0
 * answers in 32 s, CI run 50164016608, against 0.25 s with them, run 50165767509;
 * Edge was not measured with the folders). The app's vision browser then never
 * answered, so the app ended it and started another every 30 s, and a start that
 * met the test's tree kill outlived the app holding its output
 * (CONTEXT.d/2026-12-17-b40-app-end.md).
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-isolated-env.test.ts).
 */
import path from 'path'
import fs from 'fs'

/** The folders made in the instance's home: Claude Code's, and the two of a Windows home that Chrome needs (see the head of this file). */
export const HOME_FOLDERS: readonly string[] = ['.claude', path.join('AppData', 'Local'), path.join('AppData', 'Roaming')]

/** The instance's own home: inside its data dir. */
export function isolatedHomeDir(dataDir: string): string {
  return path.join(dataDir, 'home')
}

/** The launch environment for the instance whose data dir is `dataDir`: the
 *  runner's (`base`), the app's e2e switches, the isolated home, then `extra`.
 *  Makes the home with its `.claude` folder and the two AppData folders a
 *  Windows home has; `folders` names others, for a spec that reads what the
 *  app itself makes there. */
export function isolatedLaunchEnv(
  dataDir: string,
  extra: Record<string, string | undefined> = {},
  base: Record<string, string | undefined> = process.env,
  folders: readonly string[] = HOME_FOLDERS,
): Record<string, string> {
  const home = isolatedHomeDir(dataDir)
  fs.mkdirSync(home, { recursive: true })
  for (const dir of folders) fs.mkdirSync(path.join(home, dir), { recursive: true })
  const env: Record<string, string | undefined> = { ...base }
  const set = (key: string, value: string | undefined): void => {
    for (const existing of Object.keys(env)) {
      if (existing.toLowerCase() === key.toLowerCase()) delete env[existing]
    }
    if (value !== undefined) env[key] = value
  }
  const fixed: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    E2E_HEADLESS: '1',
    CCC_E2E_DATA_DIR: dataDir,
    CCC_FORCE_SPLASH: '0',
    USERPROFILE: home,
    HOME: home,
    CLAUDE_CONFIG_DIR: undefined,
    CODEX_HOME: undefined,
  }
  for (const [key, value] of Object.entries(fixed)) set(key, value)
  for (const [key, value] of Object.entries(extra)) set(key, value)
  return Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined))
}
