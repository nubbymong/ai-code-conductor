## 2026-12-05 -- beta.30 helper fix H1: a stale pid kept an ended terminal's console host (two code rounds, a docs round and a text sweep)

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
its console host, so one did. In the app the same false keep left a
terminal's host running until the app quit (aicc_planning #363's symptom),
for that terminal. Which process answered, and how it came to name 708, is
inferred, not read: the log named neither, and process 708 is a low pid,
which fits a pid given up by a process from the runner's start-up.

**Round 1: the maker's pid (fix commit e4c1bc76f).** A process with no
console answers `ProcessConsoleHostProcess` with the pid of the process that
made it, flag bit 0 clear (read on the dev PC in aicc_planning #363's review:
228 of 347 processes). Once that maker has gone, Windows can give its pid to
a new console host. `keeps_host` (`helper/src/consoles.rs`) became a pure
rule over each running process's whole answer and creation time, and a
maker's pid from a process made before the host no longer kept it: the
maker was running when it made that process, so a host made later is not it.
A process attached to the console (bit 0 set) still kept the host however
long before the host it was made. Round 1 presented the maker's pid as the
cause, and called the stale attached answer below hypothetical. It was not.

**Round 2: the stale attached answer (measured, then closed).** Round 1's
recheck read a real machine (a dev PC, build 26320, not elevated, 384 of 557
processes readable): 3 running processes answered with flag bit 0 SET a pid
that no process has, because their own console host had gone. The same read
backed round 1's premise (258 bit-0-clear answers name the parent, 10 name a
pid that has gone, none names a console host). If Windows gives such a pid
to a new host of the app, round 1's rule kept that host, because an older
bit-0-set answer was kept on purpose, and the host of an ended terminal
leaked until the app quit. That is the same symptom by a second route, and
it is not ruled out as the cause or a contributor to the CI keep of 708: the
log does not say which answer kept it.

*Rule chosen: creation order only.* A process made before the host never
keeps it, whatever its answer and flag bits; one made with the host, after
it, or at a time that cannot be read keeps it. Why it is right:
- A stale pid is always older than the host that took it. Windows gives a
  pid to no process while another has it, so the host the process named
  while it ran, which was not this one, had gone before this one was made,
  and the process was made before it named that host.
- A maker's pid from an older process cannot be this host's (round 1).
- A process made with or after the host that names its pid named it while
  that pid was the host's (the host has run since it was made), so it is the
  host's: a terminal's program, what it started, or something the host made.
  A terminal's program is made after its host (the pseudoconsole, and with it
  the host, is made first), and so is everything it starts, so none of the
  terminal's own is older than its host, and an ended terminal's host is kept
  only by what is still its own.
- Equal times keep the host (creation times are in clock ticks, so the order
  inside one tick is unknown): the only way the rule errs is toward keeping.

*Weighed and not taken.* (a) Keep an older bit-0-set answer only when its
process belongs to the terminal (its job, or a descendant of its program):
`end-console-host` is given a time, not the terminal's program or job, and a
descendant of the terminal's program is made after the host, so the test
could never hold for an older process: (a) is creation order again. (b)
Confirm the pairing from the host's side (a console host holds a handle to
each client): that needs either the system handle table (its kernel object
addresses are believed to be withheld from a caller that is not
elevated on recent Windows, and the CI runners are elevated, so CI could not
show it) or duplicating handles out of the host (the right to duplicate a
host's handles, new in a security-sensitive helper, and what a host holds is
not verified). Neither was verified on this PC or built.

*What is given up.* A process that started before the host and attached to
its console from outside the terminal (AttachConsole) no longer keeps the
host: by its answer it cannot be told from a stale pid. Such a process is
not the terminal's own, and closing the pseudoconsole (what a tab's close
does) disconnects every client of the host as well, so ending the host of an
ended terminal does the same. Nothing of the app is known to do this. If
the owner wants it kept, the app would pass the terminal's program pid and
creation time (`src/main/console-host-end.ts`, outside this lane).

*The one assumption.* Creation times come from one clock that is not set
back between a host and its program (a few ms apart). A step back in that
gap, with two terminals started together and one ended, would end a host
whose program is alive; the app asks only after node-pty reports the
program's exit, so it needs both at once.

*Carried into the durable docs (round 3, comments and docs only, no code
change).* 067a3f58f states the assumption and what is given up in the
threat model's end-console-host bullet, states the assumption in protocol
section 15, and corrects the module comment in `src/main/console-host-end.ts`
to round 2's rule (no running process made no earlier than the host).

