## 2026-12-22 -- Six more tests that pass only sometimes (2.1.3-beta.42, #833, #835, #837, #839, #840, #842, FLAKE42 PR 2)

Each was taken to its cause, with a red commit that fails on the old code every time and a fix commit after it. No commit adds a retry, a raised bound,
a longer limit, a skip or a loosened assertion. Two of the six are faults a user can meet (#833, #835) and have a line under 2.1.3-beta.42.

**#833 (a tab's end answered while its record was still there).** `serve.rs` `carry_out_end` told the connections the session had ended and removed the
store record after that. The app removes the tab's session folder as soon as it hears, and `unsession` keeps a folder whose holder still has a record, so
the folder could stay on the machine until the next Check. The record now goes first, then the answers. Two tests in `helper/tests/until_ended.rs` hold the
store's lock across an end; both ran red on the six helper jobs.
How much later an end can answer: the removal takes the store's lock. A list and a holder's record write hold it for milliseconds, and a holder starting
over an existing record of its own session for as long as its probe takes (a few seconds at the most). Behind a lock that stays held, the holder waits
`LOCK_WAIT` (10 s), removes the record without it, and answers. The app's own limit for a reply is also 10 s (`REPLY_TIMEOUT_MS`), so in that one case
the app gives up just before the answer: it says the helper did not answer the end, and pressing End again finds the holder gone. Whatever waits for the
end (End on the Machines page, a restart of the tab) shows ending for that long. No retry hides it.

**#835 (the hook's two seconds did not count the time its process took to start).** `hook.rs` counted `DEADLINE` from its own first line. The hook mode
now counts it from the process's birth, as Windows and macOS say it (`pids::started_ms`), and never leaves less than 500 ms from where it stands, so a
slow start still gets a reply through. A birth that cannot be read (Linux and other Unix), that is after now, or that is more than 60 s old is not
believed: two seconds from the start of the run, as before. `DEADLINE` and `HOOK_BOUND` are unchanged, and the status mode counts as before.

**#837 (the insights report's start was waited for by a poll of one second).** The steps before the report's terminal read and write real files in the
test's folders, and `vi.waitFor` gave them its own 1 s. The waits now settle on the start itself (the spawn, the holder taking the hold) and fail at once
if the report ends first. How long those steps took on the slow runner was not measured.

**#839 (the v1 migration case ran out of its 15 s once on Windows).** Measured on the runners before mending: of 2.17 s on windows-2025, seeding the old
database took 1.87 s, one commit a statement (17), and the same seed in one transaction 0.14 s; opening it, the thing the case is about, took 0.19 s. The
test now seeds in one commit and counts that it did. The product opens an old database as before. The failed run took 35.8 s on a disk that was slow
for the whole file; this removes what the measurement showed, and cannot show that nothing else stalled that day. The counting case was not run red on a
runner (it is a native test, and reads SQLite's own change counter).

**#840 (a start on Windows stopped at its first Escape press).** A key press that never reached the page failed the start, and why it did not is still
not known. The start needs none: at every start of one Snap e2e run nothing that Escape closes stood over the shell (the Resume card and the onboarding
pages did, and neither closes on Escape). A start now presses no key; if a first-run surface does stand, its own button is pressed from inside the page
(`tests/e2e/helpers/boot-surfaces.ts`). The stall study (`escape-stall-stress.spec.ts`) asks for the presses (`pressEscape`). The first-launch Escape loops
of `logs-page` and `agent-tools` went with them. A spec's own key presses can still meet the same fault.

**#842 (a relay test opened a tool stream before the attach was over).** The test's `attach()` returned at the reply, which the holder sends before the
connection takes tool streams. It now sends a ping and waits for the answer, which the holder gives after the attach is done. A test only; the holder is
not changed. A second test keeps what a relay gets before then: refused, or kept and given on.

**What FLAKE42 PR 1 left:** looked at again, nothing to do (the guard's failing branch has its test, both lock wrappers follow their `try_lock` at once,
`logs-follow.test.tsx` checks its own copy).

**Left open.** Three specs that are not run by CI (`codex-settings-section`, `github-oauth-ui`, `github-panel`) keep their own first-launch Escape loops.
Whether the removal of one record should wait less than `LOCK_WAIT`, so that it cannot meet the app's own limit, is the main session's to decide.

**For the ADR-009 pass at the release candidate.** `helper/src/serve.rs` (`carry_out_end`, the order only) and `helper/src/hook.rs` (`run`, `budget`,
`born`). Nothing new is read as input and no output changed. To try: a hook whose birth is made to look old (the birth is the system's for the hook's own
process; a clock moved forward can cut the wait to 500 ms and no less, a clock moved back or more than 60 s forward leaves two seconds); an end asked while
another program of the same user holds the store's lock (the answer comes up to 10 s later).
