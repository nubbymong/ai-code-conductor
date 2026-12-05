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
 * Given to the relaunched app as a NODE_OPTIONS --require, which Node loads
 * before the loader's own -r, it drops that one switch when the loader appends
 * it, so the app's storage is chosen as a user's start chooses it (by the
 * desktop the session names). Every other switch goes through unchanged. In any
 * process but Electron's main one (a Node child of the app), it does nothing.
 */
try {
  const electron = require('electron')
  if (process.type === 'browser' && electron && typeof electron === 'object' && electron.app && electron.app.commandLine) {
    const commandLine = electron.app.commandLine
    const append = commandLine.appendSwitch.bind(commandLine)
    commandLine.appendSwitch = (name, value) => {
      if (String(name) === 'password-store') return undefined
      return append(name, value)
    }
  }
} catch {
  // Not Electron's main process: nothing to keep.
}
