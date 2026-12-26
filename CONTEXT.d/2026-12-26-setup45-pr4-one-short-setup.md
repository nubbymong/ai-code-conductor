## 2026-12-26 -- A new install is one short setup (2.1.3-beta.45, SET45 PR 4)

A computer the app was never used on opens one walk: Your assistants, Your sessions, What the app adds, What the app
keeps, There is a lot more, Permissions on this Mac (macOS only), Name this computer, Your first session. It takes the
place of the old setup window and of the old setup pages, which are deleted. One rule says when it is due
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

ADR-009 note: this changes IPC channels and the preload bridge (the old setup window's channels are gone, the new walk
has its own), removes the setup terminal from main and with it its branch in the PTY write path (the SSH branch itself
is unchanged), changes the macOS permission flow, lets the first setup run the version check of an assistant not yet said yes to or switched off, and
adds one read of a machine's accounts after Add. It needs the
adversarial pass before merge, and a Codex review of the assistants page and of a first Codex session.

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
after "yes". Also left for it: the unused "fresh" form of the notes page, the dead rules of onboarding.css, and the
unused exports of the capture seed.
