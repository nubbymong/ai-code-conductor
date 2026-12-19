## 2026-12-18 -- The quit answers Claude Code's background work question, in place of waiting 5 s and killing the tab (QUITEXIT40, beta.40)

Taken back the same day (QWARN40, issue 809): the owner decided the app warns and never answers Claude Code for the user. The code below was removed; see 2026-12-18-b40-quit-warns.md.

Branch fix/b40-quit-exit-keys (78f5718cf), branched from the beta.40 integration branch at 05fa7f578 and
merged up to 364dd6ca7; merged into loop/beta/beta40-aggregate (on 24bbb1cd9) by the integration check, whose
own commits are listed at the end. Issue 803. Source: the owner's goal for 2.1.3 (no waits a user feels, nothing left running) and a read of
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
  AskUserQuestion dialog it ended 376-395 ms after the first key, code 0, in 14 of 14 runs (6 states, the idle
  one twice each in two variants of the app's settings). With a
  background shell running the question stayed up and nothing ended within 8 s; killed, code 1, in 2 of 2.
  Sending the keys again at 1.5 s and 3 s did not help: each Escape closes the question and each `/exit`
  opens it again. The app's hook set plus a 1.2 s SessionEnd hook ended at 1,653 ms with code 0.
- The installed app's own logs, 1 Oct to 18 Dec, 16 quits: of 55 local CLI tabs (Claude Code and Codex: the
  log does not name the program, and a loose match names Codex for 1 capped and 3 ended of them), 39 ended by
  themselves in 1.22-4.46 s (median 2.04 s); 16 (29 %) hit the cap, in 8 of the 16 quits; none was a tab on
  another machine. 10 of those 16 logged an exit after the kill: 9 with a kill's code (1 for 7, 0xC000013A for
  2), 1 with a code that could not be read as either; so most were still running when the kill came. From the start of `gracefulExitPty(5000)` to "App quitting" the median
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
- `ExitKey` (providers/types.ts) gets `retryAtMs`, `onScreen`, `typedBecause` and `titleOnScreen`.
- `CLAUDE_EXIT_KEYS` gets Enter as its own write at 800 ms, tried again at 1,600, 2,400, 3,200 and 4,000 ms,
  typed at most once, only when the screen reads the question. The time does not tell the cases apart: a Claude
  Code that ends on its own is gone at about 0.4 s on a runner and at 1.2-4.5 s in this PC's logs, so one still
  there at 800 ms is at the question or in a slow shutdown, and only the screen read decides. The later tries
  are for a question drawn late or a slow machine; none can lengthen the quit (the 5 s cap is unchanged, and a
  try after the process ended types nothing). The first version tried at 800, 1,600 and 2,400 ms; the check of
  the merged tip added 3,200 and 4,000 ms, for a question drawn after 2.4 s.
- `sendExitKeys` (session-input/index.ts, `screenKey`): for such a key it reads the screen the tab's holder
  keeps (`HelperPty.screenRead`) at each time and types the key once. Nothing is typed, and nothing is read,
  for a tab through the session helper on ANOTHER machine, for a run with no holder read (a tab node-pty
  started), for a read that fails or throws, for a check that throws, and for a run that has ended before the
  read or while it was on its way. One log line when it types: `[quit-keys] <session>: typed Enter, asked
  about its background work at the quit: Exit and stop tasks`, never a row of the screen, so a health sweep
  can count it.
