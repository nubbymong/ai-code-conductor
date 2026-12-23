## 2026-12-21 -- MACP41 stage 5: the Linux holder writes the stand-in's scripts from a launch's pictures; Linux does not offer picture yet (2.1.3-beta.42, #813)

Built on feat/b42-picture-linux-helper (from ef5da07e5, the beta.42 aggregate with stages 1 to 4). Stage 5 of "image paste and
Snap into a tab on any added machine": the Linux part of the one picture request, in the helper, and nothing else. The app does
not change: no line of `session.ts`, `helper-route.ts`, `protocol.ts` or `scripts.ts` is deleted (stage 6), `picture::OFFERED`
stays a Mac and Windows rule, and a Linux holder still offers `wayland` and not `picture`. A launch from the app therefore never
carries `pictures` to a Linux holder, and a Linux tab does exactly what it did before this stage. Mac and Windows are as they
were. The helper crate still says 0.4.0 (release prep sets 0.5.0).

### What was built

- `helper/src/picture.rs`. `prepare(reader, store, sid, env)` replaces stage 1's stub. On Linux, for `programs` and
  `programs-path`, it makes `sessions/<sid>/bin/` with `xclip` and `wl-paste` (`prepare_with`, the testable core):
  - the text is `standin_script`, the app's two lines byte for byte (`helper/fixtures/standin.json`, read by
    `helper/tests/fixtures.rs` and by two TS tests, below); `--real` is the first plain file with an execute bit named by an
    absolute entry of the holder's own PATH, left out when its path cannot be quoted or lies under `bin/`;
  - the helper is named as the app spells it (`<device folder>/helper/<release>/aicc-helper`) when that names the same file as
    `current_exe()`, else by its real path (`helper_spelling`: a home reached through a link is spelled as the app spells it);
  - the folder is made 0700 or found a real folder of the user's own at exactly 0700, else `not-private`; both script places
    are looked at before either is written or replaced (lstat, then opened without following a link: plain file, owner, 0700,
    same bytes): the same bytes are found and left; a plain file that is not the script, or a link, is replaced (see the review
    round below); a folder, a socket, a pipe or a device is left as it is and is `in-the-way`; a missing or replaced one is
    written to a staging name (new, 0700), closed and renamed into place; all under the umask lock;
  - a helper, store, folder or session text with a single quote, a backslash, a colon or an ASCII control character is refused
    before anything is made, answered `io` (the closed set has no word of its own and the app is unchanged);
  - `programs-path` puts `bin` first on the launch's PATH (an empty or missing PATH gets the folder alone, as the app's wrapper
    does) whenever the scripts are there, made or found; `programs` leaves PATH as the launch gave it, and so does a launch whose
    scripts could not be made.
- `helper/src/serve.rs`: the launch calls `prepare` before the program starts; a `clipboard` reader gets the session's
  data-control socket as a launch with `wayland` does (and the reply carries the `wayland` word only if the launch asked); a
  socket that cannot be made is the session's `no-reader` reason (read nowhere on Linux yet, since `file.put` reads it only where
  `picture` is offered). `helper/src/request.rs`: on Linux `pictures:"clipboard"` beside an env naming `WAYLAND_DISPLAY` or
  `DBUS_SESSION_BUS_ADDRESS` (any case) is `bad-field`, as `wayland` is.
- Docs: protocol section 15 (the Linux part; the stand-in section), threat model 3.3 (what the scripts are, where, owner and
  mode, what is refused), the ADR-032 amendment with the ADR-009 note. No changelog line: nothing a user can see changes.

### Tests, red first

Two commits of tests before the code: 9d4216c00 (the fixture and the app-side pins, green on the base: they pin the app) and
31b18166f (the Rust tests, with do-nothing stubs of the functions so each is red by its assertion, not by a compile error).

