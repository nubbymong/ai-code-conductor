## 2026-12-16 -- CFG39 PR 2: a container is a row of the Machine tray, and the seven rows go (beta.39)

Branch `feat/b39-config-editor-containers`, base `65134679d` (the beta.39 aggregate
with CFG39 PR 1 and CON39 PR 1, 2 and 4). PR 2 of CFG39. The approved Config editor
v1 (canvas 9267871b) draws a machine, then a container as a picked row; PR 1 drew a
container twice on a machine (the indented `machine > container` row, and seven rows
below it). PR 2 removes the seven. ADR-056 carries the amendment; ADR-054 (a
container is an entry under its machine) is the model it reads and changes nothing in.

### What changed

- `config-editor/MachineField.tsx`: the seven rows (Runs on, Engine, Name, Mode,
  Directory, Shell, Needs sudo) are gone. A container row (`machine-container-<did>-<name>`,
  indented by the shared `nd-row--sub`, `NoticeDialogParts.tsx:150`,
  `styles.css:2953`) is the only place a container is chosen; a pick calls
  `draft.ts pickContainer`, which names it and nothing else. A config's container
  with no entry on its machine is a row of its own (`machine-own-container`): its
  stored engine's stamp for a stored Runtime, Not found (or Checking while the
  machines load) for a name the machine keeps nothing for.
- `config-editor/draft.ts`: `Draft.container` (`ref` or `runtime`, and a name)
  replaces `Draft.runtime` and `Draft.converted`; `toConfig` writes
  `sshConfig.containerRef` for a pick and carries a stored `runtime` as stored,
  nothing else; `pickMachine`/`pickLocal` clear it. Convert (`convertOffer`,
  `convertNow`) is offered only for a docker exec line whose container the machine
  keeps, and picks it (the `-w` folder becomes the Folder). The sudo password row
  follows the picked entry (`containerNeedsSudo`).
- The editor no longer calls `machines:remote:saveContainer`, writes no entry and
  no second copy of a container's settings to the config's Runtime. The door has no
  renderer caller now (see the open point).
- `config-editor/container-entry.ts` and `config-editor-container-entry.test.tsx`
  are deleted (they existed for the seven rows and the second write).
- `config-editor/places.ts`: `containerRef` is at `field-machine`; the
  `SshRuntime` leaves are `carried` (a Runtime a config stored before the move,
  kept as stored) but `containerDir`, which is Folder's; the seven container rows
  are out of `ROWS`, and in `FIELDS` the old editor's seven container fields
  point at `field-machine` (Runtime, Container name), `field-folder` (Container
  directory) or are marked `entry` (Engine, mode, shell, needs sudo: its entry's
  under the machine, set by no row here). `hints.ts` loses
  `containerDirectory`. `groups.tsx` draws the command's hold (`Pill`) under After
  connecting and takes `containerSudo` as a prop.

### Defaults taken where the plan and the mockup were silent

1. A pick of a container writes `containerRef` and nothing else; the Folder is the
   folder inside the container (read by `containerTargetOf`), checked with the Linux
   rule even on a Windows machine.
2. A stored Runtime (a config CON39's migration has not moved; the migration never
   rewrites configs) opens on its entry's row, or on its own row with its engine's
   stamp where the machine keeps no entry; a Save changes nothing; a Runtime goes
   only when another row is picked.
3. A `containerRef` the machine keeps no entry for opens on its own row (Not found;
   Checking while the machines load) and saves unchanged. The editor never writes a
   name it cannot find: Convert is not offered without an entry.
4. A command of its own beside a container picked by name holds Save (`Not with a
   container`, on the After connecting row and on the Startup line). CON39's note: a
   `containerRef` config must not save with its own command before the machine-first
   step exists. The hold keys off `'containerPostCommand' in REMOTE_ROUTE_REASONS`, so
   CPC39 removing that reason lifts it with no change here; the hold applies only to
   a changed container or command (a config saved with both is not held).
5. The sudo password stays the config's own (CON39 leaves it on the config, ADR-054);
   its row follows the picked entry's `sudo` (a stored Runtime's `sudo` where there
   is no entry); the stored password is dropped with the container that wanted it.
6. The mockup is silent on a container the machine has no entry for and on Convert;
   both are drawn with the editor's own parts (an indented row with a state, and a
   MoreRow button), never with new styling. DIFFERENCE FROM THE MOCKUP: the approved
   mockup draws a state pill on the container row (`container-state`, "Running",
   config-editor-v2.html:322); this build draws none, because no source of a
   container's run state exists (an entry holds none; `pickerRows` takes a `known` map
   nothing fills yet) and the editor never guesses one. The review round's fragment
   records the correction of an earlier line that said the mockup draws none.

### Tests (red commit `7634e42a4`, green commit `ce83f0ac0`)

