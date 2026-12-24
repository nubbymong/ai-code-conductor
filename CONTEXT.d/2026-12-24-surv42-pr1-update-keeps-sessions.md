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
is to live; started through cmd.exe, it is to end, the dialog before the update
is to have counted and named it, and the tab is to come back on its own
conversation with its earlier message and answer a new one. The notice after the
update is silent about a session that could not be kept (approved with
beta.34), so it is to name no session.

**Sessions.** A Codex tab at rest, a Claude Code tab at rest, a Codex tab with a
question left open and a Codex tab at work during the update.

**What is judged, after the review of this part.**

- The keep-running dialog before the update: its count, and every session named.
- One process list after the update: one holder record a tab; neither the old
  program nor the old holder of an ended session anywhere; no second program on a
  kept session's conversation.
- With no click, 60 seconds after the window is back: each card's status, and the
  percentage it showed before, each terminal's screen, the Needs you of the
  question left open, and no size told to a session by showing its tab for the
  first time. Judged when the version updated to is 2.1.3-beta.43 or later; for
  an older one written down only.
- The Restoring cover is watched from the window's first answer (the neighbour
  spec's own watch) and must go. It stands first and What's new after it, which
  is the order asked for; the opening pages are pressed only while no cover
  stands.
- The turn held at the model is let go by the old app's end, or the reading is
  named not proven. The approval and sandbox are compared with the reading taken
  before the update.

**Read on the runner before these changes, 2.1.3-beta.41 updated to 2.1.3-beta.42.**

- codex.exe: all four sessions lived, the same processes, each taken over once
  before any click. The message sent from the app arrived once in each
  assistant's conversation, and a question raised and cleared Needs you. The
  turn at work reached the model once, its answer is on the screen once and its
  card was marked. The question left open shows no Needs you in
  2.1.3-beta.42 (the change for that is in 2.1.3-beta.43).
- npm: the Claude Code session lived. The three Codex sessions ended, and their
  tabs came back on their conversations ("Conversation interrupted" where a turn
  was open). The new version's update notice says nothing of them, as approved;
  the old version's keep-running dialog had counted one kept. The check faulted
  the silence then and does not now.
- Both legs, with no click 60 seconds after the window was back: the hidden Codex
  tabs had their rows, the Claude Code tab's terminal had none until it was
  shown.

From 2.1.3-beta.39 to 2.1.3-beta.42 both legs read the same. In that run the
page the new version opens with stayed up (its button reads "Set it up"), so its
cards and screens were read underneath it, and its update notice reading does
not count. The judgments above have not been read on a runner when this is
written.

**Not covered.**

- No session on another machine (Linux, Mac or Windows) is updated here.
- The update on macOS and Linux is not read.
- The card and screen reading 60 seconds after the window is back is written
  down and not judged until the version updated to promises it (2.1.3-beta.43).
- Real model providers: none is called.

**Left for a later part.** The leg for another machine.

**ADR-009.** The change adds a CI job and tests. The job holds no secret, has
read-only rights and passes the run's token to one step, which lists the
published releases. No adversarial pass was run for this part.
