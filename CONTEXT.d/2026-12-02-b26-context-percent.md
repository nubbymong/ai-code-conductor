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
  A context-shaped figure in the text still triggers the cost and limit parse, now for a
  terminal-only session alone (see "Cost and 5h/7d" below).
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
  Claude's producers already sent the in-window count. The live device test
  (`tests/live/remote-helper-device.live.ts`, the dispatch-only remote-helper job) now pins
  the helper's real status for its rollout as `inputTokens: 10000` (last 9000 + 1000) and
  `contextUsedPercent: 5`, one reading; it pinned the cumulative 12000 and would have gone
  red on the next dispatch. No other live, integration or e2e test pins a Codex token count.
- **Cost and 5h/7d.** The same parse set a session's `costUsd`, `rateLimitCurrent` and
  `rateLimitWeekly` from "$N", "5h: N%" and "7d: N%" whenever the text also held a
  context-shaped figure, so an agent's "100% used ... $5 ... 5h: 80%" in the conversation
  reached the session's cost chip and its 5h and 7d bars until the next status line (the same
  class as the context fault). Now only a terminal-only session's text sets them
  (`terminalTextIsStatusSource`, terminal/contextPercent.ts). Every agent session shape the
  app sets up has another source: Claude Code here (the bridge: `cost.total_cost_usd`,
  `rate_limits.five_hour` / `seven_day`, the usage gather filling a gap); Claude Code over SSH
  on the usual path (the remote shim, by the /status tunnel or the CMSTATUS sentinel, the same
  fields); Claude Code through the helper (`claudeRemoteStatusLine`, the same fields); Codex
  here (rollout telemetry: the cost from this computer's price list, 5h/7d from the validated
  allowance, `withAllowance`); Codex on another machine, helper-only (`codexRemoteStatusLine`:
  5h/7d, and by design no cost). None of these CLIs prints those figures into its terminal
  (the bridge and the shim print one space, the helper's status mode prints nothing, Codex
  shows no dollar figure), so no shape loses a true reading: a remote Codex tab's cost chip
  was only ever the conversation's "$" figure. An agent session has no status line from the
  app when the user switched it off (Settings, Status line: "When off, only the session controls
  remain"; the same switch turns off the SSH shim's line), when it could not be set up (the
  deployed script failed its start check, or the resources or home folder path holds a character
  the shell reads as more than a path: `launchStatuslineSetting` returns undefined or null, each
  in a warning; providers/claude/statusline.ts), or on an SSH tab the user Skipped ("Manage
  manually", no auto writes) and runs claude by hand. Its only source for these figures is then a
  status line of the user's own. Accepted: the user chose it, or it is a warned fault or a manual
  mode; the user's own line has no fixed format and sits among the conversation's text; and the
  context share is not read from it either (618b53ed0 already stopped that).
- **AI usage popover.** It reads a session's 5h and 7d too (its "Claude" and "Codex" sections),
  from the active session unless that is the other provider's, else the newest session of the
  provider. A terminal-only tab has no provider, and no provider means Claude
  (`useLaunchConfig`), so a terminal-only tab opened after the last Claude tab (with a Codex tab
  active) was picked as the Claude session and its shell-text figures shown as Claude Code's, or
  "no session telemetry this run" shown while a live Claude session had readings. Both picks now
  skip a terminal-only tab (`AiUsagePopover.tsx`, `agentSessions`). Pinned by
  `tests/unit/renderer/ai-usage-popover-terminal-only.test.tsx` (Codex tab active, an older
  Claude session at 30% and 50%, a newer terminal-only tab at 80%: the Claude card reads 30% and
  50%; also the terminal-only tab active, only a terminal-only tab open, and a terminal-only tab
  stored with provider codex), each red under the mutant that drops the filter, or filters only
  the active pick, or only the recency pick.
- **Tests.** `tests/unit/renderer/terminalview-context-reading.test.tsx` (the real
  TerminalView: an agent's "100% used" in a Claude Code terminal, Codex's footer, a
  terminal-only session's text sets no share; an agent's "$5.00", "5h: 80%" and "7d: 60%"
  change neither figure for a Claude Code session, one over SSH and a Codex session, red with
  the gate dropped; a terminal-only session still reads all three, red with the gate refusing
  it),
  `tests/unit/renderer/context-meter-one-reading.test.tsx` (the reading rules, a real 100 and a
  window of 0; the real hook, store, strip and card: the owner's moment, a window missing for
  one update, a reading with no count, a genuinely full context as "200k / 200k" and 100%,
  Codex's release update, and Codex through its real rollout mapper and its helper mapper:
  "59k / 258k" beside 23%), plus the two Codex mapper test files. Red on the old code with
  `contextPercent: 100`; each assertion red under its mutant. Four existing ticks gained the
  window every real status line carries; the hidden-output parse probe runs on a terminal-only
  SSH session (the only kind whose text the parse still reads) and reads its cost.
