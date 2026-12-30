## 2026-12-30 -- Remove them takes two more of the app's folders (#941)

- The Windows uninstaller's list of the app's names (`build/installer.nsh`, `CccDataName` and `CccResourcesName`) now holds `machine-conversations` (the copies of the conversations of tabs on machines, data folder) and `ask-mod` (Ask Conductor's own look, resources folder). Both are names no other program makes, so they go from a folder of any name.
- `installer-branding-guard.test.ts` compares the lists with every name the app joins to either folder. It now also finds a name joined to a folder that was handed in, and a name kept in a constant; a constant whose value it cannot find fails the test.
- The uninstaller's behaviour test (GitHub's Windows machines) has a file in each of the two folders.

Lines for the 2.2.0-rc.2 entry:

- What is new (fix): On Windows, uninstalling with Remove them also removes the copies of conversations from the machines you added, and Ask Conductor's own folder. (#941)
- app-knowledge, tips, guide, README and user guide: none (they already say what Remove them removes).
