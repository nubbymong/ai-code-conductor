## 2026-11-29 -- the CONFIG folder follows a Resources folder chosen at first run, and a first session left in the default folder is recovered once (2.1.3-beta.22)

aicc_planning#452, from smoke row U4 of the beta.21 post-publish check.

- **The bug.** `getConfigDir()` kept its first answer for the life of the
  process. On a first run that answer is the default folder
  (`<data dir>\resources\CONFIG`), resolved at start, before the setup screen
  chooses the Resources folder. So the whole first session (settings,
  app-meta, the onboarding record, `lastSeenVersion`, the update channel) went
  to the default folder, and every later start read the chosen folder's empty
  CONFIG: the walkthrough again, no What's New, and the update check on the
  stable channel for a beta tester. Present since the cache was written; the
  comment beside data-paths' own cache said the setup screen restarts the app,
  which it does not.
- **The fix.** `getConfigDir()` asks `getResourcesDirectory()` each time (that
  has its own cache, updated when the folder is set). The resources listener
  now passes the previous folder too, and `config-dir-follow.ts` uses it: at
  the choice, each settings file (top-level `*.json`) the CONFIG of the folder
  the run started with holds and the new one lacks is copied across, inside
  `setResourcesDirectory`, so before the window loads its settings. A folder
  chosen and then gone back from (the setup screen has a Back button) is never
  copied from and gets no note: it may be another computer's folder still in
  use. The cloud agent list (read at start) is read
  again from the new folder, and the GitHub stores take CONFIG's getter instead
  of the folder it named at start (a GitHub sign-in in the first-run
  walkthrough went to the old folder too).
- **Recovery, once, at start.** For a user an earlier build already caught:
  when the CONFIG in use is not the default folder's, and the default folder's
  CONFIG has settings files, no daily backup that holds `app-meta.json` (the
  renderer writes that file only after setup has finished, so only a start
  after a finished setup can back it up: such a folder was one in use, moved
  away from on purpose; a `_backups` folder alone is no sign, since a first run
  closed at the setup screen and started again backs up what start-up wrote)
  and no note yet, the files the chosen CONFIG lacks are copied in. A file the chosen
  folder has is never replaced (it is the newer one), and nothing in the
  default folder is deleted; a note (`SETTINGS-COPIED-TO-CHOSEN-FOLDER.txt`)
  is written there first, and nothing is copied when it cannot be, so it never
  runs twice. A chosen folder that cannot be made yet (a drive not attached)
  is not marked done, and the next start tries again.
- **Not recovered.** A user who already started again on beta.20 or beta.21
  and saved settings there keeps those (newer) files: the recovery adds only
  what the chosen folder lacks, so their settings and app-meta from that
  second session stay as they are.
