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

### Lines for the beta.45 entry

What is new (one line): Setting up takes one short walk: your assistants, how sessions work, what the app adds and
keeps, the name of this computer, and your first session.

Ask Conductor and the Feature Guide (src/shared/app-knowledge.ts, changed here): the folders, installer, sessions,
troubleshooting, known issues and shortcuts lines that told of the old setup screens, their terminal, their Exit, the
folders step, "Use Codex only" and the Title bar statuses page; the Screen Recording line of Snap; a machine's accounts
after Add; a header before a machine was read.

User guide (docs/USER_GUIDE.md, changed here): getting started, installing from setup, the Providers answer on a new
install, the Statuses button and troubleshooting.

Privacy page (PRIVACY.md, changed here): the data and resources folders are the defaults unless chosen when the app
was set up; nothing in Settings changes them.

This lane's own sentences in src/shared/app-knowledge.ts, for the guide's rewrite, one by one:

- After an update where you chose Keep running, the new version reopens your tabs by itself, with nothing asked, once the pages that decide how a session starts (the Codex page, the indexing notice, deleting old transcripts) are done; the release notes come after the sessions are back.
- A tab on another machine has no refresh there: the Claude Code and Codex dots in its header, and the Sign in to Claude Code row of its menu, say whether that assistant is signed in on that machine, by the machine's last read of its accounts (made when the app starts, after a machine is added or checked, when a tab starts on one of your accounts, once at the start of a Codex session on a machine's own sign-in if the machine was not read for Codex yet, and once more after a sign-in typed in the tab), say nothing until the machine was read and Not read when its read did not answer; the claude.ai part stays this computer's own web session, and is read again when the tab comes to the front and by its Sign in.
- Settings, General, Defaults has the two choices, Hidden or Always shown, under Theme (with a mix of pins you set in the list, neither is pressed).
- It asks for no data or resources folder: a new install uses the default folder, which the setup shows and can change (What the app keeps), and an install that has its folders keeps them.
- A new install opens on the setup, one short walk:
- Your assistants (Claude Code and Codex, each with Install and Sign in on its row; one of them must be ready to go on), Your sessions (a saved config against a running session, the marks of a card and Needs you, closing), What the app adds (the status line, Agent tools and the Agent Canvas), What the app keeps (configs, transcripts and usage figures, and the app data folder;
- GitHub and other machines are only told), There is a lot more (Ask Conductor first, the Feature Guide second), on a Mac Permissions on this Mac, Name this computer (which cannot be left empty) and Your first session, where Start saves your first config and opens it.
- Closed part way, it comes back to the page it was on.
- It is never shown to a person who updates, and providers are changed later in Settings, Accounts.
- The app data folder holds the app's settings, configs and transcript index.
- A new install uses the default folder, shown on What the app keeps, where Change picks another: a full path, for example one with a drive letter or a network share (\\\\server\\share) on Windows, or one starting with / on macOS and Linux.
- A folder that cannot be used, or that holds something else, is refused on that page, and the app restarts once by itself to use another folder and comes back to the same page.
- After the setup the folder cannot be changed.
- From the first session on, what the app saves goes to the CONFIG folder inside the resources folder (inside the app data folder, unless an earlier version saved another one).
- On a Mac, Snap needs the Screen Recording permission for the app, for a region and for the window list alike (the first time, the app says first that macOS is about to ask, and macOS asks): without it, Snap says so, offers Open System Settings (Privacy and Security, Screen Recording) and captures nothing, and after you switch the app on there you quit and reopen it and press Snap again.
- A beta or rc build checks the beta channel from its first start, a stable build checks the stable channel unless Beta is already saved (you chose it, or a beta build ran here before), and a channel you choose yourself in Settings is kept whichever build you run.
- While the beta channel is the one in effect, the title bar and the footer show a Beta mark (RC on an rc build), as do, beside the app's name in their top bar, the setup's pages, the release notes page and the one-time pages shown after an upgrade, which cover the title bar too.
- The setup of a new install cannot be finished until Claude Code or Codex is installed and signed in: on Your assistants, the row of each says what it still needs.
- Install runs the maker's own installer and shows its lines, with Stop; an install that fails says why on the row, with Try again.
- Where the installer's folder is not on your PATH, on Windows the row offers Add to PATH; on a Mac or Linux the app looks in that folder itself.
- With one of them ready, Next goes on without the other, which you can add later in Settings, Accounts.
- The pages of the setup and the ones after it (the release notes page, and the one-time pages shown after an upgrade, such as the Do you use Codex? question) all have the window's own minimize, maximize and close at the top right on Windows and Linux, and the bar along their top moves the window; on a Mac the window's usual buttons stay at the top left.
- This does not yet cover an SSH tab's terminal: its console host stays until you quit the app.
- The setup's page What the app keeps can say that the app cannot write to a folder, that a folder has files in it, or that the choice could not be saved.
- If that file cannot be written, for example because the home folder is read-only or full, or is there but cannot be read (it is damaged, another program has it open, or it is not a single list of names with text values), the app leaves it exactly as it is and saves nothing, rather than replacing it with one that holds only the latest change: another folder chosen in the setup is then not taken, and after the restart the page says that the app cannot write to it.
- At the end of the setup the folders in use are written down in the same file, and a failure there is not said.
- Workaround: free some space or make the home folder writable, or repair the file or remove it (keep a copy first), then choose the folder again.
- The setup only tells you about GitHub; connect it in Settings, GitHub tab.

Tips: none needed.

README, for the lane that rewrites it: getting started still says the app asks for Data and Resources folders when it
first opens and still describes a setup wizard with "Run it for me" and "Use Codex only".

The pages and what each says, for the guide's writers:

- Your assistants: Claude Code and Codex, one row each, with Install, Sign in and the account that signed in. One must
  be ready to go on.
- Your sessions: a saved config against a running session; the marks of a card (Needs you, Working, Idle, Ended,
  Disconnected); closing a tab ends its session, and the app can bring sessions back.
- What the app adds: the status line, Agent tools, the Agent Canvas. The assistants' own settings stay as they are.
- What the app keeps: configs, transcripts, usage figures and the app data folder, which can be changed here only.
  GitHub and other machines are told of, for later.
- There is a lot more: Ask Conductor first, then the Feature Guide.
- Permissions on this Mac: Screen recording (can be allowed here, can be skipped), Local network and the Desktop,
  Documents and Downloads folders (asked when first used).
- Name this computer: the name in each session's header and on the Machines page. It must be filled.
- Your first session: a project folder and the assistant; Start opens it.

### Left for later

The update flow (SET45 PR 5) keeps what is left of the old harness: what is new, the machines page and Codex's sign-in
after "yes". Also left for it: the unused "fresh" form of the notes page, the rules of onboarding.css that its screens
still use, and the unused exports of the capture seed.
