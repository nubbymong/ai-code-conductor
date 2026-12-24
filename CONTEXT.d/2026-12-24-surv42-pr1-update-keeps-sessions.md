## 2026-12-24 -- A published build updates itself with sessions running: the check (issue 871, part 1)

Tests and CI only. No product line and no changelog line.

**What it is.** ci.yml takes a new dispatch input, `update_from` (empty: the job
does not run). The job `update-keeps-sessions` (windows-2025) installs that
published version, pinned in scripts/perf/builds.json, starts sessions in it and
lets it update itself the real way: the app asks GitHub, downloads the newest
published release and starts Setup, and a script presses Setup's buttons.
Nothing between the app and GitHub is replaced. The spec
(tests/e2e/update-keeps-sessions.spec.ts) then reads the sessions in the new
version. Only the two assistants' model providers are stood in for, on loopback,
with made-up keys. GitHub allows 25 inputs and `update_from` is the twenty-fifth.

**Two legs.** `npm` (codex.cmd) and `exe` (codex.exe of the same version alone on
PATH). Which way the old version started a session is read from its processes,
and the session is judged by that, not by a version number: started directly, it
is to live; started through cmd.exe, it is to end, the new version's update
notice is to say so, and the tab is to come back on its conversation.

**Sessions.** A Codex tab at rest, a Claude Code tab at rest, a Codex tab with a
question left open and a Codex tab at work during the update.

**Read on the runner, 2.1.3-beta.41 updated to 2.1.3-beta.42.**

- codex.exe: all four sessions lived, the same processes, each taken over once
  before any click. The message sent from the app arrived once in each
  assistant's conversation, and a question raised and cleared Needs you. The
  turn at work reached the model once, its answer is on the screen once and its
  card was marked. The question left open shows no Needs you in
  2.1.3-beta.42 (the change for that is in 2.1.3-beta.43).
- npm: the Claude Code session lived. The three Codex sessions ended, and their
  tabs came back on their conversations ("Conversation interrupted" where a turn
  was open). The new version's update notice says nothing of them: the old
  version's keep-running dialog had said how many it keeps. The leg is red for
  that.

From 2.1.3-beta.39 to 2.1.3-beta.42 both legs read the same. In that run the
page the new version opens with stayed up (its button reads "Set it up"), so its
cards and screens were read underneath it, and its update notice reading does
not count; the 2.1.3-beta.41 runs give that one. The check presses every page's
button now. No run has shown that change yet, nor the move of the per-assistant
choices into one table made with it.

**Not covered.**

- No session on another machine (Linux, Mac or Windows) is updated here.
- The update on macOS and Linux is not read.
- A tab that was never shown draws no rows, so only the front tab's screen is
  read without a click; each other tab's screen is read when first shown.
- The card and screen reading 60 seconds after the window is back is written
  down and not judged until the version updated to promises it (2.1.3-beta.43).
- The Restoring cover is not seen while the pages a new version opens with are up.
- Real model providers: none is called.

**Left for a later part.** The leg for another machine.

**ADR-009.** The change adds a CI job and tests. The job holds no secret, has
read-only rights and passes the run's token to one step, which lists the
published releases. No adversarial pass was run for this part.
