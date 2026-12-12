// browser-paths.ts — where Chrome and Edge live, per platform (and, on Linux, the private-window browsers).
//
// PURE, AND DELIBERATELY DEPENDENCY-FREE (but one leaf, below). This used to live in
// `vision-manager.ts`, which meant anything wanting one list of file paths
// imported the whole vision stack behind it — and that stack reaches
// `conductor-mcp-server` -> `update-watcher` -> `app.isPackaged`, so merely
// asking "where is Edge?" pulled a live Electron `app` into the module graph.
//
// It surfaced as a test in an unrelated area failing to load once the
// account-profiles IPC handlers gained an account-web import (#216): the failure
// was three hops away from anything either change was about. A security-sensitive
// module should not drag a server and an updater in behind it.
//
// `vision-manager` re-exports this so existing importers are unaffected.
//
// Its one import is the leaf dev-data-root.ts, which imports only `path`: the
// one check on LOCALAPPDATA (fullLocalAppData; aicc_planning#345).
//
// No default export (project convention).

import { fullLocalAppData } from './dev-data-root'

/** Browsers this app can drive over CDP. Same engine, same protocol. */
export type CdpBrowser = 'chrome' | 'edge'

/**
 * Candidate executable paths for a browser, best first.
 *
 * `platform` is a parameter rather than read from `process` so the per-OS answers
 * are testable on any host; `env` likewise, because the Windows per-user
 * location hangs off `%LOCALAPPDATA%`.
 */
export function getBrowserPaths(
  browser: CdpBrowser,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'darwin') {
    if (browser === 'edge') return ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  }
  if (platform === 'linux') {
    if (browser === 'edge') return [
      '/usr/bin/microsoft-edge',
      '/usr/bin/microsoft-edge-stable',
      '/opt/microsoft/msedge/msedge',
    ]
    // Chromium counts as "chrome" here — same engine, same CDP protocol.
    // Snap chromium (/snap/bin/chromium) is deliberately absent: snap
    // confinement blocks the --user-data-dir under /tmp, so it spawns but the
    // debug port never comes up and vision hangs on "launching" instead of
    // cleanly disabling. deb/rpm builds only.
    return [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ]
  }
  // Windows: the system-wide installs first, then the PER-USER install under
  // %LOCALAPPDATA% (aicc_planning#43). On a managed machine where the user has no
  // admin rights, Chrome -- and sometimes Edge -- installs there and nowhere under
  // Program Files. Without this entry a per-user Chrome was invisible:
  // `resolveBrowserBinary('chrome')` fell back to Edge, `detectAuthBrowsers()`
  // reported one browser, and the SSO "Sign-in browser" picker hid itself by
  // design -- "we lost the Edge choice". The same list feeds the vision browser,
  // so a per-user Chrome now drives vision too. A LOCALAPPDATA that is not a
  // full path gives no per-user entry, never one under the working folder.
  const local = fullLocalAppData(env)
  if (browser === 'edge') return [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ...(local ? [`${local}\\Microsoft\\Edge\\Application\\msedge.exe`] : []),
  ]
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ...(local ? [`${local}\\Google\\Chrome\\Application\\chrome.exe`] : []),
  ]
}

/**
 * The browser families a sign-in link can open in a private window of
 * (account-web/private-window.ts). Chrome and Chromium are told apart here,
 * unlike CdpBrowser, because on Linux the default browser is named by its
 * desktop file, not its path, and each family has its own programs.
 */
export type PrivateWindowBrowser = 'chrome' | 'chromium' | 'edge' | 'brave' | 'firefox'

/**
 * Linux only: where a private-window browser's program lives, best first:
 * the deb and rpm installs, then snap, then flatpak's exported launcher.
 * Snap is fine here (no folder of the app's is handed to it, unlike the
 * vision browser's CDP profile above). Every entry is an absolute path with
 * no space, so the private window's command is one program and one switch.
 */
export function getLinuxPrivateBrowserPaths(browser: PrivateWindowBrowser): string[] {
  switch (browser) {
    case 'chrome': return [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/opt/google/chrome/google-chrome',
      '/var/lib/flatpak/exports/bin/com.google.Chrome',
    ]
    case 'chromium': return [
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      '/var/lib/flatpak/exports/bin/org.chromium.Chromium',
    ]
    case 'edge': return [
      '/usr/bin/microsoft-edge',
      '/usr/bin/microsoft-edge-stable',
      '/opt/microsoft/msedge/msedge',
      '/var/lib/flatpak/exports/bin/com.microsoft.Edge',
    ]
    case 'brave': return [
      '/usr/bin/brave-browser',
      '/usr/bin/brave-browser-stable',
      '/opt/brave.com/brave/brave-browser',
      '/snap/bin/brave',
      '/var/lib/flatpak/exports/bin/com.brave.Browser',
    ]
    case 'firefox': return [
      '/usr/bin/firefox',
      '/usr/bin/firefox-esr',
      '/usr/lib/firefox/firefox',
      '/snap/bin/firefox',
      '/var/lib/flatpak/exports/bin/org.mozilla.firefox',
    ]
  }
}
