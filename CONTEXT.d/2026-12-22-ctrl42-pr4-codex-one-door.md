## 2026-12-22 -- One place types into Codex, and a long message arrives (#853, #847, #864, #868)

- Compact on the status strip and a Plan mode launch's /plan on this computer are
  typed by main, through the same door as on another machine. The window reads
  Codex's footer and types nothing into Codex. The one rule that decides whether
  Codex may be typed into is `providers/codex/composer-submit.ts`;
  `tests/unit/architecture/codex-one-typing-door.test.ts` holds that.
- /plan goes to the first ready prompt only, by one rule for both places
  (`session-input/first-command.ts`). When Codex's start-up row comes up under it,
  it is erased and typed again, four tries at most. A text is taken back only
  after a second look at the box, so keys of the user's drawn late stay.
- #868: a half-drawn screen is no longer read as text the user typed.
- #864: a text past 1,000 code points is written as one bracketed paste. Measured
  on the real Codex in CI (run 51127835755, commit 64b64fc06): written plain,
  8,000 characters were shown in pieces and not sent on Linux; pasted, they were
  drawn after 0.2 s on Linux (0.153.4, 0.155.1, 0.179.0) and macOS (0.153.4,
  0.155.1), and
  after 3.8 to 8.4 s on Windows. So on Windows the wait and the time before a
  take-back grow with the length. No length from 1,200 to 8,000 failed to be
  drawn, so none is newly refused. The door itself with the paste is checked by
  the (h) cases of the real-Codex run on this commit's tip.
- The parity list's D66 (Compact on a tab on another machine) is same.
- ADR-009 note: this changes what is typed into a PTY and what IPC carries
  (`pty:planModeNote` is now sent for a session on this computer too). A text
  that holds a control character is refused before anything is typed, so no text
  can end a paste early. The adversarial pass is held to the one round before
  stable.
- Not changed: the check before a picture's paste key is its own, in
  `providers/codex/session-screen.ts`, and was already main's. Claude Code's own
  lines (Compact, Model, Effort, /login, an Ask question) are still typed by the
  window. The strip's mode part belongs to the earlier pull request and was not
  touched.
