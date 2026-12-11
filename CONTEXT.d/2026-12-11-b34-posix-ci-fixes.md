## 2026-12-11 -- beta.34 lane PX: the three POSIX reds of the aggregate pull request #783 (head c2aef4ea5)

The aggregate pull request ran its macOS and Linux legs for the first time on this tree (every
beta.34 lane dispatch ran the Windows parts only). Three checks were red there: the unit suite
on ubuntu-latest and macos-latest (run 48735497196: 43 failed, 42 in one file, 1 in another),
and the paste end-to-end check on both runners (run 48735509319, paste_e2e=readings). The
aggregate dispatch run on the same head (48735504726) finished green: no other red job. One
cause each; two are the tests' own, one is a small product fix.

### 1. The teardown ledger, part 2: the helper-here rows on POSIX (test only)

tests/unit/sessions/teardown-ledger-helpers.test.ts is new in beta.34 (6f006d10e, lane S2.1.2);
it never ran on macOS or Linux before this pull request, so this is no regression from beta.33.
It runs the real SessionHelperManager as a Windows helper's (platform 'win32': the fake holder
speaks only the Windows form of the protocol, named pipes and a Windows self-test). On a POSIX
runner pty-manager handed it that runner's own paths (the stand-in program under the test's temp
folder, the project folder), absolute by POSIX rules only, so protocol.ts checkLaunch (line 1147,
isAbsoluteFor at 1105) refused every launch, "the program is not named by an absolute path", the
manager started each the usual way (manager.ts:1418), and the 42 helper-here rows timed out at
5 s; the acquisition guard then failed for the facts never held.

The product is right: a real macOS or Linux computer runs its own helper (helperOs 'unix'), whose
rule a path from `/` meets (session-helper-manager.test.ts holds a Linux manager to it with
/bin/bash), and the shell a local tab runs there is $SHELL or /bin/bash, /bin/zsh, /bin/sh
(login-shell.ts, unchanged in beta.34). Fix (test): on its way into the manager, a path that is not
absolute by Windows' rules and starts with `/` gets the drive a Windows computer would name it
under (windowsNamed, handWindowsPaths, beside standIn); on Windows nothing changes. The manager's
check is unchanged.

Proof on Windows, red then green: with a temporary knob that turned the paths handed to the
manager into POSIX shape (as the runner has them) and skipped the new step, the file read
42 failed | 42 passed (84), each with the CI's own refusal; with the step, 84 passed; the knob
removed, 84 passed.

### 2. The remote machines file store: ENOTDIR on POSIX (product)

tests/unit/remote-helper/machines-file-store.test.ts is new in beta.34 (32e1746d8, lane FT). Its
row "a write that fails rejects, and a read answers the file again" writes below a plain file.
Windows answers ENOENT for that path, macOS and Linux ENOTDIR, and fileStore's read
(src/main/remote-helper/machines.ts, the read in fileStore) treated only ENOENT as "not there", so
on POSIX it threw: the records read as "does not read" where Windows read "none yet". The read
itself is as it was at beta.33; the new test is what showed it. Fix (product): ENOTDIR reads as
not there too, the rule the app's other readers keep (platform-config-store.ts, login-env.ts,
git-local-settings-root.ts and others); every other failure still throws, so records that are
there are never written over. A user would meet it only with a file where a folder of the app's
own data path should be: no changelog line.

Proof: a new row answers each code on every system through a stub of the read (ENOENT and ENOTDIR
none, EACCES and EISDIR throw); before the fix it failed on Windows exactly as the POSIX runners
did (1 failed | 6 passed), after it 7 passed. The 83 unit test files that import machines.ts, run
in three batches: 2035 passed, 1 skipped (three host-quarantined files not run here; CI runs them).

### 3. The paste end-to-end check: Claude Code never read at rest (test only)

Since beta.34 (65eaf9d8d, lane NS) the app starts every local tab with its name (--name), and
Claude Code 2.1.332 draws that name at the right end of its prompt box's top border (a rule, a
space, "Paste Claude", a space, one rule). tests/e2e/paste-unix.spec.ts read at rest by a plain
rule above the prompt row only (CLAUDE_READY_RE), so on both runners each start waited out its
120 s although the saved screen shows the prompt empty between the two borders and no busy line.
Same CLI pin as beta.33's green run; the new "Auto mode is now Claude Code's default permission
mode" notice above the box is not the cause (it sits above the top border).

The product is right: the app's own screen reader and the Watchdog read that border already
(src/shared/claude-screen.ts TOP_BORDER_ROW_RE, beta.31 lane L16 and beta.32 lane L18). Fix
(test): the spec reads the top border by the same rule; the prompt row, the plain bottom rule
and "no esc to interrupt" are read as before, so what at rest means is unchanged.

Proof here (the check needs the built app and the real CLI, so it cannot run on this PC): a
scratch script ran the old and the new reading over the two saved screens of run 48735509319
(both now at rest, before not) and over six made screens (a plain border, as at beta.33: at rest;
a named border with the placeholder text: at rest; a named border while busy, a name in the bottom
rule only, no prompt row between the borders, a pointer with no space after it: not at rest). The
end-to-end check itself is proved by the paste_e2e=readings dispatch on this lane's tip.

### What stands in until the pull request runs

The Linux and macOS unit legs run only on the pull request. Until the orchestrator merges this
lane and that run reports, items 1 and 2 rest on the Windows proofs above (the same failure
reproduced, then green). Item 3 rests on its dispatch (both runners).

### Open point

tests/e2e/snap-windows.spec.ts keeps the same plain-rule detector (its CLAUDE_READY_RE). It was
green on 48735504726 because that run did not run its paste part (snap_paste empty); with
snap_paste set it would wait out its start the same way. Not this lane's file.

### For the ADR-009 pass before stable (planning #320)

No path of the ADR-009 table was touched. The one product change is the remote machines records
store's read (src/main/remote-helper/machines.ts fileStore): one more error code read as "no file
yet"; listed here so the pass can confirm it does not let a write replace records that are there.
Nothing in the SSH statusline blast radius was touched. The two other changes are test files.
