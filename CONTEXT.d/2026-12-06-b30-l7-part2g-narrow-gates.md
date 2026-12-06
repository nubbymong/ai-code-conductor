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

- Shared rule: src/shared/remote-names.ts:145 remoteFolderProblem (and remoteFolderRefusal :167), :194
  launchFolderProblem (part 2f's wide rule, kept for the joined folder), :235 posixFolderOperand.
- Spawn door: src/main/ipc/pty-handlers.ts:166, by the system the config names.
- New Session dialog: src/renderer/components/SessionDialog.tsx:438.
- Session helper's mirror: src/main/remote-helper/session.ts:530 sessionFolderOn, the config's
  folder by the narrow rule (the record's system), then the folder joined to the home by the wide
  one.
- Usual path's mirror: src/main/remote-helper/index.ts:1250 usualPathRefusal (the config's system,
  which also picks that path's setup line, pty-manager.ts isWindowsRemote).
- Usual path's setup line: src/main/providers/claude/ssh-shim.ts:1493 assertSafeRemotePath (a
  POSIX machine's rule; the Windows setup takes no folder), its `cd -- <operand>` at :1510.
- Its partner shell's line: src/main/ssh-partner-folder.ts:189, same rule and operand.
- Gone: USUAL_PATH_FOLDER_RE, PARTNER_SAFE_REMOTE_PATH_RE and SAFE_REMOTE_PATH_RE (the old
  `[~A-Za-z0-9_./-]`).

The usual path's operand: a folder of the old bare set stays bare (`/srv/app`, `~/repo`); any
other is single-quoted with `'\''` for a quote, a leading `~/` left outside the quotes (`~/my
work` is `~/'my work'`). One behaviour change: a `~` other than a leading `~` or `~/` is the
character itself (`~bob/x` is a folder under the home), as the session helper's path and the
setup's own trust mark already read it.

Fix round (review MINOR 4): the operand is printable ASCII for every folder. Both lines are TYPED
into the remote's interactive shell, through its line editor (and, from a Windows app machine,
through ConPTY and ssh.exe first), and a Windows ssh.exe sends no LANG: bash readline in the C
locale reads a byte with its high bit set (0xA3, the second byte of an "a" with a tilde) as a
Meta key. So each run of characters outside ASCII is given as the bytes printf writes,
`"$(printf '\303\243')"` (`~/Zo<e diaeresis> O'Brien` is `~/'Zo'"$(printf '\303\253')"' O'\''Brien'`).
Folders of the old bare set, and ASCII folders, are unchanged. Proved: the table and a sweep of
every accepted code point (astral ones too) read back by a model of sh, the two sinks' lines, and
on CI real sh, bash, dash and zsh (the rows hold each typed line to ASCII and read the folder back
byte for byte); a Git Bash run here read the same lines back.

### Every shell line the user name or the home reaches (item B)

User name:
1. Session helper's ssh: src/main/remote-helper/ssh-exec.ts:261, `-p <port> -l <user> -- <host>
   <command>`: the name is its own argv entry, the one after `-l` (this corrects part 2f's
   report). Never in a shell line. Gate: :166 sshUserProblem, by the ssh's version.
2. Usual SSH path: src/main/ssh-args.ts:93 and :173, `<user>@<host>` as ONE argv entry (ssh splits
   it at its last `@`), node-pty making the Windows command line. Never in a shell line. Gates: the
   door, pty-handlers.ts:164 (usualPathUserNameProblem), and from this part
   src/main/remote-helper/index.ts:1271 usualPathUserRefusal (item G).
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
8. POSIX status line command, src/main/providers/claude/ssh-shim.ts:656 (posixStatusLineCommandJs
   :462, the script's `shq` :448): the shim's path and the URL file's path went BARE into the
   command Claude Code runs through a shell, so a home with a space split it. Now a path of
   `[A-Za-z0-9_./-]` stays bare (the bytes every ordinary home always had; fix round, quality note
   5) and any other is one single-quoted word. Quoted: real sh, bash, dash and zsh rows read the
   shim's path back byte for byte (a plain home too); fake-fs harness pins.
9. Windows status line command, ssh-shim.ts:1678 (`node <shim> <sid> <url file>`, run by Git Bash
   or by PowerShell). Part 2g first held both paths to the folder rule's set and dropped the status
   line for any other home, which cost a working status line to a legal home such as
   `C:\Users\R&D` (fix round, MINOR 3). Now each path is a word by ssh-shim.ts:492
   WINDOWS_STATUS_WORD_JS (made at :1709 and its neighbours): inside double quotes Git Bash and
   PowerShell read `& ( ) % ! ^ # { } @ , ; = +`, a space, an apostrophe, a curly single quote and
   every letter as themselves, so a path with none of what acts there (`$`, a backtick, PowerShell's
   U+201C to U+201E) keeps the JSON-quoted form it always had, byte for byte; one with such a
   character and no PowerShell single quote mark (`'`, U+2018 to U+201B) is one single-quoted word,
   its backslashes as they are; one with both, a double quote, a control character or U+2028/9 gets
   no status line and a `status-path-refused` line in the shim's log, only when a status line was
   asked for (a NIT of the same review). Proved: a table for each form, a sweep of every BMP code
   point against a model of what each shell reads, and on the CI Windows legs
   windows-scripts-real-ps.test.ts runs the real generated script as accounts with such homes and
   its command in Git Bash, Windows PowerShell and PowerShell 7 with a stand-in node (the Git Bash
   half also run once here). The remaining drop (both kinds in one path) is logged in the remote's
   shim log only: showing it to the user needs the setup's sentinel line, which is parsed in
   pty-manager.ts and ssh-sentinel-parsers.ts (blast radius, not this lane's): open point 5.
10. The attention hook's paths, ssh-shim.ts:746, and the tmux path, :912: kept only when made of
    `[A-Za-z0-9_./-]`. Narrowed (more than the rule: open point 2).
11. The session files `~/.claude/settings-<sid>.json` and the like, ssh-shim.ts:1078: the shell
    expands `~` as one word; the home's text is never written.
12. The staged tmux (tier 3), src/main/ssh-tmux.ts:85 `"$HOME"/.claude/bin/tmux` and
    ssh-tmux-stage.ts:278-339: a quoted variable throughout.
13. NOT QUOTED, NOT NARROWED, in the SSH statusline blast radius, so not changed by this lane
    (fix round, MINOR 2): the tmux push (tier 4), src/main/ssh-tmux-push.ts:141-143 (the three
    `$HOME/.claude/bin/...` constants) as they are used bare at :238, :245, :246, :247, :265 and
    :268 (a redirect target, `rm -f`, `tar -xzf`, `chmod`, `mv -f`); the lines at :241, :243 and
    :257-259 quote them. pty-manager.ts starts tiers 3 and 4 whenever tmux is not found and checks
    nothing about the home first (:4493 and :4653). For a POSIX home with a space (an SSSD
    `/home/user name`) these words split and the push fails. The home is the account's own, so
    this is a robustness bug of the account's own session. The fix is to quote the six bare
    expansions (or to skip tiers 3
    and 4 for a home outside `[A-Za-z0-9_./-]`); it waits for a lane that owns the file: open point
    6. Open point 2 below used to say no tmux path runs for such a home; that is only the
    wrapper's tmux path (item 10), not this push.
14. The trust mark, ssh-shim.ts:759 and :1012: JSON inside the setup's JS, not a shell.
15. The Windows cleanup, ssh-shim.ts:1168: JS piped to node, the home from os.homedir().
16. The usual Windows launch, ssh-shim.ts:1857: `"%USERPROFILE%\.claude\..."` under cmd.exe, a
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
- src/main/ipc/pty-handlers.ts (L2, the table's `handlers` row): the spawn door's folder and user
  name checks, changed by part 2f and again here (fix round, NIT; the first list missed it).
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

Fix round (twelve review findings, one independent review; each new check red once, local):
- MINOR 1, a refused login name records no start on the usual path: usual-path-note.test.ts, 1
  failed of 12 (the usual-path line was sent, the saved conversation dropped); the early return
  at index.ts:696 now covers the name too.
- MINOR 3 and quality note 5 and the NIT on the log (ssh-shim.ts, five mutants, 245 tests of
  ssh-shim-user-settings, ssh-shim and status-post-url): the old narrow Windows guard 9 failed; no
  single-quoted form 8; the refusal logged with no status line asked for 1; the POSIX quoting
  always on 4; `$` refused 6.
- MINOR 4, the typed lines ASCII only: the old operand, 11 failed of 355 (remote-names, the
  partner line, ssh-shim).
- NIT, step wording: 9 failed of 78 until the source said it. NIT, the labels in ci.yml: 7 failed
  of 152 against the old workflow. NIT 7, the dialog's trim: 3 failed of 30 when the dialog
  checked the untrimmed value.

### Behaviour changes to carry to L9's surface sweep (known-issues, the tips, the changelog)

- A saved config whose folder is `.` or `..` was taken by the old usual-path set and is refused
  now ("dots alone"): such a tab says so, naming the next step, until its folder is changed (fix
  round, NIT). L9 decides whether it earns a known-issues line or a changelog line.
- A `~` that is not a leading `~` or `~/` is the character itself on the usual path now.
- A folder with a space or an apostrophe, refused on the usual path in part 2f, is taken.
- The New Session dialog trims the folder it saves (item A said a space at either end is refused;
  the door and the mirrors still refuse one that reaches them another way): the footer validates
  on every keystroke, so refusing the end space would flash the sentence at each word break typed
  in "My Work" (fix round, NIT 7; pinned in session-dialog-credentials.test.tsx).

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
3. The fix round's run: ci.yml dispatched from the branch's final tip with the same two switches
   (the fix round changed ci.yml's labels, ssh-shim.ts and the real-shell rows). This fragment is
   committed before that dispatch so that the run's head is the final tip; its link, head and
   per-leg counts are in the lane's report, not here.

### Not proved live

- The usual SSH path on a POSIX machine (Linux or Mac) with a folder or home holding a space or an
  apostrophe: the live SSH matrix is retired (test:live:ssh never runs). Proved instead by the real
  sh, bash, dash and zsh rows on the Linux and Mac legs (the exact setup line, the partner's line,
  the status line command) and the unit pins; what is not proved is Claude Code reading the quoted
  status line command over a real ssh, and the tmux and attention paths with such a home.
- The typed lines through a real interactive line editor and, from a Windows app machine, ConPTY:
  they are now printable ASCII (fix round, MINOR 4), so a locale or Meta-key reading cannot change
  them, and the rows run them through `sh -c`; no CI leg types the usual POSIX path's setup line
  into a remote login shell end to end (E9 is Windows only, where the setup takes no folder).
- The usual Windows path's status line with a home that has no word (both a `$`/backtick/curly
  double quote and a single quote mark in one path): no runner account has one; the unit model
  and the single-quoted rows cover the forms around it.
- PowerShell or pwsh as the runner account's ssh shell (the runner's is cmd.exe).

### Attack list for #320, narrowed (no adversarial pass here: betas skip, one round before stable)

- Folder: does any route reach a sink with a folder outside the narrow set (a restored tab, a
  saved config edited on disk, a renderer bypass of the dialog; the door re-checks every spawn); a
  letter or mark that a shell or console reads differently (bidi marks are refused as `\p{C}`;
  homoglyphs, full-width `\p{L}` forms and combining marks pass); NFC against NFD on macOS; a
  digit of another script in a drive position; `~` mid-folder now literal; `-` first after `cd
  --`; the usual path's `'\''` and `"$(printf '\ooo')"` in sh, bash, dash, zsh, and in fish or csh
  as a login shell (not proved); `printf` shadowed by a function or alias in the remote's rc file
  (the typed line runs in an interactive shell); the partner line typed into a shell that is not
  POSIX. A letter the set takes that a Windows sink may convert to a shell character when it
  converts to an ANSI code page ("WorstFit"): the modifier letters `\p{Lm}` U+02BA (to `"`),
  U+02CB (to a backtick), U+02B9 and U+02C8 (to `'`) are in the set and are the concrete cases to
  try against every Windows sink (the usual Windows launch, the status line words, the second
  CLI's PowerShell form).
- Home (not narrowed): every sink of item B with a home holding `& $ % ! ^ ( ) ' "` or a backtick; the
  Windows status line's words (WINDOWS_STATUS_WORD_JS: its three forms, the null case, a shell
  that reads double quotes another way than Git Bash or PowerShell); the attention and tmux
  charset guards; the tmux push's bare `$HOME` expansions (item 13); `%USERPROFILE%` under a
  PowerShell outer shell on the usual Windows path.
- User name: part 2f's list stands (an argument read as an option, `<user>@<host>` split at the
  last `@`, `%r`/`%u` in a user's ssh_config, `$` and `\` from OpenSSH 10.6, askpass's
  `<user>@` prompt match and `ssh -G -l`); plus the usual path's refusal before ssh (item G) and
  its version-blind rule.

### ADR-009 notes for #320 (plan section 9)

- Narrowed: the folder rule at the door, the dialog, the helper's mirror, the usual path's mirror,
  its setup line and its partner line. Changed sinks: the usual path's `cd` (now a quoted,
  ASCII-only operand), its POSIX status line command (paths bare when plain, else quoted), its
  Windows status line (each path a word by WINDOWS_STATUS_WORD_JS, or none). Added: the usual
  path's login name refusal before ssh. No IPC channel, preload, credential, webPreferences or
  updater code changed; no argv shape changed. ssh-shim.ts is in the SSH statusline blast radius
  and was changed under items B and F (and again in this fix round, MINOR 3 and note 5); the live
  SSH matrix is retired, so the proof is the unit pins, the real-shell rows and the CI legs named
  above.
