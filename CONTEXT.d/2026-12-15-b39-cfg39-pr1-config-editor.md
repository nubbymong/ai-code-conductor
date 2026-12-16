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
3. Add machine, a machine's secrets and Duplicate with unsaved changes are held,
   Save first on the hover; with nothing changed the press closes the editor and
   opens that place.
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

### ADR-009 note

Security-sensitive paths touched, for the pre-stable round (betas skip the
adversarial pass): window-side credential and keychain code only. The editor
and the three callers write and delete config secrets (an SSH password, a sudo
password, a Terminal secret argument) through the existing credentials
channels. No channel is added, no main-process code changes and nothing is read
back. One helper replaces the three callers' unchecked writes and now checks
each result. The Codex launch confirmation moves with its rule unchanged. No IPC
channel, preload line, PTY argument, updater path, Electron `webPreferences` or
dependency is touched.

### Open points

- The walkthrough pictures `step-session-options.jpg` (and `-mac`) and
  `step-terminal-configs.jpg` (and `-mac`) show the old dialog. They cannot be
  remade without launching the app; `scripts/capture-training-screenshots.ts`
  now drives the editor and a CI capture run replaces them. No caption says
  more than the picture shows.
- The WP1 ledger and manifest still name the removed files; the orchestrator
  owns both. The gate's own lines: MANIFEST DRIFT (ledger bound to 0bd4059f,
  tree yields 4a9846cd), EVIDENCE PATH MISSING for the cited
  `session-dialog-codex-*` and `session-dialog-tokens` tests, STALE paths for
  the removed `SessionDialog.tsx`, `SessionDialog/CodexFormFields.tsx` and
  `SessionDialog/ProviderSegmentedControl.tsx`, and WP1.33 (baseline test files
  removed without a mapping): `session-dialog-credentials`, `-effort`,
  `-multi-spawn`, `-runtime-shell` and `-terminal-options`.
- "Working directory" is still the config's folder in the knowledge, the tips
  and the Settings page ("Default Working Directory"); the editor's row is
  Folder. Left as the generic word.
