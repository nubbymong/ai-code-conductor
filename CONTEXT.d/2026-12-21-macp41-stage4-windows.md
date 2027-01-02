## 2026-12-21 -- MACP41 stage 4: a Windows holder offers picture, removes the stored file once its writer has ended, and the app's Windows branch is deleted (2.1.3-beta.42, #813)

Built on feat/b42-picture-windows (from 823b1bb51, the beta.42 aggregate with stages 1 to 3). Stage 4 of "image paste and
Snap into a tab on any added machine": Windows only. Linux is exactly as it was (stages 5 and 6 are later). The helper's
Cargo version still says 0.4.0 and the docs 0.5.0; release prep sets it.

### What was built

- Helper (`helper/src/picture.rs`, `paste.rs`, `hostclip.rs`, `serve.rs`). A Windows holder offers `picture` at index 10 of
  the one capability list and no longer offers `clipboard`; `picture::OFFERED` is true on a Mac and on Windows,
  `picture::UNNAMED` on a Mac only. The upload is stored under its name in the session's `paste/` folder (as Linux's is);
  `Upload::finish_removed` checks the hash (`bad-field`), then the first bytes against the name's type (`wrong-type`, before
  any writer starts, as on a Mac), renames the file into place, runs the writer, and removes the file whatever the writer
  answered, trying again for 500 ms while the system still holds a file a writer has just closed.