- Run 50742538894 (throwaway branch, deleted; helper + posix_tests): Helper ubuntu-latest and ubuntu-24.04-arm red, the lib's
  `request::tests::a_clipboard_reader_on_linux_may_not_name_the_variables_the_holder_sets` (left None, right bad-field); Helper
  macos-latest, windows-2025 and windows-11-arm red, the two new `tests/fixtures.rs` tests (35 tests there, 33 passed, 2
  failed); every target compiled. Cargo stops at the first failing binary, so `tests/standin.rs` was not reached in that run: it
  was red only in that its functions were stubs, and its first run is the one below.
- Run 50743835388 (tip 3995ffd3e): Helper ubuntu-latest and ubuntu-24.04-arm green (lib 424, `tests/standin.rs` 20 of 20 on
  each, `fixtures.rs` 35); Helper macOS and Windows x64 and arm64 red, a compile error: the store's path is a field of the
  holder on Linux alone, and the launch handed it to `prepare` everywhere. Mended in f9f641558 (non-Linux passes none).
- Run 50745280635 (tip f9f641558; helper, windows_tests, posix_tests): every job green. Helper lib: ubuntu 424 (x64 and arm64),
  macOS 421, Windows 393 (x64 and arm64); `standin.rs` 20 of 20 on both Linux legs.
- Mutants were not run: no Rust toolchain on this PC, and each test's red is the stubs' red (run 50742538894) and the code's
  green (run 50743835388).

The 20 tests of the first build (the review round below changes some and adds four): the documented bytes, mode and owner with nothing else in `bin`; the real tool (first executable by an absolute
entry; relative, empty and non-executable entries passed over; a path with a quote or a backslash left out, a space kept; none
found); each hostile name refused with nothing made, for both readers (quote, backslash, colon, newline, tab, control, DEL);
each allowed name (space, leading dash, `--help`, `"`, `$HOME`, backtick, glob, semicolon and ampersand, non-ASCII) giving
scripts that run through `sh` and hand the helper the exact arguments; a link in `bin`'s place and `bin` at 0755 (not
private, nothing written through the link); a session folder open to others; a folder, a link, other bytes or the right bytes
at 0600 in a script's place (left as is, `in-the-way`, the other script not written, the link's target untouched); a second
script in the way; found-and-untouched (inode and time) and a missing one filled in; `programs-path` for a PATH, an empty PATH
and none (and `programs` never); reader None and `clipboard` making nothing; `helper_spelling` (a home reached through a link,
a helper run from elsewhere, a same-named file that is not it, a deleted file); behind a real holder: hello offers `wayland`
and not `picture`, a launch with `pictures:"programs"` makes scripts equal to `standin_script(canonical helper, store, sid,
tool, real)` and a picture put by `file.put` is read through them by hash with `xclip -o -t TARGETS`, `xclip -o -t image/png`,
`wl-paste --list-types` and `wl-paste --type image/png`, `xclip -version` going to the real tool; `programs-path` and
`programs` at the holder; an existing identical `bin` leaves PATH alone; an old app's launch (no `pictures`, or `wayland` only)
makes and touches nothing; a clipboard reader gets the socket and the bus guard, with and without `wayland`.

App side: `tests/unit/remote-helper/clip-stand-in-fixture.test.ts` (any system: the `files` script's own two echo lines,
expanded with each vector's values, give the vector's text; the app's folder check agrees with the helper's on every refused
and allowed text), one added case in the CI-only `clip-stand-in-sh.test.ts` (the real script on a real `sh` gives the vectors,
with the real tool found and with it left out for a quote in its path), and a case in `remote-paste-tab.test.ts` (an old-holder
rule: a Linux holder that offers `wayland` and not `picture` gets no `pictures` and its files exec still writes the stand-in).

### What the live job shows

