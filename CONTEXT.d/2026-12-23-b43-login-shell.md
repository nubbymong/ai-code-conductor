## 2026-12-23 -- beta.43: what a login shell says on macOS and Linux is read once and used everywhere

What was wrong, for a person whose assistant came from npm, pnpm, bun, yarn or a
node manager:

- A fish user with nvm.fish. The default node is set in an interactive fish
  only, the app asked `fish -l -c`, so an npm-installed Claude Code under it
  read as not found.
- A sh-family user. The CLI check took the first line of whatever came back
  from `command -v claude`, so a line a profile prints was read as the path.
- The PATH the login shell builds was used by the headless run alone, one
  folder of it. Reviews, analyses, the sign-in check, the version run and npm
  did not find a node that sits in another folder.
- The 8 s limit on the PATH question stopped the shell with SIGTERM, which a
  login shell can ignore.
- Codex asked for the PATH its own way, with its own markers.

The mend (`src/main/login-shell.ts`):

- fish is asked as an interactive login shell first (5 s of the one 8 s limit),
  and as before only when that gives no PATH. The interactive one runs in a
  session of its own, with no input, and its group is ended at the limit (the
  runner moved here from the clipboard tools). SIGKILL at the limit.
- `command -v` answers between markers, the path and then the PATH. Only the
  marked text is read. Its exit status stays.
- The last PATH a login shell gave is kept, absolute folders only. No answer
  never replaces it, and an answer of the launcher's shell never replaces one
  of the user's own shell.
- One function adds its folders after a PATH's own: the headless run, reviews
  and analyses, the sign-in check and sign-out, npm, and Claude Code's version
  run. Windows is unchanged.
- Codex uses the same question. When `which codex` names nothing, the kept PATH
  is searched.
- No new program start, apart from a second fish question when the first gave
  no PATH.

Measured: on Windows, unit tests with stand-in shells. What real shells do is
read by `tests/live/posix-launch-path.live.ts`, which the macOS and Linux Test
jobs run with fish and a pinned nvm.fish, in a home folder of its own.

Not checked: an app opened from a real Dock or desktop launcher; PowerShell or
nushell as the login shell on a real machine.

Left as it was: cloud agents and the Insights report terminal do not get these
folders. A zsh or bash user's `.zshrc` or `.bashrc` is still not read.

ADR-009 note: the programs above get a PATH with the absolute folders the
user's own login shell names, after the ones they already had, so nothing found
today changes place. The text given to a shell is fixed and holds nothing of
the user's. An interactive fish reads the user's own configuration. No IPC
change and no new log text.

Surface lines (for the release's surfaces change):

- `app-knowledge.ts`, the known issue that starts "On macOS and Linux, when
  your login shell is not sh, bash, zsh, dash or ksh": the sentences from "The
  app reads fish's PATH as fish sets it for a command" to "outside any
  is-interactive block." can go. The rest of it stays, and so does the one
  about an npm install command and `.zshrc`.
- Changelog, fixed: "On a Mac or Linux, Claude Code or Codex installed with npm
  or a node manager (nvm.fish included) is found, and reviews, the sign-in check
  and version installs find node too. A line your shell profile prints is no
  longer read as the program's path."
