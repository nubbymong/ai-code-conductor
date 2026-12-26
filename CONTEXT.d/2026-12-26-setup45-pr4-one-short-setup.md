## 2026-12-26 -- A new install is one short setup (2.1.3-beta.45, SET45 PR 4)

A computer the app was never used on opens one walk: Your assistants, Your sessions, What the app adds, What the app
keeps, There is a lot more, Permissions on this Mac (macOS only), Name this computer, Your first session. It takes the
place of the old setup window and of the old setup pages, which are deleted, with the 342 lines of onboarding.css
only they used. One rule says when it is due
(src/renderer/setup/due.ts): never for a person who updates, and no later version walks anybody through a setup again.

- A person who updates from 2.1.2, beta.43 or beta.44 meets no new setup; one who stopped in the middle of the old setup
  starts the new one at its first page. Going back to beta.44 after a finished new setup opens no setup there: the walk
  writes completedSteps (every beta.44 step id), setupVersion and lastSeenVersion, and settings codexAnswered and
  loggingConsentSeen. Held by tests/unit/renderer/setup-upgrade.test.ts with stored files of those versions.
- The dispatch input first_start (off, walk) and its job walk the whole setup in the packaged app on Windows, macOS and
  Linux. It takes the place of the input b32_capture, whose steps and scripts are deleted.
- On a Mac, a first Snap without Screen Recording now says what macOS is about to ask before it asks.
- A machine just added has its accounts read once, and a session header says nothing of a sign-in on a machine that was
  not read yet.
- A "Skip for now" link on the first page is built behind one constant, off as it stands.

- A tab on this computer shows the computer's name in its header ("This computer" without one), as the approved
  drawing shows it; the hover still says which computer that is.
- During the first setup alone, main runs the version check of an assistant that has not been said yes to, one
  switched off too, so the first page can show it as not installed or with its version before anything is pressed.
  Nothing else of it starts until the yes, which Install, Add to PATH and Sign in on its row save first. A setting that
  cannot be read is still refused. The walk on a computer never used found the need.

After review:

- Page one looks at every assistant while the setup is under way, a switched-off one too; an assistant with an install
  or a sign-in under way stays on, and who is on is saved again at the end of the setup.
- A row is busy from the press itself; a look that failed says so and offers Try again; an account is asked only of a
  program that is there.
- The row names the account the first session starts on (the provider's default when it is signed in, else one that
  is), and the session starts on that one. What the account list says later wins over a sign-in made here.
- The last page offers only an assistant that is ready and on, never changes the chosen one without a press, and sends
  you back to page one when none is ready.
- Page five's cards take their words from the guide's walks, under "Each one shown in steps.".
- The smallest window (1280x720) is pictured too, and the walk holds that no page of the setup needs a scroll bar
  there or at the drawing's sizes.
- The sign-in address shows as one line, cut at its end, whole when copied.
- An assistant that is off, its account never read, says nothing of who is signed in. Its button switches it on, reads
  the account, and starts a sign-in only when that says it is not signed in.
- Only an answer switches an assistant off, on leaving page one and at the end: one still being looked at, or that
  could not be checked, stays as it was saved, and no answer is made up for it.
- The last page says why a save of who is on was refused, and Start tries it again.
- On Windows the box of a failed install shows the command and the error's own words, without the lines that only say
  where in the command the error stands.
- On a Mac the permissions page names the app as the list in System Settings does.
- Gone with their last callers: platformConfigUnreadable, src/main/account-identity.ts, sentinelTransparencyText,
  defaultUpdateChannelForVersion and the renderer's copy of brand-icon.png.

ADR-009 note: this changes IPC channels and the preload bridge (the old setup window's channels are gone, the new walk
has its own), removes the setup terminal from main and with it its branch in the PTY write path (the SSH branch itself
is unchanged), changes the macOS permission flow, lets the first setup run the version check of an assistant not yet said yes to or switched off, and
adds one read of a machine's accounts after Add. The adversarial pass is the one before the release candidate, over the
whole release; these are what it has to look at here. The Codex review of this lane ran and its findings are mended.

### Left for later

The update flow (SET45 PR 5) keeps what is left of the old harness: what is new, the machines page and Codex's sign-in
after "yes". Also left for it: the unused "fresh" form of the notes page, the rules of onboarding.css that its screens
still use, and the unused exports of the capture seed.