`tests/unit/renderer/config-editor-containers.test.tsx` (new, 45 cases, one skipped
by design: it runs only once the machine-first step exists) is red in `7634e42a4` for
the stated reason (the seven rows still drawn, a pick still writing the Runtime and
the entry, no own container row, no hold, Convert offered without an entry) and green
in `ce83f0ac0`; the cases that passed at the base, as regression guards (a stored
Runtime saves unchanged, a same-row pick changes nothing, no run state, the
no-sentence guard), are green in both. `config-editor-surfaces.test.ts` adds the
three old container phrases to its GONE list: red in `7634e42a4` (five surface
files) and green once the surfaces are rewritten. `tests/e2e/config-editor.spec.ts`
seeds the machine with one container and picks it (commit `0463c6e65`; no test is
added, so the Snap job's timeouts stay).

Removed tests (the rows and the second write are gone, so are their cases):
`config-editor-container-entry.test.tsx` (entryOnMachine, entryMode, formOfEntry,
entryChange, entryMake, mirrorRuntime), and from `config-editor-machine.test.tsx`
the "MACHINE: containers" cases for Runs on, Engine, Name, Mode, Directory, Shell,
Needs sudo, the save door and Convert as the old dialog had it; from
`config-editor-carried.test.tsx` the container shell cases; from
`config-editor-review.test.tsx` the Engine, Mode and Shell native-select case;
`config-editor-fields.test.tsx` loses the two container ids from its machine-only
list. What each held now lives in `config-editor-containers.test.tsx`: the pick and
its one write, the stored Runtime, the folder rule, the command's hold, Convert, the
sudo row. `container-surfaces.test.ts` pins the reworded phrases.

Mutants shown red against the new file (each applied, run, restored): a pick that
writes a Runtime (4 cases red), a machine pick that keeps the container (5), the
command hold off (2), a seventh row in `ROWS` (1), a drawn `container-runs` row (1),
Convert offered without an entry (1).

### Surfaces

What's New and CHANGELOG.md (the entry for the editor's container row reworded; the
four beta.39 entries that said "After connecting, run" now say "After connecting",
the editor's label); `app-knowledge.ts` (the Sessions text, the container lines, the
route-point lines, and a known-issues entry for what ships with a workaround: a new
container cannot be named in the editor until the Machines page adds one); tips (the
container tip and the sudo tip); the training highlight; README and USER_GUIDE. The
guided tour and the Feature Guide cards name no container row, and need nothing.

### Pictures

No walkthrough shows the old dialog any more: the training steps use the app's own
hero picture (`training-steps.ts`, the Session configuration step; pinned by
`config-editor-surfaces.test.ts` "shows no picture of the old dialog"), so a caption
describes nothing a picture contradicts. The unused files `step-session-options*.jpg`
and `step-terminal-configs*.jpg` are recaptured by
`scripts/capture-training-screenshots.ts`, which launches the app; this builder runs
no app, so a recapture is for the cut's surface sweep.

### ADR-009 note

Window only: no IPC, preload, argv, credential or `webPreferences` change; nothing
under `src/main` is touched, and the SSH statusline blast radius is empty. The editor
stops calling one existing door (`machines:remote:saveContainer`); nothing is added.
What CON39 changes in main is CON39's note.

### Ratchet and ledger

The provider-name ratchet totals read 218 comparisons, 81 rederivations, 18 lookups,
2 launch styles and 0 remote CLI terms before and after; the new files compare no
provider name and no editor file holds a ceiling. The WP1 legacy gate and
traceability tests are green; neither deleted file is in the manifest or the ledger,
so no gate line changed. The words the gate reads were added to no new file.

### Open points

- **MERGE CONDITION: no renderer path creates or edits a container entry until CON39
  PR 3 (the Add container page).** With the seven rows gone, a user cannot name a
  container that has no entry, nor change any container's engine, mode, sudo or shell
  anywhere (a listed container's settings included: a start reads the machine's entry
  before a Runtime or an exec line, so no line overrides it). Entries come from the
  migration and the update. The known-issues entry says so, with the one workaround
  there is (an exec line for a container that is not listed). Do not cut PR 2 into a
  beta without CON39 PR 3 in the same beta; PR 1's container rows stand until then and
  lose nothing.
- **CPC39 merge**: `feat/b39-container-post-command` edits the same container lines in
  `app-knowledge.ts`, tips, README and USER_GUIDE, and removes the
  `containerPostCommand` reason; expect text conflicts there (this PR kept its edits
  to those lines minimal), and the editor's hold lifts by itself when the reason goes.
  Its tests for the hold branch on the reason, so they follow it.
- The shared `node_modules` here is older than the lock file (`app-builder-lib`
  26.15.3 against 26.18.0): `installer-branding-guard.test.ts` fails in the local
  guards for that reason only; CI has the locked version.

### Left for the later PRs of this lane

PR 3: the colour None, the Claude Code Account row and the Watchdog On/Off. PR 4: a
named secret as an argument value and the named variables.
