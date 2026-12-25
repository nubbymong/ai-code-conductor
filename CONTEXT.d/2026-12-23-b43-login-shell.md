## 2026-12-23 -- beta.43: what a login shell says on macOS and Linux is read once and used everywhere

What was wrong, for a person whose assistant came from npm, pnpm, bun, yarn or a
node manager:

- A fish user with nvm.fish. The default node is set in an interactive fish
  only, the app asked `fish -l -c`, so an npm-installed Claude Code under it
  read as not found.
- A zsh or bash user whose node manager is set up only in `.zshrc` or
  `.bashrc`, which a login shell that is not interactive does not read: a
  session found the assistant, the app said it was not installed.
- A sh-family user. The CLI check took the first line of whatever came back
  from `command -v claude`, so a line a profile prints was read as the path.
- The PATH the login shell builds was used by the headless run alone, one
  folder of it. Reviews, analyses, the sign-in check, the version run and npm
  did not find a node that sits in another folder.
- The 8 s limit on the PATH question stopped the shell with SIGTERM, which a
  login shell can ignore.
- Codex and the clipboard check asked for the PATH their own way.

The mend (`src/main/login-shell.ts`):

- fish is asked as an interactive login shell first (5 s of the one 8 s limit),
  and as before only when that gives no PATH.
- A sh-family shell is asked the plain question first (`-l -c`), as before.
  Only when that answers and does not name the program, the same question goes
  once more to it as an interactive login shell. Both together stay within
  8 s, and the second is put only with 3 s or more of that left. Its answer is
  taken only when it names every program asked for; else the first one stands,
  a plain "not found" included. One function does this for the Claude Code
  checks, Codex and the check for node. The CLI check, which the window repeats,
  does not put the second question again for 5 minutes after it found nothing.
  Both Claude Code checks call it found only when the marked answer names
  something: status 0 with no marked answer is no answer to go by.
- An interactive question runs in a session of its own, with no terminal and no
  input, and its whole group is ended at the limit (the runner moved here from
  the clipboard tools). SIGKILL at the limit.
- `command -v` answers between markers, the path and then the PATH. Only the
  marked text is read. Its exit status stays, without running the logout file
  of a bash login shell.
- The last PATH a login shell gave is kept, absolute folders only. No answer
  never replaces it, an answer of the launcher's shell never replaces one of
  the user's own shell, and a later plain answer keeps the folders the
  interactive one gave.
- One function adds its folders after a PATH's own: the headless run, reviews
  and analyses, the sign-in check and sign-out, npm, and Claude Code's version
  run. Windows is unchanged.
- A login shell outside the sh family gives Codex and the resume list's node by
  the PATH it builds, then by its `which`, the order the Claude Code check has;
  else the kept PATH. That `which` is not asked when the PATH question got no
  answer, and it is bounded as the other questions are.
- A resume list that found no node keeps that for 5 minutes and asks nothing
  until then, so a person with no Node.js has their shell file run for it at
  most that often.

Measured: on Windows, unit tests with stand-in shells. What real shells do is
read by `tests/live/posix-launch-path.live.ts`, which the macOS and Linux Test
jobs run with fish and a pinned nvm.fish, in a home folder of its own. That
check was written with this change and was never run against the old code.

Its nine cases passed on both (CI run
https://github.com/nubbymong/ai-code-conductor/actions/runs/51421760171, at
3b524a4b9, all 22 jobs green). What it read, macOS (zsh) / Ubuntu (bash):

- `fish -l -c` gives nvm's folder: no / no. `fish -l -i -c`: yes / yes.
- The first line of `-lc "command -v claude"`: a line the profile printed, on
  both. Claude Code with its own folder alone on PATH exits 127 on both.
- `-l -c` finds a claude set up only in the rc file: no / no.
- A claude that is nowhere: the plain question 8 ms / 20 ms, both questions
  22 ms / 52 ms. These homes have next to nothing in their rc files; on a real
  one a miss costs what that file takes to load, at most 8 s.
- An rc file that waits for input: 8015 ms / 8002 ms, no process left. One
  that starts another shell: 38 ms / 53 ms.
- `bash -l -c "exit 0"` runs `.bash_logout`: yes / yes; the app's question
  does not.

The runners carry their own node on the login PATH, so finding a node set up
only in an rc file is shown by the unit tests, not by this check.

Not checked: an app opened from a real Dock or desktop launcher; PowerShell or
nushell as the login shell on a real machine.

Left as it was: cloud agents and the Insights report terminal do not get these
folders. And Node.js, Claude Code or Codex that exists in a shell file only as a
function (a lazy nvm loader) or an alias, its folder on no PATH, is still not
found: the interactive shell's answer is taken only for a file.

ADR-009 note: the programs above get a PATH with the absolute folders the
user's own login shell names, after the ones they already had, so nothing found
today changes place. The text given to a shell is fixed and holds nothing of
the user's. An interactive shell reads the user's own configuration files, the
ones a Claude session's launcher reads already. No IPC change and no new log
text.

Surface lines (for the release's surfaces change), all in `app-knowledge.ts`:

- The known issues that start "On a Mac or Linux, an npm install command can
  say Node.js was not found" and "On a Mac or Linux, a new Codex session opens
  without the resume list" both shrink to one short sentence with its
  workaround: "When your shell file has Node.js, Claude Code or Codex only as a
  function (a lazy nvm loader) or an alias, it is still not found on a Mac or
  Linux. Workaround: load nvm fully, or put the program's folder on your PATH."
  The first one's last sentence, on what the app does without Node.js, is still
  true and stays.
- The known issue that starts "On macOS and Linux, when your login shell is not
  sh, bash, zsh, dash or ksh": the sentences from "The app reads fish's PATH as
  fish sets it for a command" to "outside any is-interactive block." can go.
  The rest of it stays.
- Changelog, fixed: "On a Mac or Linux, Claude Code, Codex and Node.js are now
  found when only your .zshrc, .bashrc or nvm.fish sets them up, and reviews
  and the sign-in check use the same folders. A line your shell profile prints
  is no longer mistaken for a program's location."
