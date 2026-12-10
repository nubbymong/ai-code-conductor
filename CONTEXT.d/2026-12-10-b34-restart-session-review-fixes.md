## 2026-12-10 -- beta.34 lane RS: the review round on Restart session v2

An independent review of the RS build (fragment
2026-12-10-b34-restart-session.md) found three MAJOR, seven MINOR and six NIT
points. This round fixes fourteen in code or text and records two that are
not code: one deviation from the mockup, and one note for the WP1 owner.

### Fixed

- An SSH tab under tmux: the restart now waits for the tmux end there
  (ssh:endRemote, its outcome said by the existing end notice), and starts
  only once that end completed. An end that failed, threw or did not answer
  says Not restarted and restarts nothing. Before, the end was not waited
  for and raced the new start. The control reads Restarting meanwhile.
- After an install step on another machine passed, the added machines are
  read again before the restart, so the control reads Restart and the
  update is no longer advertised. A machines read already under way (it may
  have begun before the install) is waited for first, then a new one runs.
- Restart without update (the failed toast's More) on a busy session opens
  the warning, with no update chip and a Restart that installs nothing; an
  idle session restarts at once, as before.
- The restart's own notices (Updating, Update failed) carry the tab's run,
  so a restart clears them. A failure whose step had ended the session first
  restarts it before saying so, so its notice stays.
- Updated is said only once the tab is live again: not while it re-attaches,
  and never when its link goes off. It carries no machine chip.
- The warning names a pick: opened by the header's Pick a conversation, its
  head says "pick a conversation" beside the title. Tab and Shift+Tab stay
  inside it; a press outside closes it and leaves the keyboard where that
  press put it; Escape and Cancel still go back to the control.
- No update is advertised that could never install. On this computer,
  main's reading lists a harness only when its install step builds for the
  install discovery last resolved, and is pushed again when a discovery
  changes it. A provider names the kinds of machine its step always refuses
  (ProviderRemoteLaunch.updateNotOn; the second provider: Windows). A step
  that says Unknown install or Installer only is remembered where it ran,
  for this run of the app, and the update is no longer advertised there.
  The Feature Guide's known issue says so, and that a machine needs a Check
  on the Machines page before its new version is read.
- A release newer than the newest tested one is still installed (as the
  supported range warns and allows it at launch), and the warning says
  "newer than tested" beside the update chip.
- On Windows an install step that runs past its time has its whole tree
  ended: the system taskkill by its full path, by the step's own pid
  (/T /F). Before, ending cmd.exe alone left npm installing, and a Retry
  could start a second install into the same folder.
- useIsRestarting, which nothing used once the old controls went, is gone.
- The lane fragment's mutant count read 26; the journal has 32 (M01 to
  M32), each red on its last run (M16 and M23 survived the first batch and
  were made red). Corrected there.

The local install step and the reading use AccountsService.installedCli,
added by the build: a read-only accessor for the install discovery last
resolved, in main only (its path never reaches the renderer). No account,
usage or adoption code changed.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. The tmux end before a restart is the existing ssh:endRemote, now awaited
   and its result read through the existing readSshEndRemoteResult. No
   channel, argument or remote command changed.
2. One new start site: taskkill.exe by its full path in the system folder
   (systemTool), fixed arguments with the pid of the step the app started
   itself, no shell, 5 s bound. With no plain system folder it starts
   nothing and the step's program is ended instead. Reviewed in
   spawn-site-inventory.json.
3. program-update:reading carries two more parts (the newest tested release
   per harness, checked by safeUpdateVersion; the kinds of machine a step
   refuses), to the app window only, as before. Main now also pushes it when
   a discovery changes it. The install's path stays in main: the reading
   says only whether the step builds.
4. The provider contract gains one declarative field
   (ProviderRemoteLaunch.updateNotOn). No argv construction changed.

Not touched: the SSH statusline blast radius, preload, the app updater's
verification path, webPreferences, credentials, adoption/migration (#520).

### Proof

Each new test was red on the code before its fix (the restart tests, the
warning's pick, Tab and outside press, the reading and its push, the never
installs memory, the untested chip, the tree end, the machines read under
way), and ten mutants, each taking one fix out, were red. Journal kept with
the lane's scratch.

### Recorded, not built

- Reconnect beside a tab through the session helper on this computer: the
  mockup draws it, the build does not. That tab's restart ends the program
  the helper holds (only an app update lets go of it without ending it), so
  nothing re-attaches there, and a Reconnect would be a restart under
  another name. A lost held terminal keeps its own Reconnect in the
  Disconnected notice. The reason is in restartControl.ts hasReconnect.
- For the WP1 owner (this lane does not edit the ledger): the ledger's
  evidence still describes the old restart for RemoteRestartControl.tsx
  (the strip's Restart menu), remoteProgramRestart.ts and
  remote-restart-control.test.tsx (no update offer for the second
  provider), and SessionHeader.tsx (a Restart menu of two items; now Pick a
  conversation only). The gate passes; only the words are stale.

### Open points

- The owner may prefer a cap to the warning for a release newer than the
  newest tested one: ask which. The warning follows the supported range's
  existing rule (warned and allowed).
- A refusal learned from Unknown install or Installer only lasts for this
  run of the app; after a restart of the app the first press says it again.
- hostAccountsStore.load leaves its one read stuck when that read awaits
  nothing (no accounts read and no forced state read); the app always reads
  accounts, so only a test without that read meets it. Not this lane's file.
