## 2026-12-24 -- a status tick draws its own session's bar and card (OPT40 PR 6)

A working session's status line moves its figures (context, cost, time, tokens,
lines, the allowance windows and their times) one to three times a second. Each
one replaced the session list, so parts that show no figure were drawn again.

Draws over twenty ticks of one session's figures, eight sessions and the Ask
Conductor tab (tests/unit/renderer/status-tick-render-count.test.tsx):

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

The ticking session's strip and card draw at each tick.

- The rule that a value delivered again writes nothing changed no count on its
  own: the figures move at every tick. So the parts read the records without
  their figures (renderer/lib/sessionsOn.ts, one list of figure fields; a field
  not named there reaches every reader). No telemetry store: the record, what is
  saved and the restart rule are as they were.
- A session card reads its one figure itself. The footer is told of the fields
  its pills read, and a pill is drawn again when what it shows or what the clock
  changes in it differs.
- The tab strip watches each tab's size: it was measured again by the next tick
  before, and a mark that draws itself can grow a tab.
- A hidden Claude Code tab that printed nothing is not read again for the
  account question.
- The record no longer keeps the output token count: nothing read it.

Left: the session row is not memoised (its list no longer changes on a tick, and
a memo needs every callback the sidebar passes to stay the same). The measure of
the merged code is one run, made after the merges of this lane's other parts.
No changelog line: nothing on screen changes.
