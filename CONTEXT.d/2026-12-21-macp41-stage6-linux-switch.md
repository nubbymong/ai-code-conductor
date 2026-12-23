## 2026-12-21 -- MACP41 stage 6: Linux switched over, the holder offers picture and the app writes no script (2.1.3-beta.42, #813)

Built on feat/b42-picture-linux-switch (from f5c4aba5c, the beta.42 aggregate with stages 1 to 5 and 7). Stage 6 of "image paste and
Snap into a tab on any added machine". A Linux holder now offers `picture` (in the place of `wayland`), the app sends `pictures` to it
by what it offers, and the app's own Linux writer is deleted: the stand-in scripts, the socket's side of it, their kept-session reads
and the launch fields that asked. Mac and Windows parts, and stages 8 to 10, are untouched. The helper crate still says 0.4.0
(release prep sets 0.5.0).

### Differences a Linux tab now shows against a local one (the owner's rule: remote must match local; a difference is a finding)

- A Codex session on a Linux machine, with a holder of this build, when Codex shows no `[Image #N]` in time: the hint is now the route's
  one line ("the session did not show it, press Alt+V in the session"), as on a Mac or a Windows machine, and no longer the
  Linux-only line about a command Codex is running that may be reading the clipboard. That cause is still real on Linux (the socket
  serves one reader at a time) and the line is now gone for a holder of this build; it stays for a holder kept from beta.25 to
  beta.41 (design 2.2: `wrong-type` replaces the special case). Pinned by `remote-codex-paste.test.ts` (both lines) and
  `paste-helper-route.test.ts`. The hint itself is not mended (the design says so, and the route knows no system); the cause now lives in
  the Known issue for this case and in the protocol notes (fix round, finding 1 below).
- A Linux session the machine kept from 2.1.3-beta.21 to beta.24 (a holder that offers none of picture, clipboard and wayland) used to
  take pictures through the stand-in the app had written and read at the attach; it now says "Image paste not available here, restart
  tab", as an old Mac or Windows holder does (design section 5). One from beta.25 to beta.41 goes on as it was (PNG only for Codex).
  Pinned by `linux-picture-tab.test.ts` and `remote-paste-tab.test.ts`.
- A kept session whose own scripts or socket were never made (older than the code that makes them) now meets "Image not shown" after
  10 s, not "not available" at once: the app no longer reads the host for them (design section 5, "one small loss").
- A Codex picture whose PNG is over 20 MiB still says "Image too large" (the app sends no JPEG to a socket reader on a holder kept
  from before; a holder of this build refuses the `.jpg` `wrong-type` before a byte and the route says the same words). No change
  a user sees.
- A Mac's launch text now carries the session's `bin` as an argument and the same guarded PATH step as Linux (the app asks nothing
  of the system); a Mac holder makes no `bin`, so the step does nothing there. Nothing a user sees.

### What was built

