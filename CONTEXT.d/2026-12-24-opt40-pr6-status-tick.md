## 2026-12-24 -- a status tick draws its own session's bar and card (OPT40 PR 6)

A working session's status line moves its figures (context, cost, time, tokens,
lines, the allowance windows and their times, the account's credits) one to three
times a second. Each one replaced the session list, so parts that show no figure
were drawn again.

Draws over twenty ticks of one session's figures, eight sessions and the Ask
Conductor tab (tests/unit/renderer/status-tick-render-count.test.tsx). The same
for both kinds of report it sends, one of them with a moving credit balance.
Before: that test run on the source at 58f2c387a. After: on this branch.

| Part | before | after |
| --- | --- | --- |
| sidebar | 21 | 0 |
| the other seven rows | 140 | 0 |
| tab strip | 40 | 0 |
| update notice | 20 | 0 |
| Ask Conductor state publisher | 20 | 0 |
| saved config chip keeper | 20 | 0 |
| another account's footer pill | 20 | 0 |
| helper cards | 0 | 0 |
| open: Transcripts pane | 20 | 0 |
| open: Machines, Agent tools, Memory and Accounts pages, each | 20 | 0 |
| open: services panel | 40 | 0 |
| open: account dialog, announce box, broadcast chooser, each | 20 | 0 |
| open in Settings: Commands tab, GitHub account panel, status line tab, each | 20 | 0 |

The ticking session's strip and card draw at each tick, as they show figures:
the strip the context, tokens, cost, duration, lines changed and allowance
windows of its session, the card the context share.

- The rule that a value delivered again writes nothing changed no count on its
  own: the figures move at every tick. So the parts read the records without
  their figures (renderer/lib/sessionsOn.ts, one list of figure fields; a field
  not named there reaches every reader). No telemetry store: the record, what is
  saved and the restart rule are as they were.
- The session list is read by a rule in one way, useSessionsKept.
- A session card reads its one figure itself. The footer is told of the fields
  its pills read. A pill compares every prop, so a new one is covered without
  being named.
- The tab strip is measured when its tabs or their sizes change, not after every
  draw: it watches each tab's size, and one measure is bound to the list of tab
  ids, so a new tab is counted before the strip is painted.
- A hidden Claude Code tab that printed nothing is not read again for the
  account question. When it printed comes from the store that listens to its
  output already; no listener is added for a tab.
- The record no longer keeps the output token count: nothing read it.
- The session row is not memoised: its list no longer changes on a tick, and a
  memo needs every callback the sidebar passes to stay the same.

No ADR-009 path is touched: the change is in how the window reads its own
stores; no main, preload, channel, terminal start or credential code.

Left, because it reads figures: the AI usage popover, while open, reads the
session list whole and shows the 5h and 7d allowance shares and their reset
times.
Also left, because each is up only briefly: the GitHub setup dialog, the chips
of the Restoring cover, the dialog that closes a session on another machine and
the questions a launch asks still read their tab's whole record while open.

The measure of the merged code is one run, made after the merges of this lane's
other parts. No changelog line: nothing on screen changes.
