## 2026-11-30 -- Machines page: each machine's kind and mark, last seen, and a list that filters and sorts

aicc_planning#464, for 2.1.3-beta.23. Built from the approved mockup "machines-464" (v2 approved
on the canvas; v3 added the toolbar, organising by last seen and filtering for many machines, and
was built without another review, as asked). The first build was cut off by a PC crash; this
work resumed from its uncommitted tree.

- **What a card shows.** Each machine's card leads with the mark of its system
  (`src/renderer/components/MachineMark.tsx`): Windows, macOS (a neutral glyph: the owner's call
  below), Ubuntu, Rocky Linux, Debian,
  Fedora, Raspberry Pi, a plain Linux penguin for any other Linux, and a question mark while the
  system is not known. The marks are the app's own simplified drawings, with no id, so any number
  of cards can draw one. Then the system by name and version ("Rocky Linux 9.5"), the
  architecture as a quiet chip, the address (":22" left out), a Raspberry Pi's board ("Raspberry
  Pi 5"), and a status pill: "Seen just now", "Seen 10:31", or "Not reachable" with the mark
  greyed and "Last seen 3 days ago" beside the address. Accounts fold to one line ("Work signed
  in, Personal not"); How remote tabs work is said once, beside the section's title, which is now
  "Other machines (preview)". A machine being added is a card of its own at the end, with
  Install, Cancel and Details.
- **The list** (`src/renderer/utils/machineList.ts`, pure): a search over name and address, Kind
  (Windows, macOS, Linux, Raspberry Pi; every distribution is Linux, a Pi is its own), Status
  (Reachable, Not reachable, Not added yet), a count with Clear, and Sort: Last seen (default),
  Name, Kind. The machine being added always sorts last.
- **This computer** is a card like the others: its mark, OS and architecture (main reads them
  once per run, `src/main/this-computer-system.ts`, and adds them to the status answer for the
  app's own window only), the helper's version and self-test on one line, this computer's
  accounts with Manage (Settings, Accounts). Held terminals is a card beside it.
- **What the probe reads** (`scripts.ts` SYSTEM_READS): the first 4 KiB of os-release (/etc,
  else /usr/lib), the first 128 bytes of the device tree's model, and whether Raspberry Pi OS's
  own file is there. Each file is printed as hex, so nothing in it can end its line or forge
  another; main decodes it and keeps four os-release keys, each bounded and checked against its
  own alphabet (`src/main/remote-helper/os-release.ts`). A value that is off reads as not read,
  never cleaned into something else. Every one of these files can be read by any user: the Pi
  note 6 test (no privilege) now allows exactly these four read-only paths in the probe, and
  pins that they are only read, bounded.
- **Old records keep working.** `release`, `seenAt` and `check.unreachable` are optional when a
  record is read; a record of an earlier build reads as plain Linux, last seen at its last passed
  check (else its Add), and its next Check fills them in. A Check that cannot reach the machine
  keeps what the record had, so the card still shows its system and when it was last seen. A
  machine that answered but refused the key sign-in or the host key is not "Not reachable".
- **Surfaces.** Feature Guide (app-knowledge.ts), tips and the guided tour updated: the boxes
  each card had before ("How accounts sign in here", "Accounts here") are gone, and "Add a Linux
  machine" is "Add a machine". No changelog entry: it is written at the cut.
- **Open.** Windows and macOS hosts cannot be added yet; their kinds are drawn already.
- **Tests**: `machine-kinds`, `os-release`, `machines-system`, `this-computer-system`,
  `machine-list`, `machine-mark`, `machines-this-computer`, `remote-machines-list`, plus the
  updated section, accounts, handler, nav and Pi-notes tests. Each new pin was proven red under
  a mutant of the behaviour it pins.

### Review of the build (same day)

A separate review (spec and quality) found one behaviour bug and several smaller things; each is
fixed in its own commit after the first.

- **The install question stays in view.** The machine being added is a card in the filtered
  list, so a Kind, Status or search filter set before Add a machine could hide the question
  while Add waited on it. The question opening now clears the filters.
- **"No other machines yet" only when it is true**: not under a list that did not load, nor in a
  build with no Linux helper (where Add is off). The line above the list says why instead.
- **One-line rows, as the mockup draws them** (`src/renderer/components/MachineRows.tsx`): held
  terminals (name, kind and start time, Attached or Detached), sessions kept on a machine (Open
  in a tab, Kept running, Ends soon, Program ended), account rows on a machine's card (Signed
  in, Not signed in, Unknown; Sign in and Sign out without the machine's name, which the card
  already is), and "Self-test passed 09:14". The longer sentence each said before is the hover
  text, and a screen reader hears it after the words.
- **Required fields.** Main always sends a card's kind, system name, architecture and reach, and
  the question's Details lines (main and the page ship in one build), so the page's fallbacks for
  an "earlier main" are gone.
- **This computer on macOS** without Electron's own system version reads "macOS", not the Darwin
  kernel's version (os.release() stands in on Windows only).
- **Small things.** `hx` is written once in scripts.ts; one hex decoder (os-release.ts hexText)
  serves the review's host read too; stale "Accounts here" comments reworded; the README's
  Machines paragraph and the protocol reference (docs/remote/helper-protocol.md: the probe's
  `os-release`, `board` and `rpi-os` lines) updated.

**The owner's call on the marks.** The ticket says to check each owner's trademark terms before a
mark ships, and to use a neutral glyph with the OS name where a mark is not allowed. The first
build drew the apple, Windows and Raspberry Pi shapes as the approved mockup does. Answer (owner,
30 Nov 2026): Apple's trademark guidelines do not allow its logo without permission, so macOS
uses a neutral glyph, a plain laptop outline, shown with the OS name "macOS" (This computer's
card on a Mac, a machine's card; the Kind filter names it "macOS" in words and draws no mark).
The Windows, Raspberry Pi, Tux and Linux distribution marks ship as approved. The mark test
fails if an apple shape comes back (anything filled or curved, or any other drawing), and the
Feature Guide says what a Mac shows.

### Recheck of the fixes (same day)

A second review of the fix commits found one logic slip and some smaller things; each is fixed
in its own commit.

- **The folded Accounts line agrees with its rows.** It counted any account whose folder there
  the app on another computer made as not signed in, though the row reads Signed in (with Sign
  out) when the machine's own sign-in is that account. `accountMark` now takes the state alone,
  as the row does. A machine's card lists the accounts in the order they were added, as This
  computer's card and Settings do.
- **No field nothing reads.** A card no longer carries the old system line ("Linux x86-64"), and
  the install question no longer carries its sentence (`consentText` is gone); the card asks its
  own question and shows the Details lines.
- **This computer's card.** A failed self-test prints its reason after the time ("Self-test
  failed 09:14. No reply."); a passing one keeps its detail on hover. With no helper version
  (the helper off, the default) the line reads "Helper version not known". Without main's read
  of its system, the card still names the platform's system beside its mark.
- **Small things.** The card of the machine being added is a plain list item, with the question
  as the group; the tabs line on a Not reachable card is no longer drawn as a warning; the
  Status filter's dots are the rows' RowDot; two comments say what happens when main sends no
  system. Fixture user names in this branch's files are dev (others are a separate sweep).

**Before stable.** The guided tour's Machines screenshot (`step-machines.jpg`) shows the page
before this change and is retaken on the test VM. The ADR-009 adversarial pass covers this
change (an IPC answer and the remote probe script).

**Before a beta.23 build checks the Pi.** Its admin hears that the probe now reads
world-readable system files: /etc/os-release (else /usr/lib/os-release), the device tree's
model, and whether /etc/rpi-issue is there.
