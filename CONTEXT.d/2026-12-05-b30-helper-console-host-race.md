## 2026-12-05 -- beta.30 helper fix H1: a gone maker's pid kept an ended terminal's console host

**The failure.** CI run 47511657396 (head ee2850c56, lane L3's tip), job
Helper (windows-2025), Test step: `helper/tests/console_hosts.rs`
`a_time_that_holds_a_running_terminal_and_an_ended_one_ends_only_the_ended_ones_host`
got `ended` 0 where 1 was expected. Both hosts in the time (processes 8752
and 708) were noted as "still has a program". The same job passed at
00f811713 with `helper/` and `ci.yml` unchanged, and the test and
`helper/src/consoles.rs` had not changed since #725: a rare race, not this
beta's change.

**Where the race was: the product, not the test.** The test ends the
terminal's program through its job and then waits on the program's own
handle until it has exited (`wait_ended`, a bounded condition wait), and
then 6.5 s more before it asks. `end-console-host` reads each listed process
through its own handle too, and skips one that has exited, so no exit seen
late can explain it, and the program started nothing. The mode notes "still
has a program" only when another running process names the host's pid as
its console host, so one did. A process with no console answers
`ProcessConsoleHostProcess` with the pid of the process that made it, flag
bit 0 clear (read on the dev PC in aicc_planning #363's review: 228 of 347
processes). Once that maker has gone, Windows can give its pid to a new
console host, and the helper then took the maker's pid as the host's
program. Process 708 is a low pid, which fits a pid given up by a process
from the runner's start-up. The log named neither answering process, so
which one it was is inferred, not read. In the app the same pid reuse kept
a terminal's host running until the app quit (aicc_planning #363's
symptom), for that terminal.

**Fix.** `keeps_host` (`helper/src/consoles.rs`) is now a pure rule over
each running process's whole answer and its creation time. A maker's pid
(bit 0 clear) from a process made before the host no longer keeps it,
because the maker was running when it made that process, so a host made
later is not that maker. A process attached to the host's console (bit 0
set) keeps it whenever it was made, and a maker's pid from a process made
after the host, at the same time, or at an unreadable time keeps it too, so
a host that still has a program is never ended. A terminal's program is made
after its host, so its host is kept whatever its flag bit. The note for a
kept host now names the process that kept it, so a future false keep says
who. The protocol and the threat model say the same.

**Proof.** The regression unit test
`a_makers_pid_from_a_process_made_before_the_host_does_not_keep_it` was
committed before the fix (c9da96f75) and dispatched: run 47514461936 went
red on exactly that test, at its first assertion, on all six Helper legs,
with every other test of the library passing (so the refactor before it,
ec8b5d3d9, kept the rule as it was). At the fix (e7bd7f81b), run 47514845702
had it green on all six legs; the green run on this branch's tip is
recorded with the aggregate. The race
itself cannot be forced on CI, because Windows picks pids, so the rule is
tested with fake answers. A new Windows test,
`a_terminals_program_names_its_host_with_flag_bit_0_set_and_a_detached_process_names_no_other_host`,
reads on each CI Windows runner what keeps a running terminal's host under
the rule. Its first form also expected a process started with no console of
its own (DETACHED_PROCESS) to answer its maker's pid with bit 0 clear. Run
47514845702 showed it answers 1 on windows-2025 and windows-11-arm (no pid,
bit 0 set), while the terminal's program named its host with bit 0 set on
both. An answer of 1 keeps no host under either rule, so the test was
corrected to that (2ad3c2912). A maker's pid with bit 0 clear is read only
on the dev PC, and no test can make one on purpose. The other tests exposed
to the same false keep were
`a_terminal_whose_program_ended_has_its_console_host_ended_once_and_no_other`
and
`two_ended_terminals_in_one_time_have_both_hosts_ended_by_one_ask_and_a_running_one_keeps_its_host`
(each expects a host ended). The fix in the helper covers them. Their wait
for the program's end was already a condition wait, so they need no change.

**ADR-009 note for #320 (pre-stable round).** Touched: which console hosts
`end-console-host` may end (`keeps_host`, `end_one`). The rule now ends a
host that a process made before it names only as a maker's pid. What the
pass should look at: a host whose program still runs is never ended (the
program is made after its host, or is attached with bit 0 set); bit 0 set
for an attached program is read on windows-2025 and windows-11-arm, bit 0
clear for a maker's pid on the dev PC (build 26320) only, and neither on
Windows 10; nothing else about what is ended changed (name, program file,
parent, time, age, user, held handle). The mode still gives the app no
power it lacked.
