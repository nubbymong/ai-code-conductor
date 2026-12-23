## 2026-12-20 -- MACP41 stage 3: the picture paste proved with real Claude Code and Codex on a machine of each system, in CI (2.1.3-beta.42, #813)

Built on feat/b41-picture-live (from feat/b41-picture-app, 3352a4edf). Stage 3 of "image paste and Snap into a tab on any
added machine": the live proof. No change to what a tab does; the product code changed in one place (below).

### What was built

- `tests/live/remote-paste.live.ts` is one system-neutral check, run by the Linux, Mac and Windows remote helper jobs of
  `ci.yml` and by the Windows to Linux probe. It adds the machine, starts real Claude Code 2.1.332 and real Codex 0.157.1
  tabs through the session helper, and for each paste claims only what the assistant itself showed: its own placeholder in
  its prompt after the key, on the tab that pasted, and the model request (a stand-in model, no account, no secret) whose
  last picture is that tab's picture by decoded pixels and not the other tab's. Nine tests: Add; a Claude Code tab;
  Alt+V from outside the terminal; Snap; a link cut between two pastes; two Claude Code tabs of one account at once;
  a Codex tab (Alt+V, then Snap); a Claude Code tab and the Codex tab at once; and, on the Mac entry only, an account nobody
  signs in to at the desktop (a Claude Code tab on it is told "Nobody signed in there" and nothing is typed).
- The Mac job makes that second account and takes it away again whatever happened. The Windows job runs the check on the
  runner's own OpenSSH with the same two assistants. Reports go in each job's summary; a test that did not run, or did not pass,
  fails the job.