- The writer is the same hidden mode as before (`__clipboard <name>`, opens the file once share-read, GDI+, CF_DIB and `PNG`
  on the holder's own window station). The holder now waits for it in 50 ms steps, and ends it and waits for it to be gone
  (500 ms) when it passes 8 s or when the holder is itself ending (`WriterGuard::stopping`, the holder's end waits for the
  writer as a Mac's does). 8 s, 500 ms and the removal's 500 ms stay inside the 10 s of the last chunk (a unit test).
- The answers are closed: `file.stored`, `wrong-type`, or `io` with a fixed text that names the clipboard (`hostclip::Failed`),
  where it was text built from the system's own words.
- A build with debug assertions passes the writer a second argument, a delay (the Mac's `AICC_PICTURE_WRITER_DELAY_MS`
  carried over), so a test can outlast the 8 s with the file held open; a release build refuses it.
- App. `hostClipboardPaste`, `HOST_CLIPBOARD_OLD_HELPER`, the driver's `hostClipboardReady`/`hostClipboardWhy` and
  `hostClipboardFrom`, `HELPER_NO_CLIPBOARD_NOTE` and its pattern are deleted. A tab takes pictures when its holder offers
  `picture`, or the older `clipboard` (a Windows holder kept from beta.30 to beta.41, served as it was: no `pictures` field,
  no `file.done`), or `wayland`; a holder that offers none says "start this tab again" where a Windows one said "press Check".
- Docs and surfaces: protocol section 15 and the capability list, threat model 3.3 (the Windows writer and the file it reads),
  ADR-032 amendment (with the ADR-009 note), the user guide and the README (what each system keeps on disk), the Machines
  paragraph of Ask Conductor's knowledge, the changelog line of the beta.42 entry (a user can see: a Windows machine keeps no
  picture, and a tab on a pre-beta.30 helper says restart tab), and the known issue "Image paste (preview)", which now names
  the Windows arm64 machine its run was on (the changelog's line had it). The ledger row that said "two rows where there are
  four" (stage 3's fragment) was already mended by e8577cbaa and is not touched here.

### Tests, red first

Two commits of tests alone (7842fc85e Rust, e498c3218 app) before the code (2f596cf08, 871159e48), pushed to a throwaway
branch (deleted) and run:

- Run 50692911430 (tests only): Helper windows-2025 and windows-11-arm red (3 unit tests of `serve.rs`: the Windows
  capability list, "no system offers clipboard", "picture is offered ... in the system's place"; cargo stops at the first
  failing binary), Test part 1, 2 and 4 on both Windows legs and Test on Ubuntu red (the TS tests are system-neutral: 5 in
  windows-paste-tab, 1 in remote-codex-paste, 2 in tab-toast-words), Helper on Linux x64, Linux arm64 and macOS green (the
  tests do not change what those systems do).
- Run 50693965711 (the same, with serve.rs and its vectors as at the tip, to reach `tests/paste.rs`): Windows x64 and arm64
  red with 10 of 13 tests of `paste.rs` failing (the host_clipboard module's seven and three cross-system ones). One of the ten,
  `every_refusal_comes_before_a_byte_and_the_connection_goes_on`, was red for the wrong reason: its 100 MiB step counted on the
  stored picture still being in the folder (see "What the runs found"). The other nine are red for the stage's reasons.
- Mutants (local, TS, against the new code): `pictureReady = conn.picture` alone (3 tests red), `pictureWhy` always set (2),
  `readsScreen` false on Windows (2), `pictures` sent to every holder (12 and more). Each guard test is red under its mutant.

### Deleted lines (design section 6, stage 4 column)

Design: 54 of `session.ts` (21 + 10 + 23), 9 of `helper-route.ts` (8 + 1), 8 of `protocol.ts`: 71. Actual, `git diff
--numstat 823b1bb51 HEAD`: `session.ts` 67 removed and 17 added, `helper-route.ts` 11 removed and 1 added, `protocol.ts` 9
removed and 5 added, `tab-toast-words.ts` 1 and 1: 87 removed, 23 added, net 64 fewer. The 54 and the 8 of `helper-route.ts`
are gone whole; the other 16 removed lines are `pictureFrom`, the paste getter and the `io` case rewritten in place. Not
deleted: `CLIPBOARD_CAP` in `protocol.ts` stays (the old-holder rule reads the name), with its docblock cut to two lines.

### What the runs found

- The first run of the code (50694973601): Helper windows-2025 and windows-11-arm red, one test, the 100 MiB step above (a
  test written wrongly in the red commit, mended in 80b7c16c5: the sparse file on Windows is MAX_HELD minus 5, Linux keeps
  minus 20); Test on Ubuntu, Test part 4 on both Windows legs red, `macp41-picture-copy.test.ts` pinned the user guide's old
  sentence (mended with the guide's new one); Test on macOS red, a 502 from github.com downloading Electron in the install,
  not a test (the run was cancelled for the two mends above, and its job is part of the next run).
- The run of the mended tip (50697271800), helper + windows_tests + posix_tests: all jobs green (Helper windows-2025 and
  windows-11-arm: lib 391 tests, `paste.rs` 13 of 13; Helper ubuntu-24.04-arm lib 423, macOS lib 420; Test on Ubuntu and
  macOS and the four parts of each Windows leg).

- The e2e run of that tip (50701217803, the same inputs and `remote_helper_e2e`): every job green but one test on one leg.
  `tests/live/remote-paste.live.ts` (real Claude Code 2.1.332 and real Codex 0.157.1, the helper built there at that ref)
  passed 8 of 8 on Windows x64 (72.4 s) and Windows arm64 (70.4 s), and on Linux x64 and Linux arm64 (8 of 8 each, about 20 s),
  and 8 of 9 on macOS arm64: test 9, the Mac account nobody signs in to, got `not-connected` where it expects `signed-out`.
  Cause, from the code and the leg's log (the paste module's own `not-connected` line, no attach for that tab): the test
  waited for `pasteStandIn`, which is set when the holder's hello is read, and put the picture at once; a picture goes only to an
  attached tab (`HelperPty.putFile`), and the attach follows the launch by some milliseconds, so a 250 ms poll can land between.
  A race in stage 3's test, hit for the first time here (stage 3's own runs passed 9 of 9 on that leg); not reproduced, since no
  live run can be made on this PC. The helper and the app code are not in that path. Mended in 7d847f755: the wait also requires
  the tab's first attach (`onRunning`).
- The e2e run of the mended tip (50706490459): every `Remote helper e2e` leg green: Windows x64 8 of 8 (50.8 s), Windows arm64
  8 of 8 (67.5 s), Linux x64 and arm64 8 of 8, macOS arm64 9 of 9 (test 9 included), macOS Intel (no real assistant there, no
  paste file). Helper (windows-2025) in that run was red once: `notice_window.rs`
  `the_closed_notice_is_dark_in_windows_dark_mode_and_light_in_light_mode` (a window's band read [09,28,82] where 111720 was
  wanted; the surface was right). Nothing in this stage touches the notice window or its test, the same helper code was green on
  Helper (windows-2025) in 50697271800 and 50701217803, and the test already carries a "needed a second paint" allowance: a test that
  passes only sometimes, found here and not mended (a hosted desktop's paint timing; there is no Windows desktop to try on
  here). It is a finding for the lane that owns the notice window, and it is not a green.

What the Windows live job shows, for each assistant, on a holder that offers `picture`: Claude Code 2.1.332 on Windows x64 and
Windows arm64: Alt+V from outside the terminal, Snap, a paste after the link was cut, and two Claude Code tabs of one account
pasting at once, each time the placeholder in the assistant's own prompt on the tab that pasted, the key pressed once, and the
model request's last picture equal, by decoded pixels, to that tab's picture and not the other tab's (tests 3 to 6). Codex 0.157.1
on both: Alt+V then Snap, each shown in its composer and carried to `/v1/responses` pixel for pixel (test 7), and a Claude Code
tab and the Codex tab at once, each with its own placeholder and its own picture (test 8). The Mac and Linux legs kept what stage
3 showed (macOS arm64 9 of 9, Linux 8 of 8 on both architectures). The file does not print the holder's capability list: the
helper is the one built at that ref (its `version` line is the crate's 0.4.0), and the offer itself is shown by the Windows
Helper jobs (`HOLDER_CAPS`, `host_clipboard::the_holder_offers_picture_in_the_systems_place_and_no_longer_clipboard`) and the app's
unit tests, not by the live file. The live file does not look in the session's folder either: that the folder is empty after a
paste is shown by `paste.rs` on the Windows runners (13 of 13 on x64 and arm64), not by a live run.

### The independent review of this stage (fix round)

- `hostclip::put` looks at the holder's stop before it starts a writer, so a holder that is ending starts none. Red first
  (run 50716680722, on Helper windows-2025 and windows-11-arm, without the check): the unit test
  `a_holder_that_is_ending_starts_no_writer`, which wants `NotStarted` and no writer.
- The holder's own end while a writer runs, and a link cut while a writer runs, had no Windows test; they have one each in
  the `host_clipboard` module (`a_holder_that_ends_while_its_writer_runs_...`, `a_link_cut_while_the_writer_runs_...`).
  The first is red with the poll's stop check removed (run 50716956406, the fix in place and that one check taken out:
  "a picture is left in the ended session's folder" on both Windows legs); the second passes and shows the next picture
  is stored on a new connection. Both runs were of throwaway branches, deleted.
- The two older Windows tests that cut a link or killed a holder after `file.stored` now assert, before the cut, what they
  can show: the folder is already empty when `file.stored` is written. The 500 ms sleep that proved nothing is gone; the
  fixed wait in `windows-paste-tab.test.ts` is named a negative check.
- Threat model and protocol section 15 say what Windows checks of the session's folders (a link, a junction or any other
  reparse point) and what it does not read (owner, access rules), and drop the "0700" and "a Linux host's checks".

### What is NOT shown

- No Windows machine of this PC ran any of it (no Rust toolchain here; the app was not run): CI is the only compile and the
  only run.
- A holder killed while its writer is still reading is not tested: only one killed (taskkill /F) after the writer had ended is
  (the folder is empty). The file of a holder killed mid-write stays until the session's folder is cleared (the design's rule,
  said in the protocol and the threat model), and is not shown to be cleared by the next picture or the session's end here.
