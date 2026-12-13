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
pinned command, windows-install-check (--seed), and the spawn-site inventory (the ender's ssh).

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
   No old file is rewritten.
3. **The page** (`src/renderer/onboarding/MachinesMoveStep.tsx`, model machines-move.ts, words
   shared/upgrade-move-words.ts, store upgradeMoveStore.ts): step `machinesMove`, sinceVersion
   2.1.3-beta.38, straight after the notes; shown while main says it is due. States and actions
   as built: Needs helper (Install, Skip), Installing, Added, Not reachable (Retry, Skip),
   Skipped, a refused row's own state (no action); Under tmux (End), Ended, Not reachable (End),
   Needs sudo (the command shown); page actions Install all and Continue. Install is PREPARE at
   the press, the Add panel's consent block, then ADD; the other system's answer asks again.
   End that ends a session also drops its registry entry and saves the set, as the Machines
   page's End does.
4. **The ender** (`src/main/upgrade/end-left-tmux.ts`): the old clean-up rebuilt with no old
   session code (a parity test pins it to the old builders); ids through safeSid; sudo -n only.
5. **Two doors** (`upgrade:move:plan`, `upgrade:move:answer`, src/main/ipc/upgrade-move-handlers.ts).

### Defaults taken (owner questions answered by the plan's default)

- Q1: the page is a new screen built only from approved parts (the onboarding frame and
  footer, the Machines page's row parts, the Add panel's consent block); its mockup goes to
  the owner later. A static copy is in the worktree's .ccc-canvas (not tracked).
- Q2: a config tied to an account not signed in on its machine keeps the existing rule; the
  page signs nothing in.

### What was dropped (the simplification)

A separate migration wizard, any rewrite of old configs, a sign-in on the page, and a rewire of
the tab's End or the Machines page's End.

### ADR-009 note (betas table the pass to the round before stable)

Security-sensitive paths this lane touches, for that round: (1) migration of
credential-adjacent data: a saved password is used only through the existing askpass at Install,
never read, copied, logged, or put in the plan or the mark; the ender reads no sudo password;
(2) IPC and preload: two new channels, the app window only, schema-checked (a target list capped
at 500), adding machines only through the existing PREPARE and ADD; (3) remote exec: one new
command builder (the ender), ids only through safeSid, run only for an entry whose saved
destination matches its config, on the user's press; (4) consent asked in a second place
(helper threat model 3.9, as built); (5) the updater's verification path is not changed; the
update job downloads the 2.1.2 and 2.1.3-beta.37 installers, refused unless their SHA-256 is the
pinned one. No webPreferences, PTY argv, keychain write beyond Add, MCP server change or
dependency bump.

### Scope matrix of the proof

| Proof | Where | Shown |
| --- | --- | --- |
| Unit tables, every config type by hand | vitest, both seeds (2.1.2, latest beta) | yes |
| The page, the real app | Remote helper e2e: linux-x64, macos-arm64, windows-x64 | yes (CI) |
| The page, the real app | linux-arm64 | NOT SHOWN (not driven) |
| End of a session left under tmux, real tmux | linux-x64, macos-arm64 | yes (CI) |
| End of a session left under tmux | windows-x64 | NOT SHOWN (no tmux on a Windows machine) |
| Installer update on a seeded data folder | Windows x64 (2.1.2, beta.37), Windows on Arm (2.1.2) | yes (CI) |
| Installer update on a seeded data folder | macOS, Linux | NOT SHOWN (no installer leg) |
| Seeds | 2.1.2 and 2.1.3-beta.37 | earlier betas NOT SHOWN |

### Gaps (each in Known issues)

- A container session left under tmux whose sudo asks for a password: End shows Needs sudo and
  the command to run on the machine.
- Accounts on a machine: the page signs nothing in.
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

### Open points

- The page's mockup to the owner (Q1's default).
- The three NOT-YET tmux keys lift with beta.39's deletion.
