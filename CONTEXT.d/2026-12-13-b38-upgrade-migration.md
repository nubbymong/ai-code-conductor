## 2026-12-13 -- beta.38 lane MIG38: the upgrade migration (old configs move to the session helper once, in the update flow)

Lane MIG38 (branch feat/b38-upgrade-migration, base e5b5b76ef, the beta.38 aggregate after the
remote cutover). The owner's decision of 13 Dec: everyone is moved to the session helper at the
upgrade, with no ssh and tmux fallback; beta.38 puts everyone on the helper and beta.39 deletes
the old session code. The decision is ADR-047 (built on ADR-046).

### What moved since the base

Nothing of the base was changed outside this lane's files but these, each named: the
architecture test no-remote-switch (the reader reads the old switch's value for its counts, an
exception by path), remote-machines-handlers (one line registering the two doors, and its test's
channel list), the onboarding registry and harness (the new step), App.tsx (the store read with
the config load), RemoteSignInDialog (its layer, z-[110], over the onboarding pages), the three
NOT-YET tmux keys' lift text, the e2e helper (seedCleanConfig exported), ci.yml (the upgrade
spec joins the app check's one Playwright run in each of the three Remote helper e2e jobs, as a
second run would clear the stall readings' folder; three seeded update entries), its job test's
pinned command, windows-install-check (--seed) and its test, the spawn-site inventory (the
ender's ssh), saved-shape-map (its saved shapes moved, unchanged, to
tests/fixtures/upgrade/shapes.ts, which the seeds share), the two doors' wiring
(src/preload/index.ts, src/shared/ipc-channels.ts, src/renderer/types/electron.d.ts), the
onboarding-gate and onboarding-registry tests (the new step in the registry's order and in what
each upgrade is shown), and the user surfaces (the changelog pair, USER_GUIDE, the helper threat
model, app-knowledge).
The review round added: the harness's run carries the next page's id (the notes page's hint
says Next: Machines. when the page follows), the release-notes harness test (that hint), and a
new test holding the page's consent block to the Add panel's (onboarding-machines-move-consent).

### What was built

1. **The reader** (`src/shared/upgrade/old-data.ts`): configs, open tabs, the left-running
   registry and the old switch, as 2.1.2 and every beta since saved them. It imports only
   `../container-command` and `../remote-machines`; tests/unit/architecture/old-data-imports.test.ts
   holds that list, and the engine's and the ender's, so beta.39 can delete the old code.
2. **The engine** (`src/main/upgrade/`): move-plan (a row per machine: Needs helper, Added, or
   refused with its reason; a row per session left under tmux whose saved destination still
   matches its config), move-record (the mark `upgrade-move.json` beside remote-machines.json,
   never app-meta; the counts line), move-engine (plan, pass, leftRow). The mark is written when
   the page is passed, or silently with nothing to ask; a store that does not read writes none.
   No old file is rewritten, but for End: a session it ended leaves the saved registry of
   left-running sessions, and the renderer saves session-state.json again without that entry.
3. **The page** (`src/renderer/onboarding/MachinesMoveStep.tsx`, model machines-move.ts, words
   shared/upgrade-move-words.ts, store upgradeMoveStore.ts): step `machinesMove`, sinceVersion
   2.1.3-beta.38, straight after the notes; shown while main says it is due. States and actions
   as built: Needs helper (Install, Skip), Installing, Added, Not reachable (Retry, Skip),
   Skipped, a refused row's own state (no action); Under tmux (End), Ended, Not reachable (End),
   Needs sudo (the command shown), Not available (an End that ran nothing: the plan no longer
   offers that session, or the door refused; no action); page actions Install all and Continue.
   Install is PREPARE at the press, the Add panel's consent block, then ADD; the other system's
   answer asks again. End that ends a session also drops its registry entry and saves the set,
   as the Machines page's End does.
4. **The ender** (`src/main/upgrade/end-left-tmux.ts`): the old clean-up rebuilt with no old
   session code (a parity test pins it to the old builders); ids through safeSid; sudo -n only.
   It signs in as Add does: End is the user's press (the sign-in's retry before the lease, so a
   key's passphrase is asked in the sign-in dialog and a saved password refused earlier is
   tried again), and a config that keeps a password signs in with it through the askpass.
5. **Two doors** (`upgrade:move:plan`, `upgrade:move:answer`, src/main/ipc/upgrade-move-handlers.ts).

### Defaults taken (owner questions answered by the plan's default)

- Q1: the page is a new screen built only from approved parts (the onboarding frame and
  footer, the Machines page's row parts, the Add panel's consent block); its mockup goes to
  the owner on the Agent Canvas in parallel. A static copy is in the worktree's .ccc-canvas
  (not tracked); it is NOT rendered yet (see Open points).
- Q2: a config tied to an account not signed in on its machine keeps the session helper's
  existing rule: after the update it starts nothing and its tab says so, with Sign in (the old
  path ran it on whatever the machine was signed in as). A config tied to no account runs on
  the machine's own sign-in, as before. The page signs nothing in.

### What was dropped (the simplification)

A separate migration wizard, any rewrite of old configs, a sign-in on the page, and a rewire of
the tab's End or the Machines page's End.

### ADR-009 note (betas table the pass to the round before stable)

