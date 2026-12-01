## 2026-12-01 -- the note above a terminal lost again within a minute says it was not restarted (2.1.3-beta.25)

aicc_planning#479. A VM run on the published 2.1.3-beta.24 ended a held
terminal's holder twice, 46 s apart. The first loss restarted the tab, and
its note above the terminal said so. The second loss was inside the
once-a-minute limit (aicc_planning#473), so nothing started. The terminal
printed "...so it was not restarted. Use Restart to start it again.", but
the note above it still said the app had started it again.

- **Cause, confirmed.** `renderer/utils/heldTerminalLost.ts` decided
  `{ restarting: false, line }` for the second loss, and the exit handler in
  `TerminalView.tsx` only wrote that line into the terminal. The note
  (`switchNote`, set from `takeLostTerminalNote` when the restarted view's
  start settled) was never touched again, so it kept the first loss's words.
  Plain terminals and agent sessions held by the helper go through the same
  exit handler, so both had the defect.
- **Fix.** A loss inside the minute now also carries the note for its view
  (`LostExit.note`, from `LOST_AGAIN_NOTES`). The note says the terminal was
  not restarted and points to Restart, in the words of the note its start
  showed: "terminal" for a Terminal only tab and a partner terminal, and
  "session" for a Claude Code or Codex tab. The exit handler puts that note
  above the terminal, in place of the old one, and still writes a line in
  the terminal. That line is now the same words in brackets, made from the
  note, so the two cannot drift. Before, the line said "terminal" for every
  kind of tab, so for a Claude Code or Codex tab the note and the line used
  different words.
- **Nothing on disk to recover.** The note is view state only, so a remount
  or a Restart clears it.
- **Tests.** `held-terminal-lost.test.ts` pins the decision and its words for
  each kind of tab. `terminalview-held-terminal-lost.test.tsx` mounts the
  view, loses it, remounts it as the Restart does, then loses it again within
  the minute. It covers a Terminal only tab and a Claude Code session resumed
  on its own conversation. Together they fail when the view does not replace
  the note (the old note stays), when the decision carries no note, and when
  the line and the note use different words. Only the session cases fail
  when a session gets the terminal's words; the Terminal only tab and the
  partner terminal cases pass then, as they should.
- **Feature Guide and tips.** The two session-helper entries in
  `shared/app-knowledge.ts` and the sessions-through-the-helper tip in
  `renderer/tips-library.ts` now say a second loss within the minute is not
  restarted, and that the note says to use Restart. The Machines page tip
  says only that a lost terminal starts again by itself, with no word on the
  once-a-minute limit, so it is still accurate and was left as it is.
- **Still owed (the ticket).** Two VM checks on the next beta: a stall of
  about 300 s, and the agent-session path with "Claude Code and Codex
  sessions through the session helper" on.
