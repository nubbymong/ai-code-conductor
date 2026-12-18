## 2026-12-18 -- The quit answers Claude Code's background work question, in place of waiting 5 s and killing the tab (QUITEXIT40, beta.40)

Branch fix/b40-quit-exit-keys, from the beta.40 integration branch (05fa7f578, merged up to 364dd6ca7).
Issue 803. Source: the owner's goal for 2.1.3 (no waits a user feels, nothing left running) and a read of
the installed app's own quit records.

### What was wrong

At a quit, `gracefulExitPty` (pty-manager.ts) types the provider package's exit keys into each CLI the app
started and waits up to 5 s for the process to end, then kills it. Claude Code's keys
(`CLAUDE_EXIT_KEYS`, providers/claude/index.ts) were Escape at 0, Ctrl-C at 100 ms and `/exit` with Enter
at 300 ms, typed by `sendExitKeys` (session-input/index.ts), blind.

With background work running (a background shell, a Monitor, a background agent or workflow, a scheduled
task) `/exit` does not end Claude Code. It puts its own question in place of the prompt and waits:

    Background work is running
    The following will stop when you exit:
    shell - <the task>
    > 1. Exit and stop tasks
      2. Move to background and exit
      3. Stay
    enter to confirm - esc to cancel

Nothing answered it, so the tab waited out the 5 s cap and was killed. The CLI has done this since at least
2.1.203; 2.1.317 to 2.1.329 changed it again. Hooks, the status line and the helper's hook entry do not hold
the exit.

### The numbers (before)

- Probe, CI run 50233665447 (scratch branch, deleted), real Claude Code 2.1.351 on windows-2025 against a
  loopback model stand-in: from idle, unsent text, the slash menu, a streaming turn, a running tool and an
  AskUserQuestion dialog it ended 376-395 ms after the first key, code 0, in 12 of 12 runs. With a
  background shell running the question stayed up and nothing ended within 8 s; killed, code 1, in 2 of 2.
  Sending the keys again at 1.5 s and 3 s did not help: each Escape closes the question and each `/exit`
  opens it again. The app's hook set plus a 1.2 s SessionEnd hook ended at 1,653 ms with code 0.
- The installed app's own logs, 1 Oct to 18 Dec, 16 quits: of 55 local Claude Code tabs, 39 ended by
  themselves in 1.22-4.46 s (median 2.04 s); 16 (29 %) hit the cap, in 8 of the 16 quits; none was a tab on
  another machine. 10 of those 16 logged an exit after the kill, all with a kill's exit code, so they were
  still running when the kill came. From the start of `gracefulExitPty(5000)` to "App quitting" the median
  was 5.05 s (0.12 to 13.5 s), over 1 s in 15 of 16 quits with tabs open.
- The logs record no screen, so the cause cannot be shown tab by tab; the probe shows the mechanism, and
  this owner's tabs run background work all the time.

### What changed

- `readClaudeExitQuestion` (src/shared/claude-screen.ts): a pure reader, true only when the last
  "Background work is running" title is followed by nothing but its tasks (no pointer-led row), two or more
  numbered choices of which exactly one is marked and it is "1. Exit and stop tasks", and the key hint as
  the last non-blank row. False for choice 2 or 3 marked, a prompt box, a permission question, an
  AskUserQuestion dialog, a history view (tmux copy mode), the words quoted in the conversation with
  anything under them, and a screen cut before the question is whole. It fails closed: a changed wording
  reads false, and the quit goes back to the cap.
- `ExitKey` (providers/types.ts) gets `retryAtMs`, `onScreen` and `typedBecause`.
- `CLAUDE_EXIT_KEYS` gets Enter as its own write at 800 ms, tried again at 1,600 and 2,400 ms, typed at
  most once, only when the screen reads the question. 800 ms is past where a Claude Code that ends on its
  own is gone (about 400 ms on a runner, 1.2-1.3 s on this PC's held tabs, which is why it is tried three
  times); a Claude Code still there at 800 ms is at the question or in a slow shutdown, and the screen tells
  them apart.
- `sendExitKeys` (session-input/index.ts, `screenKey`): for such a key it reads the screen the tab's holder
  keeps (`HelperPty.screenRead`) at each time and types the key once. Nothing is typed, and nothing is read,
  for a tab through the session helper on ANOTHER machine, for a run with no holder read (a tab node-pty
  started), for a read that fails or throws, for a check that throws, and for a run that has ended before the
  read or while it was on its way. One log line when it types: `[quit-keys] <session>: typed Enter, asked
  about its background work at the quit: Exit and stop tasks`, never a row of the screen, so a health sweep
  can count it.
- Codex's keys, Terminal-only tabs (closed at once since 15 Nov), and the 5 s cap are unchanged.

