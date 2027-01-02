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
   the machine's own container entries (ADR-054).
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
