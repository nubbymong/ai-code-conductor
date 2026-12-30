/**
 * The Vision browser's lane numbers: 9222 for an installed app, 9322 for a dev
 * run (electron-vite, isPackagedApp() === false), so each has its own browser.
 *
 * The number names the browser's profile folder (chrome-debug-<number> or
 * edge-debug-<number> in the temp folder), which the installer and the dev
 * launcher's clean-up find it by. It is not the port: the browser listens on a
 * port the system gives and writes it in that folder.
 */

export const CDP_PORT_PROD = 9222
export const CDP_PORT_DEV = 9322

/** Resolve the lane for the current build mode. */
export function resolveCdpPort(isPackaged: boolean): number {
  return isPackaged ? CDP_PORT_PROD : CDP_PORT_DEV
}

