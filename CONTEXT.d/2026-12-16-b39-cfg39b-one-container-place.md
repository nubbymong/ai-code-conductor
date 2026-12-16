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
   machine in the Machine tray, and no container row under a machine (`MachineField.tsx:80`,
   `TRAY_DRAWS_CONTAINERS = false`; read at `:140` for the rows, `:163` for the picked
   value, `:182` for the machine row's step back to host). A container is chosen (its Name
   fills Engine, Mode and Needs sudo from the machine's entry), created and changed in
   Runs on, Engine, Name, Mode, Directory, Shell and Needs sudo, as before; Convert is
   unchanged. A config saved with a Runtime opens with its machine picked and its
   container in those rows, and an untouched Save writes it as it was. The arrow keys walk
   This computer and the machines and never land on a container. That is the only place
   that stops the tray drawing containers.
2. The Sudo password row says what Save does. Whether a save writes a sudo password is one
   rule now, `draft.ts:427` `savesSudo` (the form's Needs sudo, or the config's own runtime
   that the machine's entry did not move, or a prep command; then a typed or kept
   password), read by `toConfig`, by the row (`groups.tsx:300`) and by the Secrets line
   (`summaries.ts:57`, `:114`). A stored password that Save drops says Not needed, in no
   tone, with the hover "Save removes the saved password" and no Change; Remove still
   drops it at once. It says Saved only where Save keeps it. `ConfigEditor.tsx:250` hands
   the answer in, because it holds the entry and the stored config the rule needs.
3. The own machine row stays a choice. A config whose machine is not added draws its own
   row from the saved config whichever row is picked (`MachineField.tsx:110`, `draft.ts:229`
   `storedTarget`); picking it puts host, port, user and machine name back as stored
   (`draft.ts:239` `pickStored`), so a Save after Arrow Up to This computer and Arrow Down
   writes the stored config. A new config, and a config on an added machine, draw none.
4. Surfaces. Re-checked at the base: no surface says a container is picked as a row in the
   Machine tray. The Feature Guide (Runs on, under the Machine), the container tip, the
   user guide, the README, the training steps and the beta.39 What's New already put the
   container in Runs on, so nothing was reworded. `config-editor-surfaces.test.ts` now pins
   that, so a later edit cannot say otherwise while the tray draws machines only.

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
  5524445a7) in place of the pins that say the tray has none.

### Proof

Red first: 11 of the new or changed cases failed at the base (in `config-editor-machine`,
`-secrets` and `-review`); the surfaces pins and the cases for "the seven rows set and
save every field", a Runtime config, a containerRef config and a config whose entry says
no sudo passed there on purpose, because they pin what must not move. Green after the
fixes: those four test files 184 of 184, and 24 more files (the rest of the config-editor
tests, the tests that import the editor's files, and the container surfaces test) 418 of
418; typecheck clean.

### ADR-009 note

Security-sensitive paths touched, for the pre-stable round (betas skip the adversarial
pass): none of the listed ones. Renderer only: no IPC channel, preload line, PTY
argument, credential or keychain code, updater path, Electron `webPreferences` or
dependency changes. The sudo password itself is read, written and deleted exactly as
before (`toConfig` still returns the same value and the same drop flags for the same
draft); only the word the row and the Secrets line say changed, and one rule now decides
both that word and what Save writes.
