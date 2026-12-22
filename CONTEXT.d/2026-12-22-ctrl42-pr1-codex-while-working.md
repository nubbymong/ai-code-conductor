## 2026-12-22 -- CTRL42 PR 1: what is sent while Codex works reaches it (#853, #851)

- A text the app sends to a Codex session now goes into the running turn where Codex can take it (a prompt button, broadcast and
  Announce, an Ask Conductor question, a /model and a /permissions line). A canvas note waits for the turn to end and is typed
  then. Where Codex reads a paste as keys (Windows), a text holding a digit, a tab or a line break waits too. A text that waits
  says so (Waiting for Codex), and one that was not typed says what was in the way. The Watchdog's retry is unchanged. A turn of
  Codex's Plan mode takes nothing: on the real Codex (0.153.4 and 0.155.1) the app's Enter at a question with choices asked the
  user to submit it unanswered. The reader takes what the job recorded: the queue hint standing in the footer's place (0.153.4,
  0.155.1) and 0.179.0's hint rows. A text of more than 1,000 bytes has its Backspace written first and its paste once the
  "/" is gone: in one write, 1,199 characters showed nothing on Linux.
- One rule, in the Codex package (providers/codex/composer-submit.ts), for a tab here, a tab kept through an app update and a tab
  on another machine. A package says which lines are its CLI's own control lines (controlLine: take, idle or null), and the
  command door types nothing else.
- Model and effort picks are typed by main, here as on another machine (the window's own way of typing them is gone for them).
  Compact and Plan mode's /plan on this computer still go the window's way (PR 4).
- The proof is the codex-conformance job: a turn held open by the model stand-in, on three systems at the minimum, the pinned and
  the release-candidate Codex, with a question that comes up before the text, inside it and before Enter. The words in What's New
  and in the app's help assume those cases pass: where one fails, that kind of text waits for the turn there, and the words change
  with it. Nothing was run against a real Codex on a developer's computer.
- What only a built app can show: a tab kept through an app update and a tab on another machine typed into during a real turn.
- ADR-009: paths it names are touched (IPC and preload: pty:submitCommand takes a line from a closed grammar in place of two
  words, and a new message says a submission is waiting; and what the app types into a session while it works). Betas hold the
  adversarial pass to the one round before stable. That round should attack: an app key answering a question Codex asks; the
  user's own typing lost or sent while the app types; the command door as a way to type any text.
- The two tips and the user guide line that said a pick waits for an empty prompt are corrected; README needs no change.
- Left to the later PRs of this lane: the mode pill and what a session is really in (PR 2), a launch that leaves permissions to
  Codex's own setting (PR 3), Compact and /plan through the same door and the removal of the window's way (PR 4).
