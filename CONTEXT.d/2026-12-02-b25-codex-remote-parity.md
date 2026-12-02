## 2026-12-02 -- What a local Codex session has, for a Codex session on a Linux machine (plan phase 3)

aicc_planning#481, for 2.1.3-beta.25 (the remote helper plan, phase 3: tools, hooks, typing, status
line, Watchdog). Built on the phase 2 launch (`providers/codex/remote-launch.ts`).

- **Hooks.** The keep-list is the kind, Codex's conversation id, and the turn, tool and call ids the
  attention mark pairs an approval with its own call by (`providers/codex/remote-status.ts`). A
  provider may now shape each kept field (`ProviderRemoteLaunch.hookFields`, applied in
  `remote-helper/signals.ts` after the keep-list): a field too long, of another type, or a path is
  dropped. Prompts, tool inputs, the transcript path and the folder never come. The six hook kinds
  were already declared in phase 2's review round 1.
- **Status line.** Codex has no status command. The hook mode, at each of Codex's hook events, reads
  the end of Codex's one session file for the event's conversation and posts numbers and labels as
  the session's status (`helper/src/codex_status.rs`, switched on by `AICC_HELPER_STATUS_FROM`, which
  the Codex launch sets; `status::post` is the status mode's posting, shared). The file must be
  `<CODEX_HOME or ~/.codex>/sessions/YYYY/MM/DD/rollout-<stamp>-<conversation>.jsonl`; its four folders
  and the file are the user's own and no link; at most 1 GiB; only its last 512 KiB are read; a line
  over 64 KiB is not parsed. The app keeps `CODEX_REMOTE_STATUS_KEEP` and maps it as the local tail
  does (model, effort, tokens, context window and fill, five-hour and weekly limits); no cost, no
  usage buckets, no path. It is read at hook events, not continuously: no process watches the file.
- **Typing.** The remote helper module opens the tab's provider's run screen at its start with
  `remote`: read from its holder there from the open, never a pane, and the footer must name the
  tab's own model where it is known (its config's, or the one its status line reported). So the
  Watchdog's retry, prompt buttons, broadcast and canvas notes reach a Codex tab there. Compact (the
  status strip) and the model pill (the command bar, Codex's own model and effort picker) on such a
  session no longer type from the renderer's copy of the screen: they ask main through
  `pty:submitCommand` (only `/compact` and `/model`), which types the command by the same run screen
  rule (`session-input submitCliCommand`, two seconds for the ready, empty composer). A Plan mode
  launch's `/plan` is the launch's `firstCommand`, typed by main at the first ready prompt as a
  command (`codexCommandTyped` confirms it), never on an attach to a kept session and not once a
  prompt was sent (its UserPromptSubmit event); the renderer no longer types it for an SSH Codex
  session. Just after the user picks another model in Codex's picker, the footer names a model the
  status line has not reported yet, so these doors wait for the next turn's status.
- **Watchdog.** Armed at the tab's first attach as before, now for Codex too (`helper: true` in the
  arm), with Codex's detectors and the remote send gate (its own chrome required, the dim
  companion not read).
- **Tools.** Already served as the tab's own session; one test per door (canvas, browser, vision,
  review) proves it through the tab's signals. `claude_review` from such a tab refuses to run on this
  computer (a review on the machine is phase 4).
- **Not built here.** The account label: the field mode reads plain JSON fields, and Codex's sign-in
  names its account only inside a token (`auth.json`), so a label needs a claim read in the helper,
  which is the sign-in read phase 4 builds ("Check reads who is signed in"); the weekly bars hang on
  that label. It goes with the Codex accounts work of phase 4 (the same sign-in read), or a
  follow-up once that work is in the aggregate base: `accountField` and `accountUsage` for
  `codexRemoteLaunch`.
- **Proof.** Unit tests per door and per kept field, each red under its mutant; Rust tests for the
  tail's bounds and refusals and a hook-to-status run against a real holder, on a Linux x86-64 test
  host. The host parity checklist (each tool once, attention mark, canvas note, prompt button,
  broadcast, Compact, model pill, a Watchdog retry, status line values) is not run here.

## Fix round 1

- **The blocker: the screen was never asked for.** The tab's connection asked its holder for
  `screen` and `title` only for the clipboard stand-in, which a Codex launch never asks, so every
  holder read was refused and every typing door ended `busy-timeout`; the unit tests mocked the read
  at the run screen and never went through the real driver. A launch now says its run screen types
  by reading the holder (`RemoteLaunch.readsScreen`, set by Codex's launch), and the driver asks for
  the screen for it at a launch and at an attach to a kept session alike. A unit test drives the real
  driver, a fake holder whose screen a fake Codex draws, and Codex's real run screen: the asks, the
  read, and a prompt's text reaching the holder, then Enter.
- **Plan mode, as on this computer.** `/plan` is typed at the first ready prompt only: the submit
  rule's `firstReady` gives up once a read shows the user's typing or a turn on screen (the title's
  spinner alone is waited out), not only on a UserPromptSubmit event. When it is not sent while the
  tab is still the same one, main tells the tab (`pty:planModeNote`, per session: timeout,
  interrupted, blocked or not sent) and the note above its terminal says Plan mode is not on, in the
  words a local launch uses.
- **Status line.** Codex resolves a `CODEX_HOME` it is given, so its file is named by the resolved
  folder; the helper matches and walks that folder too (a home reached through a link).
- **The device test (CI).** The phase 2 Codex case now checks that the tab's connection reads its
  holder's screen, that a hook event with the status switch posts the status line from a session file
  under a test `CODEX_HOME` (numbers and labels, no path or text), and that Codex's composer rule
  types a prompt into a screen the holder drew (the stand-in CLI's new `draw-codex` line).
- **Words.** The Settings switch text says what a Codex config has there now and what it lacks; the
  Watchdog's remote gate is `requireCliChrome` and its log line names the session's CLI.

## Fix round 2

- **A kept session is never typed into.** A test now pins the guard that keeps a Plan mode launch's
  `/plan` out of a session kept for the tab: an SSH Persistent tab's launch has it typed once, and
  its attach again (a restored tab, or a Re-attach) types nothing into the conversation it kept.
