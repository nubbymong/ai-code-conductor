## 2026-12-16 -- CFG39B: a container has one place in the config editor, the sudo row tells the truth, the own machine row stays a choice (beta.39)

Built on 5524445a7 (CFG39 PR 1 and the Agent tools page v2 merged). Renderer only. CFG39
PR 2 (the one that removes PR 1's seven container rows) is held for beta.40, to merge with
or after CON39 PR 3 (the Add container page): merged alone it leaves no screen that
creates a container entry or changes one's engine, mode, shell or sudo. PR 1's merge check
left one condition: the container is drawn twice (as a tray row and in the seven rows)
until PR 2, so either PR 2 ships in beta.39 or the tray's container rows are hidden. This
change takes the second branch, and fixes two small defects PR 1 carried.

### What it does

1. One place for a container. `MachineField.tsx` draws This computer and each added
   machine in the Machine tray, and no container row under a machine (`MachineField.tsx:82`,
   `TRAY_DRAWS_CONTAINERS = false`; read at `:147` for the rows, `:170` for the picked
   value, `:189` for the machine row's step back to host, and by the Name row's help below). A container is chosen (its Name
   fills Engine, Mode and Needs sudo from the machine's entry), created and changed in
   Runs on, Engine, Name, Mode, Directory, Shell and Needs sudo, as before; Convert is
   unchanged. A config saved with a Runtime opens with its machine picked and its
   container in those rows, and an untouched Save writes it as it was. The arrow keys walk
   This computer and the machines and never land on a container. That is the only place
   that stops the tray drawing containers.
2. The Sudo password row says what Save does. Whether a save writes a sudo password is one
   rule now, `draft.ts:429` `savesSudo` (the form's Needs sudo, or the config's own runtime
   that the machine's entry did not move, or a prep command; then a typed or kept
   password), read by `toConfig`, by the row (`groups.tsx:307`) and by the Secrets line
   (`summaries.ts:57`, `:114`). A stored password that Save drops says Not needed, in no
   tone, with the hover "Save removes the saved password" and no Change; Remove still
   drops it at once. It says Saved only where Save keeps it. `ConfigEditor.tsx:250` hands
   the answer in, because it holds the entry and the stored config the rule needs.
3. The own machine row stays a choice. A config whose machine is not added draws its own
   row from the saved config whichever row is picked (`MachineField.tsx:117`, `draft.ts:229`
   `storedTarget`); picking it puts host, port, user and machine name back as stored
   (`draft.ts:241` `pickStored`), so a Save after Arrow Up to This computer and Arrow Down
   writes the stored config. A new config, and a config on an added machine, draw none.
4. Surfaces. Re-checked at the base: no surface says a container is picked as a row in the
   Machine tray. The Feature Guide (Runs on, under the Machine), the container tip, the
   user guide, the README, the training steps and the beta.39 What's New already put the
   container in Runs on, so nothing was reworded. `config-editor-surfaces.test.ts` now pins
   that, so a later edit cannot say otherwise while the tray draws machines only.

### The review round (same lane, new commits)

An independent review of the first build found six things; all six are fixed here.

- Focus (`groups.tsx:93-95`, the `SecretRow` input). The password input had `autoFocus`, so
  it took the cursor each time it mounted. Now that a stored sudo password's input leaves
  while the row says Not needed, clearing After connecting and typing a new command made
  the first letter land in the command and the rest in the masked password (which Save
  stores); switching Needs sudo off and on moved the cursor off the switch the same way.
  A typed password with none saved did the same where its whole row remounted. A ref now
  focuses the input from a press of Add or Change only.
- Names (`groups.tsx:123-128`). Change and Remove carry the row (Remove Sudo password,
  Remove SSH password); the Remove of a Not needed row is described by the sentence that
  the state word shows on hover (a hidden span it points at), because it is the row's one
  control and a keyboard or screen reader user was never told Save deletes the password.
- The Name row (`MachineField.tsx:109-113`, `:230-232`). With the tray's container rows
  hidden, nothing on a standing screen listed a machine's containers; the Name was typed
  from memory, and a name that matched moved Engine, Mode, Needs sudo and Shell with no
  word saying why. The machine's kept names are now offered on the Name input (a
  `datalist`), and a name the machine keeps says On machine, the machine on its hover.
  Both are behind `TRAY_DRAWS_CONTAINERS`, so CFG39 PR 2 drops them with the seven rows.
  A misspelt name still makes a new entry at Save (`entryMake`); that is as in beta.38,
  and removing an entry is the Machines page's, in CON39.
- The Feature Guide (`src/shared/app-knowledge.ts`) said a config's own machine row reads
  Not added; the row says Needs helper (`REMOTE_ROUTE_STATES.notAdded.state`), as What's
  New and the Machines page do. Pinned in `config-editor-surfaces.test.ts`.
- `storedTarget` (`draft.ts:229`) no longer returns a machine name nothing read. It was
  not folded into `Draft.was`: `was` is the raw endpoint the secret-drop rule compares
  (no default port, no default user, no empty-host guard), so the own row would have needed
  the same defaults again.
- `pickStored`'s comment (`draft.ts:236`) says what it restores. It does not put back a
  runtime that a machine picked on the way moved from its entry (a container config on a
  machine that is not added, then an added machine keeping the same container name, then
  the own row: Engine, Mode, Needs sudo and Shell stay as that pick left them, and show in
  the container rows). Restoring them is not in the brief.

### What did not hold, or was left

- A config saved with only a `containerRef` does not "open with its container shown in
  the seven rows": the editor has never read `containerRef`, it carries it (`places.ts:65`,
  and `config-editor-save.test.tsx` already pins the carry). It opens on its machine with
  Runs on: Host, and an untouched Save writes the reference as it was (pinned). Showing
  and setting it is CON39 PR 3 and CFG39 PR 2.
