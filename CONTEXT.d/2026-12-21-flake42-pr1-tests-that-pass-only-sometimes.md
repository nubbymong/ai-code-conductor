## 2026-12-21 -- Five tests that pass only sometimes (2.1.3-beta.42, #832, #833, #834, #835, #836, FLAKE42 PR 1)

A test that passes only sometimes is a finding. Each item below was taken to its cause. Three are mended (#834, #832, #836), each with a red commit that
fails on the old code every time and a fix commit after it. #835 is left as it is: the evidence says its overshoot is the runner's own start-up, and for
that case the plan is to change no bound. #833 is not mended in this PR: its mend is a change to the order of the holder's end, in Rust, which the plan
allows; it is taken out of this PR and carried by the next PR of the lane, so that its red and its measured answer delay are its own (the reason is written
under it). No commit adds a wait, a retry, a raised bound, a skip or a loosened assertion.

**#834 (helper, the picture turn).** `Turn::held()` says false once the lock is cleared from the state (`free_if_due`), and clearing it only closed the
holder's descriptor. The system's lock belongs to the open file description, not to the descriptor: a child forked by another thread of the helper (a
session start, `pty/unix.rs`, spawns with `pre_exec`, so by fork) holds a copy of every descriptor until its exec, and the lock stayed taken that long after
`held()` read false. A second `take` then got `busy` at the moment the first turn had just ended. `Lock` now has a `Drop` that calls `unlock` (LOCK_UN)
before the descriptor closes, which frees the description for every copy at once. The red keeps a duplicate of the lock's descriptor open across the
release (a test-only seam, for the folder lock and the file lock). That red was not run red: there is no cargo on this PC, and no CI run was made on the red
commit. It fails on the old code every time by construction (`flock(2)`: a lock lasts while any descriptor of its open file description is open), and
the helper jobs ran it green on the fixed tip (ubuntu, ubuntu-arm, macOS, macOS x86-64). The picture turn is the image paste of #813, which is the headline
of the beta.42 entry, so no line of its own is owed. `helper/src/picture.rs` goes into the ADR-009 pass at the release candidate: a lock is now given
back by name when it is dropped.
A lock taken and then refused (the folder changed under it) goes through the same `Drop` now: it is a `Lock` from the moment the system gives it. Its red
(the test seam hands out what was locked, and a copy of that descriptor is kept across the refusal) was not run red either, by construction as above.

**#832 (attach-only, `tests/unit/remote-helper/attach-only.test.ts`).** The proof waited for the standing and then asserted the exit at once. The standing
is stamped synchronously in `RemoteHelperPty.noSession` and the exit is the notice terminal's own zero-delay timer (`NoticePty`), a later task. That is the
product's order, and no reader of the standing acts as if the exit were there (`pressRemoteTab`, `tabsStanding`, the renderer's reach stores): the standing
is kept after the exit until the tab is forgotten or restarted. So the test waits for the exit, then checks that the standing is still the one that ended the
start. The red holds that timer back with a spy, armed once the tab stands.
The fixed 100 ms wait the file kept after the first tab's kill now waits for that tab's exit and for the holder to have no attached connection.

**#836 (renderer unit tests).** The test 'a PLAN pins the pointer to BROWSE' in `canvas-xray-pane.test.tsx` rendered the pane twice and kept one root, so the
first pane stayed mounted with its waiting part's moments registered with the one timer; a file that ends before the 5 s moment lets the timer fire into a
torn-down page ("window is not defined"). Each test file runs in a process of its own, so the file named in the error was the one that leaked.
`waitDeadlinesLeft()` (a reading for tests, in `components/ui/Waiting.tsx`) and a teardown check in that file fail at the test that leaves a part mounted;
the file now keeps every pane a test mounts and its teardown unmounts them all (that test still mounts a second pane over its first);
`tests/helpers/waiting-guard.ts` (a setup file) fails any renderer test file that ends with a moment still
registered, read on the copy of `Waiting.tsx` an import gets when the file ends. One limit: a file that calls `vi.resetModules()` gets a fresh copy, so
what it left on the earlier copy is not read; of the six jsdom files that reset, two mount a waiting part: the guard's own test, which shows this limit, and
`logs-follow.test.tsx`, which now checks its own copy in an afterEach (`waitDeadlinesLeft`). The guard cannot take the first copy at the start of every file:
importing `Waiting.tsx` imports `lib/windowMotion.ts`, which starts the window's focus, blur, page-show, visibility and focus-in listeners as it loads (each
event sets a settle timer), and four files that count timers or watch `setTimeout` (`earlier-agents`, `keep-running-rows`, `remote-resumable-section`,
`statuses-step`) failed on it in the Windows unit parts and the Linux and macOS unit jobs; that was tried and taken back. The guard's check is a function of its own
(`assertNoWaitingLeft`), with a test for its failing branch.
The 209 renderer test files whose imports reach `Waiting.tsx` (209 with `vi.mock`, `vi.doMock`, `importActual` and `require` paths counted, 197 by `import`,
`export` and `import()` alone), named and run in batches of 25, pass with it on. The product's timer is not changed.

**#835 (helper hook mode, macOS under Rosetta): not changed.** `hook::run` stamps its 2 s deadline as its first line and waits for it on the main thread
alone, in `recv_timeout` steps of at most 100 ms, whatever the worker is doing; the worker's read of standard input is cut at the same deadline, and nothing
before `run` in `main` does more than read the environment. So the process's own time from `run` is 2 s plus the scheduler's lateness. The failing run
measured 2.64 s from before the spawn, on the x86-64 helper run under Rosetta on an arm64 runner (the job's own step name), where the start before `main` and
the end after it belong to the translator and the runner. `HOOK_BOUND` and `DEADLINE` are kept. Open for the main session: whether the deadline should
count from the process's birth (its start time is known, `pids.rs`), at the cost of a shorter window for the event on a slow start.

**#833 (device check, two tabs): not changed.** A tab's own end removes its session folder with one `unsession` once the holder has answered `term.end`
(`session.ts` `ending()`, `removeFolder`). The holder answers before it drops its record (`serve.rs` `carry_out_end`: `say_ended`, then `store::remove`), and
`unsession` keeps a folder whose holder still has a record (`held`; the next Check takes it). End (`endKept`) asks again after `held`
(`END_FOLDER_RETRY_MS`); the tab's own end does not, by design (`end-folder-held.test.ts`). By the code this is not only a test fault: a removal that
arrives before the record is dropped leaves a user's session folder on their machine until the next Check. The folder is also left when the removal is
refused for a reason other than `held`, or when its own ssh run fails: `removeFolder` logs either at once. Where the removal runs and is refused only as
`held`, that order is what the code shows for it, and the live case then waits 10 s for something that only a later Check does. That this is what the
failed run met is not proven: its log holds no line from the app, so "the folder was not removed (its holder still runs)" was not seen. The mend
is the record dropped before the answer (`carry_out_end`: `store::remove`, then `say_ended`), a change to the holder's order in Rust that the plan allows.
It is not made in this PR: its red has to hold the store's lock across the end and watch for the answer, and the answer can then wait behind a scan of the
store (up to `LOCK_WAIT`, 10 s), a delay that has to be measured and stated before it ships. The lane's next PR carries it, with its red run on CI. A retry
in the app for the tab's own end is not the mend: it would hide the order, not mend it. The live case is left as it is.