- E20 in `tests/e2e/remote-app-machine.spec.ts`: the built app pastes one picture into a Claude Code tab on the machine (the
  fake CLI drawing Claude Code's prompt) on Linux x64, macOS arm64 and Windows x64, and no picture path appears in a line the
  paste module logged (tagged [paste] or [clipboard-paste]; at least one such line is required, two were logged on each leg).
- `remote-helper-e2e-wsl`: the Windows to Linux probe, a job of its own (dispatch input `remote_helper_wsl`), 30 minutes at
  most, `contents: read`, no `needs`: a static Linux helper built on the Windows runner, a pinned Ubuntu 24.04 WSL root
  filesystem (SHA-256 checked) imported as WSL version 1, the two assistants unpacked from their npm tarballs (integrity
  checked), the distribution's own ssh server on the loopback, then the same live file.
- Product code: one fix in `src/main/paste/helper-route.ts` (the stage 2 review's first leftover). A put refused with
  not-connected after the route waited for the machine's turn asks again whether the tab is still there, and says session gone
  when it is not. Test first (3868e6c17), fix (39d11eeb8). A second test pins the pong boundary of the connection's taken
  keys (ab1c089ca).

### What each pair shows, and the run

A hosted runner cannot reach another, so an app and a machine can only be paired on one runner, over ssh to itself. "The app"
in the live check is the app's paste route under plain Node (its own door, its own copy of the waits), not the built app; the
built app's paste is E20, with a stand-in assistant. Runs below are run 50583841726, on 44edb22af (the last commit of code, tests and
workflow; the one after it changes this record only: 34 jobs passed, 21 skipped, none red), unless said.

| App's system | Machine | Whole paste with real Claude Code and Codex | Built app (E20) |
|---|---|---|---|
| Linux x64 | Linux x64 | shown: 8 of 8, run 50583841726 | shown, same run |
| Linux arm64 | Linux arm64 | shown: 8 of 8, same run | not run (no app job on arm64 Linux) |
| macOS 26 arm64 | same Mac | shown: 9 of 9 with the no-desktop account, same run | shown, same run |
| macOS 15 Intel | same Mac | not tried with real assistants (that leg installs none); helper tests only | not run |
| Windows x64 | same machine | shown: 8 of 8, same run; and 9 of 9 with twelve more Codex turns, run 50581320129 | shown, same run |
| Windows arm64 | same machine | shown: 8 of 8 in seven of nine runs (the last on 50583841726); in the other two the Codex tab's wait for its prompt timed out, see below | not run |
| Windows (Node) | Linux in WSL 1 | shown: 8 of 8, run 50583841726, and in 50570087422, 50571232574 and 50578556604; two earlier runs lost the distribution's ssh server, see below | no |
| Mac app, Linux app | Windows machine | no job can: it needs a Windows computer on another system's runner | no |
| Windows app, Linux app | Mac | no job can: it needs a Mac on another system's runner | no |
| Mac app | Linux machine | not tried (the arm64 Mac runners cannot run a virtual machine; the Intel one would need a Linux image from outside) | no |

Not part of any job: macOS asking before an assistant reads the clipboard (macOS 15.4 and later), a Mac with system integrity
protection on, fast user switching, a picture near 20 MB, real network delays (app and machine share a computer), Snap's own
screen capture except on Windows. The owner sees these in the beta (design section 9).

### The Windows to Linux probe

Version 1 was enough: version 2 was never needed, so its known freeze (actions/runner-images #14938) was never met; the job
still carries a 30 minute limit and its comment names it. The helper, Claude Code and Codex all ran on WSL 1 (kernel 4.4
emulation), and the model stand-in on the Windows side was reached by the distribution on 127.0.0.1 (WSL 1 shares the
loopback). Two runs ended early (50566763434: the distribution's ssh server was gone at the first paste, 2 of 8 passed;
50569425019: gone at the first Add, 0 of 8) with nothing of the assistants or the helper at that point; Claude Code run alone
against a listener there, and the loopback, worked. The next run added a heartbeat held open by one ssh session, a holder that
records when and how the distribution's `wsl.exe` ended, and a louder server log, and ran 8 of 8 (50570087422), as did the one after
(50571232574). The cause was not isolated: the likeliest is that WSL 1 ends an idle instance, which the held session
prevents; nothing here shows it. No Linux "Connect" instruction was drawn for WSL (no vendor page was read for one).

### What the runs found

The live jobs found no fault in the product's picture path. One reading was open (Windows Arm, then Windows x64): isolated and mended in the fix round (below). Four faults in the checks and jobs, each read from a run and mended
in new code: (1) Mac, the second account did not answer over ssh (50564673092); the job's sshd reads the runner's own authorized keys by
an absolute path, which the account could not read, and with the runner's key folder opened to read it answered (50566763434);
the cause is inferred, no log of the first refusal was kept; (2) Mac, Codex's npm launcher found no `node` in an ssh exec, so its version and sign-in are now read as the
tab starts it, by the account's login shell (50564673092, 50566763434); (3) Mac, the no-desktop test used a plain terminal
tab, whose launch carries no picture request by design, so it never reached the holder's answer; it is a Claude Code tab now
(50569425019); (4) the WSL job's env named the runner's temp folder, which a job env cannot (the dispatch was refused), and its
stop step failed on an empty list of distributions.

### One reading first left open: Windows Arm, the Codex tab idle yet not ready (isolated on x64, mended)

On the Windows Arm leg the check's wait for the Codex tab to be back at its composer, with no picture in it, timed out (180 s) in
two of nine runs: 50569425019 (on 9556599c1, test 8, after test 7 had passed whole) and 50574675586 (on 5b59f6004, tests 7 and 8,
at the first wait after the first turn). It passed in the seven others (50564673092, 50566763434, 50571232574, 50573681565,
50578556604, 50581320129, 50583841726), and this wait timed out on no other leg (Windows x64 ran it in the same nine runs). In both red runs the paste itself had
worked (the model got the picture, pixel for pixel, in the first turn of 50574675586) and the screen the check dumped at the
timeout is Codex idle at an empty composer, its answer "ok" above it. Replaying that screen's text through the app's reader
(`readCodexScreen`) reads it ready, with no title or the folder's name as the title, and busy only with a spinner title (a
braille character and a space first). So the title is the one input the dump did not carry, and it is the likeliest cause; no
run has shown it. 270e26bdb makes the next red keep it: the reader's kind, the window title as code points, the time since the
last output, and the last thirty titles the stream set. Run 50581320129 then ran twelve more turns on one Codex tab on each
Windows leg (a commit taken out again after): 9 of 9 on both, and the stream's titles on Arm ran from a spinner (also in a
doubled form, such as two spinner glyphs, a bar and the folder's name) to the bare folder's name, three times, at the end of each
turn. So more turns on one tab did not find it; the failed waits were the first minutes of a session.

Isolated by the fix round's own run, 50587885101 on 2ae56ca02, where the same wait timed out on Windows x64 (tests 7 and 8), with
270e26bdb's readings: the reader said busy, the title was one spinner frame (a braille character, then " | " and the folder's name),
the session had given no output for 366 s, and the stream's last titles ended on the reset to the bare folder's name (the turn's end)
and then ONE MORE spinner frame, 81 characters on in the stream. The title reading (2.1.3-beta.13, B2) holds a spinner title as the busy sign, so the
frame set after the reset held an idle session busy for good: a fault of the title reading on the Windows console, not of the picture path (seen
with its titles on x64; on arm64 the same reading is the likeliest, whose titles were not recorded then). The first mend gave the reader no
title when it was a spinner frame and the session had been quiet for 15 s, counting the quiet from the run's last OUTPUT. The recheck showed
that undid itself at the first key the app pressed: the placeholder Codex draws is output too, so the stale frame counted as a turn running
again for 15 s, longer than the picture's 10 s wait for its placeholder and the text's 5 s wait to be confirmed (a picture answered
no-placeholder with the key sent, a text typed and taken back). The mend now (fix round 2): the clock is the last time a window title was SET
(`createCodexTitleWatch`, src/shared/codex-screen.ts): a chunk of output stamps it only when it ends an OSC 0 or 2 title (BEL or ST), also
when split over chunks at any byte, and a title read from the holder that differs from the one read last stamps it only when it is not the text of the
last title the output set (fix rounds 3 and 4 below); a spinner title
stands as a turn running only for CODEX_TITLE_STALE_MS (15 s) after that. A turn that runs sets its title every few hundred milliseconds
(also when its titles are the only output, and when the same glyph is set twice running), so it keeps it. Main's door reads its title through
that clock (a paste, a Snap, a message into a Codex session, on this computer or another); the live check's Codex tab waits through the run's own
reading and clock (fix round 3), and notes each wait on every run (`<tab>-waits`: how long it took, and whether a spinner title was set aside as stale).
NOT changed: the renderer's own readings of the raw title: the close and Restart warnings, and for a Codex session on this computer the status
strip's Compact button, the command bar's model pill and Plan mode at launch (src/renderer/lib/codexComposer.ts readRun) would still say
"working" for such a session. They are on the main session's follow-up list. Left to the beta: a turn that is silent for more than 15 s while
Codex streams (not seen); a message sent then is queued by Codex.

### A unit test that passed only sometimes (not this lane's)

Run 50578556604, Test on macOS: `machines-page.test.tsx`, "the toast fades out", read opacity 0 where it expected 1 at
TOAST_MS - 1. `PageToast` keeps the rest of a toast's time by `Date.now()` while the test faked only the timers, so one real
millisecond between the effect's two reads of the date set the fade timer to 3999 fake milliseconds. Shown red with a clock that
steps one millisecond per read (the same assertion), and the test now fakes the date too (ef23575db). It had passed in every run
before and after, which is why it was not seen sooner.

### Which run showed what (the stage 2 record, corrected)

Only jobs that ran and passed are counted; a skipped job is never a green one. Run 50551294447 on 4f7081ea8: 32 jobs ran and
passed, 22 were skipped. Run 50556486612 on d51726520: 34 jobs passed, 20 skipped; Paste e2e (Ubuntu, macOS) and Snap e2e
(Windows) ran and passed; Test on Ubuntu was red, a reading "from today" that fails in the first minutes after midnight,
mended in 3352a4edf. Run 50559534656 on 3352a4edf: 32 passed, 22 skipped (Paste e2e and Snap e2e among them), none red.
Run 50571232574 on 578b64802: 21 passed (the Linux, Mac and Windows remote helper legs, the probe, Helper on every system,
Codex CLI pinned and minimum, askpass, changelog), 25 skipped, none red. Run 50573681565 on 550223f3a: 30 passed, 21 skipped, 4
red (Test on Ubuntu and macOS, Test part 4 on both Windows systems: the WP1 legacy Codex manifest drifted, mended in 5b59f6004).
Run 50574675586 on 5b59f6004: 33 passed, 21 skipped, 1 red (Remote helper e2e on Windows Arm, the open reading above). Run
50578556604 on 270e26bdb: 33 passed, 21 skipped, 1 red (Test on macOS, the toast test above); every remote helper leg and the
probe passed. Run 50581320129 on 3abdadcdb asked for the remote helper legs only: 11 passed, 29 skipped, 3 red (Linux x64, Linux
arm64 and macOS arm64: the twelve-turn check was skipped there, and the job's own rule counts a skipped test as not passed; the
Windows legs, which ran it, passed). Run 50583841726 on 44edb22af, the last commit of code: 34 passed, 21 skipped, none red; the paste check
8 of 8 on Linux x64, Linux arm64, Windows x64, Windows arm64 and in WSL, 9 of 9 on macOS arm64 (no real assistant on the Intel leg,
so no check file there); E20 passed on Linux x64, macOS arm64 and Windows x64.

### For the ADR-009 pass (the author does not attack it)

The new test code touches the machine only as the job's own accounts. Worth attacking: the Mac job's second account (a dscl
user with no password, key only, `com.apple.access_ssh`, removed in an always step; the runner's `.ssh` is opened to read for
it); the Windows account forwarder (loopback only); the WSL job's pinned downloads and what it trusts from the distribution's
signed apt archive (one package, openssh-server); and the route fix in `helper-route.ts` (a tab that is gone must never get a
key). Stage 2's surfaces (connection input queue, the one-use press, `file.done` only from the sending connection, closed
answers) are unchanged.