- Helper (`helper/src/serve.rs`, `paste.rs`, `picture.rs`, `fixtures/local.json`): a Linux holder offers `picture` and no longer
  `wayland` (the capability list is the same 15, index 10); `picture::KEEPS` (Linux) keeps the stored file in `paste/` for the scripts
  and the socket; `Upload::finish_kept` checks the first bytes against the name's type before the file is kept (`wrong-type`); a
  session whose launch said `clipboard` refuses a `.jpg` name `wrong-type` before a byte; a session that could not be given pictures
  refuses `file.put` `no-reader` with its closed word (stage 5's `picture_why`, now read on Linux). A launch's `wayland` member is
  still read by the holder (an app of before sends it; `helper/tests/wayland.rs` pins it) and the app sends none.
- App: `session.ts` (-262 +116), `scripts.ts` (-103 +18), `helper-pty.ts`, `protocol.ts`, `helper-route.ts`, `types.ts`,
  `scripts-windows.ts`, both `remote-launch.ts`, `index.ts`. Gone: the `standin` and `wlsock` fixed scripts and the `files` value for
  the stand-in, the `clipStandIn` and `wayland` fields of a provider's launch, `clipStandInFolder`, `asksWayland`, `launchWayland`,
  `waylandLaunched`, `readKeptStandIn`, `readKeptWayland`, `WAYLAND_ANSWERS`, `readWaylandAnswer`, `WAYLAND_SET_ENV_RE`, the Windows
  "later" answers (`WINDOWS_LATER` is empty), the socket's own sentences. New: `pictures` in `LaunchSpec` (checked by `checkLaunch`),
  `pictureBinFolder`, the guarded wrapper texts, `PICTURE_NO_ASK` (a launch whose environment names `WAYLAND_DISPLAY` or
  `DBUS_SESSION_BUS_ADDRESS` asks for no reader and says so; on every system, asked of none).
- A tab takes pictures when its holder offers `picture`, `clipboard` or `wayland`; `pngOnly` is a Codex tab on a holder that offers
  `wayland` and neither of the others. No `file.done` goes to a holder that does not offer `picture`.
- The launch texts that changed (each gained the guard and nothing else; the guard is `[ -d x ] && [ ! -L x ]` from the fix round below,
  `[ -d x ]` alone before it): the sh family's `-c` wrapper (`CLIP_STAND_IN_WRAPPER`:
  `if [ -d "$1" ] && [ ! -L "$1" ]; then PATH="$1${PATH:+:$PATH}"; export PATH; fi; shift; exec "$0" "$@"`); the post-connect wrapper's case arm;
  the other-login-shell wrapper (the same text, run by the machine's `/bin/sh`); fish and csh (the hand-over's tail); the shell the
  command opened (`opensCliStart`); under tmux the step first, then the form. A login shell outside the sh family with no command
  runs no text: the launch says `programs-path` and the holder puts `bin` first. The PTY's environment no longer carries a PATH the
  app changed.
- Docs: protocol section 15 (the stand-in, the socket's app side, the picture request and its Linux part, the timing table), the
  threat model (the last bullet of 3.3 and the stand-in and socket bullets), ADR-032's stage 6 amendment with the ADR-009 note,
  one changelog line and the Feature Guide's Linux lines (both name beta.42). No tips or user-guide change: they name no app script.
  Lines 419 to 423 of `app-knowledge.ts` are about this computer's own clipboard programs, not the app's scripts: not touched.

### One owner for `bin` (ruling 1)

`bin` goes with the session's folder, removed by the app's `unsession` as before. The holder's end removes `paste/` only. The device
check (`remote-helper-device.live.ts`) waits for `paste/` to go and for the folder to go by `unsession`; `standin.rs` pins that the
holder's end leaves `bin`.

### Stage 5's six differences, as they landed (the holder's way is the only way now)

1. A script moved over a file or a link at `bin/<tool>`: the holder replaces a plain file or a link (never writes through one) and
   leaves a folder, a socket, a pipe or a device and says `in-the-way`; the tab then says, in the one set of words, that the session
   could not be given pictures because something is in the way. Pinned: `helper/tests/standin.rs` (the in-the-way cases), and
   `linux-picture-tab.test.ts` (each word of `PICTURE_NO_READER_WHYS` reaches the tab).
2. A colon in the session's folder: the holder refuses it for both readers; the session still starts (no `bin` argument, the plain
   wrapper), without pictures, and the tab says the session could not be set up for pictures (`io`). Pinned: `picture-launch-forms.test.ts`
   (folder with a colon: starts, plain text), `picture-bin-real-shell.test.ts` (CI only: real shells, folder there, missing, colon),
   `standin.rs` (`dev:ice` gives `no-reader`, why `io`).
3. A name the scripts cannot hold is `io`: no word of its own; the hover says the general line. Same tests as 2.
4. A relative or empty PATH entry: the holder passes over it and uses the next absolute entry, where the app's `command -v` stopped and
   dropped `--real`. A user sees nothing; the real tool is named when there is one. Pinned: `standin.rs` (the real-tool test).
5. The real tool is found on the holder's own PATH, not the app's files-exec PATH. A user sees nothing; the device check's
   `holder-standin` reading names what each side found on the host.
