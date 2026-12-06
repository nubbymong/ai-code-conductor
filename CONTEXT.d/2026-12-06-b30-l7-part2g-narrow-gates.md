## 2026-12-06 -- beta.30 lane L7 part 2g: the folder gates narrowed to the owner's rule; the usual SSH path quotes what reaches its shell

Lane L7 part 2g, by the orchestrator's decision of 6 Dec 2026: the beta takes no more than the
owner's rule needs (spaces, accented letters, apostrophes) while the adversarial pass waits for
#320, and part 2f's quoting at every sink stays as a second layer. Branch
feat/b30-l7d-windows-real-app, from eb3c8bb73.

### The accepted set, and why (item A)

A session folder in a config takes, on any machine: letters of any script with their marks
(`\p{L}`, `\p{M}`), digits of any script (`\p{N}`), a space, an apostrophe and `. _ - ~ /`. On a
machine the config names Windows, also `\` and a drive letter with its colon at the start (`C:\`
or `C:/`; a drive with no root after its colon is refused). Also refused: an empty folder, one
past 4096 characters, a space at either end, a folder of dots alone.

Why: the owner's rule names spaces, accented letters and apostrophes; `. _ - ~ /` are what the
usual SSH path took before; Windows needs its separator and drive. Nothing a shell acts on is in
the set, so every sink's quoting is a second layer, not the only one.

The machine's own home (from its account's name, read by the Check) is NOT narrowed: a POSIX home
can hold what an account name holds (an SSSD `/home/user@domain`). It stays under part 2f's wide
rule (shared/remote-names.ts launchFolderProblem: no control character, nothing Windows forbids
in a path) and under every sink's quoting; the real-shell rows put the hostile names there.

### The refused set, and the sentence

Every other character, among them `& $ ; | " < > * ? % ! ^ ( ) { } [ ] # @ + = ,`, a backtick, a curly
quote, a no-break space, any invisible or format character, a tab, a line end and NUL; on a POSIX
machine also `\` and `:`. One sentence names the character and its code point, the same at every
gate: "The remote directory cannot hold & (U+0026): it takes letters, digits, spaces, an
apostrophe and . _ - ~ / only." (on Windows: "... an apostrophe, . _ - ~ / \ and a drive such as
C:\ at its start only.").

### The gates (items A and F)

- Shared rule: src/shared/remote-names.ts:145 remoteFolderProblem (and remoteFolderRefusal), :194
  launchFolderProblem (part 2f's wide rule, kept for the joined folder), :223 posixFolderOperand.
- Spawn door: src/main/ipc/pty-handlers.ts:166, by the system the config names.
- New Session dialog: src/renderer/components/SessionDialog.tsx:438.
- Session helper's mirror: src/main/remote-helper/session.ts:530 sessionFolderOn, the config's
  folder by the narrow rule (the record's system), then the folder joined to the home by the wide
  one.
- Usual path's mirror: src/main/remote-helper/index.ts:1248 usualPathRefusal (the config's system,
  which also picks that path's setup line, pty-manager.ts isWindowsRemote).
- Usual path's setup line: src/main/providers/claude/ssh-shim.ts:1473 assertSafeRemotePath (a
  POSIX machine's rule; the Windows setup takes no folder), its `cd -- <operand>` at :1490.
- Its partner shell's line: src/main/ssh-partner-folder.ts:189, same rule and operand.
- Gone: USUAL_PATH_FOLDER_RE, PARTNER_SAFE_REMOTE_PATH_RE and SAFE_REMOTE_PATH_RE (the old
  `[~A-Za-z0-9_./-]`).

The usual path's operand: a folder of the old bare set stays bare (`/srv/app`, `~/repo`); any
other is single-quoted with `'\''` for a quote, a leading `~/` left outside the quotes (`~/my
work` is `~/'my work'`). One behaviour change: a `~` other than a leading `~` or `~/` is the
character itself (`~bob/x` is a folder under the home), as the session helper's path and the
setup's own trust mark already read it.

### Every shell line the user name or the home reaches (item B)

User name:
1. Session helper's ssh: src/main/remote-helper/ssh-exec.ts:261, `-p <port> -l <user> -- <host>
   <command>`: the name is its own argv entry, the one after `-l` (this corrects part 2f's
   report). Never in a shell line. Gate: :166 sshUserProblem, by the ssh's version.
2. Usual SSH path: src/main/ssh-args.ts:93 and :173, `<user>@<host>` as ONE argv entry (ssh splits
   it at its last `@`), node-pty making the Windows command line. Never in a shell line. Gates: the
   door, pty-handlers.ts:164 (usualPathUserNameProblem), and from this part
   src/main/remote-helper/index.ts:1268 usualPathUserRefusal (item G).
3. Elsewhere the name is in log lines and labels only.

The home, on the session helper's path:
4. The session's folder: session.ts:899 (the sh wrapper, `cd -- "$aicc_dir"`), :549 (cmd.exe,
   through a variable), :1004 (a PowerShell single-quoted literal). Quoted: proved byte for byte by
   tests/unit/remote-helper/session-folder-real-shell.test.ts on real sh, bash, dash, zsh, cmd.exe,
   Windows PowerShell and PowerShell 7, the hostile names in the home.
5. The hook commands: src/main/hooks/helper-hook-commands.ts:99 bothShellsWord. Quoted: proved by
   windows-scripts-real-ps.test.ts and part 2f's F10 live runs.
6. The second CLI's config (its PowerShell form and its TOML): part 2f refuses `"` and `%` there.
   Narrowed.
