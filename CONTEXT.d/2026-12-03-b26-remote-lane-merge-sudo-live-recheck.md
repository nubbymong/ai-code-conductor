## 2026-12-03 -- the lane merge of the planning #488 live check, and the planning #489 recheck fixes

The planning #488 live-check fix branch (fix/b26-sudo-live, cut from this lane at 540a87d45; its
Remote helper e2e dispatch green on the ubuntu-26.04 runner, whose sudo is sudo-rs) is merged
into fix/b26-remote-shapes, where planning #489 has been built since. Then the independent
recheck's findings at ff7579291 and 08f2bb894 are fixed, one commit or more each.

- **The merge (F1).** Conflicts kept both sides. `SUDO_STEP`'s sudo function runs a form that
  asks for nothing (`-k`, `-K`, `-V`, `-h` alone, and their long names) as typed, from the
  sudo-live branch, and still unsets the app's ssh askpass variables before `command sudo -A`,
  from this lane (the lane-merge recheck's L1). The protocol's two pinned wrappers and its
  SUDO_STEP paragraph carry both; ADR-030 keeps planning #489's Session lifetime row and the
  sudo-live Containers and sudo row; `remote-sudo.test.ts` keeps both tests. The WP1 manifest
  and ledger were regenerated after. Checked to agree: the live files (the sudo step's
  provisioning sets a password rule for docker only, so the logind step's own sudo, which runs
  after it, still asks nothing), and all three live files type-check against the merged code.
  The header of the merge says `into fix/b26-remote-shapes`: commitlint skips only a merge
  header of that shape, as the lane's earlier merge.
- **The usual path and sudo-rs's prompt (F2).** The usual SSH path typed a saved sudo password
  only at a prompt matching `[sudo]`, `password for X:` or `Password:`; sudo-rs prompts
  `[sudo: authenticate] Password: `, so on such a host the user typed it. No wrong secret was
  typed. The `[sudo]` alternative of `SUDO_PROMPT_RE` now takes any bracket that starts with
  `sudo` (the live file's PROMPT shape). In place: `pty-manager.ts` stays at its cap of 7476
  lines. Pinned in `pty-manager-ssh-password-stage.test.ts` and
  `pty-manager-ssh-container-entry.test.ts` (the host's prompt answered once; the same prompt
  inside the container, or in one chunk with IN and the secret unsent, gets nothing). ADR-030
  and the protocol now name sudo-rs's prompt where they say the usual path types the password.
- **The live sudo header (F3).** It says the declined ask shows sudo's prompt, written there by
  the asker, as its next paragraph, the protocol and ADR-030 do.
- **A Claude Code conversation id only once its transcript is there (F4).** Claude Code's
  SessionStart names a new conversation at its start and after a /clear, before any transcript;
  `--resume <id>` for it makes the CLI exit, and as the failed CLI sends no event, every later
  Restart (and a restore) did the same. Decision: `claudeRemoteConversation` takes the id from an
  event of a turn (UserPromptSubmit, Pre and PostToolUse, SubagentStart and Stop, Stop,
  StopFailure), or from a SessionStart whose source is resume (`--resume` keeps the
  conversation's own id); a /clear keeps the earlier id until its first message names the new
  one; a tab nothing was typed in restarts with `--continue` and is saved with none. The other
  way the recheck offered (read the transcript on the host before the launch) was not taken: it
  is a new host read on every reconnect, and the event rule closes the case without one.
  `claude-remote-resume.test.ts` now pins the opposite of what it pinned (red under keeping any
  SessionStart, keeping none, and keeping any event's id). The Feature Guide and the user guide
  now say a tab with no message sent yet carries on with the newest conversation in its folder.
  The live logind step now checks that the start's SessionStart names none and that the named
  conversation's transcript is on the machine, and notes whether its companion folder is there.
- **Open: the companion folder.** `src/main/logging/companion-dir.ts` records that the CLI's
  own `claude --resume <uuid>` finds only a conversation with a `<uuid>/` companion folder; the
  local launch makes one, the remote launch does not. The live logind step's `--resume <id>`
  (a conversation worked on directly, so with no companion folder of its own) is the first
  evidence either way. It has not run yet: the Remote helper e2e dispatch must be green on it
  before this ships, and if it fails there, the remote launch makes that folder on the host as
  the local path does.
- **The catch-up gives the hold (F5).** TerminalView, which applies the start's push for every
  SSH tab, now also asks main once (`ssh.getState`) and applies `anchored` and `noReattach` from
  the answer when no push landed first and the view is still there, so a renderer reload no
  longer shows the plain pill until the next start. Pinned in `terminalview-kept-mark.test.tsx`.
- **Security notes for planning #320.** Touched: `src/main/remote-helper/session.ts`
  (`SUDO_STEP`, the merge), `src/main/pty-manager.ts` (`SUDO_PROMPT_RE` and two comments),
  `src/main/providers/claude/remote-launch.ts` (`claudeRemoteConversation`, untrusted host input:
  still only a UUID, now also only from named events), `src/main/providers/types.ts` (a
  comment), `src/renderer/components/TerminalView.tsx`, the protocol, ADR-030, the user guide,
  `src/shared/app-knowledge.ts`, `tests/live/remote-sudo.live.ts`,
  `tests/live/remote-logind.live.ts` and their unit tests. The widened sudo prompt is gated as
  before (the post-connect command sent, before the container, once), so the saved sudo secret
  reaches no prompt it did not reach before other than sudo-rs's own. The live logind step's
  new ssh commands carry only the run's own folder (quoted) and an id checked as a UUID. No
  password is in any argument, variable or log line.
