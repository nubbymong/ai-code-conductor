# ADR-064: The app stays on Electron 44 until 46, because 45 leaves some windows without input

- Status: Accepted (2.1.3-beta.40, lane ELEC40); point 3 amended 26 December 2026 (2.1.3-beta.44); the version
  of point 1 raised 31 December 2026 (2.2.0-rc.2)
- Date: 2026-12-19
- Related: issue #816 (the fault and its measurements); CONTEXT.d/2026-12-09-b33-db-dependency-bumps.md
  (the move to 45 in beta.33); CONTEXT.d/2026-12-19-b40-electron-44.md (what was run, and its
  numbers). 061 is held for another lane.

## Context

From 2.1.3-beta.33 to beta.39 the app ran on Electron 45.6.1. On it a few starts in a thousand give
a window that draws, whose page runs, and that takes no click and no key until its page is loaded
again. A person sees an app that looks normal and does not answer, and with a session open,
closing it from the taskbar asks its question in the same page. It happens with no test tool attached (2 of 944 starts). Measured
on the same hosted Windows runners, the build drawn at random: 45.6.1 15 of 1,498 starts, 45.8.2 (the
newest 45 then) 13 of 1,500, 44.13.3 (the newest 44) 0 of 1,503. The input is lost inside Chromium,
between the browser process and the page's process; why is not known.

The ways out were:

- **Stay on 45 and have the app find such a window and load its page again.** A reload freed every
  one of them. It leaves the fault in, adds a hidden press and a reload to every start, and has to be
  right on three systems for a fault seen on one.
- **Wait for a later 45, or take 46.** The newest 45 had the same fault, and 46 is not stable yet.
- **Go back to 44.** 2.1.2, the stable release, runs on 44.5.1. The risk is the other one: a newer
  Chromium has written the user's data folder, and an older one has to open it.

The choice was made on those numbers. The proof run on the finished change then showed that 44 is not free
of the fault: with no test tool attached, 1 of 3,228 starts of 44.13.3 gave such a window, with the same
readings as on 45 (the browser process sends the input, the page gets none, only a reload frees it). In the
loop that tells the builds apart it was 45.6.1 24 of 2,428 and 44.13.3 0 of 2,428. All starts of 44.13.3 on
Windows x64 together: 1 of 7,159.

## Decision

1. **The app runs on Electron 44.13.3, one exact version.** package.json holds no range, so nothing
   but a commit can move it.
2. **No Electron 45 is taken.** tests/unit/meta/dependency-floors.test.ts refuses the major in
   package.json and in the lockfile, and Dependabot ignores 45.x. 46 and later are proposed as before.
3. **The app gets no check for a window without input, and no net for one, in 2.1.3-beta.40.** The first was
   decided while 44 had shown none. 44 makes the fault far rarer and does not take it out, so a passive net was
   read before it was built: when Electron says the window is not answering, ask the page whether a press has
   reached it, and load the page again when none has. The event is there: it came about 16 seconds after every
   press in 11 such windows. But a healthy window can give the same answer, a frame of another origin that hangs
   for one, and the whole app would have been loaded again for it. After the page is loaded again, an open local
   tab is lost: Resume ends its shell and starts another. So it is not built, and the known issues name the way
   out. A question that counts mouse moves and the window's focus as well told every case of that run apart, and is the one to read further if a net is
   wanted later (CONTEXT.d/2026-12-19-b40-input-net.md has the readings).
4. **What was written for 45 stays**, because 46 needs it and 44 is not changed by it: the Buffer
   given to the previous Snap's page, and the trace reader that takes both formats.
5. **A press that only works through the page's own code fails the end-to-end checks.** They used to
   log it and go on, so they passed on 45 while windows were without input. The readings are kept, and
   the test then fails (tests/e2e/helpers/launch-stall.ts, `clickKept`).

A move to 46 is made by showing the same two things again: the rate of windows without input over at
least 1,500 starts of each build on the same runners, and a data folder opened both ways. A rate as low
as 2.1.3-beta.40's needs several thousand starts to be seen at all; what later builds gave is under
Consequences and in the amendment.

## Consequences

- A user can still meet a window without input, on Windows. At 2.1.3-beta.40 it was about once in some thousands
  of starts instead of a few times in a thousand; later builds on the same Electron met it more often.
  2.1.3-beta.44's, without the look at its start, gave 12 of 5,118, 37 of 5,751 and 21 of 1,643 starts in
  three runs: 70 of 12,512, all but one on Windows on Arm (the amendment below). 2.1.2, on 44.5.1, was not
  measured.
- The end-to-end checks that now fail on it can, very rarely, go red for this cause and no other. Their
  message names it.