- The capped tab says why, in one line (`noteQuitCapped`, called from gracefulExitPty's cap before the kill),
  unless Enter was typed: `[quit-keys] <session>: the cap ended it without an answer to its background work
  question: N tries, M reads failed, the question's title was|was not on a screen read, K reads answered`. N is
  the tries made (at most 5; a read counts when it is started); M the reads that failed (a read that threw, was
  refused or did not exist, and a check that threw); then whether any read held the question's title row
  (claudeExitQuestionTitleShown); K the reads that answered (a check that threw on an answered read still
  counts; a read that failed or threw does not). Read it so: every try failed, a tab with no held screen; none
  failed and the title was on a read, the reader is to look at; none failed, no title and K equal to N, a screen
  that never showed the question; K below N with none failed, a holder that had not answered some read by the
  cap (a loaded quit), which says nothing of the screen. Never a row of the screen. (K is the
  integration check's NIT: without it, a holder that had not answered looked like a screen that never showed the question.)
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
  names, the screen read off a headless pane. The background-work case runs with the app's own status line and
  its hook set (the gateway form of the same nine events: the helper's own command hooks need the Rust helper,
  which the job does not build), since the quit's reading of the screen is only meant for a Claude Code run that
  way; it still proves the question on a headless pane, not on a held tab's own screen.
- The check of the merged tip (this merge) added red-first tests for: a question drawn at 3.2 s and at 4 s;
  the capped tab's one line (what it counts, and that it is not logged when Enter typed); a lone marked
  "1. Exit and stop tasks" with no other choice (the `>= 1` mutant, shown red); the real-CLI case's settings;
  and, from the Services spec, that a stubborn stand-in writes a held file only for a TTY run and not for
  `auth status` or `--version` (the guard was already there; this pins it), and that its held-file wait comes
  after the second app's launch and before the close dialog's Close all.

### The quit time now

Job "Quit exit question, real Claude Code (windows-2025)" (named Quit with background work, real Claude Code (windows-2025) since QWARN40, whose cases pin three keys and no Enter), all four cases green in each run, ms from the quit's
start to the process's exit. Run 50245461821 (head 9033436ef) is this lane's own; run 50299732429 (head
ec03119b1) is the aggregate's, after the check's changes (the screen read count, the app's status line and hook
set for the background shell case):

| case | before (today's keys) | run 50245461821 | run 50299732429 |
| --- | --- | --- | --- |
| idle, no background work | 381 and 392 ms, code 0 (run 50233665447) | 407 ms, code 0; Enter not typed; reads not counted yet | 428 ms; 0 screen reads (it ended before the first try at 800 ms) |
| a background shell running | not within 8 s, killed (run 50233665447); this run's control: still up at the cap, question on screen, two bash processes and a sleep left running | 993 ms, code 0; Enter typed once; transcript whole; no `/exit` reached the model; the shell's process gone | 1,038 ms; 1 screen read; run with the app's status line and hook set |
| the same with a 1.2 s SessionEnd hook | - | 2,200 ms, code 0; the hook ran to its end | 2,273 ms |

So the capped case goes from 5 s plus a kill to about 1 s, ended by the CLI itself, with nothing left
running. The idle row first said "the screen not read": the case did not count reads then. It does now
(`screenReads`, printed in the case's line, not asserted), and the second run's idle figure is the process gone
at 428 ms with 0 reads, before the first try at 800 ms. The real app's own number is for the next beta's logs: the quit's "Graceful exit timeout ... force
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
  changes it makes the quit take the cap again, no worse than before. The job was NOT added to the watch, and
  it cannot simply be: the watch (`.github/workflows/upstream-cli-watch.yml`) dispatches ci.yml with the
  inputs `claude_rc_version` and `codex_rc_version` and reads only the legs named `Codex CLI rc (<os>)` and
  `Claude Code CLI rc (<os>)` (scripts/ci/upstream-cli-watch.mjs), whereas `quit-exit-real-cli` is a
  dispatch-only job with its own input that pins 2.1.351 and takes no version. It would need a leg with that
  name and a version input; open.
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
skipped by `isRemoteHelperTab`. One edit is in a file of the matrix's blast radius: d7173231e edits
pty-manager.ts (gracefulExitPty's cap calls `noteQuitCapped`). It is outside the SSH branch, the sentinel
parsers and the statusline routing, it only logs, and it returns for an SSH tab, which has no tally; so it is
outside the matrix's radius.

The adversarial pass is not run by this lane or by the integration check that merged it: it runs on the beta.40
aggregate before its pull request to beta, and its cut checklist names `readClaudeExitQuestion` and `screenKey`.

### For the checker: every way Enter reaches a Claude Code tab at a quit

From the merged code. There is ONE caller: `gracefulExitPty` (pty-manager.ts), which hands the keys of the
provider's package (`CLAUDE_EXIT_KEYS`) to `sendExitKeys` (session-input/index.ts) for a session whose CLI the
app started on this computer (`entry.appStartedCli` and an agent). A Terminal-only tab, a sign-in tab and an
SSH tab get no keys at all: the process is closed. `gracefulExitPty` is reached from the quit's
`gracefulExitAllPty` and the `session:gracefulExit` handler (endSessionsForClose). Every key is written only
while the run is still the session's own (`live()`); a write that throws is dropped.

| key | time | what the screen must show first |
| --- | --- | --- |
| Escape (`\x1b`) | 0 ms | nothing: blind, unchanged by this lane |
| Ctrl-C (`\x03`) | 100 ms | nothing: blind, unchanged |
| `/exit` and Enter (`/exit\r`) | 300 ms | nothing: blind, unchanged. This is the only Enter that is typed with no screen read, and it was there before the lane |
| Enter (`\r`) through `screenKey` | 800, 1,600, 2,400, 3,200, 4,000 ms | the whole of Claude Code's exit question, read at that time off the tab's own held screen (below) |

The screen-gated Enter is typed once per `sendExitKeys` call (`typed` is set before the write; the tries are
independent timers and a read still on its way when the next try starts is not waited for, so two reads can be
in flight, and the flag keeps the second from typing). A second `session:gracefulExit` call for the same run
sends the keys again, each Enter still screen-gated; it also replaces the run's tally, so the cap's line then
counts that call's reads. Before the read it requires: the run is live, the tab is
not a tab through the session helper on ANOTHER machine, and the run has a holder read (`screenRead`); a tab
node-pty started has none and is never typed to by this key. After the read it requires the run is still live.
A read that fails or throws, a check that throws, and a screen of no rows type nothing.

The reader (`readClaudeExitQuestion`) reads true only for ALL of these: no tmux copy-mode position indicator in
the first two rows; the LAST row that is the title "Background work is running" as the whole row (up to four spaces before
it; so the words quoted in a conversation above a later question do not count, and the words quoted in a row
with other words do not); below it, up to the screen's last non-blank row, three to 32 rows; the last of them the
key hint ("enter to confirm", one or two marks, "esc to cancel"); before the first numbered choice only task
rows, none led by a pointer; from the first choice on only numbered choices (blank rows allowed), two or more,
EXACTLY ONE marked with the pointer (U+276F or ">"), and that one "1. Exit and stop tasks". Anything else under the question (a prompt box, a footer) reads false. It
reads false for choice 2 or 3 marked, no or two marked, a lone choice, another row among the choices, a pointer-led
row among the tasks, a listing past its bounds, a question cut before its choices or hint, and a changed wording.

Other screens that could read true, as checked: none by test. The reader's tests (tests/unit/shared/
claude-screen-exit-question.test.ts) read false for: an idle prompt (with unsent text, with the footer under it), a
permission question (its "Yes" is what Enter would confirm), an AskUserQuestion dialog (the probe's rows), the
folder-trust screen, the resume picker, the slash menu, the question's words quoted with a prompt or another
question under them, anything but blank rows under the question, and a history view. Two limits of that
evidence, for the attackers: (1) the permission question, the trust screen and the resume picker are rows written
to the CLI's known wording, not a capture (the probe's CLI ran in auto mode; the usage-limit screens and the
resume were not reached at all); a usage-limit screen has no test, and reads false only because it would have to
draw the exact title row, three numbered choices with 1 marked and the hint as its last row, which is the
question itself; (2) a program that is NOT Claude Code but draws those same rows last on the screen (the CLI
gone back to a shell that prints them, a full-screen tool) would read true and get one Enter; for a shell that
is an empty line, for anything else it is one Enter into what runs there, at the quit. What the worst case of a false "true" is: ONE Enter into Claude Code,
confirming whatever is marked in the question that is up, at the quit, with the cap's kill at 5 s behind it.

User-facing surface sweep: the changelog line (2.1.3-beta.40, `npm run changelog` run) is the only surface
this needs. No known-issues entry (it was a bug, not a workaround), no tip, no tour or Feature Guide card, no
README change.

### The integration check's commits

The check of the merged tip (d6b5b6c52 to 11c9dcf65), in order:

- d6b5b6c52 test(quit): a Claude Code question drawn after 2.4 s is answered at the 3.2 s and 4 s tries (red)
- 61490e4d4 fix(quit): the Claude Code exit question is read again at 3.2 s and 4 s, not only up to 2.4 s
- bce737434 test(quit): a tab the 5 s cap kills without an answer logs one line of counts (red)
- d7173231e fix(quit): a tab the 5 s cap kills without an answer logs one line of counts, never a screen row
- f84b09c9b test(quit): the real-CLI background shell case must run with the app's status line and hook set (red)
- 7d27336b6 test(quit): the real-CLI background shell case runs with the app's status line and hook set, and counts screen reads
- b7d555bd0 test(quit): a lone marked Exit and stop tasks with no other choice drawn reads false (kills the >= 1 mutant)
- 548040085 docs(quit): the 800 ms comment says the screen read decides, and the SSH sentence says no SSH tab is typed into
- be30ec84d test(quit): pin that the Services stand-in writes held-<pid> only in a terminal and the press waits for it
- 1e08925ee test(quit): a second session:gracefulExit call must not move the window's give-back later (red)
- 8b8672be8 fix(quit): a second session:gracefulExit call keeps the first hide's deadline for the window's give-back
- b9e29dbe1 test(quit): the AppImage relaunch makes no file system call at all (red)
- 4ff309ab5 fix(quit): the AppImage relaunch names $APPIMAGE as it is and makes no file system call
- 79401911e test(quit): a launch after the quit teardown ran makes the relaunch at once, not a flag nobody reads (red)
- 5de818aca fix(quit): a launch after the quit teardown ran makes the relaunch at once, so it is not lost
- ec03119b1 docs(context): the quit fragments, corrected against the merged tip and the checker's section (#803)
- 11c9dcf65 fix(quit): pty-manager.ts is back at its line cap after the capped tab's one call
