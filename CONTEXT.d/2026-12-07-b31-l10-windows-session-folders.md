## 2026-12-07 -- beta.31 lane L10: Windows session folders from the machine record (planning #543)

Premise (#543, its premise review): nothing in the app sets a session config's Remote OS. The
New Session dialog has no control for it, so a config made there for a Windows machine got the
Linux and Mac rules: a drive path such as `C:\Users\me\My Work` was refused by the dialog and by
the spawn's door, the usual SSH path typed its POSIX setup into a Windows shell, and End of a
session left running sent the POSIX clean-up. Add already knew the machine is Windows (its probe,
kept in the machine's record); the configs pointing at it did not. Every Windows config in CI set
`remoteOs: 'windows'` by hand. Plan v4 section 3.7 (decision D11: no Remote OS control; D25: one
sentence for a drive path typed before the machine is added). Base dfe5a120a.

### What changed (each step one commit)

- L10.1 (659e6a3d8). New src/shared/remote-os.ts: resolveRemoteOs (:94) is the one rule: the
  config's own value when it says Windows; else Windows when an added machine with the same
  `user@host:port` is a Windows machine; else the config's own value. A value outside the three
  is left for the door to refuse. withResolvedRemoteOs (:105) lays Windows over a block (a copy;
  the same object when nothing changes). configFolderRefusal (:134) is the dialog's folder rule,
  and DRIVE_PATH_NEEDS_MACHINE (:114) the D25 sentence: "A drive path works once this machine is
  added on the Machines page: save with a folder under ~ for now, add the machine there, then
  change this folder." Only a drive path the Windows rule takes, typed for a target no machine
  is added for, gets it; an added Linux machine or Mac keeps the door's colon sentence.
- L10.2 (1a2f0b1e3). Main lays the rule over every SSH target it builds
  (src/main/ipc/pty-handlers.ts): the door's folder and user-name rules check a copy of the
  request with the resolved value (:1042, :1045); the block bound to the saved config, which
  copies the config's own value (spawn-credential-binding.ts:110, :125), gets it laid over
  again (:1277), and so does the unbound block of a spawn that names no config (:1283); the End
  target rebuilt from the saved config for a session left running reads it (:770). The request
  itself goes on as sent, so the one-at-a-time rule still matches a partner terminal to the
  block its session was started with (a lay-over on the request refused the partner of a session
  started before its machine was added; a test pins it). The usual path's setup pick
  (pty-manager.ts isWindowsRemote), its folder refusal (remote-helper/index.ts usualPathRefusal),
  the tmux rule (ssh-tmux.ts), the partner folder (ssh-partner-folder.ts) and a live session's
  End read the bound block and follow without edits; no file of the SSH status line's blast
  radius was edited. remote-helper/index.ts machineSystems (:183) gives each added machine's
  target and whether its record's flavour is Windows, read whatever the switch says; none
  before the deps are plugged in or when the records do not read.
- L10.3 and L10.4 (78b2640d7). src/renderer/components/SessionDialog.tsx: the folder rule
  reads the user, host and port typed in the form and the added machines, not only the saved
  config's own value. No new control. tests/unit/renderer/beta30-release-copy.test.ts pinned
  the dialog's old line as the code behind a beta.30 sentence; its two source pins now follow
  the code (its check that no surface promises a drive path stays, for the beta.31 copy to
  change).
- L10.5 (4063b1c1c). src/renderer/utils/hostAccounts.ts:242: the card's sign-in config no longer
  skips a config marked Windows; sshTarget uses the one target form (:218).
- L10.6 (d254aafb2). tests/e2e/remote-app-machine.spec.ts E13 (first written as E10), after E5
  while E1's machine is added: on windows-x64 the New Session dialog makes a Claude Code SSH
  config whose remote directory is a drive path under the space-name account's profile folder
  to a folder named `O'Brien's Work aicc-app-e2e-<run>`, typed with backslashes; the dialog
  first gives the D25 sentence (the user not typed yet, so the target is not the added one),
  then takes the folder; the saved config names no Remote OS; the tab starts through the
  session helper and its program runs in that folder. On linux-x64 and macos-arm64 the
  control: the same dialog refuses a drive path for the added machine in the door's sentence
  and holds Save.

### Fix round (one independent review, one round)

- MAJOR (a5bc14720): the dialog's rule read the Machines page's store, which is filled only
  where something asks for it (the Machines page, a helper tab, a sign-in notice). With the app
  just started and a Windows machine added on an earlier day, the dialog gave D25 for a machine
  that is added and held Save, even for a label-only edit. The dialog now asks for that read
  itself when it is for SSH (SessionDialog.tsx:454-466). Until the read has answered, a folder
  only a Windows machine takes gets one line, MACHINES_NOT_READ_YET (remote-os.ts:121):
  "Checking whether this machine is added on the Machines page."; configFolderRefusal takes
  null for "not read yet". A read that fails ends the wait: the rule then reads no machine, as
  main's door does when the records do not read. The wider run found one existing row this
  changes (f767092e7): session-dialog-credentials.test.tsx read a backslash folder's refusal in
  the render's own tick; its refusal rows now let the read end first.
- NIT, kind against flavour (a5bc14720): the dialog read a card's kind, main the record's
  flavour; a POSIX record whose system reads MINGW, MSYS or CYGWIN (before beta.30) is the
  windows kind on its card. machineSystemsOfCards (remote-os.ts:54) reads a card as Windows
  only when it names its ssh shell, which views() gives a record of the Windows flavour alone
  (and every such record names one). A test over the real RemoteMachines pins both sides to
  the same answer for each machine. The card carries no flavour field of its own, and
  machines.ts and shared/remote-machines.ts are not this lane's files.
- NIT, exports (a5bc14720): RemoteOs is module-private (typed from SshConfig); remoteIsWindows
  is gone.
- MINOR, the records file (2baae1b1d): machineSystems' comment and the module header said the
  Machines page's read at start makes the records file; nothing reads it at start. They now
  say what happens: RemoteMachines.list() writes a new file (the install's id and no machine)
  when there is none, so on an install where nothing made it yet the first SSH spawn or End
  after the deps are plugged in makes it, the switch on or off. Nothing else is written.
- MINOR, the live proof's Add (4c3c61fc2, then 58367079e): new E14 on windows-x64, after E9
  (the machine E7 removed), runs the steps D25 names: the dialog-made config, opened with Edit,
  says to add the machine first and holds Save; it is saved with ~; the machine is added and
  checked; Add sets no Remote OS on the config; the folder is changed back to the drive path,
  which the dialog takes; the tab starts there through the session helper; the machine is
  removed again. The Add from the dialog-made config itself runs in the Windows host live file
  (4b, both Windows legs): run 47764574905 showed it cannot run in the app check,
  whose app carries the Windows row's files alone (ci.yml writes its manifest
  --only-present), while a config that names no Remote OS is asked first for a Linux machine
  or a Mac, which needs a Linux row (every package carries every row). In 4b the bundle
  carries a Linux row whose file is not there beside the leg's Windows one: the first question
  is the Linux and Mac one, the machine is found to be Windows with nothing added, the
  question is asked again with the Windows files, that answer adds a Windows record, the door
  row runs on it, then Remove. E14 adds from the KEY config, as E1 does. 4b runs under Windows
  PowerShell as the machine's ssh shell; under cmd.exe the same row is marked expected to fail
  (see Open points): run 47769726818 found that Add fails there on both legs.
- NIT, the label (4c3c61fc2): the app check's E10 shared its label with the password check's
  E10 in the same job; it is E13 now (E11 and E12 name other checks there too).
- MINOR, the windows-arm64 door row (f92f4e356): tests/live/remote-windows-host.live.ts runs
  doorRowOn (:510) after E1 in every round but the x64 Node one, on the round's real record: a
  dialog-shaped block with no Remote OS passes the door's user-name and folder rules for a
  drive path to a folder with a space and an apostrophe, & is refused, the control (no machine
  added) is refused at the colon, and the dialog's read of the card agrees.

### Tests (all through runsafe, explicit files)

- tests/unit/shared/remote-os.test.ts (21), tests/unit/main/pty-handlers-remote-os.test.ts (18:
  the real handlers, the real remote-helper with a machines list, and the card read against
  the real RemoteMachines), tests/unit/main/remote-os-windows-machine.test.ts (4: the real
  handlers and pty-manager with the Claude provider; the PowerShell setup on the usual path,
  the Windows clean-up on End, a Linux control each),
  tests/unit/renderer/session-dialog-remote-os.test.tsx (11), host-accounts-lines.test.ts (the
  pin at :95 flipped; new rows).
- Mutants, each red then restored: the resolver without the machine lookup (6 failed); the door
  without the lay-over (6 and 1), the bind without it (4 and 1), End without it (1 and 1), the
  no-config spawn without it (1), the lay-over on the request itself (1); the dialog without the
  machines (4), with the saved target in place of the typed one (1), ignoring the card's kind
  (3), without D25 (2); the sign-in exclusion put back (1). Fix round: the dialog as it was
  before the round (4 of 11), without its own read (4), without the wait (3), the rule without
  the wait (5), the card read by kind alone (3).

### ADR-009 note for #320 (the pre-stable pass), A12

What this lane gives the attack surface, for that pass to attack: the spawn's door now takes
the remote OS from a machine record whose flavour a host's answers to Add's probe shaped; a
drive path and a backslash are taken for such a machine; the usual path's remote command
construction (its setup line) and the End target's clean-up command are chosen by that
record for a config that names no Remote OS. Each place reads the same laid-over block, so the
folder rule, the setup line and the clean-up agree on one system per spawn; the folder still
passes the narrow character set either way. The cases to attack: a record that says Windows
for a machine that is not (a drive path reaching the POSIX setup line), the reverse, and the
End target of a left-running session after the record changed. The dialog's rule is advice
only: the door decides, on main's own read of the records.

### Open points

- Found by 4b, outside this lane's files: on a Windows machine whose ssh shell is cmd.exe
  (Windows OpenSSH's own when none is set), Add from a config that names no Remote OS, which is
  every config the New Session dialog makes, fails with "127.0.0.1 could not be reached: ssh
  could not connect to it." and is never asked again (run 47769726818, both Windows legs). The
  first, sh, probe's ssh ends with 255 a few milliseconds after its session starts (the sshd
  log), and ssh-exec.ts sshFailure reads any 255 without a known ssh line as no connection;
  machines.ts provision then stops before the Windows probe. The unit fake answers that probe
  with exit 1, so the unit rows pass. D25 sends the user to exactly this Add. The 4b row under
  cmd.exe is marked expected to fail; it is to be unmarked with the fix (machines.ts or
  ssh-exec.ts, not lane L10's files).
- A config whose machine is removed keeps its drive path; the door then refuses it with the
  colon sentence, and the dialog gives D25, until the machine is added again.
- The dialog's own read (the MAJOR) is proved by unit rows only: in the app check the store is
  already filled by the Machines page or a helper tab before each dialog opens.
- The app check cannot add a machine from a config that names no Remote OS on its Windows
  entry: its app carries the Windows row's files alone, and that Add asks first for a Linux
  machine or a Mac. The Machines page's Add, asked again for Windows, is therefore proved in
  the live file's 4b (main's RemoteMachines over real ssh), not through the page itself.
- Not tested in this lane (section 13): the second CLI on a Windows machine's drive path,
  macOS and Linux hosts with drive paths beyond the control, the usual path to a Windows host
  live, the app on windows-arm64, and the hosts linux-arm64 and macos-x64.
