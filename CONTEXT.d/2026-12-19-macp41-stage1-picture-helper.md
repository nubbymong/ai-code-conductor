## 2026-12-19 -- MACP41 stage 1: the helper puts a picture on a Mac's clipboard behind one request, and nothing in the app uses it yet (2.1.3-beta.42, #813)

Built on feat/b41-picture-helper (from 2.1.3-beta.40). Stage 1 of the issue "image paste and Snap into a tab on any
added machine": the helper only. The app, Windows and Linux behave exactly as they did; only a Mac holder offers the
new capability `picture`. Design record: ADR-032 (amended, "the macOS host row is built"), protocol section 15 ("The
session's picture").

### What was built

- `helper/src/picture.rs`: the four steps per system (prepare, ready, turn, deliver). Windows and Linux keep what they
  do today behind it. Mac: a look-up of the pasteboard service in the holder's own bootstrap before a byte is asked for
  (`signed-out`), a picture with no name on disk (the partial file's name is removed before the first byte), a hidden
  writer started by the holder with that open file as input and a cleared environment, which loads AppKit at run
  time (no crate, nothing linked) and writes `public.png` or `public.jpeg` for this computer only.
- One capability list for every system, the system's own at index 10 (was three lists). Launch field `pictures`
  (`programs`, `programs-path`, `clipboard`); `file.done` read by every holder; closed answers `signed-out`,
  `no-reader` (carries a closed `why`: `path-too-long`, `not-private`, `in-the-way`, `io`) and `wrong-type`.
- The account's turn: a non-waiting lock on the run folder (fallback `picture.lock` in it), 30 s after
  `file.stored` unless `file.done` ends it, kept by the helper, never by the app.
- Shared examples in `helper/fixtures/local.json` ("picture"), read by `helper/tests/fixtures.rs` and by
  `tests/unit/main/session-helper-protocol.test.ts`. TS side: `PICTURE_CAP` and its words in `protocol.ts` only.
- The existing paste tests now send real PNG and JPEG files (Windows decodes any picture whose first bytes name its
  type, which random bytes could not stand in for); on a Mac their claim is "stored, and the folder is empty".
  `tests/live/remote-helper-device.live.ts` (the PH1 paste test) got the same, Linux and Windows claims word for word.

### The three recheck items

1. The turn is never freed while a writer this holder started is alive (`WriterGuard`; the holder's end stops and
   waits for writers first), and the writer checks that its parent is still that holder just before it writes. Tests:
   `mac::a_link_cut_during_a_slow_writer_does_not_free_the_turn_under_it`,
   `mac::a_holder_killed_during_a_slow_writer_leaves_a_writer_that_writes_nothing`, and the unit test
   `the_turn_is_never_freed_while_a_writer_this_holder_started_is_alive`.
2. A second put of the same session that fails gives back the earlier end time; a stored one starts a new 30 s.
   Tests: `mac::a_refused_retry_after_a_picture_that_may_not_have_shown_gives_back_the_earlier_end` and the unit tests
   `the_same_session_may_take_the_turn_again_and_a_refused_retry_gives_back_the_earlier_end`,
   `a_failed_retry_after_the_earlier_end_has_passed_frees_the_turn`.
3. `no-reader` carries a closed `why`. Shown at the fixtures and unit level only: nothing emits it yet, since
   `prepare` returns nothing in this stage (Windows and Linux keep their own preparation until their stage).

### What the runs showed (hosted runners, GitHub Actions on this branch)

- Red first: on the tests-only commit all six Helper jobs failed (run 50536577235, on a throwaway branch, deleted after;
  the first error: the unsafe-notes test cannot read `helper/src/picture.rs`, which the tests list and the commit lacked).
  Locally the five new TS tests in session-helper-protocol.test.ts failed before `protocol.ts` had the exports.
- First build of the code: run 50529483612 compiled everywhere and found one wrong test (a byte past size that was
  not past it) and the Windows vectors gap (no Windows-shaped launch examples). Run 50530107372: Windows found that the
  tests' "pictures" were not decodable (GDI+ refused them), so the tests got real files. Run 50531728930: one test
  still sent a size of 10. Run 50532634007: all six Helper jobs green. Run 50534364707 (helper and e2e): the six Helper
  jobs and all six Remote helper e2e legs green.
- Mac, macos-26-arm64 (the aarch64 and the x86_64-target legs): 407 library tests and 17 paste tests passed, 11 of them
  the Mac tests (95.03 s and 98.93 s for the paste test binary). The pasteboard read back the same bytes the app sent
  (PNG and JPEG), the folder stayed empty, two holders got `busy` and the turn freed at its end, a closed link did not
  free it, a killed holder did, `file.done` counted from the sender only.
- Lock on a folder: the runner allowed it on both architectures. The lock was taken on the folder itself ("Folder")
  in the unit test, and the real holders made no `picture.lock` (annotations "picture turn" on the Helper jobs of run
  50532634007). The fallback was exercised by forcing it (`How::FileOnly`), passing on the Mac legs.
- The writer started from `hold`, after its link was gone, put the picture on the pasteboard
  (`mac::hold_starts_the_writer_after_its_link_is_gone_and_the_same_bytes_are_on_the_pasteboard`). Over ssh, the PH1
  paste test passed on the macos-arm64 (macos-26) and macos-x64 (macos-15) legs of Remote helper e2e (36.5 s and 37.0 s),
  Linux legs too (32.9 s on linux-x64) with their own claims unchanged.
- Local: typecheck clean; 46 session-helper, architecture and meta test files (1357 tests) and the helper script
  tests pass; two tests that pinned "three lists" now pin one.

### What is NOT shown

- `signed-out` for a Mac with nobody signed in at its desktop: the runners always have one. The test uses a debug-only
  override of the look-up's name; the real case is for the second-account leg of a later stage.
- The fallback lock file on a real Mac that refuses a lock on a folder: no runner did, so it ran only when forced.
- The lock's kind on the Intel macOS 15 e2e leg (the unit annotation came from the macos-26 image, both targets).
- `no-reader` from a real launch, `pictures` acted on by anything, Windows and Linux behind `picture`, the app's use of
  the capability or of `file.done`: stage 2 and later.
- No helper version bump: Cargo.toml still says 0.4.0 while this feature's docs and comments say 0.5.0.
- The ADR-009 adversarial pass is still to run before merge. The independent review of this stage is answered below.

### The independent review of this stage, and what closed each point

- The turn is settled after `file.stored` is written, not before: a link cut while the writer ran now ends the turn
  with the writer (`Ticket::failed`) instead of keeping it a whole turn. Test: `mac::a_link_cut_during_a_slow_writer_does_not_free_the_turn_under_it`
  (its first version failed on a Mac runner, 7.8 s kept after the cut), and the unit tests `a_delivered_picture_keeps_the_turn_only_once_its_answer_is_written`
  and `a_delivered_picture_whose_ticket_is_let_go_ends_the_turn_as_a_failed_answer`.
- The file lock is taken only where the system refuses a lock on the folder; a folder that changed meanwhile is tried
  again, then `io`, and the file lock checks the folder again after its lock (4 tests in `picture::tests::turns`).
- A writer that fails is answered `signed-out` when the pasteboard service is gone by then, else `io` with its fixed text
  (`delivery_for`, 2 unit tests).
- The two slow-writer tests wait for the writer process by its parent (helpers `writer_of`, `the_writer_of`), not by a fixed sleep.
- ADR-032 carries the ruling on the no-desktop case with its five reasons and the probe runs; the threat model has the
  Mac writer and the turn; the protocol and the ADR say the key window is 15 to 30 s.
- Small: `Turn::take` lost its unused clock, `SYSTEM_CAP` names macOS (a build for any other system stops at compile
  time), the module note says one call or one short run of them and points to ADR-032.
