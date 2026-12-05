'use strict'
/**
 * Test-only, for the app machine check's saved password on Linux
 * (tests/e2e/remote-app-machine.spec.ts; plan 2.1.3-beta.30, step L7.9).
 *
 * Playwright's Electron loader (playwright-core lib/server/electron/loader.js)
 * appends Chromium's automation switches to every app it launches, and among
 * them is --password-store=basic: under Playwright, Electron's storage on Linux
 * is its basic text store whatever secret service runs (found by the lane's
 * third dispatch; a bare Electron in the same D-Bus session read
 * gnome_libsecret, fact F21). A user's start has no such switch.
 *
 * The spec's relaunch names this file with a second `-r` after the loader's
 * own (Electron's default app requires each `-r` module in order, before the
 * app's main script), and it takes that one switch away again, so the app's
 * storage is chosen as a user's start chooses it (by the desktop the session
 * names). Loaded before the loader instead, it drops the switch when the
 * loader appends it. Every other switch stays. In any process but Electron's
 * main one, it does nothing. (A NODE_OPTIONS --require cannot carry it:
 * Playwright deletes NODE_OPTIONS from the environment it launches Electron
 * with.)
 */
try {
  const electron = require('electron')
  if (process.type === 'browser' && electron && typeof electron === 'object' && electron.app && electron.app.commandLine) {
    const commandLine = electron.app.commandLine
    if (commandLine.hasSwitch('password-store')) commandLine.removeSwitch('password-store')
    const append = commandLine.appendSwitch.bind(commandLine)
    commandLine.appendSwitch = (name, value) => (String(name) === 'password-store' ? undefined : append(name, value))
  }
} catch {
  // Not Electron's main process: nothing to keep.
}