Security-sensitive paths this lane touches, for that round: (1) migration of
credential-adjacent data: a config's saved password is used only through the existing askpass,
read from the credential store at the ssh and never read by the engine, copied, logged, or put
in the plan or the mark, in two places: Install (Add's own sign-in) and the ender, whose lease
asks for the config's own password (ownPassword) when the config keeps one; End is a press for
the sign-in (retry, as Add's), so a saved password the machine refused earlier this run is sent
again on End, and a key's passphrase may be asked; the ender reads no sudo password;
(2) IPC and preload: two new channels, the app window only, schema-checked (a target list capped
at 500), adding machines only through the existing PREPARE and ADD; (3) remote exec: one new
command builder (the ender), ids only through safeSid, run only for an entry whose saved
destination matches its config, on the user's press; (4) consent asked in a second place
(helper threat model 3.9, as built), its block a copy of the Add panel's, held equal to it by
a test; (5) credential prompts' layering: RemoteSignInDialog moves from z-[70] to z-[110], so
the password and passphrase prompts sit over the onboarding pages (.ob-root, 100) and over
anything between 70 and 110; (6) the updater's verification path is not changed; the update
job downloads the 2.1.2 and 2.1.3-beta.37 installers, refused unless their SHA-256 is the
pinned one. No webPreferences, PTY argv, keychain write beyond Add, MCP server change or
dependency bump.

### Scope matrix of the proof

| Proof | Where | Shown |
| --- | --- | --- |
| Unit tables, every config type by hand | vitest, both seed folders (2.1.2, 2.1.3-beta.37); the dispatched runs ran the unit suite on the Windows x64 and Arm runners | yes |
| Unit seeds | the second assistant's two configs (one local, one SSH) are added to the seeds in vitest only (seedFolder) | caveat: 25 SSH configs in vitest, 24 in the installer seed |
| The page, the real app | Remote helper e2e: linux-x64, macos-arm64, windows-x64 | yes (CI) |
| The page, the real app | Remote helper e2e: linux-arm64, macos-x64, windows-arm64 | NOT SHOWN (the spec is not run on those entries) |
| The page's seed in e2e | a 2.1.2-shaped folder the spec composes: four configs (plain, Persistent, container, a skipped second address) on the leg's own sshd | caveat: not tests/fixtures/upgrade/stable-2.1.2, whose hosts are made up |
| End of a session left under tmux, real tmux | linux-x64, macos-arm64 | yes (CI) |
| End of a session left under tmux | windows-x64 | NOT SHOWN (no tmux on a Windows machine; skipped there by design) |
| Installer update on a seeded data folder | Windows x64: from 2.1.2 and from 2.1.3-beta.37; Windows on Arm: from 2.1.2 (x64 to arm64) | yes (CI) |
| Installer update from 2.1.3-beta.37 | Windows on Arm | NOT SHOWN |
| Installer update from 2.1.3-beta.37 | Windows x64 | caveat: the test build still carries 2.1.3-beta.37 (a lane does not bump the version), so it is no version change until the aggregate bumps |
| The page in the installer job | every seeded entry | NOT SHOWN (the updated app is started on the seeded folder and its counts line read; its line says so) |
| Installer update on a seeded data folder | macOS, Linux | NOT SHOWN (no installer leg) |
| A session kept across the installer | any | NOT SHOWN (the script prints so) |
| End of a container session whose sudo asks for a password | a real machine | NOT SHOWN (Needs sudo with the command: unit tables only) |
| Seeds | 2.1.2 and 2.1.3-beta.37 | older releases and other betas NOT SHOWN |

### Gaps (each in Known issues)

- A container session left under tmux whose sudo asks for a password: End shows Needs sudo and
  the command to run on the machine.
- Accounts on a machine: the page signs nothing in, so a config tied to an account not signed in
  on its machine starts nothing after the update and its tab says so, with Sign in.
- A computer that meets old configs with no update (a new computer on an existing resources
  folder) is not shown the page; the tab's Install is the door and the counts line is logged at
  each start. The full first-run flow does show the page when it is due.

### Mutants (each run alone against its tests; every one red)

Exec before consent; Install all skipping consent; Install all asking every consent at once;
mark written before the pass; mark in app-meta; a later config prompting; a tab dropped by the
reader; an old file rewritten; the reader importing ssh-tmux; a NOT-YET shape read as through
the helper; skipped read as added; the ender on a retargeted entry; the ender on an unsanitised
id; the ender run without a press; a sentence on the page; a four-word action; the counts line
naming a host; an ended entry kept in the registry. Two survived the first run (the NOT-YET
class and the ender without a press); the config-type table and the plan door's test were
tightened until both went red.

### Review round 1 (independent review; every finding fixed)

The accounts known issue said the wrong rule (now: starts nothing, with Sign in; pinned against
accountBinding and the closed map); End now presses the sign-in as Add does; End answered moved or
refused reads Not available; the installer job prints that the page is not driven there; the
claims that nothing saved is rewritten name End's one change; the scope matrix and this ADR-009
note are complete; the accounts tables pin the no-account case; the page's consent block is held
to the Add panel's by a test (a shared part is a follow-up, as the Add panel is not this lane's);
the sign-in dialog's layer is read against .ob-root's from the stylesheet; the notes page's hint
names the Machines page when it follows.

### Open points

- The page's mockup to the owner on the Agent Canvas (Q1's default): the orchestrator renders
  the static copy once before the beta.38 cut, then waits for the owner's notes; what changes
  lands as a follow-up before stable.
- A shared consent part for the Add panel and this page (the Add panel is outside this lane);
  until then a test holds the two equal.
- The three NOT-YET tmux keys lift with beta.39's deletion.
- ADR numbering: 047 checked unique at the merge into the beta.38 aggregate. The
  sessions-outlive-app lane's branch (read at 940d3fe93) carries ADR-048, free on the aggregate.
