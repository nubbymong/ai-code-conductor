## 2026-12-23 -- LOGV43 PR 3: the log has one reading a minute, and explains a fault by itself

Part of #849. ADR-070.

- Once a minute one `[minute]` line: each of the app's processes by name with
  private memory, working set and processor use, main's heap, sessions, agents
  and workflows, the window's state, what happened since the line before, and
  how long the reading took. One call of Electron's process list; no program is
  started and no window is asked.
- What happened is counted where it is known: a paste, a compaction, a page or
  the canvas opened, an account switch, a sign-in or sign-out, the displays, the
  lock and the window. Agents and workflows are kept from the hook events in
  `background-context.ts`, held by the backgroundContext release row.
- Each machine's session helpers give one line a minute, one for what they
  measured over a time without a link, and one for each change of state.
- `freeze-counts.jsonl` ends, with `sync-call-counts.ts` and
  `hourly-processes.ts`. The week's rows for a background process are fed once
  an hour by the minute reading and count from when the app started, which their
  Copy says; the freezes' total stays the week's. Lost with the file: how often
  quick file calls ran.
- What a reading costs, timed in the running app on the CI runners (6
  processes): Electron's process list 0.24 ms on Windows x64 and 0.21 ms on
  macOS arm64; the main process's own memory, asked for on macOS and Linux
  alone, answers in 1.5 ms on macOS. The minute lines those apps wrote end
  `1 ms` or `2 ms`. No program is started.
- A start that fails or is refused within `pty:spawn` is said there, with its
  refusal's code or a reason from a closed list and the error's code. One that
  waited first, as a start on a named account does, is said by the terminal
  manager's own line after the wait.
- `tests/unit/main/log-explains.test.ts` is the proof: a slow growth, a lost
  link and a failed start, each found in the one log with one search
  (`log-scope.test.ts` drives the real `pty:spawn` door for the failed start).

ADR-009 note. One new channel, `log:mark`, window to main, one way: the app's
own window and main frame only, a closed list (a paste's size in KB, a page's
id, the canvas), at most 20 a second, anything else dropped. The preload gains
`log.mark`. Also touched: the pty:spawn handler (reads the account after the
start), the hook events' consumers, window-home's display listener. What to try:
flood or forge a mark, get a text into the minute line, make the counts stick or
a mark count twice.

Left for later: a page to read this log and reports from it; the feature map's
ids growing; a list of lines inside the helper, if its figures turn out too few.
The main process's working set and private memory beside a freeze line are now
there to read for #890; nothing here mends it.
