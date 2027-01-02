## 2026-12-29 -- The app knows whose its data and resources folders are

- macOS and Linux: the settings file that names the data folder is kept 0600 in a 0700 folder. When it is there and does not read, and the default folder holds no finished setup, the start stops and names it. When it belongs to the account of another person of the computer, the start stops and names the account.
- Scripts are written only into a scripts folder (and a lib folder) that the owner-only check passed in this run. A folder that did not pass is named in the log, and the next start asks again.
- When the data folder, the resources folder or its CONFIG folder belongs to the account of another person of the computer, the app asks once whether to use it: Use this folder, or Quit. It asks in the same way where Windows does not let this user see whose a folder is. A new owner is asked about again. No rights of any folder are judged or changed.
- macOS and Linux look at each start, before the folders are read. On Windows the look runs beside the start and its answer is kept in `folder-owners.json` in the app's own data, so the question comes at the next start; a start waits only for a folder put in the place of one whose owner was known, and for a question not yet answered. A question that cannot be shown stops the start. While this step runs no line goes to the log file, which is in the data folder.
- Of a link that leads to a network share, the link's own owner is read. On Linux an account from a directory service (LDAP, Active Directory) counts as a person's too. A folder a link leads to that this user may not look at counts as one Windows does not let this user see.
- A network share, a volume that keeps no owner, a system or service account, an account the computer does not have and no answer in time are all "not known": the start goes on. A dev or end-to-end run is not looked at.
- A CONFIG folder that could not be made readable by this user alone is one log line.

### Lines for the 2.2.0-rc.1 entry

- If your data or resources folder belongs to another account of the computer, the app asks once whether to use it.
