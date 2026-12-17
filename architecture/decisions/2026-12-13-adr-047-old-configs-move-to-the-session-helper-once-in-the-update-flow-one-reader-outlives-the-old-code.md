# ADR-047: Old configs move to the session helper once, in the update flow; one reader outlives the old code

- Status: Accepted (the owner's decision of 2026-12-13: everyone is moved to
  the session helper at the upgrade, with no ssh and tmux fallback; beta.38
  puts everyone on the helper and beta.39 deletes the old session code).
  Built by lane MIG38 of 2.1.3-beta.38 (the upgrade migration).
- Date: 2026-12-13
- Related: ADR-046 (one remote path: no switch and no old path to choose),
  ADR-030 (one session helper on every machine), ADR-009 (adversarial review;
  betas table it to the round before stable)

## Context

ADR-046 put every remote tab on the session helper: a config whose machine
is not added starts nothing and says Needs helper, with Install. An upgrader
from 2.1.2 or an earlier beta has saved SSH configs, open tabs and sessions
left running under tmux, all written by code that beta.39 deletes. Without a
migration, each of those configs would meet Needs helper one tab at a time,
and a session left under tmux could only be ended by the code being deleted.

The owner's rules that bind it: adoption and migration happen ONCE, in the
first install or update flow, never as a later prompt; Install is a press,
never a prompt; nothing an older build saved is rewritten (the one change is
End's: a session it ended leaves the saved registry of left-running
sessions, as the Machines page's End does); no explanatory sentence in the app (states and one-to-three-word actions); a mockup is one
user screen built from approved parts.

## Decision

1. **One page of the existing update flow.** A step of the onboarding
   registry (`machinesMove`, sinceVersion 2.1.3-beta.38) sits straight after
   the notes and before the resume gate. The harness shows it only while main
   says it is due: the mark absent and a machine to ask or a session left
   under tmux. Main reads that with the config load, before the launch
   decision fixes the pages.
2. **One reader of old data** (`src/shared/upgrade/old-data.ts`) reads what
   2.1.2 and every beta since saved (configs, open tabs, the left-running
   registry, the old switch) as plain shapes. It imports no old session code
   (an architecture test holds its import list), so it outlives beta.39's
   deletion.
3. **The plan and its mark** (`src/main/upgrade/`): a row per machine an old
   config reaches, its configs, its state; a row per session left under tmux
   whose saved destination still matches its config. The mark
   (`upgrade-move.json`, beside the machines file, never in app-meta) is
   written when the page is passed, or silently when there is nothing to ask;
   an unreadable store writes nothing. One counts line is logged at every
   start while the mark is absent; it counts and never names a host.
4. **Install through the Add panel's own doors.** A row's Install runs
   PREPARE for one of that machine's configs (nothing reaches a machine
   before it), shows the Add panel's consent with its words unchanged, and
   only that consent's Install runs ADD. Install all asks each consent in
   turn. No password is typed on the page.
5. **The ender** (`src/main/upgrade/end-left-tmux.ts`) ends a session left
   under tmux without the old session code: the same clean-up on the user's
   press, the tmux session by its sanitised id, sudo only non-interactively.
   It signs in as Add does: the press is the user's own (the sign-in's retry,
   so a key's passphrase is asked in the sign-in dialog), and a saved
   password goes through the askpass. A session it ends leaves the saved
   registry (session-state.json is saved again without that entry); an End
   that ran nothing reads Not available. ADR-046's three tmux keys stay NOT
   YET; their lift now names beta.39's deletion.
6. **Two channels** (`upgrade:move:plan`, `upgrade:move:answer`), the app
   window only, schema-checked; machines are added only through the existing
   PREPARE and ADD.

## What was dropped (the simplification)

- A separate migration wizard or modal: the page is one step of the flow
  that already shows the notes.
- Rewriting old configs to a new shape: the reader reads them as they are,
  and nothing an older build saved is rewritten, but for End: a session it
  ended leaves the saved registry of left-running sessions.
- A sign-in on the page: a config tied to an account not signed in on its
  machine keeps the session helper's existing rule, so after the update it
  starts nothing and its tab says so, with Sign in (where the old path ran it
  on whatever the machine was signed in as); a config tied to no account
  runs on the machine's own sign-in, as before.
- Rewiring the tab's End and the Machines page's End: they are unchanged.

## Consequences

- Every config type is listed by hand in tables (`tests/unit/upgrade/`),
  with what it shows after the page.
- **As built in 2.1.3-beta.40 (ADR-058):** the old code the reader outlives is
  deleted, and the reader (`old-data.ts`, `src/main/upgrade/*` with
  `end-left-tmux.ts`) is untouched. Its import test
  (`tests/unit/architecture/old-data-imports.test.ts`) was not changed, and
  the parity test of the ender now pins a digest of the tmux command text it
  types, since the old builder it compared against is gone.
- A computer that meets old configs with no version change (a new computer
  on an existing resources folder) is not shown the page: its tab's Install
  is the door, and the counts line is logged at each start.
- A container session left under tmux whose sudo needs a password is not
  ended by End: the page shows the command to run on the machine.
- Proof, with what it does not show (the lane's CONTEXT.d fragment holds the
  same matrix):
  - unit tables from the 2.1.2 and 2.1.3-beta.37 seed folders, in the unit
    suite (the dispatched runs ran it on the Windows x64 and Arm runners);
    the second assistant's two configs are added to the seeds there only;
  - the real app on the Remote helper e2e jobs' linux-x64, macos-arm64 and
    windows-x64 entries, from a 2.1.2-shaped data folder the spec composes
    (four configs on the leg's own sshd, not the seed folder, whose hosts
    are made up); NOT SHOWN on linux-arm64, macos-x64 and windows-arm64,
    where the spec is not run;
  - End on a real tmux on linux-x64 and macos-arm64; NOT SHOWN on Windows
    (no tmux there);
  - the Windows installer update on a seeded data folder: from the published
    2.1.2 installer (x64 to x64, x64 to arm64) and the published
    2.1.3-beta.37 installer (x64 to x64); NOT SHOWN from beta.37 on Windows
    on Arm. The beta.37 entry updates onto a test build that still carries
    2.1.3-beta.37 (a lane does not bump the version), so it is no version
    change until the aggregate bumps. The installer seed has 24 SSH configs,
    not the 25 of the unit tables. The page is not driven there (its line
    says so);
  - NOT SHOWN: an installer update on macOS or Linux (no such job), a seed
    older than 2.1.2 or from another beta, a session kept across the
    installer, and a container's sudo with a password against a real machine
    (unit tables only).
