## 2026-12-09 -- beta.32 lane L10, pass 1: the user-facing surface sweep

The release checklist's surface sweep (AGENTS.md, "User-facing surface sweep") for the lanes
merged into the beta.32 integration branch at 871996ffc: L0, L0.1, L1, L1f, L2, L3, L3b, L4,
L5 (5.1 to 5.4), L6, L7, L9 (and its follow-ups), L11, L11c, L12 to L16, L18, L18b, L19, F2, F3
and L17.1. Lanes L5.5, L17b, L8 and F4 are not merged yet; their sentences come in pass 2.
The owner approved the scope and the build on 2026-12-08: "Dont worry just get on with it i
trust your judgement".

### What changed

- `src/renderer/changelog.ts` and `CHANGELOG.md`: the 2.1.3-beta.32 entry (df9d28452).
- `src/shared/app-knowledge.ts` (the Feature Guide and what Ask Conductor knows): the Machines
  page as cards with a right bar, renames in place, Add by address with Fill from config, the
  helper updating itself when a tab next starts, the Accounts page as cards in the order of
  the week with its Machines row, the tab toasts, Keep running in the update dialog, the
  direct start of a native Claude Code on Windows with Start in PowerShell, Copy one line and
  Copy as shown, and pictures kept off disk. Sentences describing removed UI were rewritten:
  the Check message's counts, the JPEG copy, the note above the terminal, the dashboard tiles
  and one-line rows.
- `src/renderer/tips-library.ts`: new tips for renaming a machine, Copy one line, a kept
  session through a helper update, the direct start and the tab toast; tips that described
  removed UI were rewritten.
- `src/renderer/training-steps.ts` (the tour and Feature Guide cards): the Machines card is
  rebuilt for the cards and the bar and shows `v2-shell-hero.jpg` until `step-machines.jpg` is
  taken again (it shows the old page); the Accounts cards, the Snap card and the update
  dialog's words follow the built UI. `GuidedTour.tsx` needed nothing.
- `README.md`: the hero banner and the shots of the sessions, the Agent Canvas, Tokenomics,
  Logs and Insights are removed, since each shows the old sidebar. The one sidebar shot is
  `docs/screenshots/shot-sidebar.png`, the sidebar refresh shot of CI run 48190878738 (lane
  L16, artifact snap-e2e-windows-2025), whose cards hold the e2e run's stand-in data only. That
  run was on L16's f68d07367, before round F3 (4b47909cc): the shot shows Quick Start's start
  controls always in sight and Saved and Running as two buttons, where the base draws Quick
  Start's rows in a tray (a running row shows its count) and one sunken switch. The
  prose says what is built: the session card, the Accounts page as cards, the Machines page,
  Keep running, the helper updating itself, and Snap keeping no copy.
- `docs/USER_GUIDE.md`: two new sections, "The Machines page" and "Notices, copying and
  pictures", and the Accounts page as cards; sentences about the card's Windows rows and the
  note above the terminal now name the bar and the toast.
- ADR-035 (the direct start), ADR-036 (a machine added by its address, with its own name and
  sign-in), and ADR-032's amendment of declared exception 13 (no picture kept on disk).
- Fragments: lane L4's bound of the tools mode names the 4096-byte read of a `docker` found on
  Linux, as does `docs/remote/helper-protocol.md`, and the bullet that announced the Helper
  jobs on the tip names run 48077318343; lane L19rn's announced dispatch is named, run
  48149043319.

### Decisions taken inside the lane

- A shot of a superseded UI is worse than none (AGENTS.md), so the README's old shots are
  removed, not kept until a recapture. The PNG files stay in the tree: the README staging
  manifests under `scripts/readme-shots/stage/` and two tests name them.
- Every pin of an earlier beta's release-copy test that the new words broke was moved to the
  new words in the same commit, each with a dated comment saying why; none was deleted.
