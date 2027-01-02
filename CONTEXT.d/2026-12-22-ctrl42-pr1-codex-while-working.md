## 2026-12-22 -- CTRL42 PR 1: what is sent while Codex works reaches it (#853, #851)

- A text the app sends to a Codex session now goes into the running turn where Codex can take it (a prompt button, broadcast and
  Announce, an Ask Conductor question, a /model and a /permissions line). A canvas note waits for the turn to end and is typed
  then. Where Codex reads a paste as keys (Windows), a text holding a digit, a tab or a line break waits too. A text that waits
  says so (Waiting for Codex), and one that was not typed says what was in the way. The Watchdog's retry is unchanged. In a turn
  of Codex's Plan mode, Codex takes a message when its turn ends. The app types on only after a fresh look at the screen.
- Codex draws Plan mode after a folder it has cut to fit, and the app reads it there too.
- Limit, for PR 2: in a window so narrow that Codex leaves Plan mode's name out, the app cannot tell that the turn is one of
  Plan mode and types as into any turn. PR 2 reads the mode from the conversation's record.
- A model pick and an effort pick made while one waits go as one line, and the last pick wins. A text that may already have
  reached Codex says May already be sent, in the bar, a broadcast, Ask Conductor and Tell session, and has no Send again. Tell
  session says it is waiting, and a warning that is cancelled or closed takes the text back.
- A broadcast keeps one count, session by session, which Send again writes into, and the answer to a Send again is said even
  where it reads as before. Once a newer broadcast's toast is up, an older one's late miss waits behind it.
- One rule, in the Codex package (providers/codex/composer-submit.ts), for a tab here, a tab kept through an app update and a tab
  on another machine. A package says which lines are its CLI's own control lines (controlLine: take, idle or null), and the
  command door types nothing else.
- Model and effort picks are typed by main, here as on another machine (the window's own way of typing them is gone for them).
  Compact and Plan mode's /plan on this computer still go the window's way (PR 4).
- The proof is the codex-conformance job: a turn held open by the model stand-in, on three systems at the minimum, the pinned and
  the release-candidate Codex. Six approval cases (a command's and a tool's, each coming up at three places in the typing), one
  question case where Plan mode is drawn (skipped where Codex offers no question), one in a folder so long that Codex cuts it,
  where the name is still drawn and nothing is typed, and what the composer shows for 8,000, 6,000 and 4,000 characters pasted
  at the idle prompt. 0.179.0 for Windows did not draw 8,000. At the idle prompt a one-line text that long is written plain, and on some systems and versions Codex does not draw it whole
  either: the app says so and sends nothing. Nothing was run against a real Codex on a developer's computer.
- What only a built app can show: a tab kept through an app update and a tab on another machine typed into during a real turn,
  and the waiting word in the Restart and close warnings.
- ADR-009: paths it names are touched (IPC and preload: pty:submitCommand takes a line from a closed grammar in place of two
  words, a new message says a submission is waiting and pty:submitDrop takes a waiting prompt back; and what the app types into
  a session while it works). Betas hold the adversarial pass to the one round before stable. That round should attack: an app
  key answering a question Codex asks; the user's own typing lost or sent while the app types; the command door as a way to type
  any text; the take-back message as a way to stop another window's text.
- The two tips and the user guide line that said a pick waits for an empty prompt are corrected; README needs no change.
- Left to the later PRs of this lane: the mode pill and what a session is really in (PR 2), a launch that leaves permissions to
  Codex's own setting (PR 3), Compact and /plan through the same door and the removal of the window's way (PR 4).
