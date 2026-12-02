## 2026-12-02 -- The context meter shows one reading: the status line's

planning #508. Owner report on the installed 2.1.3-beta.24: while pictures were pasted and
workflow agents ran, the status strip read "194k / 1.0m" beside a full red bar and "100%",
and the sidebar card read 100%, then both dropped back. 194k of 1.0m is 19%.

- **Cause.** The strip's "N / window" text is `inputTokens` / `contextWindowSize`; its bar,
  its percentage and the card's figure are `contextPercent` (SessionStatusStrip.tsx 502-510,
  SessionRow.tsx 62 and 280). Two writers set `contextPercent`: the status line tick
  (useStatuslineSubscription.ts), which sets all three from one Claude Code update, and the
  terminal-text regex in TerminalView's output parse (scheduleParse), which sets the
  percentage alone from the last 2000 characters of output, on every session. A Claude Code
  terminal never shows Claude Code's own status line (the bridge prints one space,
  providers/claude/statusline.ts), so any "N% used" / "N% context" / "N% left" the regex
  found was the conversation's: a reply, an agent's output, a page under review. The owner was
  reviewing the Accounts page's "% used" bars with workflow agents, so "100% used" was on
  screen. The next tick put 19% back.
- **Ruled out.** (1) Another session's or agent's status line: the file watcher, the /status
  ingest (bound to the session's token) and the terminal sentinel all refuse a payload for
  another session, the router keys on the session id, and the status line reaches the CLI
  only through the session's own `--settings` file, so a child `claude` does not inherit it.
  The installed CLI (2.1.334) builds each tick from the main conversation's messages and the
  main loop model. (2) A window falling back to 200k: the app derives no Claude window (the
  model registry carries none); it passes Claude Code's `context_window_size`. (3) A
  percentage against another window: the CLI computes `used_percentage` from the same count
  and the same window it reports (rounded, clamped 0-100), and the bridge reads both from one
  `context_window`. (4) An image turn clamped to 100: the CLI's clamp binds only past the
  window, which "194k / 1.0m" is not. (5) The strip and the card share one field: real, and
  the reason both showed 100%.
- **Fix.** The status line is the ONLY writer of the context meter. The terminal parse in
  TerminalView no longer sets a context share for any session (`terminalTextIsContextSource`,
  which let a terminal-only session's text through, is gone: the strip returns early for such a
  session and the card hides its figure and meter row, so the share was written and never seen).
  A context-shaped figure in the text still triggers the cost and limit parse, unchanged.
  `statusContextReading` (terminal/contextPercent.ts): a status update sets the share, the
  tokens and the window together or not at all; a share without its window, outside 0-100, or
  absent keeps the last good reading; a count the update does not carry is cleared, not left
  beside the new share. A share of 0 needs no window (Codex's release sends one); a real 100
  against its window is a reading, shown as full.
- **Codex.** Its footer ("N% context left") is no longer a reading either: its rollout
  telemetry is, through the same status line path. A fresh Codex tab shows no meter until
  its first turn reports, as a fresh Claude Code tab already does. The P3.8 test that read
  the footer as 0 now expects no reading. The strip's "N / window" text is the tokens in
  the window the share is measured from: `mapTokenCountToStatusline` (rollout tail) and
  `codexRemoteStatusLine` (a session helper on another machine) send
  `contextTokensInWindow` (the last request's prompt + output, else the total) as
  `inputTokens`, no longer the cumulative `input_tokens`, which passes the window after a few
  turns ("600k / 258k" beside 23%). Cost and output tokens still use the cumulative counts.
  Claude's producers already sent the in-window count.
- **Tests.** `tests/unit/renderer/terminalview-context-reading.test.tsx` (the real
  TerminalView: an agent's "100% used" in a Claude Code terminal, Codex's footer, a
  terminal-only session's text sets no share, the cost parse still triggers),
  `tests/unit/renderer/context-meter-one-reading.test.tsx` (the reading rules, a real 100 and a
  window of 0; the real hook, store, strip and card: the owner's moment, a window missing for
  one update, a reading with no count, a genuinely full context as "200k / 200k" and 100%,
  Codex's release update, and Codex through its real rollout mapper and its helper mapper:
  "59k / 258k" beside 23%), plus the two Codex mapper test files. Red on the old code with
  `contextPercent: 100`; each assertion red under its mutant. Four existing ticks gained the
  window every real status line carries; the hidden-output parse probe moved to a
  terminal-only SSH session.
- **Open.** The same parse still reads cost and the 5h/7d figures from terminal text when a
  context-shaped figure is present, so an agent's "100% used ... $5 ... 5h: 80%" still reaches
  a session's cost chip and its 5h and 7d bars until the next status line update (left alone:
  the rate-limit bars belong to another branch; the likely fix is to gate that whole block the
  way the context share is, so the status line is the only writer for agent sessions).