- The device check (`tests/live/remote-helper-device.live.ts`, Linux legs) has a new test: a holder of its own, a launch with
  `pictures:"programs"`, then the two scripts it wrote on the host are compared with the ones the app's own files exec writes
  there for a tab (a session id apart): same bytes, same owner and 0700, nothing else in `bin`; then a picture put with
  `file.put` is read back through them by hash. Run 50750509152 (tip adc1922d3): on Linux x64 and arm64 every step of it passed
  and the test failed at its last wait, which waited for `bin` to be gone after the holder's end (the holder removes `paste/`;
  the session folder, `bin` with it, goes by the app's `unsession`, as the app's own `bin` does). A wrong assertion of the
  test, mended in e1f3cf22f to wait for `paste/`.
- The paste check (`tests/live/remote-paste.live.ts`, real Claude Code 2.1.332 and real Codex 0.157.1, the helper built at the
  ref) on that run: Linux x64 8 of 8 (20.3 s) and Linux arm64 8 of 8 (22.4 s), as in stages 3 and 4: Alt+V from outside the
  terminal, Snap, a paste after the link was cut, two Claude Code tabs at once, Codex's own paste, a Claude Code tab and the
  Codex tab at once, each with the placeholder in the assistant's prompt and the model request carrying that tab's picture pixel
  for pixel. Those run through the APP's scripts (the app does not ask the holder for any), so they show nothing of the
  holder's scripts: that is what the device check's new test and `standin.rs` are for.
- Windows x64, macOS arm64 and macOS Intel legs of that run were green. Windows arm64's device-class file
  `remote-windows-host.live.ts` failed one test, `E5 the post-connect wrapper of Windows PowerShell, run in it` ("no answer: a
  shell after Ctrl-C", 65 s), 27 of 28 passed. Nothing of the Windows launch changes in this stage (the launch's `prepare` is a
  no-op there and the environment is passed as before); the same job was green in stage 4's runs. A test that passes only
  sometimes is a finding, not a green: it is not mended here (a PowerShell Ctrl-C timing on a hosted ARM desktop; no Windows
  machine on this PC).
- The e2e run of the mended tip (50754447932, e1f3cf22f; helper, windows_tests, posix_tests and remote_helper_e2e): all 32 jobs
  that ran are green. The device check passed 34 of 34 on Linux x64 and Linux arm64 and macOS arm64, and the new test passed
  on both Linux legs (2.5 s and 4.0 s): on a real host the holder's `xclip` and `wl-paste` are the same bytes as the app's own
  files exec writes, 0700, the user's own, nothing else in `bin`, and serve the picture by hash. What that run did NOT show (the
  review found it): neither writer named `--real` on either host, because neither runner has an `xclip` or a `wl-paste`, so the
  comparison covered the case with no real tool only; this paragraph said "real tools found or not" and that was more than the run
  showed. The review round below closes it.
  The paste check: Linux x64 8 of 8 (20.0 s), Linux arm64 8 of 8 (22.2 s), Windows x64 8 of 8 (47.2 s), Windows arm64 8 of 8
  (79.3 s), macOS arm64 9 of 9 (66.1 s). `remote-windows-host.live.ts` on Windows arm64: 28 of 28, E5 passed in 37 s where it had
  failed in the run before at 65 s with no change to Windows code between them (the one before is above): E5 passes only
  sometimes on that leg, a finding for the lane that owns the Windows PowerShell wrapper, not mended here and not a green.

### Differences from the app's writer (what a Linux tab will meet when stage 6 moves the writing)

Seven, after the review round (the first build's list had the holder leaving a file or a link at a script's place; the review round
removed that one, and the socket, pipe or device entry below is the narrower one that is left):

- A colon in the folder: the app's TS check refuses it and its shell script does not; the holder refuses it for both readers.
- A name the scripts cannot hold is `io` (no word of its own while the app is unchanged): the hover says the general "could not
  be sent" line.
- A relative or empty entry in PATH: the app's `command -v` stops at it and drops `--real`; the holder passes it over and uses
  the next absolute entry.
- The real tool is found on the holder's own PATH (the hold exec's), the app's on its own files exec's PATH; if they differ, the
  holder replaces the app's script with its own (until the app stops writing).
