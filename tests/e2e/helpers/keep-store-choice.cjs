'use strict'
/**
 * Test-only, for the app machine check's saved password on Linux and macOS
 * (tests/e2e/remote-app-machine.spec.ts; plan 2.1.3-beta.30, step L7.9).
 * The spec's relaunch loads it on Windows too (lane L7 part 2e), where the
 * one switch it takes away, --password-store, is one Windows ignores: there
 * it changes nothing of the storage, which is DPAPI's.
 *
 * Playwright's Electron loader (playwright-core lib/server/electron/loader.js)
 * appends Chromium's automation switches to every app it launches, and among
 * them are --password-store=basic and --use-mock-keychain. Under Playwright,
 * Electron's storage on Linux is its basic text store whatever secret service
 * runs (found by the lane's third dispatch; a bare Electron in the same D-Bus
 * session read gnome_libsecret, fact F21), and on macOS the second switch asks
 * Chromium for a stand-in keychain in place of the user's Keychain. A user's
 * start has neither.
 *
 * The spec's relaunch names this file with a second `-r` after the loader's
 * own (Electron's default app requires each `-r` module in order, before the
 * app's main script), and it takes those switches away again, so the app's
 * storage is chosen as a user's start chooses it: --password-store on every
 * system (Linux reads it, the others ignore it), and --use-mock-keychain on
 * macOS. Loaded before the loader instead, it drops each one when the loader
 * appends it. Every other switch stays. In any process but Electron's main
 * one, it does nothing. (A NODE_OPTIONS --require cannot carry it: Playwright
 * deletes NODE_OPTIONS from the environment it launches Electron with.)
 */
try {
  const electron = require('electron')
  if (process.type === 'browser' && electron && typeof electron === 'object' && electron.app && electron.app.commandLine) {
    const commandLine = electron.app.commandLine
    const dropped = new Set(['password-store', ...(process.platform === 'darwin' ? ['use-mock-keychain'] : [])])
    for (const name of dropped) if (commandLine.hasSwitch(name)) commandLine.removeSwitch(name)
    const append = commandLine.appendSwitch.bind(commandLine)
    commandLine.appendSwitch = (name, value) => (dropped.has(String(name)) ? undefined : append(name, value))
  }
} catch {
  // Not Electron's main process: nothing to keep.
}
