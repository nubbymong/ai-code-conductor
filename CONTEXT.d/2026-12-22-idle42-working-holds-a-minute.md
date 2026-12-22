## 2026-12-22 -- A session card stays working for about a minute (#860)

- A card flipped between working and idle because working meant output in the
  last 2.5 seconds, checked once a second. That window and the interval are
  gone (`stores/activeStore.ts`). A session is working from its first output
  that is not a redraw until 65 seconds pass with none (a minute, and 5 s for
  a timer redrawn once a minute). One check is set for the session due next,
  never sooner than 10 s after it is set, and none while no session works: a
  card turns idle 65 to 75 s after its last output.
- The end of a turn ends it at once: the main agent's Stop or StopFailure (no
  agent id), unless its sub-flows run; a UserPromptSubmit or a PreToolUse
  makes it working again. Read from the hook events the window already hears;
  one rule for every assistant, here and on another machine.
- A Stop heard while something runs behind the turn is kept, not dropped, and
  taken when the sub-flow flag goes, unless a prompt or a tool of the main
  agent came since. "Something runs" is the Watchdog's flag, or, before it has
  looked, an agent the window has heard (an event with its id, until its
  SubagentStop); one not heard of for 65 s is not counted, so a lost end holds
  a turn for no longer than that.
- A tab that is opening is not working: output drawn while its start is on its
  way or its link attaches or restarts (the link's own store), a tab's first
  output, and what follows either within 10 s, do not start the mark. A prompt
  or a tool starts it at once, output that goes on after the wait starts it as
  usual, a working session that attaches again keeps its mark, and a restart
  ends the mark with the run.
- What the terminal still draws after the end is held off for 3 s, not "until
  the next event": a turn can start with no event heard (hooks off, a lost
  link), and its output must still show.
- Not work: the redraw after a click, a focus change or a resize, as before;
  and now the user's own input (keys, pastes, mouse reports, the wheel over a
  remote tmux, a line a command button or a slash command types in, a picture
  the app types for a paste or a Snap). Its echo does not start the mark and
  takes nothing from a working session. A chunk with no text (an SSH status
  tick taken out of the stream) is not output.
- What the readers of the working set show now, in a session whose turn's end
  is not heard (up to 75 s after its last output): the close and update dialog
  may list it as working, and the restart warning may call it working, both
  only where its screen cannot be read; a page it opened holds Vision's browser
  that much longer. None of them waits on it: Close all and Keep running go on
  at once, a restart's Retry only opens its warning, and the browser's 15
  minutes start that much later.
- Cost: a working session's chunk reads one map more than before; a chunk that
  would start the mark also reads the tab's link. Ten sessions printing ten times
  a second for ten minutes: 10 checks (600 passes before) and one store write
  per change of the working set.
- Known limits, not changed here:
  - The 3 s hold after a turn's end was not measured. In the repository's
    recording the last output after a finished turn comes within 22 ms, but
    that recording has no suggested next prompt, which Claude Code can draw at
    an empty prompt. To check on the beta: end a turn and watch the card for ten
    seconds with a suggestion showing.
  - The 10 s wait after a tab's first output is a judgement, not measured on a
    running app: a CLI slower than that to draw its first screen reads working
    for about a minute.
  - A workflow whose first agent starts just after the turn's end still reads
    idle for the moment between (about 80 ms in the recording).
  - With the Session Watchdog off, an agent silent in its events for more than
    65 s is not counted: a turn that ends then reads idle until its next redraw
    after the hold.
  - A turn that ends with no Stop (Claude Code documents none for a turn you
    interrupt) reads working for about a minute after its last output.
  - A question on the screen sends no end either: once you have looked at the
    tab, its card may read working for that minute. Holding Needs you is #861.
- ADR-009 note: no IPC channel or preload change, no launch argument, nothing
  written to disk and no new data from the main process (the window reads the
  session, event name and agent id it is already sent). No adversarial pass in
  this lane; it belongs to the round before stable.
