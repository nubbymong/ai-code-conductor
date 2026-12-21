// 2.1.3-beta.42 (WAIT42 PR 5, #823): what the updater tells Setup on Windows.
//
// An update started by the app tells Setup ONE thing, a fixed word of the app's own: that this is an update, so Setup skips what an
// update has no need of (its Welcome page, the question of who the install is for when one kind is recorded, and a folder page whose folder is
// recorded), shows the install-location page once, and its last page starts the app. It passes no kind of
// install: Setup reads which kinds are recorded itself (build/installer.nsh, installer-branding-guard.test.ts), and it passes none of the
// words electron-builder reads, `--updated` above all: with it Setup keeps the shortcuts it finds instead of making them again, and the
// update path changes no shortcut (the fault of the taskbar pin is decided with the rename).
import { describe, it, expect } from 'vitest'
import { UPDATE_ARGUMENT, updaterInstallerArguments } from '../../../src/main/installer-arguments'

describe('updaterInstallerArguments', () => {
  it('names the update with one fixed flag of the app\'s own', () => {
    expect(UPDATE_ARGUMENT).toBe('--ccc-update')
  })

  it('on Windows it is that one word and nothing else', () => {
    expect(updaterInstallerArguments('win32')).toEqual(['--ccc-update'])
  })

  it('passes no word electron-builder reads for shortcuts, pages or the silent run, and names no kind of install', () => {
    const words = updaterInstallerArguments('win32')
    for (const read of ['--updated', '--keep-shortcuts', '--no-desktop-shortcut', '--force-run', '--delete-app-data', '/allusers', '/currentuser', '/S', '/D']) {
      expect(words, read).not.toContain(read)
    }
  })

  it('takes nothing a user, a page or a file can write: the answer does not depend on where the program is or on any variable', () => {
    // The signature has no place and no environment to read.
    expect(updaterInstallerArguments.length).toBe(1)
    expect(updaterInstallerArguments('win32')).toEqual(updaterInstallerArguments('win32'))
  })

  it('macOS and Linux get nothing: their updates start as they always did', () => {
    expect(updaterInstallerArguments('darwin')).toEqual([])
    expect(updaterInstallerArguments('linux')).toEqual([])
    expect(updaterInstallerArguments('freebsd')).toEqual([])
  })
})
