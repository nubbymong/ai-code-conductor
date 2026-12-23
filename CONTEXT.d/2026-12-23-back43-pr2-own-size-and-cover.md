## 2026-12-23 -- Back after an update, part 2: each screen at its own size, and a cover that waits for it (#877)

- A session taken over was sized at its old width: the take-over waited up to
  3 s for the tab's size, wrote the old screen at the holder's width, and only
  then told the program the tab's. Every tab has its pane's width before it is
  shown now (the one width rule, lane MEM43), so the wait and what it carried
  are gone: a tab at another size than its holder's is told to write the replay
  at the holder's size at once, and its own size follows the write.
- A tab is back when its session's screen is drawn at its own size and its card
  has the status it had. The screen of the old width, and what is written while
  the terminal draws it, no longer count. A shell sent such a screen waits for
  its redraw too. A card is waited for only where one showed a status when the
  set was saved for the update, and only for a session taken over: a crash
  restore, a tab that launches anew, a shell and a program that sends no status
  are not waited for. A tab on a machine that is waiting for its status reads
  as answered, not silent.
- A session that was kept launched nothing, so it is no longer nudged to draw
  again after its output settles (the resume nudge): it is told its size once.
- Limits unchanged: 10 s a tab, 30 s for the cover, three under way. No new
  words on the cover.
- A real run on CI (tests/e2e/back-after-update.spec.ts, job back-after-update,
  with the snap_e2e dispatch): three Claude Code tabs through the session helper
  on the stand-in CLI, one left alone for a minute; the app updates through its
  own button and starts again in a narrower window; with no click, no tab is
  kept, no CLI starts again, each is told the new width and each card shows its
  status, and showing the tabs sends no size. Its steps to update and start
  again are in tests/e2e/helpers/as-an-update.ts, for later update checks.
- Windows only: macOS and Linux end their held sessions at an update.
- Not changed: a partner terminal the app restarts waits until its tab is
  shown, a hidden tab keeps its rows until it is shown, and a session kept by a
  start after a run that did not quit shows only what its CLI wrote while the
  app was away.
- Not proven here: a real update with a newer version, a real other machine,
  Codex in the real run (its screen and status follow the same rules, held by
  unit tests alone).
- ADR-009: this part changes no preload, IPC handler, tool server, launch
  argument, credential or updater code.
