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
- With no click, 60 seconds after the window is back: the card of every tab (its
  status, the percentage it showed before, and Needs you for the question left
  open), and the terminal of the tab in front, by its own last answer on the
  screen, not by any text on it. A hidden tab's terminal does not paint while it
  is off screen, which this version does not promise to change, so its rows are
  written down here and judged at its first show: they are there within the time
  the test allows, and no size was told to its session. Judged when the version
  updated to is 2.1.3-beta.43 or later; for an older one written down only.
- The names the job works with come from the app itself: the installer's from
  its updater (every name it takes), handed to the test with the version; the
  app's folder and registry key from the installed program's own name.
- The Restoring cover is watched from the window's first answer (the neighbour
  spec's own watch) and must go. It stands first and What's new after it, which
  is the order asked for; the opening pages are pressed only while no cover
  stands.
- The turn held at the model is let go by the old app's end, or the reading is
  named not proven. The approval and sandbox are compared with the reading taken
  before the update.

**Read on the runner at commit 524737aab, 2.1.3-beta.41 and 2.1.3-beta.39 each
updated to 2.1.3-beta.42.** Both starting versions read the same.

- codex.exe, one fault: all four sessions lived, the same processes, one holder
  record each, each taken over once before any click. The message sent from the
  app arrived once in each assistant's conversation, with the approval and
  sandbox of before, and a question raised and cleared Needs you. The turn at
  work was let go by the old app's end, reached the model once, its answer is on
  the screen once and its card was marked. The fault: the question left open
  shows no Needs you after the update (2.1.3-beta.43 is to show it).
- npm, no fault: the dialog before the update counted one kept and named all
  four. The Claude Code session lived. The three Codex sessions ended, neither
  an old program nor an old holder of theirs stayed, and their tabs came back on
  their conversations with their earlier message; the two the later steps do not
  send to answered a new one there, and the tab at rest took the app's message.
  The new version's notice named none.
- Written down and not judged for 2.1.3-beta.42: 60 seconds after the window was
  back, with no click, the Claude Code tab's terminal had no rows until it was
  shown (all four legs), and showing a tab for the first time told most sessions
  two sizes.

**Not a fault to file.** A resting Claude Code card can read Needs you about a
minute after its last answer, after an update too. That is Claude Code's own
idle notice (`idle_prompt`, src/main/attention-source.ts), which the app shows
on purpose.

**Not covered.**

- No session on another machine (Linux, Mac or Windows) is updated here.
- The update on macOS and Linux is not read.
- The card and screen reading 60 seconds after the window is back is written
  down and not judged until the version updated to promises it (2.1.3-beta.43).
- The Restoring cover is often gone before the test reaches the new app's
  window: seen and gone in one of the four legs, not seen in the other three
  (not seen is not a fault).
- The picture paste parts of the two other specs, which take the shared readings
  now, run on inputs of their own and were not run.
- Real model providers: none is called.

**Left for a later part.** The leg for another machine.

**ADR-009.** The change adds a CI job and tests. The job holds no secret, has
read-only rights and passes the run's token to one step, which lists the
published releases. No adversarial pass was run for this part.
