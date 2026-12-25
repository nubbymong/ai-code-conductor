## 2026-12-23 -- Back after an update, part 2: each screen at its own size, and a cover that waits for it (#877)

- A session taken over was sized at its old width: the take-over waited up to
  3 s for the tab's size, wrote the old screen at the holder's width, and only
  then told the program the tab's. Every tab has its pane's width before it is
  shown now (the one width rule, lane MEM43), so the wait and what it carried
  are gone: a tab at another size than its holder's is told to write the replay
  at the holder's size at once, and its own size follows the write.
- A tab on another machine reads its holder's size too, so it is told and
  counted as a tab here is. Its connection asks for the screen reads at a
  take-over, without the title unless its launch reads the screen. A holder
  that offers no screen reads cannot say its size: such a tab counts as before,
  at the first thing it shows.
- A tab is back when its session's screen is drawn at its own size and its card
  has the status it had. A screen written at its old width, and whatever comes
  before main says that screen is over, do not count. Main says it once, on the
  channel that told the tab of the screen: all of it has been sent (it comes in
  two pieces when it takes more than 2 s to arrive) and the tab's size has gone
  to the program, or the terminal is over and no more of it can come. What comes
  after that word while the tab still writes the screen counts once the write
  ends. The window keeps no clock of its own for this. A holder that says no
  end of its replay: the first thing it sends is taken as the whole screen.
- A Terminal only tab whose plain terminal the helper holds is waited for too:
  main's answer to the start says it was taken over, and the run reads a tab
  just after its start is marked, not before the start is noted as awaited.
- A card is waited for only where one showed a status when the set was saved for
  the update, and only for a session taken over: a crash restore, a tab that
  launches anew, a shell and a program that sends no status are not waited for.
  A tab on a machine that is waiting for its status reads as answered, not
  silent.
- A session that was kept launched nothing, so it is no longer nudged to draw
  again after its output settles (the resume nudge): it is told its size once.
  The same holds for a screen that comes to be written at its holder's size.
- A tab still has 10 s of its own, three under way. The cover's time now follows
  the count: a round of 10 s for every three sessions, never under 30 s, so a
  long start of many sessions has each of them back at its end. No new words on
  the cover.
- A real run on CI (tests/e2e/back-after-update.spec.ts, job back-after-update,
  with the snap_e2e dispatch): three Claude Code tabs through the session helper
  on the stand-in CLI, one left alone for a minute; the app updates through its
  own button and starts again in a narrower window; with no click, no tab is
  kept, no CLI starts again, each is told the new width once and each card shows
  its status, and showing the tabs sends no size. Its steps to update and start
  again are in tests/e2e/helpers/as-an-update.ts, for later update checks. The
  same check on the released 2.1.3-beta.42 is red (run 51322682776): at cover
  gone the cards were empty and the two tabs behind still at their old width.
- Windows only: macOS and Linux end their held sessions at an update.
- Not changed: a partner terminal the app restarts waits until its tab is
  shown, a hidden tab keeps its rows until it is shown, and a session kept by a
  start after a run that did not quit shows only what its CLI wrote while the
  app was away.
- A held plain terminal at another size than before, whose program draws
  nothing at a new size, is waited for its own 10 s and then kept. The console
  built into Windows redraws its whole screen at a new size.
- Not proven here: a real update with a newer version, a real other machine,
  Codex in the real run (its screen and status follow the same rules, held by
  unit tests alone).
- ADR-009: the start's answer (pty:spawn) now says a held plain terminal was
  taken over, as it did for a kept agent session: one boolean, on a flag the
  window already sends. No preload, tool server, launch argument, credential or
  updater code changes. The adversarial pass over the release candidate takes
  this part too, with part 1's: the start's answer in src/main/ipc, a remote
  holder's size, which now reaches the window's terminal (held to 1 to 1000 in
  main and in the window), and the new word main sends on the notice channel.