### After the independent review (fix round, same branch)

An independent reviewer read the stage and found seven things; each is its own commit, a red test first where code changed.
- The second pair of the two-tabs claim (both tabs say the same sentence) now names each tab's own run, so a swapped picture
  fails; before, only the first pair did. The test is a pin on the live file's source, since the file runs on CI only.
- What a Mac reader is told: the known issue, the changelog and the Feature Guide say only what was run: an Apple silicon Mac
  with macOS 26, two Claude Code tabs at once, a Claude Code tab and a Codex session at once, the cut link under Claude Code.
- The Feature Guide's known issue no longer lists a Windows arm64 machine among those a whole paste ran on without saying that
  a Codex prompt that sat idle was not read as ready (twice there, once on x64); it says what was found and what the app does now.
- The Windows reading itself: isolated by run 50587885101 and mended (above), a red test first (the pure rule on the recorded stream,
  the held run's door with the clock moved, and a pin that the live check's Codex tab reads the same title).
- E20 reads every line the paste module logged since the paste, and fails when there is none (it passed on nothing before).
- The probe job's test is named for what it counts (three direct downloads) and a second check says the set-up script installs
  openssh-server and no other package; one more package added for one run made it fail.
- A comment in the cut-link test says what it shows; a carried key is proved by `session-helper-picture-key.test.ts`.
- The run of this round is on the branch's tip; its number is in the stage 3 fix report, since a commit cannot cite its own run.