*Swept once for every sentence (round 4, text only, no code change).* The
round 2 and round 3 rechecks each found one more out-of-date sentence, so
round 4 searched the whole tree (`src/`, `helper/`, `docs/`, `tests/`,
`CONTEXT.d/`, `architecture/`, `scripts/`, `.github/`) for every place that
says which console hosts the helper ends or keeps, and read each hit. Two
were out of date and now agree with the rule: the Console hosts row of the
modes table in `helper/README.md`, and the reason text of the
`console-host-leftovers.ts` execFile(helper entry in
`tests/unit/main/spawn-site-inventory.json` (the reviewed list the #320 pass
reads). Five were loose, in three files: the shorthand "still has a program"
in comments in `helper/src/consoles.rs` (three places),
`helper/tests/console_hosts.rs` and
`tests/unit/main/console-host-end.test.ts` now says "of its terminal", as the
module comment does. The threat model, protocol section 15, the module
comments, the Feature Guide line and the changelog entry already agreed or
speak only of a terminal's own program, and older fragments and the ADR
record what was true then, so they stand. (The comment in
`src/main/console-host-end.ts` is not in that list: it still said "no program
left", and round 5 below fixed it.)

*Last wording points (round 5: one test renamed, otherwise comments and test
data only).* The round 4 recheck returned five more. The library test
`a_program_attached_to_a_host_keeps_it_and_nothing_else_does` is now
`a_process_naming_the_host_keeps_it_only_when_made_no_earlier_than_it`
(identifier only, body unchanged). The comment in
`src/main/console-host-end.ts` now says "no program of its terminal left", and
the one in `helper/tests/console_hosts.rs` says "its terminal's program still
runs". The count above is corrected. The app-side test stubs and expects the
helper's note with "(process N)", as the helper has worded it since round 1;
the app passes the note through unchanged, so the test's logic is the same.

**Proof, round 1.** The regression unit test
`a_makers_pid_from_a_process_made_before_the_host_does_not_keep_it` was
committed before the fix (c9da96f75) and dispatched: run 47514461936 went
red on exactly that test, at its first assertion, on all six Helper legs,
with every other test of the library passing (so the refactor before it,
ec8b5d3d9, kept the rule as it was). At the fix (e4c1bc76f; e7bd7f81b is the
docs commit on top of it), run 47514845702 had it green on all six legs, and
the new measurement test failed on both Windows legs on its DETACHED
assertion: a process started with no console of its own answered 1 (no pid,
bit 0 set) on windows-2025 and windows-11-arm, while the terminal's program
named its host with bit 0 set on both. An answer of 1 keeps no host under
either rule, so the assertion was corrected (2ad3c2912). Run 47516076808
(head 89e747ade, attempt 1) was green: every Helper job passed, and on both
Windows jobs every step passed from Build and Test through 'Upload the
Windows helper', `console_hosts` 10 passed. The race itself cannot be forced
on CI, because Windows picks pids, so the rule is tested with fake answers.
The other tests exposed to the same false keep were
`a_terminal_whose_program_ended_has_its_console_host_ended_once_and_no_other`
and
`two_ended_terminals_in_one_time_have_both_hosts_ended_by_one_ask_and_a_running_one_keeps_its_host`
(each expects a host ended). The helper fix covers them; their wait for the
program's end was already a condition wait.

**Proof, round 2.** The unit tests were committed before the fix (4cb8f8805)
and dispatched: run 47518938164 (attempt 1) went red on all six Helper legs,
on exactly three library tests, `a_stale_attached_answer_from_a_process_made_before_the_host_does_not_keep_it`,
`a_process_made_before_the_host_never_keeps_it` and
`a_program_attached_to_a_host_keeps_it_and_nothing_else_does` (whose older
assertion was flipped; since renamed, see round 5 above), with every other
test passing (so the tests that keep a host, `a_process_made_with_or_after_the_host_keeps_it_whatever_its_flag_bits`
among them, held under the old rule too). The rule change is ba0220f4f.
Run 47519230966 (head 379d81b8f, attempt 1) was green: every Helper job
passed (ubuntu-latest, ubuntu-24.04-arm, macos-latest, macOS builds,
windows-2025, windows-11-arm), and on both Windows jobs every step passed
from Build and Test through 'Upload the Windows helper'; `console_hosts`
10 passed, the library 265 on Windows. As in round 1, the stale pid itself
cannot be made on CI, so the rule is proved by fake answers and by the
argument above, and the Windows tests show a running terminal's host is
still kept. Not run: the app, a real stale pid, Windows 10, an elevated or
non-elevated token other than the CI runners'.

**Also in round 2.** The regression test's comment now says the 708 cause is
inferred ("most likely"). The measurement test holds its run's host
(`let _host = host_of(&run);`), as every other run-based test does, so
dropping it ends it. `flag bit 0` is no longer read by the rule; the
measurement test records what the runners answer.

**For lane L9.** `docs/remote/helper-protocol.md` section 15, the
`end-console-host` paragraph ("A terminal's console host after its program
has ended"), already carries the final rule (a process made before the host
never keeps it). L9's two new launch fields go in a different paragraph of
that section: keep this one's wording, and do not restore the earlier
sentence about a maker's pid.

**ADR-009 note for #320 (pre-stable round).** Touched: which console hosts
`end-console-host` may end (`keeps_host`, `end_one`). The rule now ends a
host that only older processes name, however they came to name it: a stale
pid, a maker's pid, or an attach from outside the terminal. What the pass
should look at: that a host whose terminal still has a program is never
ended (that program, and what it starts, is made after the host, so it keeps
it; this rests on one clock that is not stepped back between a host and its
program); that the one case given up is an older process attached from
outside the terminal; that bit 0 set for a terminal's program was read on
windows-2025 and windows-11-arm, bit 0 clear for a maker's pid and the stale
bit-0-set answers on the dev PC (build 26320) only, and none on Windows 10;
that the helper still opens each host with the same rights and nothing about
what is ended changed otherwise (name, program file, parent, time, age,
user, held handle). The mode still gives the app no power it lacked.