- A socket, a pipe or a device at a script's place: the app's `mv -f` replaces it; the holder leaves it and says `in-the-way`. (A
  folder there is said by both: the app's `clip bin-file-is-a-folder`, the holder's `in-the-way`.)
- The holder's end removes `paste/`, not `bin/`; `bin/` goes with the session folder by the app's `unsession` as today.
- The write order, with a folder at `wl-paste`'s place: the app's `CLIP_STAND_IN` loop (`xclip` first) has already moved `xclip`
  into place when it says `bin-file-is-a-folder`; the holder looks at both places first and writes neither. Both report a failure
  (the app `clip bin-file-is-a-folder`, the holder `in-the-way`), but the state each leaves in `bin/` differs. `helper/tests/standin.rs`
  pins the holder's side.

### What is NOT shown

- No real assistant reads a picture through scripts the HOLDER wrote: the app does not ask for them until stage 6.
- No Rust was compiled or run on this PC; CI is the only compile and the only run. The mutant runs of the review round are below.
- Linux hosts other than the CI runners (Ubuntu x64 and arm64 with a local sshd); a host whose home is reached through a link
  is shown only by the in-process `helper_spelling` test.
- A Windows arm64 desktop's E5 above, and the independent spec and quality reviews, and the ADR-009 adversarial pass (held for
  the release candidate by the owner's ruling).

### For the ADR-009 pass (the author does not attack it)

Written: two text files and, if missing, one folder, in the session's own folder under the store, the folder 0700 and each file
0700 of the user's own, made new under a name of its own and renamed into place; nothing is run by the step. Refused before
anything is made: a quote, backslash, colon or control character in the helper's, the store's or the folder's path. Refused as
`not-private`: a link, a file or another user's folder in `bin`'s place, any mode but 0700. Worth attacking: `stand_in::make`
(the order of the umask lock, `prepare_session`, the folder, both looks, the writes); `look` (what a link, a FIFO, a socket or
a huge file in a script's place does); `write_new` (the staging name, the rename); `real_tool` (what a PATH entry can make it
return); `helper_spelling` (a link as the candidate); the launch order in `serve.rs` (`prepare` before the program starts, the
env it changes); the request refusal of the two variables for a clipboard reader. Weaknesses the author saw are in the private
notes, not here.

### Open for stage 6

- The app's writer (`files` script's stand-in part, `clipStandIn`, `standin` read-only script, `clipStandInFolder`, the wrapper
  text) is deleted, a Linux holder offers `picture` (`OFFERED` on Linux, the capability list at index 10), and the app sends
  `pictures` by what the holder offers. Then `ready` and `file.put` read `no-reader`'s reason on Linux too.
- The wrapper form (`CLIP_STAND_IN_WRAPPER`) and `programs` versus `programs-path` pick which launch forms the holder puts PATH
  on: this stage puts it only for `programs-path`, as designed.
- The holder's `bin` goes with the session folder; stage 6 should keep the app's `unsession` doing that, or have the holder's
  end remove it.
- The byte comparison includes `--real` since the review round (on the CI runner); when the app stops writing, the holder is the
  only writer and the question of which PATH names the real tool goes away.

### Review round (the independent review of this stage, 21 Dec 2026)

Five findings, closed by commits of their own, the first red first.

