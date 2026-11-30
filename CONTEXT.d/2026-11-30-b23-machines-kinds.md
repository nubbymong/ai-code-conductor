## 2026-11-30 -- Machines page: each machine's kind and mark, last seen, and a list that filters and sorts

aicc_planning#464, for 2.1.3-beta.23. Built from the approved mockup "machines-464" (v2 approved
on the canvas; v3 added the toolbar, organising by last seen and filtering for many machines, and
was built without another review, as asked). The first build was cut off by a PC crash; this
work resumed from its uncommitted tree.

- **What a card shows.** Each machine's card leads with the mark of its system
  (`src/renderer/components/MachineMark.tsx`): Windows, macOS, Ubuntu, Rocky Linux, Debian,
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
- **Open.** The ticket asks for a trademark check of each mark before it ships (Apple's logo in
  particular); the approved mockup uses these marks, so that check is the owner's call before
  stable. Windows and macOS hosts cannot be added yet; their kinds are drawn already.
- **Tests**: `machine-kinds`, `os-release`, `machines-system`, `this-computer-system`,
  `machine-list`, `machine-mark`, `machines-this-computer`, `remote-machines-list`, plus the
  updated section, accounts, handler, nav and Pi-notes tests. Each new pin was proven red under
  a mutant of the behaviour it pins.
