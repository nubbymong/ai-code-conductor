// What the updater tells Setup on Windows (2.1.3-beta.42, WAIT42 PR 5, #823).
//
// One word, fixed in this file and taken from nothing a user, a page or a file can write: --ccc-update, the app's own flag. It says
// this is an update the app started, so Setup skips what an update has no need of (build/installer.nsh skips its Welcome page, the question
// of who the install is for when one kind is recorded, and a data or resources folder page whose folder is recorded). It still shows the
// install-location page once (one press of Next): only electron-builder's own --updated skips that page, and the app does not pass it. Then it
// installs, and its last page starts the app by itself. A person who runs Setup gets every page, as before.
//
// Two things are left out on purpose.
//  - --updated, the flag electron-builder reads. With it Setup keeps the desktop and Start menu shortcuts it finds instead of making them
//    again (setIsTryToKeepShortcuts in its installUtil.nsh), and the update path changes no shortcut: how a shortcut is made, kept,
//    renamed or deleted is decided with the rename. The app's own flag is read by build/installer.nsh alone; no electron-builder code
//    reads it, so it skips no page of electron-builder's and changes no shortcut there.
//  - /allusers and /currentuser, the kind of install the update replaces. Setup reads which kinds are recorded as it starts (the
//    install records under HKLM and HKCU), and an update that has exactly one recorded takes it from there (the customInstallMode hook
//    in build/installer.nsh): it is asked only when both kinds are recorded. A guess from where the running program sits would be
//    wrong for an install put under a folder of the user's own choice, and for an all-users install under the user's programs folder.
// Nothing else is passed: not the silent flag, not the force-run flag (it does nothing in a Setup with pages), not an install folder.
// macOS and Linux start as they always did, with no arguments of ours.

/** The flag that says an update the app started runs this Setup. */
export const UPDATE_ARGUMENT = '--ccc-update'

/** The arguments the updater starts Setup with: on Windows the one flag above, elsewhere none. */
export function updaterInstallerArguments(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? [UPDATE_ARGUMENT] : []
}
