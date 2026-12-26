## 2026-12-26 -- the program is called AI Dev Conductor (NAME45 PR 1)

The name people read is now AI Dev Conductor: the package's productName, the installer and its
pages, the Apps list, the shortcuts, the windows and menus, the tray and its notice, the crash and
hang records, the release heading, the announcement, and macOS's display name. The app names itself
AI Dev Conductor in its requests.

What does not move, and why: the npm name and Electron's app.name (kept sign-ins are tied to them),
the app id (the upgrade identity), the program file names, the install folder, the data folders,
the helper's folder, file and service names, the registry key, the published installer file names
(2.1.2 takes only the old prefixes), the Store identity, the app, tray and uninstaller icons, the
.app file name on macOS (System Settings' permission lists may go on showing it, and the app's text
says so), and the repository name. tests/unit/main/brand-identity-guard.test.ts holds these.

The installer (build/installer.nsh): each line a person reads takes ${PRODUCT_NAME}; the welcome
page says "formerly AI Code Conductor" once. The former name stays in registry keys, data folder
paths, the folder names it recognises and its comments. Setup has its own icon
(build/installerIcon.ico); the uninstaller keeps the app's, by redefining MUI_UNICON to the icon
electron-builder makes from build/icon.png. The uninstaller's DisplayIcon does not change.

macOS: the .app keeps its file name; CFBundleDisplayName names that file and
LSHasLocalizedDisplayName is on; every language folder of the packaged app gets
build/mac/en.lproj/InfoPlist.strings (scripts/mac-shown-name.cjs, from the afterPack hook, before
signing). The release's macOS and Linux jobs run scripts/ci/shown-name-check.mjs on their package.
Windows: windows-install-check.mjs installs over 2.1.2 and beta.44, per user and for all users,
the old app closed and open, two legs going back to beta.44, and checks one Apps list entry, one
link per place under the new name, the same folder and registry key, and that two stand-ins for a
kept sign-in are unchanged. A script cannot pin a program, so a taskbar pin's fate is not shown.
The start check reads only the lines this start added to app.log, and the app must still be running
ten seconds after its boot line.

A held session: in the per-user leg from beta.44 with the app open, the former install's session
helper holds a terminal before the update; after it the new install's helper lists it, the holder
and its program are the same processes, the earlier output is shown again and typing is answered
(scripts/ci/held-session.mjs, windows-install-check.mjs update --held). The helper's own commands
drive it, not the app: that the new app shows the session in a tab again is read by the job Update
keeps sessions with update_from, once the beta is out.

A desktop link a person removed comes back at every update, one between two builds of the same name
too (the updater does not tell Setup to keep shortcuts). It is as before and is not changed here.

The two lockups are in src/renderer/assets (ai-dev-conductor-lockup-dark.png and -light.png, each
under 60 KB). The setup and the README use them in a later change. The typeface's licence (SIL OFL)
asks no notice for a picture made with it, so NOTICE is unchanged.

Review note (ADR-009): touches installer text and one icon define, packaging configuration, a
macOS build hook that writes into the app before it is signed, the User-Agent of the updater's and
other requests (no request target, header set or verification step changes), and CI. To try
against it: an install over each earlier name (links, record, folder, key); a build whose
dist/.icon-ico is missing (makensis must fail, never ship another icon); a language folder that
already holds a strings file.

Left for later pull requests: the app's own page texts (the empty stage, first setup, consent and
tip texts, the resume picker's refusal message, the training step that names the notification-area
icon and its Open item (src/renderer/training-steps.ts:679)), the permission messages in
src/main/mac-permission.ts (they write the macOS file name out instead of MAC_FILE_NAME), and the
general prose of app-knowledge and the README.

Lines for the beta.45 entry:

- What is new: "The app is now called AI Dev Conductor. Your data and settings stay."
- What is new: "The installer has its own icon."
- app-knowledge and tips: the tray, notice, keeper and uninstall lines are changed here already.
- README: the uninstall question and the tray menu's Open item it quotes are changed here already.
- scripts/gen-changelog.js, the file's head line, with its test
  (tests/unit/scripts/gen-changelog-warnings.test.ts): "All notable changes to AI Dev Conductor
  (formerly AI Code Conductor and Claude Command Center) are documented here." Not changed here,
  because CHANGELOG.md is generated from it.