Owner decision (18 Dec): the app answers with choice 1. It also ends the session's scheduled tasks, so they
do not run again on resume. The conversation still resumes (the transcript is whole). Choice 2 would leave a
background worker running after the quit, against "nothing left running". Today's kill leaves those tasks to
run again on resume. The changelog line says so.

### Tests

- Red first (7b60f0865): the reader's rows as 2.1.351 draws them, the quit's sequence with the real
  registry and `gracefulExitPty`, and `sendExitKeys` over fake ports; 30 of 45 red on the tree without the fix.
- Mutants, each shown red and put back: type without reading the screen, no retries, no once-only guard,
  no live check before the read, none after it, no skip of a tab on another machine, the Enter at 700 ms,
  the key without its check, without its retries, joined to `/exit`; in the reader: any marked choice, a
  second marked choice, none required, no key hint, rows under the hint, the first title instead of the last,
  copy mode, a title that is a prefix, pointer-led task rows, other rows among the choices, both size bounds.
  Six survived the first tests (two marked choices, a pointer-led row, a row among the choices, the two size
  bounds, and the tab-on-another-machine test, which gave that run no screen read of its own); each got a
  test or a stronger one (6023870a4), and each mutant then went red.
- Real CLI, CI only: `tests/integration/claude-quit-exit-question.test.ts` and the dispatch-only job
  `quit-exit-real-cli` (input `quit_exit_real_cli`, pinned by tests/unit/scripts/quit-exit-real-cli-job.test.ts,
  each pin shown red by a mutant). It runs Claude Code 2.1.351 on node-pty's bundled ConPTY against a
  loopback model stand-in, quits it with the app's own `sendExitKeys` over the keys the Claude Code package
  names, the screen read off a headless pane.

### The quit time now

CI run 50245461821 (head 9033436ef), job "Quit exit question, real Claude Code (windows-2025)", all four
cases green, ms from the quit's start to the process's exit:

| case | before (today's keys) | now |
| --- | --- | --- |
| idle, no background work | 381 and 392 ms, code 0 (run 50233665447) | 407 ms, code 0; Enter not typed, the screen not read |
| a background shell running | not within 8 s, killed (run 50233665447); this run's control: still up at the cap, question on screen, two bash processes and a sleep left running | 993 ms, code 0; Enter typed once; transcript whole; no `/exit` reached the model; the shell's process gone |
| the same with a 1.2 s SessionEnd hook | - | 2,200 ms, code 0; the hook ran to its end |

So the capped case goes from 5 s plus a kill to about 1 s, ended by the CLI itself, with nothing left
running. The real app's own number is for the next beta's logs: the quit's "Graceful exit timeout ... force
killing" line should stop appearing for a tab with background work, and `[quit-keys] ... typed Enter` appears
in its place.

### What is left

- A tab node-pty started (agent sessions through the helper turned off) has no held screen and keeps the
  5 s cap. It could ask its renderer's view, as the prompt buttons do; not done, and not the default since
  beta.38.
- The reader is proved on the rows of a headless xterm pane, which is what 2.1.351 drew there. A held tab's
  screen is its holder's own copy; if it draws the pointer or the rule differently the reader reads false and
  the quit takes the cap as before. The first real check is the beta's own log (the `[quit-keys]` line).
- Not reached by the probe: a permission question (the CLI started in auto mode), the usage-limit screens
  and the resume (`claude --resume` hung in CI). The reader reads a permission question false by test, from
  rows written to the CLI's known wording, not from a capture.
- The CLI's wording is a contract the daily upstream CLI watch does not run this job against; a version that
  changes it makes the quit take the cap again, no worse than before. Adding the job to that watch is open.
- Codex over the same question: a loose match of the log names Codex for 1 capped and 3 ended tabs; not
  established, and Codex's keys are unchanged.

### ADR-009

No path the list names is touched: no IPC or preload, no Conductor MCP server, no PTY argv construction, no
credential or keychain code, no updater, no `webPreferences`, no runtime dependency major. But the change
decides when main types Enter into a CLI from a read of its screen, and a false "true" would confirm
whatever question is up (a permission question's "Yes"). By the fail-closed rule it is in scope: the
reader (src/shared/claude-screen.ts `readClaudeExitQuestion`) and the new key in `sendExitKeys` need the
adversarial pass, and the beta.40 aggregate carries it before its pull request to beta. The SSH statusline
live matrix is not needed: the key goes only to a CLI this computer started, and a tab on another machine is
skipped by `isRemoteHelperTab`.

User-facing surface sweep: the changelog line (2.1.3-beta.40, `npm run changelog` run) is the only surface
this needs. No known-issues entry (it was a bug, not a workaround), no tip, no tour or Feature Guide card, no
README change.
