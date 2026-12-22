## 2026-12-22 -- A session card stays working for about a minute (#860)

- A card flipped between working and idle because working meant output in the
  last 2.5 seconds, checked once a second. That window and the interval are
  gone (`stores/activeStore.ts`). A session is working from its first output
  that is not a redraw until 65 seconds pass with none (a minute, and 5 s for
  a timer redrawn once a minute). One check is set for the session due next,
  never sooner than 10 s after it is set, and none while no session works:
  silence alone makes a card idle 65 to 75 s after its last output.
- The end of a turn ends it at once: the main agent's Stop or StopFailure (no
  agent id), unless its sub-flows run; a UserPromptSubmit or a PreToolUse
  makes it working again. Read from the hook events the window already hears;
  one rule for every assistant, here and on another machine.
- A Stop heard while something runs behind the turn is kept, not dropped. It is
  taken when the sub-flow flag goes, or by the check (within 10 s) once there is
  no flag and no agent running, unless a prompt or a tool of the main agent came
  since. "Something runs" is the Watchdog's flag, or, on a card that is on, an
  agent whose SubagentStart the window heard: its own events keep it counted and
  its end removes it. Silence in its events is not its end, as one command can
  run for minutes: it is forgotten, its end taken as lost, only when not heard of
  for eleven minutes (one more than the ten a command of an agent may run by
  default in Claude Code, so that a command that uses all of them is not taken
  for a lost end). The flag going keeps the agents heard in the last 10 s, as one
  may have started after the Watchdog read the screen.
- A tab that is opening is not working: output drawn while its start is on its
  way or its link attaches or restarts (the link's own store), a tab's first
  output, and what follows either, or a link that clears (a Reconnect), within
  10 s, do not start the mark. A prompt or a tool starts it at once, output that goes on after the wait starts it as
  usual, a working session that attaches again keeps its mark, and a restart
  ends the mark with the run.
- What the terminal still draws after the end is held off for 3 s, not "until
  the next event": a turn can start with no event heard (hooks off, a lost
  link), and its output must still show.
- Not work: the redraw after a click, a focus change or a resize, and now the
  user's own input (keys, pastes, mouse reports, the wheel over a remote tmux, a
  line a command button or a slash command types in, a picture the app types for
  a paste or a Snap, whose hold a key typed meanwhile does not shorten). None of
  these starts the mark, and none takes anything from a working session: a redraw
  once a minute that falls in the second after a click still counts. The cost, as
  for keys: where no end of a turn is heard, the redraw after a click keeps a
  card that is on for up to a minute more. A chunk with no text (an SSH status
  tick taken out of the stream) is not output.
- What the readers of the working set show now, in a session whose turn's end
  is not heard (up to 75 s after its last output): the close and update dialog
  may list it as working, and the restart warning may call it working, both
  only where its screen cannot be read; a page it opened holds Vision's browser
  that much longer. None of them waits on it: Close all and Keep running go on
  at once, a restart's Retry only opens its warning, and the browser's 15
  minutes start that much later.
- Cost: a working session's chunk reads one map and writes one, as before; a
  chunk that would start the mark also reads the tab's link. Ten sessions
  printing ten times a second for ten minutes: 10 checks (600 passes before) and
  one store write per change of the working set; while a turn's end is kept, a
  check every 10 s, at most 60 in ten minutes.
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
  - An agent whose end is lost stays counted for eleven minutes from its last event:
    until then a turn's end shows by silence alone (65 to 75 s after the last
    output), and where something is still drawn at the eleventh minute, a kept end
    is taken then and the next thing drawn turns the card on again. An agent in
    one command set to run longer than that is forgotten the same way, and is not
    counted again when next heard, as only its start counts it.
  - A sub-agent whose start and end are not heard does not hold the mark. Codex's
    hooks are asked for neither today, so a Codex sub-agent that runs on after
    the main turn does not keep the card on; what it draws after the hold does
    turn it on again.
  - A link that drops and comes back by itself sets no link state, so what the
    tab missed can start the mark.
  - With no sub-flow flag yet (the Watchdog off, or not yet looked), a check that
    falls between an agent's end and the prompt it wakes the main agent with
    (about 0.1 s in the recording) shows idle for that moment (48 ms in a replay
    of the recording with no Watchdog).
  - With two pictures on their way at once, the first answer ends the hold for
    both.
  - A turn that ends with no Stop (Claude Code documents none for a turn you
    interrupt) reads working for about a minute after its last output.
  - A question on the screen sends no end either: once you have looked at the
    tab, its card may read working for that minute. Holding Needs you is #861.
- ADR-009 note: no IPC channel or preload change, no launch argument, nothing
  written to disk and no new data from the main process (the window reads the
  session, event name and agent id it is already sent). No adversarial pass in
  this lane; it belongs to the round before stable.
