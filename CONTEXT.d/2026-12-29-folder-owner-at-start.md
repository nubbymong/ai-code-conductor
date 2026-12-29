## 2026-12-29 -- The app knows whose its data and resources folders are

- macOS and Linux: the settings file that names the data folder is kept 0600 in a 0700 folder. When it is there and does not read, and the default folder holds no finished setup, the start stops and names it. When it belongs to the account of another person of the computer, the start stops and names the account.
- Scripts are written only into a scripts folder (and a lib folder) that the owner-only check passed in this run. A folder that did not pass is named in the log, and the next start asks again.
- When the data folder, the resources folder or its CONFIG folder belongs to the account of another person of the computer, the app asks once before it uses it: Use this folder, or Quit. A new owner is asked about again. No rights of any folder are judged or changed.
- macOS and Linux look at each start, before the folders are read. On Windows the look runs beside the start and its answer is kept in `folder-owners.json` in the app's own data, so the question comes at the next start; a start waits only for a folder put in the place of one kept as this user's, and for a question not yet answered.
- A network share, a volume that keeps no owner, a system or service account, an account the computer does not have and no answer in time are all "not known": the start goes on. A dev or end-to-end run is not looked at.
- A CONFIG folder that could not be made readable by this user alone is one log line.
- The review of this change was done by others than its author and passed.

### Lines for the 2.2.0-rc.1 entry

- If your data folder belongs to another account of the computer, the app asks once before it uses it.
