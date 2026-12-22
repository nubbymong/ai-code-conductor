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
- What the terminal still draws after the end is held off for 3 s, not "until
  the next event": a turn can start with no event heard (hooks off, a lost
  link), and its output must still show.
- Not work: the redraw after a click, a focus change or a resize, as before;
  and now the user's own input (keys, pastes, mouse reports, the wheel over a
  remote tmux, a line a command button or a slash command types in). Its echo
  does not start the mark and takes nothing from a working session. A chunk
  with no text (an SSH status tick taken out of the stream) is not output.
- What the readers of the working set show now, in a session whose turn's end
  is not heard (up to 75 s after its last output): the close and update dialog
  may list it as working, and the restart warning may call it working, both
  only where its screen cannot be read; a page it opened holds Vision's browser
  that much longer. None of them waits on it: Close all and Keep running go on
  at once, a restart's Retry only opens its warning, and the browser's 15
  minutes start that much later.
- Cost: a chunk reads one map more than before. Ten sessions printing ten times
  a second for ten minutes: 10 checks (600 passes before) and one store write
  per change of the working set.
- Known limits, not changed here:
  - The 3 s hold after a turn's end was not measured. In the repository's
    recording the last output after a finished turn comes within 22 ms, but
    that recording has no suggested next prompt, which Claude Code can draw at
    an empty prompt. To check on the beta: end a turn and watch the card for ten
    seconds with a suggestion showing.
  - A tab that has just started, or was restored or re-attached, reads working
    for about a minute: what it draws as it opens is output like any other.
  - The sub-flow flag comes from the Watchdog's scans. A turn that ends before
    the flag is up reads idle until the next redraw after the 3 s hold.
  - A turn that ends with no Stop (Claude Code documents none for a turn you
    interrupt) reads working for about a minute after its last output.
  - A question on the screen sends no end either: once you have looked at the
    tab, its card may read working for that minute. Holding Needs you is #861.
  - A picture pasted into an idle tab is typed by the main process, so the line
    it draws counts as output.
- ADR-009 note: no IPC channel or preload change, no launch argument, nothing
  written to disk and no new data from the main process (the window reads the
  session, event name and agent id it is already sent). No adversarial pass in
  this lane; it belongs to the round before stable.