7. The helper's own scripts (src/main/remote-helper/scripts.ts:177 `A=$HOME/.aicc/$D`): the home
   is read on the machine; the values sent are the nonce, device id, install id, folder and hash,
   each of a fixed charset. Not written.

The home, on the usual SSH path:
8. POSIX status line command, src/main/providers/claude/ssh-shim.ts:636 (posixStatusLineCommandJs
   :456, the script's `shq` :443): the shim's path and the URL file's path went BARE into the
   command Claude Code runs through a shell, so a home with a space split it. Now each is one
   single-quoted word. Quoted: real sh, bash, dash and zsh rows read the shim's path back byte for
   byte; fake-fs harness pins.
9. Windows status line command, ssh-shim.ts:1657 (`node "<shim>" <sid> "<url file>"`, run by Git
   Bash or PowerShell, both of which act on `$` and a backtick inside double quotes). Narrowed:
   ssh-shim.ts:472 WINDOWS_STATUS_PATH_RE, checked at :1682; a home outside the folder rule's set
   gets no status line and a `status-path-refused` line in the shim's log.
10. The attention hook's paths, ssh-shim.ts:726, and the tmux path, :892: kept only when made of
    `[A-Za-z0-9_./-]`. Narrowed (more than the rule: open point 2).
11. The session files `~/.claude/settings-<sid>.json` and the like, ssh-shim.ts:1058: the shell
    expands `~` as one word; the home's text is never written.
12. The staged tmux, src/main/ssh-tmux.ts:85 `"$HOME"/.claude/bin/tmux`: a quoted variable.
13. The trust mark, ssh-shim.ts:739 and :992: JSON inside the setup's JS, not a shell.
14. The Windows cleanup, ssh-shim.ts:1148: JS piped to node, the home from os.homedir().
15. The usual Windows launch, ssh-shim.ts:1828: `"%USERPROFILE%\.claude\..."` under cmd.exe, a
    variable inside double quotes, expanded once.

### The usual path's login names (item G)

The usual path names the user on ssh's command line, where OpenSSH refuses an apostrophe, a
backtick and `& ( ) { }` (valid_ruser). From this part such a name never reaches ssh: the tab
gives the session helper's own sentence (ssh-exec.ts:155 USER_SSH_REFUSED) and a step, with the
switch off, on, and before the helper's deps are plugged in. `$` and a backslash, refused from
OpenSSH 10.6 only, stay with ssh's own words (no version read when a tab starts). DECIDED, not in
this part: naming such a user in a generated ssh config's User line; the refusal stays clear.

A space-name account signs in on the usual path: E9 on windows-x64 (below).

### Plan section 8 hand-over (item H)

This lane carried, by the orchestrator's decision, files plan section 8 gives other lanes:
- src/main/remote-helper/ssh-exec.ts (L5, step L5.7): part 2f's user name rule and sentences; this
  part only imports sshUserProblem and USER_SSH_REFUSED from it.
- src/main/remote-helper/session.ts (L1 literals, then L6): sessionFolderOn.
- src/main/remote-helper/index.ts (L2; L5 at its :681): usualPathRefusal, usualPathUserRefusal.
- src/renderer/components/SessionDialog.tsx (L2): the folder sentence.
- The second CLI's remote-launch.ts, session-flags.ts and held-tool-launch.ts, in its provider
  folder (L1 literals, then L6): part 2f's quoting.
- src/main/remote-helper/machines.ts (L1, then L5): two comments only (the C14 notes).
Not in the table, changed here: providers/claude/ssh-shim.ts (item F directs it; in the SSH
statusline blast radius), ssh-partner-folder.ts, shared/remote-names.ts,
shared/container-command.ts (a comment).

### Pins, each shown red once under a mutant (local)

- A: the shared rule widened by `& % $`: 11 failed of 344; the mirror and the space-at-either-end
  and dots-alone checks dropped: 11 failed of 317.
- B: the POSIX status line bare and the Windows guard dropped: 12 failed of 201.
- F: the operand left bare plus the usual mirror off: 21 failed of 414; the shim's old regex plus
  the partner's check dropped: 21 failed of 414.
- G: usualPathUserRefusal returning null: 11 failed of 78.
- D: the spec's sentence changed: 1 failed of 152 (the job test holds it to the real schema).
- C (tests/unit/shared/remote-folder-gates.test.ts, 46 rows): door 33, helper mirror 37, usual
  mirror 37, setup line 33, partner line 3 failed, each mutant alone.
- Part 2f's real-shell rows stay, their names placed by the narrow rule (config folder, or home).

### Runs (ci.yml dispatch, `remote_helper_e2e=true windows_tests=true`, never re-run)

1. 47697979442, head 9b0c0da90, attempt 1, FAILURE (the four POSIX e2e legs only):
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47697979442
   - The new usual-path cd rows failed on each POSIX leg (linux-x64 and linux-arm64 36 failed /
     83; macos-arm64 and macos-x64 48 failed / 109): each folder right, byte for byte, but the
     stand-in `clear` wrote `pwd` with its line end. The status line rows and part 2f's rows
     passed. The legs' later steps did not run.
   - windows-x64 green: live file 45/45; restart 9/9; password 11/11; F10 3/3, 3/3, 3/3; app check
     10/10 (E1 to E7, E8, E9, saved password). windows-arm64 green. Windows test parts green on
     both images.
   - Fixed in c7107a015 (`printf '%s' "$(pwd)"`).
2. 47699988011, head c7107a015 (the lane's code tip; this fragment comes after it), attempt 1,
   SUCCESS, every job green (23 green, 22 skipped by the dispatch's switches):
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47699988011
   - linux-x64: real-shell rows 83/83 (part 2f's, the status line rows, the cd rows and their
     refusals, on /bin/sh, bash and dash); app check 9/9 (E1 to E7, E8, saved password); device
     32/32, no-CLI 4/4, review 7/7, clipboard 6/6, restart 5/5, password 9/9, sudo and container
     8/8, logind 8/8. linux-arm64: the same, without the app check (not on that entry).
   - macos-arm64: real-shell rows 109/109 (zsh too); app check 9/9; device 32/32, folder 5/5,
     keychain readings 7/7, restart 5/5, password 9/9. macos-x64: real-shell rows 109/109, device
     32/32, folder 5/5.
   - windows-x64: live file 45/45; restart 9/9; password 11/11; F10 hidden 3/3, F10 hidden as the
     apostrophe-profile account 3/3, F10 with Git for Windows there as that account 3/3; app check
     10/10 (E1 to E7, E8 the door's refusal, E9 the usual path's sign-in as `aicc sp`, saved
     password). windows-arm64: live file 21/21, restart 6/6, x64 Node round 6/6.
   - Windows test parts, windows-2025 and windows-11-arm alike: part 1 8840 passed (4 expected
     fail, 18 skipped), part 2 8668 (1 expected fail, 52 skipped), part 3 8937 (48 skipped), part
     4 8361 (55 skipped, 2 todo). Build and native tests on both images, changelog in sync and the
     second CLI's six conformance jobs green.

### Not proved live

- The usual SSH path on a POSIX machine (Linux or Mac) with a folder or home holding a space or an
  apostrophe: the live SSH matrix is retired (test:live:ssh never runs). Proved instead by the real
  sh, bash, dash and zsh rows on the Linux and Mac legs (the exact setup line, the partner's line,
  the status line command) and the unit pins; what is not proved is Claude Code reading the quoted
  status line command over a real ssh, and the tmux and attention paths with such a home.
- The usual Windows path's status line with a home outside the set (no runner account has one).
- PowerShell or pwsh as the runner account's ssh shell (the runner's is cmd.exe).

### Attack list for #320, narrowed (no adversarial pass here: betas skip, one round before stable)

- Folder: does any route reach a sink with a folder outside the narrow set (a restored tab, a
  saved config edited on disk, a renderer bypass of the dialog; the door re-checks every spawn); a
  letter or mark that a shell or console reads differently (bidi marks are refused as `\p{C}`;
  homoglyphs, full-width `\p{L}` forms and combining marks pass); NFC against NFD on macOS; a
  digit of another script in a drive position; `~` mid-folder now literal; `-` first after `cd
  --`; the usual path's `'\''` in sh, bash, dash, zsh, and in fish or csh as a login shell (not
  proved); the partner line typed into a shell that is not POSIX.
- Home (not narrowed): every sink of item B with a home holding `& $ % ! ^ ( ) ' "` or a backtick; the
  Windows status line's guard; the attention and tmux charset guards; `%USERPROFILE%` under a
  PowerShell outer shell on the usual Windows path.
- User name: part 2f's list stands (an argument read as an option, `<user>@<host>` split at the
  last `@`, `%r`/`%u` in a user's ssh_config, `$` and `\` from OpenSSH 10.6, askpass's
  `<user>@` prompt match and `ssh -G -l`); plus the usual path's refusal before ssh (item G) and
  its version-blind rule.

### ADR-009 notes for #320 (plan section 9)

- Narrowed: the folder rule at the door, the dialog, the helper's mirror, the usual path's mirror,
  its setup line and its partner line. Changed sinks: the usual path's `cd` (now a quoted
  operand), its POSIX status line command (now quoted paths), its Windows status line (now
  guarded). Added: the usual path's login name refusal before ssh. No IPC channel, preload,
  credential, webPreferences or updater code changed; no argv shape changed.
- Sink-side proofs: real-shell rows on the Linux and Mac legs (sh, bash, dash, zsh), the Windows
  test parts (cmd.exe, Windows PowerShell, PowerShell 7), and the windows-x64 live app check (E8
  the door's refusal, E9 the usual path's sign-in as `aicc sp`).

### Open points

1. The usual Windows path ignores the config's folder (it starts in the home); the folder rule
   checks it all the same. Not changed here.
2. On the usual path, a home outside `[A-Za-z0-9_./-]` (a space) gets no attention hook and no
   tmux path, by their own charset guards; the status line now works there.
3. A stale comment in the blast radius names the old SAFE_REMOTE_PATH_RE (src/main/ssh-tmux.ts:43):
   not edited, as the file is in the SSH statusline blast radius and no item gives
   it to this lane.
