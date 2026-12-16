## 2026-12-15 -- CFG39 PR 1: the config editor replaces the session dialog (beta.39)

Branch `feat/b39-config-editor`, base `42572643f`. PR 1 of CFG39. The owner
approved Config editor v1 (canvas 9267871b, no notes): the button dialog's
shape, with nothing lost ("dont over simplify and end up hiding things the
user might want to set"). ADR-056 has the decision. A PC restart stopped the
first builder with five local commits and about 68 uncommitted changes; this
run kept what was right (the frame, the tables, the machine field, the groups),
fixed what was not, and finished the PR.

### What changed

- `components/ConfigEditor.tsx` replaces `SessionDialog.tsx`, its Codex fields
  and its provider control. New and Edit (sidebar) and the guided first config
  (App) mount it; an edit's footer takes the row menu's Duplicate and Delete.
- The parts come from the button dialog, now in `ui/DialogFormParts.tsx`
  (Switch, Caret, MoreRow, KindSwitch, MoreSection, ColourDots, AddButton);
  `NdButton` gains a quiet look.
- `config-editor/places.ts`: the closed table over every leaf of
  `TerminalConfig` and the table of rows each harness draws here and on a
  machine. `draft.ts` (open, pick a machine, problems, save rules moved from the
  dialog), `harness.ts` (the tabs), `summaries.ts` (each group's one line),
  `MachineField.tsx`, `AccountField.tsx`, `ModelEffortFields.tsx`,
  `groups.tsx`, `container-entry.ts`.
- The editor mounts the one menu part three times (Model, menu 15; Effort,
  menu 42; Account, menu 41); `one-menu.test.ts` pins them with the new
  `again` flag for a menu another surface already draws.
- Surfaces: What's New and CHANGELOG.md (three entries and the Default Working
  Directory fix), the Feature Guide and what Ask Conductor knows
  (`app-knowledge.ts`: the Sessions text, the Codex and account lines, the
  container lines, two known-issues entries), the tips (a new tip, and every
  tip that named the dialog reworded), the training step and the tour, README and USER_GUIDE.

### Pre-existing faults fixed (each a red commit then a fix commit)

1. A config moved off a Terminal config on This computer kept the flag that
   says a secret argument is stored (`draft.ts`, `withoutSecretFlag`).
2. Duplicate copied the stored-password, sudo-password and secret-argument
   flags, so the copy said Saved with nothing stored under its id
   (`configStore.duplicateConfig`).
3. The three callers that create or edit a config wrote each secret with no
   check on the answer. One helper, `utils/configSecrets.ts`, writes them,
   restores the flag of a refused write and says which were not saved.
4. Settings' Default Working Directory was saved and read by nothing; a new
   config's Folder now starts with it.

Also found by the first CI run and fixed in this PR (red commit, then fix): the Machine
tray read each address with the Machines page's sign-in parser, which refuses
any target holding white space, so a machine whose user holds a space (a
Windows account such as "aicc sp") was no row and a config for it could not
be made. The tray has its own reading now (a space is allowed in the user;
an address ssh could read as an option, a control character and a space in
the host stay refused). The WP1 boundary tests also caught two reaches the
editor added (a deep import of the core config-form file, and a harness-named
lib file read by the editor); both go through the neutral doors now.

Also: the container Mode said Exec and Start in the editor; it says Exec into
running and Start stopped again (red then fix). The refusal reasons for
`--model`, `--effort`, `--permission-mode` and its relatives named Starting
model, Starting effort and Permission mode; they name Model, Effort and
Permissions (red then fix).

### Removed (dead code with the dialog, or unread)

`SessionDialog.tsx`, `SessionDialog/CodexFormFields.tsx`,
`SessionDialog/ProviderSegmentedControl.tsx` (and its `SSHConfig` export and
`COLOR_SWATCHES`, which nothing else read), the 13 `session-dialog-*` test
files (cases moved into `config-editor-*`, or gone with the DOM they read: the
connection cards' text, the step-by-step reveal, the "?" buttons), the spec
`session-dialog-permutations.spec.ts` (moved into `config-editor.spec.ts`) and
the `settings.defaultModel` setting that nothing read.

### Defaults taken for the owner's open questions

1. None colour: drawn in the muted NO_COLOUR ink, in PR 3.
2. Browse: This computer only. On a machine the Folder field stands alone and
   is typed (a known-issues entry says so, with its workaround).
3. Add machine, a machine's secrets, the account's action and Duplicate are held
   on an edit with a change not saved yet, Save first on the hover; with nothing
   changed the press closes the editor and opens that place (Add machine on a
   NEW config is never held: what was typed there is not kept, and Add machine
   opens the Machines page on its empty Add panel). Duplicate opens the copy.
4. The Claude Code Account row: PR 3.
5. A named secret as an argument value: PR 4.
6. Watchdog On/Off: PR 3.

### What PR 1 leaves for PR 2 to PR 4

PR 3: the None colour, the Claude Code Account row and the Watchdog On/Off
row. PR 4: a named secret as an argument value. PR 2 was not started and the
brief names nothing held back for it. No setting that the dialog set is missing
from the editor (the 42-field keep-list is a test).

### Verification

CI (dispatched for each pushed tip; the last one, head 93f3faaa9): every job
green, the Snap e2e job with the new config editor spec and the ported specs,
the Remote helper e2e jobs (E13 and E14 on Windows) and the Paste e2e jobs,
except the two `Test part 4 of 4` jobs, which fail only on the three WP1
legacy-Codex gate tests (see Open points).

Unit: the 12 `config-editor-*` test files, `config-secrets`, the one-menu pins,
the snap-e2e job test and every test that reads the changed surfaces. The new
`tests/e2e/config-editor.spec.ts` and the 14 specs ported from the old dialog
are NOT run here (Playwright needs the built app and a display); the dispatched
Snap e2e job runs them.

### Review round (an independent review of the 29-commit build; the findings fixed or answered here, and the ones a recheck found still open are the second round below)

Red commit first (`config-editor-review.test.tsx`, 46 cases failing on the
build), then the fixes. The frame is the shared overlay, so the browser and
account panes stay hidden under the editor. A state is a word under its field;
a value not given yet is said only once its field was touched, in one tone; what
holds Save is its hover and a quiet status node, and a refusal inside a shut
group is on the group's line and on More's. Arguments are chips by flag (a flag
and the words after it). Model, Effort, Engine, Mode, Shell, Group and Section
draw their caret; Permissions is one row, Mode, a native select with the hint
on each option and a red state for a choice that turns prompts off. The secret
row says what it is used as ({secret}) and No token when nothing uses it, and
the Save switch is gone (a typed value is saved on Save, Remove drops it). The
account state has its action (Open Accounts, closing the editor first). A new
Terminal config on a machine with the first harness off opens with Persistent
off and held. Copies is the mockup's stepper. The Machine tray is the shared
choices part (one tab stop, arrow keys): the SSH chip is green only for a config
that is Persistent on a machine that keeps it, the system's mark follows it, a
container is an indented "machine › container" row with its engine stamp, and a
saved target that is not added says Checking while the machines load. The help
hints the old dialog drew under its fields are hovers on their rows
(`config-editor/hints.ts`).

Credentials: a refused write after the machine was changed restored the old
flag, which now named a password the keychain holds for the earlier machine. The
flag is only kept for the same host, port and user (`secretFlagsKept`), and a
refused write at a changed endpoint deletes the entry it may have left; a failed
write on an edit with no tab in view is told on a tab of that config, else any
tab (`tabToTell`), and not at all with no tab open (open point).

Also: Duplicate opens the copy through the edit chokepoint; the Delete button is
quiet and takes two presses; the summary lines mark only the user's own text as
data; the colour shadow a save writes is the dark theme's again; the group lines
say Persistent only when it is off; `GROUP_ORDER`, `ConfigForm.newModel` and the
unused CSS are gone; the hooks file exports one honest hook
(`usePersistentHeldReason`) in place of an alias and a re-export.

Surfaces swept again (the first sweep missed these): the Codex introduction and
its art, the multi spawn page's location, five tips, the training step, the user
guide, the README, Ask Conductor's Codex line, and What's New (it said Not added
where the row says Needs helper). `config-editor-surfaces.test.ts` reads those
files for the names of the old dialog's screens and rows.

Files this lane touches that are not the editor's, each for one reason:
`machines/useMachineFocus.ts` and `MachinesPage.tsx` (the machine's own panel by
`did`, and the empty Add panel by `add`: the brief names `useMachineFocus` as the
door, and only a window event reaches it from the sidebar), `shared/remote-machines.ts`
(route-point wording only: "its Runtime" became "Runs on set to Container"; the
state words are unchanged). `main/pty-manager.ts` is back to the base text: the
earlier comment edit was in the SSH statusline blast radius and is reverted.

The first CI dispatch of the review round (run 49702231323, head f186872aa) found
what the local run of the editor's own tests could not, and each is fixed in a
new commit (never a re-run):

- `logging-switch-wiring` read the Index logs hover from `groups.tsx`; the hover
  now lives in `hints.ts`, which the test reads.
- `multi-spawn-rule` and the refusal a second launch gets named the row "Allow
  Multi Spawn"; the editor's row is Multi spawn, so the refusal, the showcase
  tagline and the tip title say Multi spawn (the startup page keeps its name).
- The Snap spec expected the Session line of a default config on a machine to
  say Persistent; it says Default now (Persistent only when it is off).
- The 1280 by 720 Snap test read a body that scrolls with Startup open; the
  review round's editor is shorter and fits (the dialog drew 681 of 688 pixels),
  so the test opens Session as well. `config-editor-spec-flows.test.tsx` runs the
  spec's Terminal secret and remote-by-machine flows at unit level.
- The paste e2e's Codex config helper found no Account row on the macOS runner
  only (the next dispatch passed on the same code). The same flow passed on Linux and the Snap spec's Codex tab test passed on
  Windows, and the cause is not known from the logs: the helper now throws what the
  editor drew (the tabs, the ux ids, any page error), so a repeat names it.

### Second review round (an escalated review and a recheck of the round above)

Red commit first (`config-editor-round2.test.tsx`, 18 of 22 cases failing on the
round-1 tip, and three failing surface checks), then the fixes.

- A setting that weakens a safety is a state, not only a hover. An accepted
  argument that puts Bypass in the Shift+Tab cycle, loads a channel or a
  development channel is a red word on the Arguments row (`Bypass in cycle`,
  `Channel`, `Development channel`; the harness member gives the word with the
  warning, `ArgWarning`), on the shut Startup line and on the More line, its whole
  warning the hover. A chip is toned only for its own refusal or its own warning,
  never because the whole value has one. A preset that never asks says
  `Prompts off` the same way in every harness (the second harness's two never-ask
  presets are marked), on the Mode row, on the shut Permissions line and on the
  More line; the Mode select carries the picked choice's hint. `config-editor/notes.ts`
  is the one pure rule.
- A greyed Create says why. A value not given yet is said once the user has
  started (a field left, a value changed) and at once on a saved config: Save is
  held, and a disabled button cannot be pressed to say why. The first round had
  followed the review that wanted it said only after the field was touched.
- One state, one tone. `Problem` carries its tone; its row, its group's line and
  the More line read it. A missing value is always the warning tone.
- A secret typed on a new config says `New` (it has no start to wait for), Change is
  not drawn while its field is open, and the second press of Delete is red and
  says what it does.
- The shut form pads the 4px its More line hangs below it (no phantom scrollbar at
  1600 by 1000; the Snap spec reads `scrollHeight <= clientHeight + 1` there), the
  body clips 8px below the tabs, and a state's dot has a gap before its word.
- The surfaces name the rows as the editor does: After connecting and Arguments
  (the Feature Guide and Ask Conductor, README, user guide). The changelog's history
  keeps the old words; a test lists them with the other names the old dialog drew.
- `providers/codex/index.ts` writes its options key as a literal again.
- A value said on leaving a field is drawn out of the flow. The first CI dispatch of
  this round (run 49719631720) failed both paste e2e legs: the first press on the
  second harness's tab was lost. The Name field is focused on open; the press blurs it,
  and the started rule now says Name needed and Folder needed at once, two lines in the
  flow of a centred dialog, so the tabs moved about 23px between press and release.
  Name and Folder's missing-value states now sit on the field's label row, absolutely
  placed (`.ce-over`), so saying them adds no height; a refusal, said while typing,
  stays in the flow. A unit case pair and a Snap-spec reading of the tab's position
  hold it. The class: any state drawn from a blur. Only these two rows draw a missing
  value from a blur (the container name's state is inline in its More row).

Classes searched, by reading the code and with grep: a danger shown only as a hover
(instances: the three argument warnings, the second harness's Auto and Unrestricted
presets; the first harness's two prompt-off modes already had a row state and now
have the line state; Run as administrator is a switch whose value the Permissions
line already says); a control disabled with no reason (every `disabled` in
`ConfigEditor.tsx` and `config-editor/*.tsx` carries a hover reason, `Save first`
or the rule's own words; Save carried one and now its state is on screen too); a
state whose tone differed by place (the group line and the More line were fixed
warning tone; the four refusals that ask for red now carry it); a hand-set tone at a
call site (removed where the problem carries it).

Pins changed on purpose, each with the reason: a saved config that opens with no
name now says `Name needed` at once (it was said only after the field was
touched); a Terminal secret typed on a new config now says `New` (the unit flow and
the Snap spec read it).

Kept, with reasons: Add machine on a new config still discards the typed draft
(recorded in the first round); a failed secret write with no tab open still tells
nothing (open point); a container run state is still not drawn (never guessed).

Accepted here, as the second-round brief directs: the renderer-only edits to
`machines/useMachineFocus.ts`, `MachinesPage.tsx` and the route-point wording in
`shared/remote-machines.ts`. These three files are CON39's (owned by the CON39
lane), not this lane's: the edits are accepted as additive and left for CON39 to
own at merge. The brief's question 3 default needs a door that did
not exist (the empty Add panel, one machine's panel by id); the edits are about 20
additive lines, the id is checked against the saved-id shape, and the net diff for
`src/main` and for every file of the SSH statusline blast radius is empty.

PR 2 still owes a removal. While PR 1 stands alone a container is drawn twice on a
machine: as the indented `machine > container` row in the tray, and as the seven
Runs on, Engine, Name, Mode, Directory, Shell and Needs sudo rows below it. PR 2
removes the seven rows (a container's settings live on its entry under the machine).
Do not cut beta.39 with PR 1 alone; if PR 2 slips past the cut, hide the tray's
container rows in the cut instead.

Surfaces swept for this round: What's New, CHANGELOG.md, the tips and the tour need
nothing (no feature was added, a state became visible); the Feature Guide, Ask
Conductor, README and user guide were reworded as above.

### ADR-009 note

Security-sensitive paths touched, for the pre-stable round (betas skip the
adversarial pass): window-side credential and keychain code. The editor and the
three callers write and delete config secrets (an SSH password, a sudo
password, a Terminal secret argument) through the existing credentials
channels. No channel is added and nothing is read back. One helper replaces the
three callers' unchecked writes and checks each result; it keeps a stored flag
only for the machine it was given for and, after a refused write at a changed
machine, deletes the entry that machine's earlier save left. The renderer-side
window event that opens the Machines page carries a saved config's id or a
machine's device id, each read against the saved-id shape before use. No
main-process code changes (the one comment edit in `pty-manager.ts` is
reverted), no IPC channel, preload line, PTY argument, updater path, Electron
`webPreferences` or dependency is touched. The Codex launch confirmation moves
with its rule unchanged.
The second review round adds nothing on a sensitive path: it changes how states are
drawn, one provider member's return type, the copy of the surfaces and the editor's
styles.

### Open points

- The walkthrough pictures `step-session-options.jpg` (and `-mac`) and
  `step-terminal-configs.jpg` (and `-mac`) show the old dialog and cannot be
  remade without launching the app. The Session configuration step now shows the
  app's own hero picture instead, so no step pairs the editor's words with the
  old dialog; `scripts/capture-training-screenshots.ts` drives the editor, and a
  CI capture run replaces the pictures (the files stay: the release
  qualification record names them).
- `main/remote-helper/session.ts` still tells a tab "After connecting, run" in
  three typed lines; the editor's row is After connecting (its input is named
  After connecting, run). Main-process text, left to the helper's owner.
- A failed secret write on an edit with no tab open on this computer has nowhere
  in the window to be told: it is not told.
- The WP1 ledger and manifest still name the removed files; the orchestrator
  owns both and this lane did not edit them (the second round tried, and the
  edit was refused as the orchestrator's). The gate's own 45 lines at the
  second-round tip, by kind: 1 MANIFEST DRIFT (ledger bound to 0bd4059f, tree
  yields 815f6fe3), 27 EVIDENCE PATH MISSING (rows citing the deleted
  `session-dialog-*` and `provider-segmented-control` tests and the deleted
  `session-dialog-permutations` spec), 13 STALE (the 3 deleted source files, the
  deleted spec, and 9 deleted tests: 4 `added` rows to drop, 3 `retain` rows and 2
  `replace` rows to resolve), 2 PREDICATE DRIFT (`providers/codex/index.ts` now
  writes its options key as a literal and takes the launch-symbol predicate P07;
  `session-dialog-codex-account.test.tsx` lost P07 when its dialog cases moved),
  2 UNMATCHED (the new `tests/e2e/config-editor.spec.ts` and its helper
  `tests/e2e/helpers/config-editor.ts`, which need `added` rows). The gate test's
  WP1.33 case also lists the five baseline tests deleted without a mapping:
  `session-dialog-credentials`, `-effort`, `-multi-spawn`, `-runtime-shell` and
  `-terminal-options` (the first, second and fifth have `retain` rows to turn
  into resolved `replace` rows; the other two need `claudeTestChanges` rows).
  Re-run `--skeleton` (it refreshes the predicate sets), then `--write`.
- "Working directory" is still the config's folder in the knowledge, the tips
  and the Settings page ("Default Working Directory"); the editor's row is
  Folder. Left as the generic word.