- A data folder of beta.33 to beta.39 opens on 44.13.3 with everything in it, on Windows, macOS and
  Linux, and opens on 45 again afterwards (the fragment has the table). No migration is needed.
- 44.13.3 is past every Electron advisory the move to 45 closed, and every one Electron has published
  for 44. Electron plans to support 44 until 2 March 2027, when 47 becomes stable. 46 is planned for 5
  January 2027, so the move to it has about eight weeks.
- Chromium goes from 156 to 152, which gets its fixes through Electron's 44 releases. Each one is a
  Dependabot pull request, as before.
- If a later Chromium raises the version of one of its own databases so that an older one refuses it,
  this way back is closed for that move. It has to be read before the next major is taken, not after.

## Amendment, 26 December 2026 (2.1.3-beta.44, #816): the app asks its own window at each start, and loads its page again

Point 3 was decided on one case in some thousands of starts. Before 2.1.3-beta.44 went out the two builds were started in turns on ten
hosted Windows machines for 50 minutes each: 2.1.3-beta.43 gave 3 windows without input in 5,148 starts, the beta.44 candidate 12 in
5,118. A person who meets one can only close the app from the taskbar and start it again.

Two more runs ended afterwards. With the check below, the candidate gave no window without input, 0 of 5,757 starts against 37 of 5,751
without it, in turns on ten machines (run 51892665221). And seven states of the code between the two betas, started in turns, show the
fault becoming about twice as often from the change with which the session helper holds every terminal on this computer: 14 of 3,285
starts before it, 73 of 8,266 from it on (run 51890834554). What causes it inside the browser engine is not known.

**On Windows, the question the page asks before it reads its config (`setup:isComplete`) waits until the page has heard a key.** Main sends one that has
no meaning (F24, down and up) with `sendInputEvent` and asks the page, in an isolated world of its own, whether one came. A page
that is drawn, visible and answering, in a window that is shown, and that got none of ten keys, each with 100 ms of its own, is loaded
again; twice in a row at most. Anything else (a page that has not drawn, that does not answer, an error) is not judged, and the page
has its answer five seconds after its question at the latest. The code is src/main/window-hears.ts.

**Amended in 2.2.0 (#1047).** While the window is shown and its page has drawn nothing at all, those five seconds do not run: src/main/first-draw.ts
brings such a page back by ending Chromium's graphics process, and a page brought back may hear nothing, so its keys have to be counted after that.
The answer comes twenty seconds after the question at the latest.

Why this is not what point 3 refused:

- **It asks before anything is open.** The first question comes before the page has read its config, so nothing has been saved, no tab is
  open and none is starting. A page loaded again there loses nothing. The net point 3 refused would have acted later, over open tabs.
- **It does not guess from silence.** A window without input gets none of the keys main sends it (8 of 8 with every kind of press),
  and a healthy one got every one of them (4,334 of 4,334). A page that hangs or has not drawn is told apart: it is not counted.
- **It costs a healthy start little.** Over 5,713 healthy starts the check held the answer 8 ms at the median, over 100 ms in 119
  (2 in 100) and 475 ms at most; the start as a whole was not slower (run 51892665221).
- **It is for Windows alone**, where the fault is.

What it does not do: it does not mend the fault, which is Chromium's, and it does not look at a window later in its life. No channel and
nothing in the preload was added.

Who else meets the key. In the page it goes no further than the check's own listener, which is gone a second after the first key. One listener
of the app is set up before that one and hears the key first: the keyboard shortcuts' capture listener on the window (useKeyboardShortcuts). It
has no shortcut for F24, and at a start the user's own shortcuts are not read yet. In main, window-home.ts watches the window's input too; it
acts on input only while the window's own screen is gone.

## Amendment, 31 December 2026 (2.2.0-rc.2, #956): 44.13.4

The one exact version of point 1 is 44.13.4. It carries 18 changes over from Chromium, put together by Electron's
backport job for security fixes, on the same Chromium (152.0.7977.169) and Node (24.24.0) versions; the API types are
the same. The figures above for Electron 44 were read on 44.13.3. On 44.13.4, with the check at the start in place, 480
starts of the built app under the test tool on hosted Windows machines left no window without input (run 52928312925):
240 with nothing changed and 240 with Chromium's native window occlusion off, half of each on Arm. The check frees such
a window before the test presses a key, and the run did not keep the check's own line, so this does not say how often
44.13.4 gives one. The check stays as it is.

## What a move to 46 needs

A move to Electron 46 still needs the two readings named above. The first is then read with the check taken out, or from the check's own
line in the log, which says each time a page was loaded again.