- Sink-side proofs: real-shell rows on the Linux and Mac legs (sh, bash, dash, zsh), the Windows
  test parts (cmd.exe, Windows PowerShell, PowerShell 7), and the windows-x64 live app check (E8
  the door's refusal, E9 the usual path's sign-in as `aicc sp`).

### Open points

1. The usual Windows path ignores the config's folder (it starts in the home); the folder rule
   checks it all the same. Not changed here.
2. On the usual path, a home outside `[A-Za-z0-9_./-]` (a space) gets no attention hook and no
   wrapper tmux path, by their own charset guards; the status line now works there. The tmux
   stage and push (tiers 3 and 4) still run for it (item 13: the push's words split).
3. A stale comment in the blast radius names the old SAFE_REMOTE_PATH_RE (src/main/ssh-tmux.ts:43):
   not edited, as the file is in the SSH statusline blast radius and no item gives
   it to this lane.
4. The usual Windows launch names `%USERPROFILE%`, which only cmd.exe expands: pre-existing, on the
   #320 list.
5. The one remaining dropped status line (a Windows home with no word) is reported only in the
   remote's shim log. Showing it where the user sees it needs the setup's sentinel line extended
   and parsed (pty-manager.ts, ssh-sentinel-parsers.ts, ssh-line-buffer.ts: SSH statusline blast
   radius, not this lane's by plan section 8). A next-beta item for a lane that owns them; the case
   itself needs a home with both a `$`, backtick or curly double quote and a single quote mark.
6. Item 13 (the tmux push's bare `$HOME` expansions) is listed, not fixed: src/main/ssh-tmux-push.ts
   is in the blast radius and no item or plan row gives it to this lane. It needs an owner, a
   change that quotes the six bare expansions (or skips tiers 3 and 4 for a home outside
   `[A-Za-z0-9_./-]`) with pins in the push's own tests, and the live SSH matrix (retired) or
   its stand-in CI rows.
