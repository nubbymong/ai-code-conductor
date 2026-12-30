## 2026-12-30 -- Remove them takes every folder the app makes in its data and resources folders (#941)

- The Windows uninstaller's list of the app's names (`build/installer.nsh`, `CccDataName` and `CccResourcesName`) now holds `machine-conversations` (the copies of the conversations of tabs on machines) and the first setup's notes (`.first-run-move...`) in the data folder, and `ask-mod` (Ask Conductor's own look) and `canvas-plugin-no-vision` (the canvas tools while Vision is off) in the resources folder. No other program makes these names, so they go from a folder of any name.
- `installer-branding-guard.test.ts` compares the lists with every name `src/main` joins to either folder. It reads a folder asked for on the spot or handed in, and a name written out, kept in a constant or taken from the canvas plugin's trees; a join it cannot read, and a new variable set from either folder, fail the test. A folder that travels on inside an object, or as an argument of another name, is past it.
- The uninstaller's behaviour tests (GitHub's Windows machines) have a file in each, in the app's own folders, in a shared folder and in one folder for both.
- Three Windows tests name the cmdlets of their own scripts with their module (`login-env-powershell`, `claude-direct-launch-windows`, `spawn-claude-user-args-powershell`): with a bare name Windows PowerShell 5.1 looks through every module of GitHub's machine first, and one start went over its minute.

Lines for the 2.2.0-rc.2 entry:

- What is new (fix): On Windows, uninstalling with Remove them also removes the copies of conversations from the machines you added, Ask Conductor's own folder, and the folder of the canvas tools the app uses while Vision is off. (#941)
- app-knowledge, tips, guide, README and user guide: none (they already say what Remove them removes).