6. The holder's end removes `paste/`, not `bin/`: nothing a user sees (see the one-owner note).
The seventh (write order with a folder at `wl-paste`'s place): neither script is written; `standin.rs` pins it.

### Deleted lines, against the design's section 6 (397 for stage 6)

`git diff --numstat f5c4aba5c HEAD` for the listed files, deleted / added, taken at the lane tip after the fix round (the fix round added
2 comment lines to `session.ts`): `session.ts` 262/116 (design 206), `scripts.ts` 103/18
(90), `helper-route.ts` 8/9 (12), `protocol.ts` 26/15 (22), `helper-pty.ts` 38/3 (27), `types.ts` 23/8 (17), `scripts-windows.ts` 5/4 (14), both
`remote-launch.ts` 16/17 (9), plus `index.ts` 6/8 (not in the design's table): 481 deleted, 190 added over the listed files, net 291
fewer, against the design's 397 deleted at beta.40's tip. The gross number is higher than the design's because rewritten lines count
on both sides and the design counted ranges at beta.40, before stages 2 to 5 moved them; `scripts-windows.ts` is lower because stage 4
had already taken the Windows words that the range included. Tests: three files deleted (`clip-stand-in.test.ts`,
`clip-stand-in-fixture.test.ts`, `clip-stand-in-sh.test.ts`, 1,094 lines), eight new or reshaped test files.

### Tests, red first

Four commits of tests before the code (each on the base, red by assertion): 6df49056e `picture-launch-forms.test.ts` (every launch form
of section 6 with the folder there, missing and under a colon, and under tmux), 78c400d1b `picture-bin-real-shell.test.ts` (CI only,
real shells), 0206fc531 `linux-picture-tab.test.ts` (a Linux tab asks for `screen` still, a holder that offers `picture` gets `pictures`
and the app writes no script, an old holder gets the PNG only, no-reader and not-available in section 7's words), 4ad97893f the Rust
tests (`standin.rs`, `wayland.rs`, `fixtures.rs`, the lib tests in `serve.rs`) and `session-helper-protocol.test.ts`. The Rust red was
proved on throwaway branches, since deleted:

- Run 50856093119 (the red commit alone; helper and posix_tests): every Helper job red; ubuntu: lib `422 passed; 3 failed`, the
  three by assertion (`hooks_is_offered_and_an_ack_of_it_allows_hook_events`,
  `picture_is_offered_on_every_system_in_its_place_and_an_ack_of_it_changes_nothing`,
  `wayland_is_offered_by_no_system_any_more_and_an_ack_of_it_is_refused`: "a holder still offers wayland").
- Run 50857611811 (the lib's `serve.rs` tests restored to the base): lib 425 passed, then `tests/fixtures.rs`
  `the_picture_vectors_read_as_the_fixtures_say` red by assertion (35 tests, 34 passed).
- Run 50862416089 (the same with `fixtures.rs` restored too): `tests/standin.rs` 23 passed and 4 failed by assertion, the four that
  say the new rule (`a_linux_holder_offers_picture_and_not_wayland_and_a_launch_that_names_programs_makes_the_scripts_that_serve_the_sessions_picture`,
  `a_linux_picture_stays_for_its_reader_the_next_replaces_it_and_bytes_that_do_not_begin_as_their_type_are_wrong_type`,
  `a_clipboard_session_refuses_a_jpeg_before_a_byte_and_still_takes_a_png`,
  `a_session_that_could_not_be_given_pictures_refuses_the_put_no_reader_with_its_why_and_one_that_asked_for_none_takes_it`). Cargo
  stops at the first failing target, so `tests/wayland.rs` (its line that now expects `picture` at hello) was not reached in any red
  run; it is green in the run below and was not seen red.
- `helper/tests/paste.rs` was not changed (its read-back and device check already send real pictures); nothing was loosened.
- Last commit before the record: the section 8 search, `picture-reads-no-system.test.ts`: only the two key-table lines
  (`providers/claude/remote-launch.ts`, `providers/codex/remote-launch.ts` `codexImagePasteKey`) read a machine's system on a line
  that names a picture, in the remote helper, the session helper, the provider packages, the route's file and the shared words;
  proved to find a planted line; and `helper-route.ts` and `helper-pty.ts` carry no system word at all. The ledger settlement
  (below) follows it as its own commit, as the ruling for the WP1 ledger asks.

### What ran, with numbers

- This PC: `npm run typecheck` clean; vitest, one run at a time with two workers, the non-quarantined files of `tests/unit/remote-helper`
  (154 files, 3,979 tests), the 150 other unit files that import a changed module plus `tests/unit/meta` and `tests/unit/architecture`
  (4,980 tests, 3 skipped), the 79 release-copy and app-knowledge files (1,914 tests), and `tests/wp1/legacy-codex-gate.test.ts`
  alone (8): all green. No quarantined file was run here (they run on CI): `picture-bin-real-shell`, `post-connect-login-shells-real`,
  `post-connect-opens-real-shell` were edited by reading.
- CI run 50863238717 (tip c1d1e208b; helper, windows_tests, posix_tests): every job green. Helper tests passed: ubuntu x64 and arm64
  804 each (lib 425, `fixtures.rs` 35, `paste.rs` 6, `standin.rs` 27, `wayland.rs` 18 on x64), macOS 762, Windows x64 and arm64 759 each.
  The CI-only quarantined files ran on the posix and Windows unit jobs and passed, including `picture-bin-real-shell.test.ts`
  (real shells: every launch form with `bin` there, missing and under a colon).

- CI run 50869650021 (the same tip c1d1e208b; helper, windows_tests, posix_tests and remote_helper_e2e): every job green (32 passed,
  none failed, the rest skipped by their own switches). The six Remote helper e2e legs, through the scripts the holder wrote:
  - linux-x64: device check 34 of 34 (includes the converted test "the Linux holder writes the stand-in's scripts from a launch's
    pictures, for the app's own tab and a launch of the test's own alike, and they serve a picture put by file.put", 3.5 s), paste
    check 8 of 8 (Claude Code 2.1.332: Alt+V 1.1 s, Snap 1.1 s, a cut link between two pastes 1.4 s, two tabs at once 3.2 s; Codex
    0.157.1: Alt+V then Snap, pixel for pixel on /v1/responses, 7.4 s; a Claude Code tab and the Codex tab together 2.1 s), no-CLI 4,
    review 7, restart 5, extra arguments 13, password 9, sudo and container 10, container 8, logind 8, the real-shell rows (post-connect
    login shells, opens-a-shell 112, tmux re-attach 37, machine step 59, session folder 36) all passed, and the app machine check (the real
    app, #519 E1 to E8 and a saved password) 26 passed, 0 skipped.
  - linux-arm64: device 34 of 34 (the holder-scripts test 5.2 s), paste 8 of 8 (Alt+V 1.1 s, Snap 1.1 s, cut link 1.4 s, two tabs 3.2 s,
    Codex Alt+V then Snap 8.0 s, both assistants at once 2.1 s), the same other checks passed.
  - macos-arm64: device 33 of 33, paste 9 of 9, restart 5 of 5, the app machine check 24 passed; macos-x64: device 33 of 33 (no real
    assistant on that entry by design).
  - windows-x64: the paste check 8 of 8, the restart check 9 of 9, E1 to E14 in every shell listed, the app machine check 27 passed,
    0 retried; windows-arm64: the paste check 8 of 8, the restart check 6 of 6, E1 to E14.
  No test passed only sometimes in these two runs (no retry line in any leg; the app machine check says 0 retried). One run per
  commit: neither was rerun. The claims were not changed for any leg.

### What is NOT shown

- No Rust was compiled or run on this PC; CI is the only compile and the only run (the first compile of the new Rust was run
  50863238717's, all green).
- `tests/wayland.rs`'s changed line and the Mac or Windows helper were not seen red (cargo stops at the first red target).
- A real Claude Code or Codex reading a picture through a kept session whose holder was started before this version: not run.
- Linux hosts other than the CI runners (Ubuntu x64 and arm64 with a local sshd); a Linux machine with a real display, a real
  `xclip`/`wl-paste` of the user's own is covered on the device check only where the runner has them put there.
- The ADR-009 adversarial pass (held for the release candidate by the owner's ruling) and the independent spec and quality reviews.

### For the ADR-009 pass (the author does not attack it)

The text a remote launch runs changed in the forms listed above (the guard, nothing else; a Mac's argv carries the bin argument). The
holder writes, in the session's own folder under the store, `bin/` (0700) with `xclip` and `wl-paste` (0700, the user's own), and the
picture in `paste/` (0600, one kept, 20 MiB at most); it refuses a folder name the scripts cannot hold (`io`), a link, a file or
another user's folder in `bin`'s place (`not-private`), a folder, socket, pipe or device in a script's place (`in-the-way`), bytes that
do not begin as their name's type (`wrong-type`), a `.jpg` for a clipboard-reading session (`wrong-type`), and a picture for a session
that could not be given pictures (`no-reader`). Worth attacking: `Upload::finish_kept` and the check before the rename; the
`begin_put` order (`ready`, the reader check, the slot); the guarded PATH text in each launch form (what `[ -d ] && [ ! -L ]` accepts); the
`pictures` value `checkLaunch` takes; the env guard (`PICTURE_NO_ASK`). Weaknesses the author saw are in the private notes, not here.

### Open for stage 10

- Stage 10 removes the remaining by-system words of the route (`helper-route.ts`'s `HELPER_CODEX_NO_PLACEHOLDER_NOTE` and `pngOnly`,
  the old-holder line) when no kept holder from before can be met; until then they stay for a holder that offers `wayland`.
- The Codex no-placeholder hint for a holder of this build is the generic line (first section), and the cause is in the Known issue only:
  decide whether to bring the "a command may be reading the clipboard" cause back into the hint, in words that name no system. The route
  cannot tell a socket from a clipboard by itself (it reads no system); a signal from the holder would have to carry it.
- `helper/src/request.rs` still accepts a launch's `wayland` member (dead against the current app, read by `helper/tests/wayland.rs`
  and a holder's launch from an older app): remove it with the old-app line when helper 0.5.0 is the floor.
- The `shell: true` marks in `helper/fixtures/standin.json` were read by the deleted real-shell test; `fixtures.rs` still requires them
  and `standin.rs` runs the written scripts: tidy when the vectors are next touched.
- The helper version stays 0.4.0 here; release prep sets 0.5.0 (the picture request needs it). No holder of 0.5.0 offers `wayland`; `request.rs` still reads a launch's
  `wayland` member, for a session kept from before, until it is removed (the bullet above).

### Fix round after the independent review of stage 6 (six findings, each its own commit, red first where a line of code changed)

1. The Codex no-placeholder cause (the one MINOR). A Linux Codex session of a holder of this build gets the route's one line; the Known
   issue still said it gets the Codex line. The entry now says the hint, keeps the cause (a command Codex runs reading the clipboard,
   a socket that serves one reader), and scopes the "within 10 seconds" sentence to a session kept from beta.25 to beta.41; the
   Feature Guide's model-picker line and the protocol notes say the same. The route is unchanged, because it reads no system and the
   only signal that tells a socket from a clipboard is the holder's. Red: `app-knowledge.test.ts`, which also ties the quoted words to
   the route's two constants.
2. A link in the place of `bin` (NIT). `[ -d ]` follows a link, the holder refuses one (`not-private`). The three texts that run
   shell text now ask `[ -d x ] && [ ! -L x ]`. Red: the seven pinned texts (`picture-launch-forms`, `post-connect-opens`,
   `remote-launch`, `route-post-connect-cli`); a new CI-only real-shell row runs every form with a link in the folder's place.
   Same account only, so the app's guard is made equal to the holder's, not a hole closed.
3. The no-system search is lexical (NIT). Its header says so and names the one allowed choice held in a variable; a new row pins
   behaviour: a Mac record that differs from a Linux one in its system alone gets the same launch in 45 forms (3 assistants, 3 login
   shells, 5 forms). Shown to have teeth by a mutant the search does not see (15 rows fail).
4. `helper/src/picture.rs` comments (NIT): the stale present tense about the app writing the scripts and Windows keeping what it
   does, put right. Comment lines only.
5. This fragment (NIT): the open item reworded, and the counts of deleted lines corrected (481, net 291 at the tip, 293 before the fix round added two comment lines to `session.ts`; both `remote-launch.ts` are
   16/17, not 17/17).
6. A control character in the folder (NIT): `BIN_UNSAFE_RE`'s control-character half was not pinned. A newline, a tab, a DEL and an
   escape in the account's home now each start the session with no folder on PATH; the work folder is given elsewhere, because a
   control character in the work folder is refused whole, earlier. Red under a mutant that removes that half (4 rows fail).

Not shown here: the new real-shell row (CI only; this PC has no POSIX shell run for it) and the Rust compile of the comment edits. The
CI run of the fix round's last commit is in the stage report, not in this fragment, so that the commit that ran is the last one.