- Windows 10 version 1809 and Windows Server 2019 hosts were not part of any run (the runners are Windows Server 2025 and
  Windows 11 Arm).
- Claude Code and Codex versions other than 2.1.332 and 0.157.1; a Windows host whose OpenSSH logon has no window station
  clipboard of its own.
- The independent spec and quality reviews, and the ADR-009 adversarial pass, are owed.

### For the ADR-009 pass (the author does not attack it)

The helper now writes a file in the session's folder on Windows and removes it itself, starts its own hidden mode, and waits
for and ends it while a link may be going away. Worth attacking: `Upload::finish_removed` (the order: hash, type, rename,
`remove_pictures_but`, writer, `remove_stored`; a path that is a link at the rename or at the removal; a name already there);
`hostclip::put` (the stop check, the polling loop, `end` then `END_WAIT`); the writer's `open_picture`; the debug-only delay argument (a release build must refuse it: the
`command` match arm is gated on `cfg!(debug_assertions)`); the closed answers (`Failed::text` holds nothing of the picture or
the machine); the app's old-holder rule (`pictureFrom`: a holder that offers `clipboard` gets no `pictures` field and no
`file.done`); `tab-toast-words` reads no helper text. Weaknesses the author saw are in the private notes, not here.

### Open

- Stages 5 and 6 (Linux behind `picture`: the stand-in and the data-control socket) and 7 (the setup guidance, #814) are not
  started. `CLIPBOARD_CAP` goes when no holder of helper 0.4.0 can be kept any more (the stage 6 column of the design).
- The helper crate says 0.4.0 where the docs say 0.5.0; release prep sets it (the review's version note stays open on
  purpose: it is a lane-wide change, not this stage's).
- A failed put (`io`, from a Windows or Mac writer, and an old Windows holder's clipboard failure) shows the hover "could
  not be sent to the session's machine" though the picture was sent (the toast words, "Image not pasted, try again", are
  right). The stage that brings the shared words (stage 10) words the `io` hover so it does not say that.
