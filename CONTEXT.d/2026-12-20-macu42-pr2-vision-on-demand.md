## 2026-12-20 -- Vision's browser starts at the first vision call, and ends when it is not used (2.1.3-beta.42, #787, PR 2 of 2)

An outside Mac user reported that Vision's headless browser starts with the app: on a Mac a second Google Chrome shows in
the Dock with a window nobody can see, opening their own Chrome seemed to do nothing, and after quitting their Chrome the
other one stayed and needed a force quit. Everyone, on every system, paid for it too: about a dozen processes and some
hundreds of megabytes from the first second, for a person who never asked an agent to look at a page. This PR changes
**when** the browser starts and ends, not **what** it is.

**The measure (GitHub's hosted runners only; no person's Mac, no machine of ours).** `scripts/ci/vision-browser-probe.mjs`
starts the runner's browser the way the app does (the program itself, detached, headless, its own profile folder, a loopback
debug port), reads it, ends it as the app ends it and checks nothing is left. It is a dispatch input of `ci.yml`
(`vision_browser_probe`, off by default, one leg per system) and its table lands in the run's summary and artifact.
Runs 50690710145 and 50693939513 (Chrome 159, `macos-latest`, arm64; the second added what the system calls ours after `open -a`), the questions the reporter's account raised:

| Mac, as the app starts it now | Reading |
|---|---|
| (a) Does the system list it as an app the Dock shows? | Not at first (BackgroundOnly), so not in the Dock. After `open -a "Google Chrome"` it is listed Foreground, which is what the Dock draws, with a window nobody can see (the reporter's second Chrome) |
| (b) `open -a "Google Chrome"` while it runs (what a click on Chrome in the Dock, Spotlight or Finder does) | Started nothing of its own: it woke the app's browser, the same bundle, and the app's browser became Foreground. Bad: the person's own Chrome does not open |
| (c) The person's own Chrome (own profile) quit, as Command-Q ends it | The app's browser kept running and answering, listed Foreground afterwards: it stays in the Dock until it ends. The harm is the wake in (b); the quit only leaves it showing |
| Microsoft Edge started the same way | Listed BackgroundOnly before, after `open -a` and after the quit; `open -a "Google Chrome"` started a Chrome of its own. Works, because Edge is not the bundle the person opens |
| `open -n -g -j -a "Google Chrome"` (a second instance, background, hidden) | The browser never answered on its debug port in 40 s: no cure on the runner. It would not change which bundle `open -a` finds in any case |

The cure for the Mac is therefore **not** a different way to start Chrome. What is left that helps, and is in this PR, is that
the browser only exists while a vision tool is in use and for 15 minutes after the last call, so the window in which a click
on Chrome meets it is the time an agent is working with a page, not every minute the app is open. Choosing Edge for Vision
avoids the clash on the runner; there is no place in Settings to choose the browser yet, and that is the browser picker the
Settings work will bring (not in this PR, and not a silent change of the person's choice). The Mac reading is a known issue
in `app-knowledge.ts` with the one thing a person can do now: Stop browser in Services before opening Chrome.

**Memory and processes, measured not claimed** (run 50693939513, the same browser started the way the app starts it, bare and with the
page one session holds; resident size summed over the processes counts shared pages once for each process, so it overstates; the
third figure is what the processes hold of their own: private working set on Windows, proportional set size on Linux,
the system's footprint on macOS, which could not be read for the bare browser):

| System | Bare: processes, resident MB, own MB | With one session page | Left after the end |
|---|---|---|---|
| macOS arm64 | 13, 1118, not read | 16, 1464, 355 | 0 |
| Windows | 15, 725, 207 | 17, 891, 265 | 0 |
| Linux | 19, 1596, 428 | 22, 1923, 471 | 0 |

So a computer where no agent looks at a page saves 13 to 19 processes and, of memory of their own, about 200 to 430 MB (about 360 MB
on a Mac with a page open), from the first second to the first vision call. A person who does use Vision pays the same once, at the
first call, and again after a gap of 15 minutes with no session holding a page at work.

**What changed.** The boot reads the Vision switch and starts nothing. Every vision tool (status and screenshot included)
is a vision call: it starts the browser if it is not up, waits for it within the tool's own time (30 seconds), and says what
went wrong when it cannot. Two calls at once start one browser; a call that comes while the browser is ending gets a fresh
one after the end. The end is not a crash: it re-arms the relaunch breaker and the heartbeat has no config to
relaunch from. Stop browser, the Vision switch and the quit during a start end it without a trace. When the idle end took a
session's page, that session's next page command is told so (until it opens a page again with vision_navigate). Services shows
the browser as **Idle** (still, no dot, not a fault) when nothing needed it.

**The end rule (the main session's ruling on the review, 21 Dec 2026).** A page an agent opened holds the browser while the session that opened it is at work,
and at work is what the session list shows: the card's working mark (output moving or sub-flows running, not asleep, not asking
for you, nothing ranked above it). That mark lives in the window, so the window sends main the list of the sessions it draws
working when the list changes (`vision:sessionsAtWork`, one way, the app window's own frame only; one rule, `cardWorking`, now
drawn by the card and read for the list), for every session alike, on this computer or another machine. While a session
holding a page is in that list the idle end re-arms instead of ending; when it stops working, waits for you or ends, the 15
minutes count from that moment. teardownVisionSession tells the switch whether the ending session held a page, so the end of
the last holder arms the end 15 minutes after it. A session at work that holds no page keeps nothing. So the browser ends 15
minutes after the later of the last vision call and the last moment a session holding a page was at work, with no call running.
A window that is gone, or whose page died, holds nothing.

**Sign-ins.** Each session's page sits in a browser context of its own that the manager creates (`Target.createBrowserContext`),
which the browser keeps in memory only: a sign-in an agent makes there ends with the browser, as it already ended with the
session. The profile folder (`<browser>-debug-<port>` in the temp folder) is never deleted, so a sign-in saved to it (the
default context's, which a session uses only where a separate context cannot be made) survives the end.

**The PC's sleep.** The resume event starts the 15 minutes again (noteVisionResume). Besides it, an idle timer that fires more
than a minute after its due time is a wake, by the wall clock: armIdle keeps the due time, and a late timer touches the clock
and arms again instead of ending. So the order of the wake's events does not matter, and a wake with no resume event is covered.

**Services.** Starting is drawn with the waiting part (WAIT42 PR 3's `WaitEdge`, now in the branch through the aggregate):
the line moving along the lower edge of the MCP server row's own line (the row's lower edge while it is folded), nothing for its
first 300 ms, then the part's quiet word, Starting, on that line beside the pill; after 5 s it reads Still starting and counts
the seconds beside it. The word is on the row itself because the pill says the server's own state (Running) and the Browser
figure that also says Starting is in the counters fold, which is shut in the Simple view. A browser started with Start browser reads Running with its own hover line,
"Started from Services; stays until Stop browser" (the idle end leaves it); the hover lines take the minutes from
`VISION_IDLE_MINUTES`.

**What a remote session's Vision does.** The same: its tool calls reach the same server through the tool stream, so the
browser is this computer's, starts at the first call of any session (local or remote), is pinned per session as before,
and a remote session's call counts as a call for the 15 minutes. Its working holds its page exactly as a local session's
does: the window draws its card from the same pty output and the same rule, and sends its id in the same list.

**The review round.** The session contract's count of stores held under no row of the release table, notHeld 117 to 118
(`lostPages` in vision-manager.ts, let go of by teardownVisionSession, the call the release table's vision row makes), was
accepted in review. The list of sessions at work adds no store per session in main (a snapshot the window replaces whole), and
the count in provider-name-ceilings.json is unchanged: the new code asks no assistant by name. `startBrowserAtBoot` is renamed
`startVisionBrowser` (the first call's start, not the boot's); a start step says `started` as a field; vision_status reads the
reason a browser could not be made ready directly. The crash keepers check's Linux reading of the browser is a hard check now:
a launch that fails, or a browser that does not show, fails the test.

**Not in this PR.** The browser picker, a bundled browser, an in-app browser (the Settings work). The probe's Mac table above
is from the runner only and says nothing about a Mac with Edge, Chromium or Brave installed in other places.
