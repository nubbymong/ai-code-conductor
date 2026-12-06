## 2026-12-05 -- beta.30 lane L7 part 2b: the Windows legs' rounds through the app's own code

Plan 2.1.3-beta.30 (approved v1), steps L7.4 and L7.8 (aicc_planning#492, #519, #530), and
lane L8 part 1's share-path hand-off. Tests and CI only: no file under src/ changed. Built in
the order E, A, then C; D and B are open (below).

### What each leg runs

- `remote-helper-e2e-windows` (input `remote_helper_e2e`, dispatch-only), against the runner's
  own sshd on 127.0.0.1. tests/live/remote-windows-host.live.ts now drives the app's own
  remote-helper code under Node (RemoteMachines prepare/add/check/remove, routeSshTab,
  RemoteHelperPty, listKept) over real ssh with the job's helper build. The bundle is the
  helper plus node-pty's two console files for the leg's architecture, and its manifest is
  written inside the file by scripts/write-helper-manifest.mjs and read by readBundledHostHelper.
- One round per outer ssh shell. The file switches HKLM\SOFTWARE\OpenSSH DefaultShell before
  each round and puts the value it found back afterwards. Each round runs as the standard
  account. On windows-x64: cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash. On
  windows-arm64: cmd.exe and Windows PowerShell. Each round runs:
  - E1: Add and Check. The record names the shell, and the three files on the machine match
    the bundle's hashes.
  - E5: the round's post-connect wrapper, run in its own shell.
  - E6: a partner terminal.
  - E2 and E3: a tab on the fake CLI; its link's ssh is killed and the tab re-attaches.
  - E4: a persistent tab is let go, listed, and attached again from a new list over the same
    store, with the replay.
  - E12: the holder's process tree is ended on the machine. The tab reads "is over" at its
    first try, and the link is not tried again.
  - E7: Remove. The device folder is gone and no process names the machine.
- On windows-x64, the administrator and the three F16 accounts each run E1, E2 and E7 under
  cmd.exe.
- On windows-arm64 only (step L7.8):
  - The x64 helper is built on Windows on Arm. A gate checks that its image is x64 (PE
    machine 0x8664) and that its version and self-test exit 0 under emulation.
  - x64 Node is installed, then the live file runs again as its x64 Node round
    (`REMOTE_WINDOWS_ROUND=x64-node`): E1 and E2 under cmd.exe, then E7.
- The Windows unit parts (input `windows_tests`) run the new share rows in
  tests/unit/remote-helper/windows-scripts-real-ps.test.ts (HOST QUARANTINE).

### Runs

- 47609565352, head 269a29df6: windows-arm64 green (15 of 15). On windows-x64, 30 of 31
  passed. The failure was the administrator's round: the accounts step gives the model
  stand-in's variable to the throwaway accounts only, and the test assumed it for the
  administrator too. That is a test fault, fixed in e9c49a32c.
- 47610741213, head 6baf6b3f4: the mutation run, red on purpose. It was undone by 60bbb6ff2.
  - Ten faults, one per round, each failed for its own reason: the wrapper kept its variable;
    a partner opened in home; exit 4; the link was not dropped; the link ended in place of the
    holder; no Ctrl-C; a let-go that ends the session; Git Bash `cmd /c`; the device folder
    left after Remove; a console file that is not the bundle's.
  - windows-x64 had 10 failed and 21 passed; windows-arm64 had 5 failed and 10 passed. Every
    test that carried no fault passed.
  - The share rows went red under the widened rule's expectation, on windows-2025 and
    windows-11-arm.
  - The same run also turned tests/unit/meta/test-temp-folders.test.ts red, because the
    bundle folder was never removed. That is fixed in dc7848be4.
- 47611928203, head dc7848be4: the aggregate run on the final tip. Its result is in the lane's
  return; it is the first run of the x64 Node round and the emulation gate.

### What is proved

- On both Windows images, the session helper's whole path works under every outer shell a
  round ran: Add, Check, tabs, re-attach, a kept session through a let-go, a session ended on
  the machine, and Remove.
- The same holds as an administrator, as a user whose name has a letter outside ASCII, as a
  user whose name has a space, and as a user whose profile folder is outside ASCII.
- Each wrapper runs the command first and then the shell:
  - The variable the command set is kept, and the wrapper's own variable is gone.
  - The command is on no process's command line (WMI read as the administrator).
  - Ctrl-C ends the command's program and leaves the tab at its shell.
  - `exit 3` ends the tab with 3.
  - Under Git Bash the shell afterwards is `$BASH -i`: interactive and not a login shell.
- Every record read `jobReading: left` (logoutCleanUp off). A persistent tab routes
  until-ended, not anchored.
- A reads script given a session folder on a share reads no cwd or checkout file, and its home
  reads still run. This was checked for `\\server\share\proj` with and without a trailing
  backslash, and for the runner's own administrative share of a folder that the drive path
  does read.

### What is not proved, and why

- E8 (status line, hook, tool call, environment names) and E11 (scrollback under each
  console): not built in this part. They stay in the readings' notRunYet list.
- Item D, E10 and L7.6 on windows-x64, is not built:
  - E10 needs remote-password.live.ts ported to a Windows app side (its host actions are
    POSIX: sudo, ssh-keyscan, an ssh config alias).
  - L7.6 needs remote-app-machine.spec.ts ported (its process and folder reads are ps and sudo
    based) and Playwright's Electron on the Windows runner.
  - E10's saved-password case for the non-ASCII and space names waits for the same port.
- Item B is not built:
  - L7.5.2: the restart check's Windows host actions and its .cmd wrapper.
  - L7.5.3: E9 with real Claude Code, the second real CLI's first screen, F10 and F11.
  - E2, E8 and E9 for Windows CLI tabs after L8.2.
- The x64 Node round and the emulation gate have no mutation run on CI:
  - The round's E1 and E2 run the same code that the mutation run turned red in the native
    rounds.
  - The gate was shown red locally, under an arm64 image and under a non-zero version or
    self-test exit.
  - The new job pins were shown red under five mutants of ci.yml.
- L8 part 1 NIT 1 (a project under a drive root reads as `mode`): no run here used a project
  at a drive root, so nothing was read about it.

### Readings

- Git Bash: `cmd //c echo T9 /x` printed `T9 X:/`. `//c` reached cmd.exe as /c, and the `/x`
  value reached it as a drive path. This is Git Bash's own argument conversion, the same as
  for a command typed into it. The app's reader (windowsCommandOpensShell) says no shell opens
  for that command, which matches.
- The administrator account (the runner's own) has no Claude Code on its Path. Its record's
  Check therefore says no CLI, which is expected: the job installs Claude Code in a prefix of
  its own.

### Product findings

None. Every failure in these runs was a test assumption or a deliberate mutant.

### ADR-009 notes for #320

- Tests and CI only. No IPC, preload, MCP, PTY argv, credential or updater code is touched.
- What the live file changes on a machine, and how it is restored:
  - It switches the runner's OpenSSH DefaultShell (HKLM) and puts the value it found back
    after the rounds.
  - It writes the runner account's own ssh config, naming one throwaway key at a time, and
    puts back what was there.
  - It refuses any host but 127.0.0.1 (checkTarget), so it acts only on the GitHub runner.
- The share rows read only the test's own temporary folder through `\\localhost\<drive>$`.
- The mutation switch (MUTANTS) is a constant in the test file, empty except in the mutation
  run's own commit.
