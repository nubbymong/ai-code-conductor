## 2026-12-03 -- beta.26: Restart Claude Code (or Codex) on its machine, keeping the conversation (planning #498)

Premise PARTLY open at 71b2becb8. Already there: a helper tab with the away clock (Connection SSH)
ends its holder at a Restart and launches its CLI again on its conversation (`--resume <id>`, else
`--continue`; aicc_planning#484 and planning #489). Still open: an SSH Persistent tab kept until it
is ended let go of its holder at a Restart and attached to it again (RemoteHelperPty.kill releases
an until-ended holder; index.ts keptShown), so a CLI that installed an update of itself there ran
on and the update never applied; nothing read Claude Code's "Update installed ... restart to apply"
line; the Machines card did not show the CLI versions its Check already read.

What changed (helper path only; the usual SSH path and a local Restart are untouched):

- **Main.** `restartRemoteProgram(sessionId)` (remote-helper/index.ts) over a new IPC channel,
  `machines:remote:restartProgram` (trusted sender, app session id checked). It ends nothing: it
  calls `RemoteHelperPty.endAtRestart()`, which makes the tab's next kill end its session whatever
  its kind (`driver.endAsked`, so no let-go and `term.end` goes over the tab's own link, as End's
  does), and marks the tab in `programRestarts`. The tab's next start takes the mark once and
  passes `replaceKept` to RemoteHelperPty: startHolder (and prepare's account-refused branch) never
  attaches to a kept holder for the tab then; one still running is ended first (endLeftover) and
  the CLI launched again. The usual `keptShown` / `clockShown` resume rule then gives `--resume
  <id>` for the conversation the tab's hook events named, else `--continue`. Refused, with why, for
  a tab not open through the helper, a plain terminal or sign-in tab (`program` null), and one
  whose CLI has not shown yet. A close forgets the mark.
- **Not the same holder.** The ticket asks for a restart "in the holder". Protocol section 15
  makes `term.launch` once per holder, and `term.end` ends the holder; a relaunch inside one would
  be a protocol and helper (Rust) change. The app-side end-and-launch gives the same result for the
  user (same tab, no reconnect, conversation, account, folder, model and partner kept), so the
  helper is unchanged. Recorded in ADR-030's parity table.
- **Renderer.** RemoteRestartControl in the status strip of a tab through the helper (isHelperTab):
  a Restart menu of Restart (as before) and Restart Claude Code / Codex on <machine>
  (lib/remoteProgramRestart.ts: main first, then `restartSessionNow(..., { keepPartner: true })`;
  a refusal is the strip's note). While the shown tab's screen (screenRegistry, polled every 3 s)
  reads the update line by its harness's rule, a one-click offer shows. The rule is the renderer
  descriptor's `updateInstalledOnScreen` (Claude Code's is `claudeUpdateInstalled`,
  shared/claude-screen.ts: the footer under the prompt box only, wrapped rows joined); Codex gives
  none, as its notice asks for an install first. The CLI's name is the descriptor's
  `remoteSignInWords.cli`, so no provider name is compared (the provider-name ratchet).
- **Machines card.** `RemoteMachineView.claudeVersion` / `codexVersion` from the record; the card
  line "Claude Code 2.1.332 . Codex 0.157.1" (middle dot), shown only.
- **Live.** tests/live/remote-restart.live.ts in the dispatch-only Remote helper e2e job, after
  the paste check and before the logind check (whose logind change would leave the key sshd's SSH
  Persistent tabs not kept); job timeout 30 -> 40 min. A real Claude Code 2.1.332 kept tab whose
  CLI is a wrapper logging a generation and pid: an update stood in for, the restart, the old
  holder and CLI gone, generation 2 under a new pid, `--resume <id>`, the earlier turn carried; a
  replaceKept start that finds the session running ends it first (generation 3). It cannot reach
  Claude Code's real update line (auto-update off), a Codex restart and the renderer (unit tested),
  and macOS or Windows machines.

ADR-009 paths touched (adversarial pass deferred to pre-stable, planning #320): ipc-channels,
preload, remote-machines-handlers, remote-helper/index.ts and session.ts (ending remote sessions).
No credential, password or argv construction changed. pty-manager.ts unchanged. No Rust change.

Review round 1 (all findings fixed, NIT included; tests red under their mutants):

- The Codex case is now unit tested: restart-program.test.ts "Restart Codex on its machine" (a
  Codex tab on a machine with Codex only: "Restarting Codex on its machine.", the session ended
  with no let-go, the next launch `resume <id>` for the conversation its hook events named,
  never attached to the kept session). The live test header and the job's comment in ci.yml
  name it. Mutants: Restart Codex refused (`program` null for Codex), Codex naming no
  conversation, and the door not marking the restart: each red.
- Two guards had no test, now covered: a sign-in tab has no `program` (refused at the door), and
  a Restart's start whose account this computer stopped starts nothing and never attaches to the
  session its end left running (prepare's account-refused branch honours `replaceKept`; a plain
  Restart still attaches there). `endAtRestart` is refused for a tab already closing (its kill
  waiting for a write owed to its session). The `driver.endAsked` term in that refusal was dead
  (End and every kill set `closed` with it), so it is gone, and `closed` carries the test.
- The status strip's test mock for the terminal's screen is keyed by the tab's id, so a control
  that read another terminal's screen (a partner's) now fails it. The one non-ASCII character
  the first commit added to shared/claude-screen.ts (a doc comment) is spelled in ASCII again.

OPEN for the owner at the lane aggregate: ADR-030's row "Restarting the CLI on its machine to
apply its update" records that this ends the session and starts a new holder under the same
session id, not a relaunch inside the same holder as the ticket words it (and the tab's view is
mounted again, as a local Restart does). The result asked for is met; the literal "same holder,
no reconnect" is not. It needs the owner's acknowledgement.
