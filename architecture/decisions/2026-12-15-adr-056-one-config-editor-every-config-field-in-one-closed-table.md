# ADR-056: One config editor; every config field in one closed table that typecheck and a test hold

- Status: Accepted (2.1.3-beta.39, lane CFG39, PR 1). Four owner questions
  were open when it was built and took the brief's stated defaults (see the
  lane's fragment, "Defaults taken").
- Date: 2026-12-15
- Related: the button dialog's shared parts (`ui/DialogFormParts.tsx`, moved
  out of the command button dialog by this lane); ADR-053 and the one menu
  part (`ui/ItemMenu.tsx`), which the editor mounts three times (Model,
  Effort, Account); ADR-009 (the lane's fragment has the note). Numbered 056
  because ADR-055 is the last ADR on the beta.39 aggregate at this lane's
  base.

## Context

A saved config was made in `SessionDialog.tsx`, one 3,000-line component
whose fields appeared step by step behind two rows of cards (Provider,
Connection), a free-text host, port, user and machine name, a Runtime section
and an Advanced fold. Three problems were structural, not cosmetic:

- A field had no single home. Nothing said which part of the dialog set a
  field of the config, so a field could be added to the type, saved by the
  store and set by nothing (Default Working Directory was exactly that: saved
  in Settings and read by no config).
- The dialog named the harness at every turn it changed shape (about 26
  comparisons), which the provider-name ratchet counted and could only hold.
- A machine was typed (host, port, user) beside a list of machines the app
  already knew, so a config could name a target the app had never been asked
  to add.

The owner approved Config editor v1 (a machine, then a container, as a
picked row; everything the dialog set kept: "dont over simplify and end up
hiding things the user might want to set").

## Decision

1. **One editor, one set of parts.** `components/ConfigEditor.tsx` replaces
   `SessionDialog.tsx` (and its Codex fields and provider control). It is
   drawn from the button dialog's parts (`Switch`, `Caret`, `MoreRow`,
   `KindSwitch`, `MoreSection`, `ColourDots`, `AddButton`) and the quiet
   look of `NdButton`. It has a frame (title, identity chip, three tabs), a
   top section (Name and Colour, Machine, Folder, Model and Effort), a More
   line and five groups under it: Permissions, Secrets, Startup, Session
   behaviour, Organise. A group says what is set in it on one line while it
   is shut.
2. **Every field in one closed table.** `config-editor/places.ts` holds a
   `Record` over every leaf of `TerminalConfig` (its SSH block, runtime,
   terminal options and, through each harness's own member, its options).
   A field is set by one row of the editor, or is *carried*: stored,
   round-tripped on every save and set by no row, with where it is written
   said beside it. A field added to the type with no entry fails the
   typecheck, and `tests/unit/renderer/config-editor-fields.test.tsx` holds it
   again at run time with the 42-field keep-list. A second table (`ROWS`)
   says which rows a harness draws on This computer and on a machine; the
   editor draws exactly those, so a group with no row is not drawn.
3. **No harness is named.** What a harness adds to the shared rows is its
   own member (`providers/core/config-form.ts`, read through the registry);
   the editor's tabs are the registry's providers, then Terminal
   (`config-editor/harness.ts`). No new file compares a provider name; the
   ratchet falls (comparisons 247 to 221, rederivations 83 to 82) with the
   deleted dialog.
4. **A machine is picked.** The Machine row is a tray of This computer and
   each added machine; a pick writes the SSH block from the machine, so no
   host, port or user is typed. A saved config whose target is no added
   machine opens with that target as its own row (Not added) and saves
   unchanged. The container fields stay inside the Machine row (Runs on,
   Engine, Name, Mode, Directory, Shell, Needs sudo, Convert), filled from
   the machine's own container entries (ADR-054). *Superseded by the
   amendment below: from PR 2 a container is its row in the tray and the seven
   rows are gone.*
5. **Secrets leave through one door.** The editor hands the caller the
   values; the caller (`utils/configSecrets.ts`, one helper for the
   sidebar's New and Edit and the guided first config) writes them through
   the existing credentials channels and checks each answer. A refused write
   puts the config's flag back and says so on the tab. No value is in the
   config, in the editor's DOM after Save, or read back.
6. **What stays outside the editor.** Browse picks a folder on This computer
   only; on a machine the Folder field stands alone. Add machine, a machine's
   secrets and Duplicate are held while the config has unsaved changes
   (hover: Save first). The Claude Code Account row, the None colour, a
   named secret as an argument value and the Watchdog On/Off are PRs 2 to 4.

## Consequences

- A new config field has one place to be added (`places.ts`) and the compiler
  and a test say when it is not. The editor's row inventory is the field
  inventory, so "what can a user set?" is answered in one file.
- The 13 old dialog test files moved (about 196 cases) into the editor's
  tests against the new ids, or went with the DOM they read (the connection
  cards' text, the step-by-step reveal, the "?" buttons). The WP1 ledger and
  manifest still name the old files; the orchestrator updates them.
- Four faults the dialog carried are fixed with it, each with its own red
  test: a config moved off Terminal kept its secret-argument flag; Duplicate
  copied the stored-password flags; the three callers ignored a failed
  credential save; Settings' Default Working Directory was read by nothing.
- The Feature Guide, tips, tour and walkthrough names for the dialog's parts
  (Starting model, Runtime, the connection cards) are rewritten to the
  editor's own rows. The walkthrough pictures of the old dialog
  (`step-session-options*.jpg`, `step-terminal-configs*.jpg`) are recaptured
  by `scripts/capture-training-screenshots.ts` on a CI run; until then they
  show the old dialog.

## Amendment, 2026-12-16 (CFG39 PR 2): a container is a row, and the seven rows go

Decision 4's "the container fields stay inside the Machine row" was the
stand-alone state of PR 1, and it drew a container twice: as the indented
`machine > container` row in the tray and as seven rows below it (Runs on,
Engine, Name, Mode, Directory, Shell, Needs sudo). PR 2 removes the seven.

1. **A container is chosen in the tray, once.** A pick of a container row
   writes `sshConfig.containerRef` (its name) and nothing else; the config
   holds no engine, mode, sudo or shell of it, which are its entry's under the
   machine (ADR-054). The machine's own row, another machine and This
   computer take the name away.
2. **The editor writes no entry and no Runtime.** The second write ADR-054
   Decision 6 kept (the entry through `machines:remote:saveContainer`, and
   the config's own runtime beside it) is gone with the rows, and
   `config-editor/container-entry.ts` goes with it. Creating or editing an
   entry has no renderer caller until the Add container page (CON39 PR 3).
3. **A config the migration did not move still opens and saves unchanged.**
   A stored Runtime is carried as stored until another row is picked, and
   opens on its entry's row (or on a row of its own, with its engine's stamp,
   where the machine keeps none). A `containerRef` the machine keeps no entry
   for opens on a row of its own that says Not found (Checking while the
   machines load).
4. **Convert is offered only where it can be honest.** A docker exec line for
   a container the machine keeps is turned into a pick of it and the line is
   removed; the line's `-w` folder becomes the config's Folder. No entry on
   the machine: no offer (a `containerRef` the machine cannot find is never
   written).
5. **A command of its own beside a picked container holds Save** until the
   machine-first step exists (the route's own `containerPostCommand` reason is
   the sign): a `containerRef` config runs its command in the container's
   login shell, and the usual-SSH-path hold of ADR-054 does not apply to it.
   A config saved with both, and not changed, is not held. The hold goes when
   that route reason does.
6. **The sudo password stays the config's.** The Sudo row follows the picked
   container's entry (or a stored Runtime's sudo); the password is stored under
   the config's own key, as before.
7. **The container's folder is a Linux folder** on every machine, a Windows one
   included: it is read inside the container. For a config that stores its
   container as a Runtime, Folder shows and sets that Runtime's own folder in
   the container (`containerDir`), the one leaf of the Runtime the editor
   still sets, because a start reads no other; the machine path it stores is
   carried. A pick of a named container carries that folder into Folder.
8. **A saved sudo password stays while the editor cannot read the entry** of
   the container a config names (no entry, a machine not added, machines still
   loading): the row says Saved and a Save keeps it. It is dropped only where
   the entry or the stored Runtime says no sudo is needed, or the user removes
   it. A container whose entry needs sudo with no password saved says No sudo
   password, on the Sudo row, the Secrets line and the shut More line; a state,
   never a hold.
9. **A stored name is read as the route reads it.** `containerRef` is exact
   (shared/container-entries.ts `readContainerRef`: nothing trimmed). One that
   does not read is a row of its own that says Runtime not valid and saves as
   stored until another row is picked.

Difference from the approved mockup (config-editor-v2.html:322): the mockup
draws a state on the container row (`container-state`, "Running"); this build
draws none. No source of a container's run state exists in the model (an entry
holds none and is read fresh at each start; `pickerRows` takes a `known` map
that nothing fills yet), and the rule of ADR-054 is never to guess one. The
state is drawn from that map as soon as a source fills it.

What PR 3 and PR 4 of this lane still own: the Claude Code Account row, the
None colour and the Watchdog On/Off (PR 3); a named secret as an argument
value (PR 4).
