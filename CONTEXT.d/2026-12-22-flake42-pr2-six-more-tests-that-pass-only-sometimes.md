## 2026-12-22 -- Six more tests that pass only sometimes (2.1.3-beta.42, #833, #835, #837, #839, #840, #842, FLAKE42 PR 2)

No commit adds a retry, a raised bound, a longer limit, a skip or a loosened assertion. Two of the six are faults a user can meet (#833, #835) and have
a line under 2.1.3-beta.42. They are not all understood to the same depth: #833, #835 and #842 have a cause read from the code; #839 has a measured
cost in the test's own seeding beside a stall of the runner that nothing here mends; #837 and #840 had the race taken out without the slow step or the
lost key being explained.

**#833 (a tab's end answered while its record was still there).** `serve.rs` `carry_out_end` told the connections the session had ended and removed the
store record after that. The app removes the tab's session folder as soon as it hears, and `unsession` keeps a folder whose holder still has a record, so
the folder could stay on the machine until the next Check. The record now goes first, then the answers. Tests in `helper/tests/until_ended.rs` hold the
store's lock across an end; a second `term.end` that comes meanwhile is answered once, like the first.
How much later an end can answer: the removal takes the store's lock. A list and a holder's record write hold it for milliseconds, and a holder starting
over an existing record of its own session for as long as its probe takes (a few seconds at the most). Behind a lock that stays held, the removal waits
5 s (`END_LOCK_WAIT`; every other use of the lock keeps 10 s but the write back below), removes the record without it, and answers. On macOS and Linux a
holder writing its record back after its socket file was taken holds the record while it waits for the same lock, and an end asked then waits for that
first; that write back now waits at most 4 s (`WRITE_BACK_LOCK_WAIT`), so the two waits stay inside the 10 s the app gives a reply (`REPLY_TIMEOUT_MS`).
Those sums count the lock only. The end's other waits come before it and are on top of it (up to 2 s for a picture writer, 2 s of grace for a program
that ignores the hang-up, up to 6 s for output an attached connection does not read), so with such waits and a lock held all along an end can still pass
10 s. No retry hides any of it. A second `term.end` is sent by its test once the first is in the removal, which a build with debug assertions signs by
making the file `AICC_HELPER_END_SIGN` names.

**#835 (the hook's two seconds did not count the time its process took to start).** `hook.rs` counted `DEADLINE` from its own first line. The hook mode
now counts it from the process's birth, as Windows and macOS say it (`pids::started_ms`), and never leaves less than 500 ms from where it stands, so a
slow start still gets a reply through. A birth that cannot be read (Linux and other Unix), that is after now, or that is more than 60 s old is not
believed: two seconds from the start of the run, as before. The budget is worked out before the instant it counts from is read (`deadline_from`), and a
test pins that order; that `run` calls it is covered by reading only. `DEADLINE` and `HOOK_BOUND` are unchanged, and the status mode counts as before.

**#837 (the insights report's start was waited for by a poll of one second).** The steps before the report's terminal read and write real files in the
test's folders, and `vi.waitFor` gave them its own 1 s. The waits now settle on the start itself (the spawn, the holder taking the hold) and fail at once
if the report ends first. How long those steps took on the slow runner was not measured.

**#839 (the v1 migration case ran out of its 15 s once on Windows).** Measured on the runners before mending: of 2.17 s on windows-2025, seeding the old
database took 1.87 s, one commit a statement (17), and the same seed in one transaction 0.14 s; opening it, the thing the case is about, took 0.19 s. The
test now seeds in one commit and counts that it did. The product opens an old database as before. In the run that failed, the file's earlier cases took
their usual 1.0 to 1.9 s, then "an empty v1 database needs no rebuild" took 10.8 s and the case itself 35.8 s. In the same stretch a logs clean-up case
took 46.0 s and `tokenomics-worker-watch` 48.1 s (6.4 s on the measuring run), and no test file finished between 18:50:52 and 18:51:38 UTC: three files
that write to disk all but stopped together. One commit takes away most of the case's flushes; it does not mend a runner that stops. The counting case
was not run red on a runner (it is a native test, and reads SQLite's own change counter).

**#840 (a start on Windows stopped at its first Escape press).** A key press that never reached the page failed the start, and why it did not is still
not known. The start needs none: at every start of one Snap e2e run nothing that Escape closes stood over the shell (the Resume card and the onboarding
pages did, and neither closes on Escape). A start now presses no key; if a first-run surface stands when the shell has drawn, its own button is pressed
from inside the page (`tests/e2e/helpers/boot-surfaces.ts`); one that comes up later is not met. The stall study (`escape-stall-stress.spec.ts`) asks for
the presses (`pressEscape`). Every spec's own loop of Escape presses after its start went too (`logs-page`, `agent-tools`, `title-bar-statuses`,
`sentinel-v4`, `codex-settings-section`, `github-oauth-ui`, `github-panel`), and a unit test keeps such a loop out of `tests/e2e`. A spec's own single key
presses can still meet the same fault, and one of them may now be a run's first key.

**#842 (a relay test opened a tool stream before the attach was over).** The test's `attach()` returned at the reply, which the holder sends before the
connection takes tool streams. It now sends a ping and waits for the answer, which the holder gives after the attach is done. A second test keeps what a
relay gets before then: refused, or kept and given on. Both hold the attach open at a gate, not by the size of a replay: a build of the holder with debug
assertions waits, after the attach's reply and replay, while the file `AICC_HELPER_ATTACH_GATE` names is there (30 s at the most). A release build does
nothing, so what a user runs is unchanged.

**What FLAKE42 PR 1 left:** looked at again, nothing to do (the guard's failing branch has its test, both lock wrappers follow their `try_lock` at once,
`logs-follow.test.tsx` checks its own copy).

**For the ADR-009 pass at the release candidate.** `helper/src/serve.rs` (`carry_out_end`: the order, the 5 s wait and `debug_end_sign`;
`restore_record`: the 4 s wait; `attach`: the call of `debug_attach_gate`), `helper/src/store.rs` (`lock_within`, `remove_within`) and
`helper/src/hook.rs` (`run`, `deadline_from`, `budget`, `born`). The two new variables are read by a build with debug assertions only, and a release
build takes no new input from outside. The hook mode now reads its own process's birth from the system, and the `spent` number it sends counts from that
birth on Windows and macOS. To try: a hook whose birth is made to look old (the birth is the system's for the hook's own process; a wall clock moved
between birth and read can cut the wait to 500 ms and no less, or leave two seconds); an end asked while another program of the same user holds the
store's lock (the answer comes up to 5 s later, and up to 4 s more behind a record being written back); a release build started with
`AICC_HELPER_ATTACH_GATE` naming a file that exists (an attach must not wait), or with `AICC_HELPER_END_SIGN` naming one (no file may appear).
