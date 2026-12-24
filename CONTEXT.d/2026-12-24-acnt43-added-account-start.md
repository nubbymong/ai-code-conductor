## 2026-12-24 -- ACNT43: a session on an added account starts from the same settings here as on another machine

What the app does now. The first three points are about a session on an added account. This computer's own
account (the first one, and any session that names no account) also takes, here, the user's own settings file and shell
files as they stand, as Claude Code does outside the app. A sign-in tab only signs its account in, and clears on
every account.

- The session's own settings file takes the user's settings as the account's copy takes them, through one
  function the launch on another machine uses too (accountUserSettings).
- A change the PowerShell profile makes to a name the assistant's package lists as deciding who signs in is
  not applied to a direct start.
- A start typed into PowerShell or a sh-family shell clears those names in the line, after the shell's own
  files have run. The line refers to one variable (CCC_LEFT_OUT) that names them, so its length does not
  follow the list; names the app itself set for the session are not in it. The sign-in tab does the same.
  The plan proposed a file of the session folder for a long list; one environment variable does it with
  nothing to write or remove.
- Codex sessions on this computer start the CLI with no shell between, so there is no profile to deal with.
- A start that fails after its wait logs the error's code or kind.
- An account home on Windows has AppData/Roaming and AppData/Local from the start; programs expect them.
  Only account homes that are the profile folder need them: the Claude Code ones.
- The artifacts window looks at the account after the key store wait, with the same function as sign-in.

Launch paths changed, so on the list for an adversarial pass: the launch settings, the launch environment
and the launch line.

Checks that need CI or a test machine: the shell statements in real shells
(tests/unit/main/launch-line-left-out-shells.test.ts) and the settings file read by the real CLI
(tests/integration/claude-cli-conformance.test.ts, check 8).

Nothing of the plan is left for a later change.