### The recheck of that fix round (fix round 2, same branch)

The recheck closed six of the seven findings and found the first one not closed (above: the title clock counted from output) and three
smaller things. Each is its own commit, a red test first where code changed.
- The clock is the title's: see the Windows reading above. The recheck's own fake Codex (the echo fed through feedCodexScreen) is the red
  test: a picture answered no-placeholder with the key sent, a text typed and taken back; both whole now.
- The words after a pressed key. When the key was pressed and the wait for the placeholder ends with none seen, the Codex door says
  no-placeholder, and the hint said the session did not show the picture and to press Alt+V, which can put a second copy of a picture that is at
  the prompt. It now says the picture may already be there (the word Claude Code's door uses) when the prompt could not be read at the end of the
  wait (a read that failed, a turn running over it, text in it); read to the end and empty, it is as it was. Words only: the key still goes once,
  nothing more is typed, nothing is taken back.
- The known issue says what main's door does and no more, names the renderer's readings as unchanged, says no run has met the stale title since,
  and names 2.1.3-beta.42 (beta.41 went out without this lane).
- The test of the run's opening: a run on another machine opened with a spinner title and fed nothing is read as running, and fails with the
  opening stamp at 0 (the old test fed a first chunk that stamped it). Two nits: each Codex wait is noted on every run; a job test's title said six
  claims for four.

### The recheck of fix round 2 (fix round 3, same branch)

The recheck found the clock still wrong for a tab the app had already typed into: a read stamped a title that differed from the one read last even
when the output had shown that title being set. After a first paste the last title read was the one from that moment; the turn then ran and ended
on one spinner frame; a minute later the next paste read a different title, counted it as set just now, and held the tab busy for 15 s, where the door
waits 5 s (a second picture answered busy, a second message busy-timeout; on a held run, a run on another machine and main's own pane). Each is its
own commit, a red test first where code changed.
- The rule, in one sentence: the clock holds the moment the title was SET. The output knows that moment; a read only helps where the output never showed
  the change. One flag kept it (`createCodexTitleWatch`): feed() raised it when it stamped; read() stamped on a title that differs from the one read last
  only while it was down, and lowered it. Nothing else stamps, and the 15 s stays. The flag had a hole that fix round 4 closed (below), and the difference
  it said no flag could avoid: a title the output never showed, set after one it did within the same stretch between two reads, was timed from the
  earlier one.
- The red tests are a fake Codex that runs a turn after Enter and ends it on a spinner frame: a second picture and a second message a minute of moved
  clock later, on a held run, on a run on another machine and on main's own pane.
- The class, not the case: a property test in the pure file (tests/unit/shared/codex-title-watch.test.ts) plays 10,000 random steps (100 sequences, a fixed
  seed): a title set in the output (spinner frame, plain title, the same title again; BEL or ST; OSC 0 or 2), a title the output never showed, other
  output, a chunk cut in two with time between the pieces, time passing, a read and a read that failed. The reference knows each true moment and allows
  only what cannot be avoided; it also checks the time since the title was set after every step. Last round's rule, a clock every read stamps and the
  first mend's all fail it, and so do four mutants of this flag.
- The live check's Codex tab no longer reads a clock of its own: its ready wait, readings and start-up wait go through the run's own reading
  (readCodexScreenOnce: the run's holder read and the run's clock), so they pass only where the door would. A second clock stays, fed the same output and
  never read, only asked how long since a title was set, for the claim's reading of the placeholder and for the notes. No live step was added: the
  check's test 7 already pastes a second picture (Snap) into the same Codex tab after the first one's turn has ended (the model stand-in answers it, no
  model is called) and test 8 a third; what changed is that the wait between them now goes through the run's clock. A paste also notes whether a stale
  title was set aside during it.
- The known issue's sentence is true of the code: 15 seconds from the title was set; for a session kept while the app was away, from when the app took it
  back (the run's clock starts at its opening, its replay stamps it when that carries titles, and the first read stamps nothing: it has no earlier title to
  differ from). A door test pins it: a run opened with a spinner title the output never showed, read for the first time after the limit, gives no title.
- Two nits: a press in the terminal whose last look found no composer to read (Codex's transcript view open) now says the picture may already be
  there; the guard beside the title read says the readers return before they ask.

### The review of fix round 3 (fix round 4, same branch)

An independent review found one thing in the words and one in the rule. Each is its own commit, a red test first where code changed.
- The known issue's clause for a session kept while the app was away was untrue of the first read. A run the app opens on taking a session back starts its
  clock at its opening; its replay stamps it when that carries titles; the first read has no earlier title to differ from and stamps nothing. So the 15
  seconds count from when the app took it back, and the known issue, the clock's comment, the pin in app-knowledge.test.ts and the line above now say so. A
  door test pins it: a held run and a run on another machine, opened with a spinner title the output never showed, first read after the limit, give no
  title.
- The flag lost a title the output had set while a look's answer was on its way. The answer carried the earlier title, the output set the turn's last frame
  meanwhile, and the read lowered the flag for a title it had not seen; the next paste a minute on saw a changed title with the flag down, counted it as
  set just now, and answered busy for 15 s. (It needs the door's last look to overlap the turn's last frame by a few milliseconds; the old clock did the same.)
  The flag is gone: feed() keeps the text of the last title the output set (at most CODEX_TITLE_TEXT_MAX, 1,024 characters; a longer title, or one begun and
  never ended, keeps nothing that grows), and read() stamps a changed title only when it is not that text. So the in-flight case is timed from the output,
  and a spinner the output never showed, read after the output set another title, is timed from the read, as a title the output never showed should be. A
  title longer than the bound is timed from the read that saw it (the side that holds a session back). One case no text can tell: a title the output never
  showed that is the very text the output set last is taken for the output's. The property test plays looks answered before the output's next titles, and its
  reference no longer allows the old difference; five mutants of the new rule (never kept, a cancelled title kept, the bound off by one, a long title
  poisoning the next, a long title kept as empty) are each caught.

### Open

- The Windows title reading is mended in code and unit tests (the recorded titles replayed, a fake Codex whose echo is fed through
  the run and that runs a turn and ends on a spinner frame, a running turn for six minutes of moved clock, a random-sequence property). Until the merge's own run, NO RUN had met a stale title since the mend (a green run proves only that the
  mend broke nothing). That run (the beta.42 aggregate, 6bd4f8734, the Windows arm64 leg of the paste check) met one: the third wait at the
  Codex prompt took 6.7 s with a spinner title set aside as stale, and the Codex paste after it (a Claude Code tab and the Codex tab at once) was
  sent whole, its placeholder seen; that leg passed 8 of 8. On the other five legs no title was set aside. So the mend has met the real stale
  title once, on one leg, and held. The run of a branch's tip notes each Codex wait (`codex-tab-waits`) with whether a stale title was set aside,
  so a run that meets it shows it. A hint for a session that still reads busy (press the paste key) is the product's own and was not tried on
  a Windows leg.
- The threat model's rows for the app side are not updated yet (stage 2 left it). The helper crate says 0.4.0 where the docs
  say 0.5.0.
- Stages 4 to 7 (Windows and Linux behind `picture`, the setup guidance #814) are not started.
- The WP1 legacy Codex ledger and manifest got four rows (`helper/probes/b41-wsl-setup.sh`, `tests/e2e/remote-app-machine.spec.ts`,
  `tests/unit/shared/codex-screen-title-stale.test.ts`, `tests/unit/shared/codex-title-watch.test.ts`).
