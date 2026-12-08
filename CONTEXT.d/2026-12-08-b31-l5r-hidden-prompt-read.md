## 2026-12-08 -- beta.31 lane L5r: the account-prompt check no longer stops hidden tabs batching (planning #533, #303)

Premise: a read-only performance check found a beta.31 regression. Lane L5's account-prompt check
(`SwitchAccountTabHost`, L5.3) reads every Claude Code tab's screen, the tab in front every 1 s
and every other tab every 3 s. Each read went through the hidden-output queue's ordinary screen
read (`prepareScreenRead`), which writes what a hidden tab queued and keeps it writing each chunk
at once for 3 s (`SCREEN_READ_LIVE_MS`). A read every 3 s therefore kept every hidden Claude Code
tab live for good, which undid #303's batching (PR #708) for each of them. Reproduced on the lane
base: with a hidden tab and its host mounted, 120 of 120 chunks over 12 s were written on their
own.

### What changed

- `src/renderer/components/terminal/hiddenOutputQueue.ts`: `quietScreenRead(read)` runs a screen
  read as a QUIET read. Inside it, `prepareScreenRead` writes nothing and opens no live window: the
  queue, its timer and the live window stay as they are, and the read sees the screen as xterm has
  it, up to one flush interval (1 s) behind the output. A batch xterm has not parsed yet still
  answers no screen, as for every read. Every other read (the gates a command or a marker is typed
  behind) is unchanged. The scope is a module counter around a synchronous call, because the
  reader closure lives in `TerminalView.tsx`, which is not this lane's file; it ends in a
  `finally`, so a reader that throws leaves nothing quiet behind.
- `src/renderer/components/SwitchAccountChoice.tsx`: both of the check's reads (the poll and the
  read as the end arrives) go through `quietScreenRead`. Because a hidden tab's screen can be 1 s
  behind, a hidden tab is now read every 2 s instead of 3 s
  (`ACCOUNT_PROMPT_POLL_HIDDEN_MS = ACCOUNT_PROMPT_FOUND_HIDDEN_MS - HIDDEN_OUTPUT_FLUSH_MS`), so
  the prompt there is still found within 3 s, the bound of the 3 s read before. The tab in front
  keeps its 1 s read; it is never batched, so a quiet read of it sees what an ordinary read saw.
- A read with no screen (no terminal, or a batch not yet parsed) now keeps what the last read
  found, the note and its Hide, instead of taking it for "no prompt". Before this lane a hidden
  Claude Code tab never batched, so such a read hardly happened; now it happens whenever a tab is
  shown with output queued (showing it writes the batch, and the read on showing finds xterm still
  parsing it), and the note would have dropped for up to a second.

### Choice between the two ways the scope named

The scope preferred (a), a read that does not switch the tab to live, over (b), reading a hidden
tab only while the prompt can appear. (a) was built. (b) would have had to guess when the prompt
can appear (it also comes up on a plain restart of a resumed conversation, and on a resume from
inside Claude Code), and while it polled it would still have made the tab live. The cost of (a) is
the screen being up to 1 s old, paid for by the 2 s hidden read. One read of a screen took 0.24 ms
at 120 x 40 and 0.72 ms at 200 x 60 (the read's loop on a headless xterm in Node, 500 reads each,
on this PC; not measured in the app), so seven hidden tabs read every 2 s instead of 3 s cost
roughly 0.3 to 0.8 ms more per second. Not measured: the renderer profile with the fix.

### Tests

- `tests/unit/renderer/account-prompt-hidden-tab.test.tsx` (20 cases): the real TerminalView,
  its screen a headless xterm that parses each write on a later task, beside the real
  `SwitchAccountTabHost`. Output stays batched across the check's reads (one batch a second, no
  chunk on its own) and the prompt drawn after them is found; the prompt drawn on a hidden tab at
  15 moments of a 3 s cycle is found within 3 s each time; the tab in front finds it within 1 s at
  three moments; output queued just before the tab is shown leaves the note up.
- `tests/unit/renderer/hidden-output-queue-quiet-read.test.ts` (7 cases): the quiet read on the
  queue itself.
- Red first, on the lane base eb41de073 with the two files: the batching case failed (120 of 120
  chunks written on their own); the queue file failed 7 of 7 (no `quietScreenRead`). The other 19
  cases of the first file passed there: they pin what must not change (found within 3 s, the 1 s
  read in front, the note kept on showing).
- Mutants, each run once on the fix through the locked runner on the two new files and
  `switch-account-choice.test.tsx`, each file restored and checked byte for byte: the check's read
  made ordinary again (red: the batching case only); hidden tabs not read at all (red: the
  batching case, all 15 moments, the note kept on showing); the hidden read back at 3 s (red: the
  moments 2000, 2001, 2250, 2500 and 2750 ms); a read with no screen taken for no prompt (red: the
  note kept on showing); the queue ignoring the quiet read (red: the batching case and 3 of the 7
  queue cases).
- Unchanged and green: every L5 test (`switch-account-choice.test.tsx`, `host-signin-notice.test.tsx`)
  and every #303 test (`hidden-output-queue.test.ts`, `hidden-output-queue-parse-cap.test.ts`,
  `terminalview-hidden-output.test.tsx`), and every test that imports a changed file or the
  terminal view (43 files, 671 tests).

### ADR-009 (for #320, the pre-stable round)

Renderer only: no IPC channel, preload, PTY argv, main process or SSH statusline file is touched.
The quiet read can only leave output queued that an ordinary read would have written; it never
writes to a PTY and never changes what reaches the terminal, only when.