1. The rules would have lost pictures once stage 6 turns them on (MINOR, closed). A session's id is its tab's, so a later holder
   meets the `bin` an earlier holder or the app left, after an update with scripts that name an earlier release's helper. The
   app today puts `bin` first on PATH whenever the folder is usable and moves over whatever is at a script's place. Now the holder
   does the same: `programs-path` puts `bin` first whenever the scripts are there, made or found; a plain file that is not the
   script (other bytes, another mode, an earlier helper's path, empty, very long) or a link (also one that points nowhere) in a
   script's place is replaced by the staged rename, never written through; a folder, a socket, a pipe or a device there is left
   and said `in-the-way`, with both places looked at before either is written or replaced. Red first: run 50761686575 (a throwaway
   branch with the tests only; Linux x64 and arm64, `tests/standin.rs` 24 tests, 4 failed, the four that say the new rule; the 20
   others, among them the new gap tests of finding 3, passed on the unfixed code). The documents (protocol 15, threat model 3.3,
   the ADR-032 amendment) say the new rule.
2. The fragment, the report and the live test's comment claimed more than the run showed (MINOR, closed). Corrected above. The
   device check's test now puts a program named `xclip` and one named `wl-paste` in `/usr/local/bin` (sudo, where the host has
   none; always the CI runner; removed when the test ends), so the app's files exec and the holder's own search path both find
   them: both scripts must name the same real tool the host's own search finds, and the reading (`holder-standin`) says which tools
   were found and put. Where sudo does not run it compares what the host has.
3. Tests that stayed green with the behaviour removed (MINOR, closed). New or sharpened: a relative entry that does reach a
   program is passed over for the first absolute one; both places are looked at before either is written or replaced; a search
   path whose first entry is `bin` gives a script with no `--real`; a holder whose store is under a folder with a colon still
   starts the program, with no `bin` and the path as given (for `programs` and `programs-path`); `Why::from_word` names each of the
   four reasons and nothing else. Mutants: fifteen one-line changes of `helper/src/picture.rs`, each run on a
   throwaway branch (since deleted) with `cargo test --no-fail-fast` on the Linux x64 and arm64 legs, in seven runs (50765269829, 50765288652, 50765313038, 50765335810, 50765357853, 50765514403 and
   50765534332; the logs are kept by the lane). Mutants that fail the same test were run apart. Each was caught, on both legs, by the
   test that is named for it: a relative entry of the search path not passed over, the execute bit not looked at, and a single
   quote allowed in the real tool's path (each the real-tool test); a script named as its own real tool (the new test for it); the
   second place not looked at before the first is written, and the first replaced before the second is looked at (the
   second-place test); `Why::from_word` always None (the new lib test); a colon allowed in a name (the in-process refused-names
   test, the holder test for a refused folder and `fixtures.rs`); `bin` never put first on PATH (six tests); an empty PATH given
   a trailing colon (the PATH test); a file or a link not replaced, and a link not recognised (the replace test, and for the first
   also the earlier-holder test); a script copied over a link where the rename belongs, which writes through it and leaves its
   staging file (five tests); a `bin` open to others accepted (the open-bin test); the mode left out of what counts as the same
   script (the replace test's 0600 case); `helper_spelling` always answering the real path (its test). `tests/standin.rs` was
   seen red before the fix too: run 50761686575, the four tests that say the new rule failed on the unfixed code on both legs and
   the other twenty passed.
4. The ADR said "the one difference" (NIT, closed): it said six and named them; the merge of the lane added the seventh, the write
   order, and it now says seven.
5. The live test passed on the Mac legs without doing anything (NIT, closed, in the second try). The review's fix, `it.skipIf`, was
   tried first and failed the job's own gate: `scripts/ci/vitest-ran.mjs` fails a report in which a test did not pass, and a skipped
   one did not (run 50768108132, Remote helper e2e macos-x64 and macos-arm64, the same gate in the same way on each: "device check: FAILED (33 of
   34 tests passed)", 33 passed and 1 skipped; the Linux legs of that
   run passed, and showed the real-tool comparison of finding 2: both scripts name `/usr/local/bin/xclip` and `/usr/local/bin/wl-paste`
   on x64 and arm64, and the picture is served through them by hash). The test is now registered on Linux legs only, so a Mac leg
   counts what it ran (33 of 33) and its reading `holder-standin` says it was not registered.

Counts after the round: `tests/standin.rs` 24 tests (was 20), the lib 425 (was 424).
