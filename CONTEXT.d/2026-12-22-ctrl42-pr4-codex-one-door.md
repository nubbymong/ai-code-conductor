## 2026-12-22 -- One place types into Codex, and a long message arrives (#853, #847, #864, #868)

- Compact on the status strip and a Plan mode launch's /plan on this computer are
  typed by main, through the same door as on another machine. The window reads
  Codex's footer and types nothing into Codex. One rule types a text into Codex,
  `providers/codex/composer-submit.ts`. Two named checks of the screen stand
  beside it in main, before a picture's paste key and before the Watchdog's
  hold. `tests/unit/architecture/codex-one-typing-door.test.ts` names all three
  and lets no other file in main read the screen for it.
- /plan goes to the first ready prompt only, by one rule for both places
  (`session-input/first-command.ts`). When Codex's start-up row comes up under it,
  it is erased and typed again, four tries at most. A text is taken back only
  after a second look at the box, so keys of the user's drawn late stay.
- A text is never typed a second time once it left the box or once the user
  pressed a key after it was written: the app counts the window's key writes on
  the run's record (`sessions/run-input.ts`), terminal reports left out. Both
  steps that erase ask that count before each key, so neither erases what the
  user typed since its own write. Taking a text back sends no further key once
  the count moved since the text was written (a part of the app's own text reads
  like theirs), and the answer says the text may still be at the prompt. In a
  turn the app takes its own "/" out with a Backspace, and none goes once the
  count moved since the "/" was written (a key not drawn yet is what it would
  take): no text is typed, the "/" stays at the prompt, and the answer says text
  is at the prompt, or that the prompt is to be checked.
- The Plan mode note names the user's text or a turn when that stopped /plan,
  and Codex starting only when the take-backs ran out. Compact's reason stays
  after a tab switch.
- #868: a half-drawn screen is no longer read as text the user typed.
- #864: a text past 1,000 code points is written as one bracketed paste. Measured
  on the real Codex in CI (run 51127835755, commit 64b64fc06): written plain,
  8,000 characters were not sent on Linux (0.153.4, 0.155.1) nor on Windows
  (0.179.0). Pasted (run 51135996232, commit dbb268696), they were drawn after
  0.2 s on Linux and macOS (0.153.4, 0.155.1, 0.179.0). Windows draws them late:
  the slowest measured (0.179.0, run 51148685577, commit 0957f53c4) were 2.3 s
  at 1,200, 7.4 s at 4,000, 11.1 s at 6,000 and 14.7 s at 8,000. So on Windows
  the wait is 6 s plus 3 ms a character (30 s at 8,000, past twice the slowest)
  and the time before a take-back 1 s plus 2.5 ms a character (21 s at 8,000,
  past 1.4 times it). The other systems keep theirs. While the app waits, the
  prompt looks empty until Codex has drawn the text. A further press for that
  tab waits its turn behind it (the same text pressed again at once is dropped),
  and is refused, saying text at the prompt, only if the first was left there.
  The user's typing and other tabs are not held. No length from 1,200 to 8,000
  failed to be drawn, so none is newly refused. The door itself with the paste
  is checked by the (h) cases of the real-Codex run on this commit's tip.
- #869: a picture pasted while Codex works is read on the row Codex 0.179.0
  draws then. Where main cannot read the prompt to the end of its wait, and the
  session's prompt was sent since the press, the window shows no notice. A real
  Codex case on Windows pastes a picture from the runner's clipboard, at rest
  and into a held turn. Left open: a message sent in the fraction of a second
  between the picture being drawn and the app's next look, on a prompt that then
  reads empty, still gets the notice.
- The parity list's D66 (Compact on a tab on another machine) is same.
- ADR-009 note: this changes what is typed into a PTY and what IPC carries
  (`pty:planModeNote` is now sent for a session on this computer too; the
  `pty:write` handler now counts the window's key writes, and the answer of
  `paste:imageKey` carries one more optional field, why a picture was not seen).
  A text that holds a control character is refused before anything is typed, so
  no text can end a paste early. The adversarial pass is held to the one round
  before stable.
- Not changed: the check before a picture's paste key is its own, in
  `providers/codex/session-screen.ts`, and was already main's. Claude Code's own
  lines (Compact, Model, Effort, /login, an Ask question) are still typed by the
  window. The strip's mode part belongs to the earlier pull request and was not
  touched.
