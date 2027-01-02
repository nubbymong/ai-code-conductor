## 2026-12-23 -- The window comes back to its own screen (MEM43, pull request 3, #848)

- `src/main/window-home.ts`, one per window. HOME is the display, the bounds and
  maximised or full screen as the user last left them: taken 2 s after a move or
  resize, never within 10 s of a screen or power event. A maximise or a snap made
  inside those 10 s is looked at again when they are up. A drag is the user's
  own (`will-move`, `will-resize`) and waits for no such time: it is home once
  held 2 s, or when a change settles, and a screen event drops it only when the
  screen it was left on is gone or has other bounds or scale. While the window
  is away from its screen only a drag counts. A place a change itself left the
  window in (fitted to a smaller screen) is not taken for home.
- A change of screen (display events, resume, unlock, or a move while the list
  of displays differs) is settled after 1.5 s with nothing, 10 s at the latest.
  Then the window is put back once, unless only a wake or an unlock made the
  change (nothing moved the window) or a drag of the user's stands (that place
  is the new home). While its screen is gone the first input only starts a wait
  of 8 s that the screen's return ends; only input after it answers, with the
  size as it is.
- Home's screen is the same display id; else one that never was listed beside it
  (two screens in one list are two screens), by label, size and scale, then by
  bounds and scale; where two look the same, only home's bounds say which.
- A full screen window that has to move leaves full screen first and is placed,
  and made full screen again, on `leave-full-screen` (macOS takes its time).
- `window:settled`, a new read: no argument, an empty answer, the app's own
  window only. Nothing asks it until the one width rule (pull request 4).
- A quit while the window is away saves its own screen's place. Under Wayland
  the app never moves its window.
- `freezes.jsonl` gets one line per change of screen (kind `display`, v 2, so no
  reader counts it as a freeze): the main process's stalls of 500 ms or more,
  the window's long tasks, and how long after the first input the screen came.
- CI: the `window-screen` job (dispatch input `terminal_memory`) reads the order
  of the events a change sends, then takes twelve full terminals through a real
  change of resolution with CPU profiles.

The order of events, read in CI (run 51214735544; times in ms from the step):

- Windows, 1920x1080 to 1280x720: window `resize` 412 (the system made it
  1280x720), `move` 414, a `mouseMove` with the pointer moved by the system to
  the screen's middle 437, `display-metrics-changed` [bounds, workArea] 443.
  No `will-resize` or `will-move`.
- Windows, back to 1920x1080: `resize` and `move` 417 (the system put the window
  back where it was), `mouseMove` 442, `display-metrics-changed` 445.
- Windows, the window moved under a still pointer: `move` 3, `mouseMove` with the
  same pointer 30.
- Windows, a `setBounds` of the app: `resize`, `move`, no `will-resize`.
- macOS (15), a `setBounds` of the app: `will-resize` eleven times, then
  `resize`; no `move`.

What followed from it: a question is answered after 80 ms without a resize (the
system's own resize comes about 30 ms before the screen event); a mouse move at
the same place on the screen is no input; a pointer move answers only 500 ms
later, so the system's own move just before a screen event answers nothing; on
macOS only `will-move` says the user has the window. The 8 s wait stands: no
order says how long a screen takes to wake.

ADR-009 note. Touches main-process IPC and the preload bridge (one read, no
argument, one empty answer). What an attacker should try: a question that is
never answered, which would stop every terminal from fitting once something
asks it; a window put where nobody can reach it (off every display, or on one
that is gone); a record line that grows without bound or carries something
private.

Measured with twelve plain terminals, 1920x1080 to 1280x720 and back (run
51220194582, a runner with no GPU): no stall of 500 ms or more in the main
process (idle in its profile) and no long task of 500 ms or more in the page;
four long tasks of 52, 54, 56 and 69 ms, with the terminal's reflow (`resize`,
`copyCellsFrom`) the largest of the page's own work; nothing in the WebGL
recovery.
The cause of the four stalls of 1.0 to 1.5 s in #848 is NOT found: the runner
has no GPU, and #848 stays open for that part. Windows put the window back by
itself there, so that part shows cost and record, not the putting back.

An earlier run (51216333280) showed that moving the window the system had already
fitted to the smaller screen made Windows put it back at 1920x1088 before the
window was returned home, one size more: a screen with no room for the window's
place now leaves a fitted window alone.

Left as it is: a maximise or a keyboard snap within about 1.5 s of a screen
event is put back, and one made in the 10 s after is lost if the screens change
again. On macOS `will-move` probably comes once, as a drag starts (not checked
on a Mac): a drag from one screen to another is then judged by the screen it
began on, so unplugging that screen within about 2 s loses the drag.

Left for pull request 4: the width rule that asks `window:settled`, terminal
sizes, shown sizes, the restore run.