- With the tray's container rows gone, clicking the picked machine row no longer steps a
  container config back to Host; Runs on: Host is the one way (the step existed only to
  leave a container row).

### What this leaves for later

- CFG39 PR 2 (beta.40): set `TRAY_DRAWS_CONTAINERS` true, remove the seven rows, and bring
  back the two cases this change replaced (the tray's "machine > container" row in
  `config-editor-machine.test.tsx` and `config-editor-review.test.tsx`, as they stood at
  5524445a7) in place of the pins that say the tray has none. The Name row's help (the
  kept names and On machine) goes with it: the tray's rows say it then.
  The rule `.cb-input[list]::-webkit-calendar-picker-indicator` in `styles.css` (beside
  `.cb-input`'s own) goes with the list: it hides Chromium's arrow on the Name row's
  `datalist`, the renderer's only one, which nothing styled (the recheck's one NIT, folded in
  at the merge into the aggregate; pinned in `config-editor-round2.test.tsx`, R2 STYLES).

### Proof

Red first: 11 of the new or changed cases failed at the base (in `config-editor-machine`,
`-secrets` and `-review`); the surfaces pins and the cases for "the seven rows set and
save every field", a Runtime config, a containerRef config and a config whose entry says
no sudo passed there on purpose, because they pin what must not move. Green after the
fixes: those four test files 184 of 184, and 24 more files (the rest of the config-editor
tests, the tests that import the editor's files, and the container surfaces test) 418 of
418; typecheck clean.

Review round, red first: 8 new cases failed before the fixes (5 in `config-editor-secrets`: the
cursor after Change with a command cleared and typed, after Needs sudo off and on, and after a
typed password's row came back, and the two names; 2 in `config-editor-machine`: the Name row's
list and word; 1 in `config-editor-surfaces`: the Feature Guide's word); the pin that Add and
Change still put the cursor in the input passed before and after, on purpose. Green after:
those files plus `config-editor-review` 193 of 193, 25 more files (the other config-editor
tests, the Feature Guide and knowledge tests, the container and sudo surface tests) 748 of
748, 21 more (sidebar and menu tests that name the editor, copy tests, WP1 traceability)
512 of 512; the repo-wide guards 436 files green but one, the installer branding guard, which
fails on the shared install holding app-builder-lib 26.15.3 against the 26.18.0 pin (no
installer or package file is in this diff).

### ADR-009 note

Security-sensitive paths touched, for the pre-stable round (betas skip the adversarial
pass): none of the listed ones. Renderer only: no IPC channel, preload line, PTY
argument, credential or keychain code, updater path, Electron `webPreferences` or
dependency changes. The sudo password itself is read, written and deleted exactly as
before (`toConfig` still returns the same value and the same drop flags for the same
draft); only the word the row and the Secrets line say changed, and one rule now decides
both that word and what Save writes.