- The WP1 gate's P13 matched `beta31-release-copy.test.ts` once a new pin named the other
  assistant; the pin was split so the file stays outside the gate, as it was.
- `tests/unit/renderer/beta32-release-copy.test.ts` pins what this beta took out and put in.

### Tests

- Through the host runner: the 47 surface test files had 9 tests red (run 5, 3 files): old pins
  against the new Feature Guide, tips and cards, and two new pins waiting on the README and
  the guide. With the 18 README and guide readers
  added, 11 tests were red on the new README and guide (run 6, 8 files), 1 after the pins moved
  (run 7), and then all 65 files green (1643 tests).
- The new test: 3 of its first 8 red with the base README and guide, and 3 of 8 red with the
  base tips, cards and Feature Guide; 9 of 9 green with the ADR block added.
- The WP1 gate and traceability: 46 green first; red mid-lane on P13 (above); green after.
- Typecheck green; the guards GUARDS GREEN.

### ADR-009 notes for #320

This lane touches no security-sensitive path: it edits the changelog, the Feature Guide text,
tips, cards, README, the user guide, ADRs, fragments and tests. ADR-035 and ADR-036 record
decisions whose passes are tabled to the round before stable: the direct start's command line
on Windows, and the credential store and SSH sign-in for a machine added by its address.

### Open points

- `src/renderer/components/SettingsPage.tsx` (:629, :642, :721) still names Save sessions; the
  update dialog's button is Keep running. Not this lane's file.
- `helper/src/tools.rs` (:107-109), the module doc's bound paragraph, does not name the
  4096-byte read the protocol doc now names. Not this lane's file, and Rust is not built here.
- The Machines page has no way to open the Feature Guide.
- `step-machines.jpg`, the README's removed shots and the hero banner need a recapture of the
  new UI before they come back. So do the README's sidebar shot (it predates F3, above) and the
  Feature Guide cards' own shots that show the old sidebar: `step-tokenomics.jpg`,
  `step-insights.jpg`, `step-logs.jpg`, `step-memory.jpg`, `step-combined.jpg` and
  `step-session-options.jpg`. A recapture from a CI run on the integration tip covers them.
- `src/shared/remote-machines.ts` (not this lane's file; the follow-up round's text fix):
  `REMOTE_OTHER_HELPER` (:59) is the hover of the Machines page's "Helper file differs from this
  build" line and still says to press Check, and that until then a new tab takes the usual SSH
  path. Since L15 the next tab that starts there installs it first; a true line: "this build
  carries a different session helper file; the next tab that starts there, or Check, installs
  it". `REMOTE_SWITCH_TEXT`, drawn under the remote switch in Settings, has four stale
  sentences: a Check's message counting the files it removed (a Check now says Checked),
  signing an account in from the machine's card (now the Machines row on the Accounts page),
  and twice the card saying whether SSH Persistent tabs are kept (now the bar's Connection).
  `REMOTE_ROUTE_POINTS` says the same of the card but is drawn nowhere.
- `MACHINE_TEXT.earlierKept` and `earlierRemoved` (`src/main/remote-helper/machines.ts`, :852-853)
  are no longer drawn: a successful Check says Checked (MachinesPage.tsx `onCheck`). Their words
  ("a Check after that session ends removes them") predate L15's sweep after a session ends.
  `tests/live/remote-helper-device.live.ts` (:1884 and :1928) and several unit tests in
  `tests/unit/remote-helper/machines.test.ts` (the kept words at :999, :1121 and :1147; the
  removed words at :999, :1013, :1132, :1158, :1192, :1208 and :1241) pin them; they are for the
  owning lane, which changes every one of those pins with the words.
- `src/renderer/components/CloseDialog.tsx` is no longer drawn; a test still pins it.
- `tests/live/remote-machine-tools.live.ts` (lane L5) is not run in CI yet.
- Pass 2: the sentences for L5.5, L17b, L8 and F4 once they merge.
