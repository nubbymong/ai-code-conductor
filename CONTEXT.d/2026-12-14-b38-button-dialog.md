## 2026-12-14 -- The button dialog, PR 1: the kind remembered, Shows in in plain words, the line back (beta.38)

Issue #792. Branch `feat/b38-button-dialog`, base `204835501`. PR 1 of the
lane is renderer only; PR 2 (Selected configs), PR 3 (named secrets) and
PR 4 (secrets on machines) are later runs.

### What PR 1 does

- **The kind is remembered.** `lastButtonKind` in command-bar-ui.json
  (`commandBarStore`: coerced and written, as the store's trap note asks;
  `setLastButtonKind` writes only on a change). A new button opens on it, or
  on Prompt when none is stored; on a tab with no agent a Prompt opens on
  Command, and that fallback is not saved. A pick in a NEW button's switch is
  saved at the pick, a cancelled dialog too; opening the dialog, an edit, a
  pick inside an edit and the fallback never save. The dialog reads and
  writes the store itself, so every mount of a new button has it and
  CommandBar needs no change. A Prompt starts on Agent; icon and colour
  follow the first kind.
- **Where it runs** is drawn only when more than one row shows (a folded row
  does not count), or when a Command has no row chosen (`whereIsDrawn`).
- **One words module**, `src/renderer/lib/shows-in-words.ts`: All configs
  (scope global), This config only (scope config), All configs only (Send to
  all's refusal). Used by the dialog's Shows in halves and review fix, the
  Send to all refusal and its hover, the upgrade review's reasons, Settings >
  Custom Commands (row and delete card), the bar's scope card ("Show in All
  configs" where it said "Make Global"), and the note dialog's pair, its
  no-config hint and its own delete card. The switch grows to fit its words
  (`.cb-sw2` lost its fixed width). Test ids, ux ids, band keys and stored
  values are unchanged.
- **Secret and Send to all are drawn for every kind.** Secret on a Prompt or
  a Page is off, "Command only"; Send to all on a Command or a Page is off,
  "Prompt only". More opens by itself the first time a Command's text or an
  argument comes to hold {secret} (a transition: an edit that already holds
  it opens with More closed). "Next shell start" shows with a new value
  typed; with a secret on the row names the shell: "PowerShell" on Windows,
  "bash, zsh" elsewhere.
- **The typed line** (`command-preview-line`), built by `previewLine`, drawn
  only where it differs from the field as written (arguments joined, the
  secret's REFERENCE with `<id>` in the name for a new button, a page's
  address as normalised). One mono line cut with an ellipsis, whole in its
  hover, ending in the place word (Agent, This computer, the machine's name,
  This terminal, Browser pane; Unknown place for a Command with no row). The
  no-sentence guard counts it as the user's own text.
- **States for the lost paragraphs.** With More closed its line names what it
  holds beyond the defaults, in row order: Section, Arguments, Secret, Send
  to all, Page watch. "Not quoted" when an argument holds a space; the key
  "Ctrl+click" when there are arguments (hover "For one run"); the key
  "Shift+click" when Send to all is on.

### E2E

`command-buttons.spec.ts`: the first New button opens on Prompt with no
Where it runs (new shot `command-dialog-prompt-1600.png`), Command is pressed,
`lastButtonKind` is read back from command-bar-ui.json and the second size
opens on Command; with More open both halves of Shows in are measured whole.
`remote-app-machine.spec.ts` E18: one added line presses Command. PR 1's CI
does not run the app machine check, so that line is first proved by the next
remote_helper_e2e dispatch on the aggregate.

### Defaults taken (questions not yet answered)

- Question 1: the default, all four PRs stay in beta.38.
- Question 2: the default, no: an All configs button does not send its
  secret to a machine (it matters only to PR 4).

### Owed to MENU38 (the menu words)

This lane changes no right-click menu string and no expectation of
`commandbar-menus.test.tsx`, so these keep Global / Session until the menu
lane takes the words from `shows-in-words.ts`. Two confirm cards are not
menus and are owed by name, assigned at the beta.38 merge: the bar's delete
card and its section-band card (the recheck found the first routing, "each
is the second step of a right-click item", true of the delete card only).
Lines are the merged tree's:

- To MENU38's command bar PR, the bar's two cards. The delete card ("This
  button is Global", `CommandBar.tsx:1791`) opens only from the menu's Delete
  (`CommandBar.tsx:1546`), so it changes in the same commit as that item;
  pinned by `commandbar-menus.test.tsx:296`. The section-band card ("Move ...
  to Session?", `CommandBar.tsx:1819`) opens from the menu's Move > To the
  Session band (`CommandBar.tsx:1613`) AND, with no menu word involved, when a
  section label is dragged into the other band (`CommandBar.tsx:1096`); pinned
  by `commandbar-menus.test.tsx:525` and `commandbar-drag.test.tsx:489` and
  `:508`. It changes with the Move item, for both ways in.
- the right-click menus' scope words;
- the Feature Guide's shortcuts section, its Announce sentence ("the Global
  buttons", pinned by `beta31-release-copy.test.ts`) and
  `tip.command-send-to-all` (the right-click "Send to all sessions" item,
  pinned by `app-knowledge.test.ts`), the training steps' Shift+click and
  Announce lines (the Announce line is pinned by
  `onboarding-commandbar-step.test.tsx`), and the README's band words (pinned
  by `beta31-release-copy.test.ts`). `tip.announce` already says "the buttons
  for All configs" while those still say "the Global buttons": the band's
  right-click header reads Global until the menu lane renames it.

Done at the beta.38 merge, not owed: the notes list. The Notes popover is
`role="dialog"`, not a right-click menu, so MENU38 had no reason to reach
it. Its scope words, its empty line and its row delete card read
`shows-in-words.ts` and say All configs / This config only, as the note
dialog does, pinned by `notes-tool.test.tsx`, red first. Since the Codex
parity merge the scope is said once per group, over its rows
(`command-bar/NotesTool.tsx:80`-`:81`; the empty line `:186`, the delete
card `:229`), not as a tag on each row; pinned by `notes-tool.test.tsx`
(`:163`, `:182`-`:189`, `:226`, `:237`, `:457`, `:470`) and by the Snap
e2e's notes list (`command-buttons.spec.ts`: a 14-character label measured
whole under All configs).

### Surfaces

Changelog (one line, CHANGELOG.md regenerated), Feature Guide (the dialog and
Send to all sentences), tips (a new `tip.command-secret`; the Shift+click,
one-row and Announce tips in the new words), USER_GUIDE. README, the training
steps and the Feature Guide cards were read: nothing in them describes the
dialog's first kind, Where it runs or Shows in; their Global and Session
words name the bar's bands and menus (above). The README's dialog shot is
the far tab's Command dialog, which E18 still takes on Command.

### ADR-009 note

PR 1 touches no ADR-009 path: renderer only, one preference field through
the existing config save, no IPC channel, no preload line. One thing held:
the typed line and the More line never show a secret's value. The line uses
the reference, never the typed value (tests in `command-dialog-type-first`
and `command-dialog-short`; the mutant that puts the value in the line turns
four tests red), and the More line names only "Secret".

### Review round (independent review of PR 1, fixes on top)

- The typed line's place word follows the row ticked: on a terminal-only tab
  on another machine, This terminal ends the line in This terminal, the
  machine's partner row in the machine's name (it was the machine's name for
  both).
- `tip.command-target` says Where it runs is drawn only where there is a
  choice, and that where there is none the line under the field ends in where
  the button runs (it said the dialog always names it; the recheck made that
  clause conditional, below).
- The colour-token guard (`command-dialog-tokens.test.tsx`) holds the rules
  this lane added: `.cb-line*`, `.cb-holds`, `.cb-key` and `.cb-sw2` (its
  prefix list missed them, so a raw colour in one would have passed).
- `showsInWord` (no caller) is removed; the words module is the one frozen
  object.
- E18's two comments say Command pressed and All configs.

### Recheck round (settled at the beta.38 merge)

The recheck gave 1 MINOR and 1 NIT, both settled on the aggregate:

- MINOR, the owed cards' routing: assigned by name above. The notes list's
  words are done at the merge (6 of `notes-tool.test.tsx` red first, then
  29 green); the bar's two cards are MENU38's.
- NIT, `tip.command-target` (`tips-library.ts:268`): the line under the field
  is drawn only when what the button types differs from the field
  (`CommandDialog.tsx:548`, `lineShown`), so a plain Prompt or a plain This
  config only Command has none. The clause now reads "the row is not drawn;
  when arguments or a secret change what it types, the line under the field
  shows it, ending in where the button runs", pinned by
  `button-dialog-release-copy.test.ts:74` (red first, then green).

### Merge check on the aggregate (settled at the Codex parity merge)

The check run on the aggregate after this lane's merge gave 1 MINOR and 3
NITs, each settled in its own commit:

- MINOR, the notes list's row tag (uppercase, letter-spaced, shrink-0)
  squeezed a note's label in the 330 px popover to about 4 characters. The
  scope is now said once per group, All configs then This config only, and
  the row tag is gone (`notes-tool.test.tsx` red first, 5 cases; the Snap
  e2e pins a 14-character label whole, shot as `notes-list-1280.png`).
- NIT, the `shows-in-words.ts` header: of the command bar only its scope
  card reads the words; its menus, delete card and section-band card wait
  for MENU38's command bar PR.
- NIT, this fragment: the done notes-list bullet left the owed list, whose
  lead-in names the two owed cards.
- NIT, pre-existing, `tip.notes`: its after-use text named right-click,
  drag and a lock on each note, and its first text a lock+ icon in the
  session header; both say the list as it is now, pinned by
  `button-dialog-release-copy.test.ts` (red first).
