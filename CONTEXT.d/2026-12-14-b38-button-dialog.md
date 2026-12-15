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
Lines are the merged tree's (moved again at the one menu PR 3 merge, whose
words the two cards now say: "It shows in All configs" and "... to This
config only?"):

- To MENU38's command bar PR, the bar's two cards. The delete card ("This
  button is Global", `CommandBar.tsx:1818`) opens only from the menu's Delete
  (`CommandBar.tsx:1559`), so it changes in the same commit as that item;
  pinned by `commandbar-menus.test.tsx:309`. The section-band card ("Move ...
  to Session?", `CommandBar.tsx:1843`) opens from the menu's Move > To the
  Session band (`CommandBar.tsx:1629`) AND, with no menu word involved, when a
  section label is dragged into the other band (`CommandBar.tsx:1099`); pinned
  by `commandbar-menus.test.tsx:571` and `commandbar-drag.test.tsx:488` and
  `:507`. It changes with the Move item, for both ways in.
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
- NIT, `tip.command-target` (`tips-library.ts:284`): the line under the field
  is drawn only when what the button types differs from the field
  (`CommandDialog.tsx:665`, `lineShown`), so a plain Prompt or a plain This
  config only Command has none. The clause now reads "the row is not drawn;
  when arguments or a secret change what it types, the line under the field
  shows it, ending in where the button runs", pinned by
  `button-dialog-release-copy.test.ts:76` (red first, then green).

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

## 2026-12-14 -- The button dialog, PR 2: Selected configs (beta.38)

Issue #792. Branch `feat/b38-button-dialog-configs`, base `d957937c6`. PR 3
(named secrets) and PR 4 (secrets on machines) are later runs.

### What PR 2 does

- **Data.** `scope` stays `'global' | 'config'`; `configIds?: string[]` is
  added, read only when scope is `'config'`. A button for one config is
  stored as before (configId, no list). Two or more: every one in
  `configIds`, in the saved configs' order, `configId` the first. Nothing is
  written at load: no migration, no prompt, no version bump. Every save
  writes `configIds`, undefined included, because the store merges a save
  into the record (`storedShowsIn`, `CommandDialog.tsx`).
- **One show rule**, `src/shared/command-shows-in.ts` (`showsInConfig`): a
  button shows in config C when its scope is `'global'`; or its scope is
  `'config'`, C is a string, and C is in its list when it has one, else C
  equals `configId`. A list is read only when it is an array of two or
  more strings (the first 256 read) whose first entry is `configId` (the
  review round, below, says why). Every reader calls it: the bar's own list
  (`CommandBar.tsx`, `visibleCommands`), the store
  (`getCommandsForSession`), the bands (`bandMembers`), and main
  (`collectCommandSecrets`). `tests/unit/shared/command-shows-in.test.ts`
  holds the rule to a table of 34 rows and runs each row through all three
  readers as the renderer and main call them.
- **The bands.** A list button sits in the config band of each config it
  lists, with ONE order number (`addCommand` puts it after the last of every
  band it joins); in a config that does not hold its section it is
  unsectioned. Where it runs is as for an All configs button; it cannot Send
  to all (`broadcastBlocker` reads scope, so it says All configs only).
- **moveCommand.** A drag inside a band the button shows in only reorders
  (the list is kept); from All configs into a config's band it becomes This
  config only there, the list cleared; to All configs both are cleared.
- **A config's delete** (`afterConfigDelete`, `command-bands.ts`; the store's
  `forgetConfig`; `Sidebar.tsx` `handleDeleteConfig`): a button only in that
  config goes, with its secret; a list loses that id (`configId` moves to
  the next); a list left with one is This config only for it.
- **The picker.** Shows in gains its third half, Selected configs
  (`command-scope-selected`, `cb-more-shows-in-selected`); three halves do
  not fit beside the name in the 440 px dialog, so the switch takes the line
  under it (`.cb-mrow--under`). Chosen, a tick list of the saved configs
  opens under the row (`command-configs`, `cb-more-shows-in-configs`), each
  by its label, the tab's own config ticked, scrolling past six. Nothing
  ticked: Save off and Pick a config. Fewer than two saved configs: the half
  is off, its hover Needs two configs. One ticked saves as This config only
  for that config. The dialog takes the saved configs as a prop (id and
  label) from its two callers, the command bar and Settings.
- **Settings > Custom Commands** says N configs for a list button, the
  configs named in its hover (a gone one as Deleted config); its place reads
  as an All configs button's; its delete card says it disappears from its N
  configs.

### Red first and mutants

Each behaviour's test was red before its commit (logs kept outside the
repo): the rule (module missing), the bar (a list button's page not
probed), the store (a list button not in `getCommandsForSession`; order
not after every band), the bands (a config's band without the list
button), main (a listed config's shell without the secret; an unlisted
one's with it), moveCommand (an in-band move re-scoped), a config's delete
(`forgetConfig` missing; the sidebar removing every button of the config),
the picker (no third half), Settings (no N configs). Mutants, each red on a
named test: main ignores the list (5 failed); main reads any list as All
configs (6); a list entry that is not a string taken (7); a non-array list
taken (8); the bar and main disagree on one fixture, main on its own inline
rule without the cap (2, "main agrees with the rule on every row"); a
config's delete removes a list button whole (3, and 1 more for the
sidebar's old filter); a move inside the band re-scopes (2).

### E2E

`command-buttons.spec.ts` seeds two saved configs, neither the tab's own.
With More open the three halves read whole, the switch on the line under
its name and inside the dialog; Selected configs opens the tick list of the
two, each label whole, nothing ticked (Pick a config, Save off), one ticked
(Save on), shot as `command-dialog-configs.png`. E18
(`remote-app-machine.spec.ts`) is not run by PR 2.

### Surfaces

The beta.38 changelog line (CHANGELOG.md regenerated), the Feature Guide
reference (what Selected configs does, and Send to all's refusal for it), a
tip (`tip.command-selected-configs`), and the user guide's button dialog
part, each pinned by `button-dialog-release-copy.test.ts`. The guided tour
has no step on the button dialog, no Feature Guide card names Shows in, and
the README's Global and Session words for the bar wait for the menu words:
read, nothing to change.

### Defaults taken

As for PR 1: question 1, all four PRs stay in beta.38; question 2, no, an
All configs button does not send its secret to a machine.

### Owed to MENU38 (PR 2)

This PR changes no right-click menu string and no expectation of
`commandbar-menus.test.tsx`. For a Selected configs button:

- `chipTitle` (`command-bar/layout.ts:232`) says Session, as for a This
  config only button. Done at the one menu PR 3 merge: it says
  `showsInWord`'s word, Selected configs for a list button.
- The bar's delete card: the config branch says "It disappears from its N
  configs." for a list button since the review round (below), so nothing
  is owed for it but the All configs branch ("This button is Global",
  `CommandBar.tsx:1818`), which waits for MENU38 with the rest of the
  menu words. MENU38's command bar PR merges its words into the same body
  line: keep the list branch, `confirmListed`, beside them. Done at that
  merge: the branch says "It shows in All configs" (`CommandBar.tsx:1822`),
  the list branch beside it.

The section-band card (`CommandBar.tsx:1843`) holds for a list button: a
config section moved to All configs says its buttons show in every config,
and moveCommand clears the list.

### ADR-009 note

PR 2 is SECURITY-SENSITIVE: `src/main/command-secrets.ts` decides which
button secrets enter a shell's environment (credential code, on the
`pty:spawn` path, `ipc/pty-handlers.ts:1615`). For the one round before
stable:

- The rule moved to `src/shared/command-shows-in.ts`; main calls it on the
  commands file it reads from disk, never on what the renderer sends.
- The list is read as strings only (any other entry names no config), at
  most the first 256, and only when it is an array; it names only configs,
  so a list button is never wider than All configs. A list that is not two
  or more strings starting at `configId` is not read, and `configId` alone
  decides: junk entries never widen the button past its `configId`.
- An older build reads `configId` alone and so gives a list button's secret
  to its first config only: it fails closed on read.
- On write an older build does not: it spreads the record on every move
  and edit, so it can leave `configIds` behind while it sets `configId`
  to the user's last pick. The rule (review round, below) reads a list only
  while its first entry is `configId`, so that case follows the pick. One
  case no marker can tell is left: an older build that sets `configId` back
  to the list's first entry; the list is then read as the user's pick, and
  the secret reaches only configs the user once picked for that button
  (never wider than the list, and a list never names more than configs).
- A config's delete removes a button's secret only when the button goes
  with it; a list button keeps its secret for its other configs. The
  secrets of the buttons that go are each deleted with their own try, so
  one failed delete skips none.

### Review round (independent review of PR 2, fixes on top)

The review gave 2 MINORs and 2 NITs; every one is fixed here, each test red
first (logs kept outside the repo).

- MINOR, the bar's Delete card said "It disappears from this config." for
  a Selected configs button, which the delete removes from every config it
  lists. The config branch now says "It disappears from its N configs.",
  Settings' words (`commandbar-delete-selected.test.tsx`: 2 of 5 red). No
  right-click menu string, no line of `menus.tsx` and no expectation of
  `commandbar-menus.test.tsx` moved.
- MINOR, an older build could leave a stale list. Before beta.38 the store
  spreads the record on every move and edit, so a drag by that build from
  one config's band into another's left `configIds` while `configId` took
  the user's new pick; the rule then trusted the list and the button showed
  in (and main gave its secret to) the configs the user had left. The
  review offered two ways: say it, or harden it. Hardened: `configListOf`
  reads a list only when it holds two or more strings and the first is
  `configId`, as the dialog and a config's delete always write it, so no
  record this build writes reads differently; any other list is not read
  and `configId` alone decides. Against the brief's rule text ("C is in the
  list when the list is a non-empty array") three record shapes read
  differently, and all three are flagged for the orchestrator:
  - A stale list, or one that does not start at `configId`: the list
    decided; now `configId` does. This includes a stale list of one string
    (`configIds` ['cfgB'], `configId` cfgA), which now shows in cfgA, not
    cfgB.
  - A non-empty list with no string entries, or with only one: it showed
    nowhere, or in its one string; now in its `configId`. For a junk list
    this is wider than the brief's rule and than PR 2's first rule (the
    table's "a list of no strings" row, `command-shows-in.test.ts:61`, was
    flipped to match), and no wider than base `d957937c6` or an older
    build, which read `configId` alone.
  - A list with no `configId`: it showed in the configs it lists; now it
    shows nowhere (narrower).

  No shape reaches past the configs its record names, and none is wider
  than base. Rows added for it: the stale list, an older build's drag, a
  list that names its `configId` second, a list with no `configId`, a list
  of one. The collect and handler tests hold main to it on the file as read
  from disk (with the table, 15 red under the earlier rule).
- NIT, the order in a config's delete: `forgetConfig` removes the buttons
  first, so a rejected secret delete ended the loop and skipped the secrets
  after it, with no button left to delete them. Each delete has its own try
  and a warning naming the button id (never a value). A new test mounts the
  Sidebar with the real command store (`sidebar-config-delete-secrets`).
  The three config keys and the secrets stay sequential, never parallel.
- NIT, the read of a record of an odd shape. A record with scope
  `'config'` and no `configId` (an orphan) was in the bar's list and
  `bandMembers(..., 'config', undefined)` on a tab with no config, and now
  shows nowhere. That follows the rule's "C is a string" clause, and main
  already required a string, so the bar and main now agree; the visible
  effect is small (the review count, the page-watch probes, the order pass
  for an orphan). It is pinned by the table's "a config button with no
  configId" and "a list with no configId" rows. Settings' "1 configs" for a
  hand-edited list of one is gone with the rule (a list of one is its one
  config: its name, no hover); pinned in Settings and in the dialog.

## 2026-12-14 -- The button dialog, PR 3: named secrets on this computer (beta.38)

Issue #792. Branch `feat/b38-button-dialog-secrets`, base `92d695915`. PR 4
(secrets on machines) is a later run; nothing of it is here.

### What PR 3 does

- **Record.** `secrets?: Array<{ id, name }>` beside `hasSecretArg`, which
  keeps its meaning: the one unnamed secret, `{secret}`, keyed by the
  button's id. A named secret's id comes from the app's generator; its name
  matches `[A-Za-z][A-Za-z0-9_]{0,31}`, once per button, at most 8. Its value
  is stored under `<id>_cmdsecret`, its token is `{secret:NAME}`, its
  variable `CCC_CMD_SECRET_<id>`. One reader, `namedSecretsOf`
  (`src/shared/command-secret.ts`), reads the first 8 entries and skips an
  entry that is not an object, an id the id rule refuses, the button's own
  id, a refused name, and a repeated id or name; it carries `{ id, name }`
  only. A name is not a secret; a value is never in the record.
- **One table, both tokens.** The scanner takes `{secret}` and
  `{secret:NAME}` by the same placement rules (a word of its own or with a
  suffix: quoted whole; inside double quotes: bare; command word, after
  `; | &` or a line break, single quotes, mixed or unbalanced quotes, any
  escape: left literal). `substituteSecretTokens` fills each counted token
  with its own reference by position; `{secret}`-only callers (a terminal
  config's launch line) are unchanged. `secretPlacementProblem` names the
  token as written and counts only the tokens a secret will fill.
- **A press.** `buildCommandLine(prompt, args, resolve)` with
  `commandSecretResolver(cmd, isWindows)`: `{secret}` to the button's own
  reference when it holds one, each name to its own secret's; a name with
  no secret stays as written, and a name never resolves to another
  secret's reference.
- **Main.** `collectCommandSecrets` (`src/main/command-secrets.ts`) gives a
  shell each secret of each button that shows in its config
  (`commandSecretIds`: its own id when it holds the unnamed one, then each
  named id), read from the commands file on disk when the shell starts.
  Values are resolved at run time only.
- **One helper lists a button's keys** (`commandSecretKeys`, with
  `droppedSecretKeys` for a save and `commandHoldsSecret`), for each place a
  key is deleted or copied: the bar's Delete and Settings' Delete take every
  key (the bar still takes its own key unconditionally, as
  `commandbar-menus.test.tsx` pins); a config's delete takes every key of
  each button that goes, each in its own try; a save deletes the keys of
  the secrets it dropped (one removed, the unnamed one off, all on a kind
  change), on Save and not before; Duplicate's copy starts with none. The
  bar and Settings write through one writer, `lib/command-secret-save.ts`.
- **The dialog's list.** The unnamed secret keeps its row and states and
  gains a remove control; each named secret is a row (name, value as a
  password field, Stored once saved, remove), then Add (off at 8 and where
  a secret cannot arrive; it names the new secret after the first token of
  the text no secret has yet). States beside each secret: Name needed;
  Letters, digits, _; Name taken; No token; Next shell start; the shared
  value refusal. One placement problem covers every token. The switch on,
  for a text that holds a `{secret:NAME}` and no `{secret}`, starts on that
  named secret, named after its token; any other text turns the unnamed
  secret on, as before; off drops every secret. A save writes
  ids and names (`secrets: undefined` when it drops them, as the store
  merges) and hands each new value apart, by secret id. Saving drops
  secret covers every secret of the button.
- **A failed keychain write** says Secret not saved on a tab's toast, once
  per save: the bar's own tab, Settings' active tab (none: the console line
  only, which names the key and never the value).
- **Two fixes the named token needed.** The old record review and Make
  secret skipped a word holding `{secret}` by its literal text, so
  `--token={secret:API}` was flagged and Make secret would have moved the
  token itself to the keychain: each check now asks `holdsSecretToken`. The
  chip's lock, the overflow's secret word and the greyed reason "this
  computer only" read `hasSecretArg` alone, so a button holding only named
  secrets showed no lock and ran on a far shell that resolves its reference
  to nothing: each asks `commandHoldsSecret`. `command-bar/layout.ts` is
  PR 4's by the brief; its one line changed here because without it a
  named-only button on an SSH tab's partner runs with an empty value.

**DROPPED: a value handed at the press to a shell that is already open.**
Next shell start stands in its place: a new or changed value reaches a
shell when that shell starts, as for the unnamed secret.

### Red first and mutants

Each behaviour's test was red before its commit (logs kept outside the
repo): the token and the table (46 red), the resolver (16), main's collect
(6), the key helper and its callers (18), the review and Make secret (3),
the lock and the greyed reason (2), the dialog's list (11), the callers'
writes (4), the toast (6). Each mutant turned a named test red: a named
token substituted in a command word (6), inside single quotes (1), just
outside a quote (1); a name resolved to another secret's reference (3);
named secrets ignoring the show rule in main (2); Duplicate keeping the
ids (1); a removed secret's key left behind (4); a value in the record (1);
a value in a log line (4).

The surface pins (`button-dialog-release-copy.test.ts`, PR 3's case) were
written after the surfaces; each was then run against the base copy of its
one surface, the others current, and went red on its own line: the
changelog ("expected [ …(17) ] to include 'A Command button can hold
several sec…'"), the Feature Guide (its first sentence, "expected 'AI Code
Conductor (formerly Claude Co…' to contain …"), the tip ("Cannot read
properties of undefined (reading 'variants')": no such tip) and the user
guide ("expected '' to contain '**Add** gives one a name…'").

### E2E

In `command-buttons.spec.ts`, at 1280 with More open after the configs
shot: the text given `{secret:API}` and no `{secret}`, Secret on (it starts
on the secret named API, with no unnamed row), a value typed (Next shell
start, no No token), the line holding
the reference and never the value, each part of the row inside the dialog,
shot as `command-dialog-secrets.png`. E18 (`remote-app-machine.spec.ts`) is
not changed.

### Surfaces

The beta.38 changelog line ("A Command button can hold several secrets,
each by name: write {secret:NAME} where its value goes.", CHANGELOG.md
regenerated), the Feature Guide reference, a tip
(`tip.command-named-secrets`) and the user guide's Named secrets entry, each
pinned by `button-dialog-release-copy.test.ts`. The guided tour has no step
on command buttons, the Feature Guide cards draw from the reference, and
the README's sentence on a button's secret stays true: read, nothing to
change.

### Defaults taken

As for PR 1 and PR 2: question 1, all four PRs stay in beta.38; question 2,
no, an All configs button does not send its secret to a machine.

### Owed to MENU38 (PR 3)

No line of `command-bar/menus.tsx` is edited, no right-click menu string
changes, and no expectation of `commandbar-menus.test.tsx` changes. The
bar's two confirm cards are this lane's lines (the brief) and are fixed
here (review round below): nothing of PR 3 is owed. The delete card's
"Global" word is PR 1's, owed by name above.

At the merge with MENU38's command bar branch, three places conflict, and
either side taken whole breaks PR 3:

- Duplicate: MENU38 moves the destructuring into its own `onDuplicate`
  block. Carry `secrets: _n` into it beside `hasSecretArg: _s`, or the copy
  shares the original's named secret ids (it resolves, and on delete
  removes, the original's keys). Caught by "Duplicate's copy starts with
  no secret" (`commandbar-secret-keys.test.tsx`).
- `command-bar/layout.ts`, the greyed reason: MENU38 adds `why` to the same
  line. Keep `commandHoldsSecret(cmd)` with MENU38's `{ reason, why }`, or a
  named-only button runs on a far shell with an empty value. Caught by the
  named-only case in `command-bar-layout.test.ts`.
- The delete card's body: MENU38 changes its "Global" word on the line
  this lane changed to `secretsGoWords`; keep both.

Run both tests after the merge.

At the beta.38 merge (the one menu PR 3 already in the aggregate) the
three conflicted as listed, and each was resolved so: Duplicate, the
menus side's `onDuplicate` block on `commandMenu` kept, with
`secrets: _n` carried into its destructuring beside `hasSecretArg: _s`;
`command-bar/layout.ts`, the menus side's `BROADCAST_WHY` and
`showsInWord` imports kept beside `commandHoldsSecret`, and the greyed
reason `commandHoldsSecret(cmd)` with `{ reason, why }`; the delete card,
the menus side's "It shows in All configs" words with `secretsGoWords` in
both branches. Both tests green after it.

### ADR-009 note

PR 3 is SECURITY-SENSITIVE (credential code: button secrets entering a
shell's environment). For the one round before stable, each secret path:

- `src/shared/command-secret.ts`: the scanner and its one placement table
  for both tokens; `namedSecretsOf` (the id rule `[A-Za-z0-9]{1,64}` before
  every use, the name rule, at most 8, the own id refused, repeats
  skipped); `commandSecretResolver` (each name to its own id's reference,
  never another's); `commandSecretIds`, `commandSecretKeys`,
  `droppedSecretKeys`.
- `src/main/command-secrets.ts`: reads the commands file from disk when a
  shell starts, applies the show rule, loads `<id>_cmdsecret` for each id
  the id rule passes, and logs nothing. What the renderer sends with a
  spawn is not read for secrets.
- The keychain keys `<id>_cmdsecret`: the credential key pattern is
  unchanged. Saves and deletes go through the two existing credential
  channels (`credentials.save`, `credentials.delete`); no read channel
  exists and none is added; no IPC channel, preload or PTY argv changes.
  A value reaches a shell only as `CCC_CMD_SECRET_<id>` in its environment
  at spawn; the typed line holds a reference.
- The three consent points before a secret's reach widens, each counting
  every secret, named ones included, by `lib/command-secret-save.ts`: the
  scope card, before one button moves into All configs
  (`secretsRideWords`); the section-band card, before a section and every
  button in it move there (`sectionSecretsRideWords`, dragged onto a
  Global section or by its menu's Move); and the button dialog's Shows in,
  on both Edit paths (the bar's and Settings'), where a save would widen a
  button's reach past its stored record (`widenedSecretReach`: Secret:
  every shell, with the scope card's words on hover, or Secret: +N
  configs; since the merge gate below).
- What keeps a value out: of logs, main logs nothing and the renderer's
  warning names the key only (it no longer carries the error's text); of
  argv, the environment only; of the renderer after save, no read channel,
  the dialog shows Stored, and a value is handed apart from the record and
  not kept after the write; of the saved config, the record holds ids and
  names only (the mutant that put a value in it turned a test red).

### Review round (independent review of PR 3, fixes on top)

The review gave 1 MAJOR, 3 MINORs and 3 NITs; every one is answered here,
each code fix with its test red first (logs kept outside the repo).

- MAJOR, the scope card: the card that asks before a button moves into All
  configs said its secret then rides every shell on this computer only
  when `hasSecretArg` was true, so a button holding named secrets only
  widened with no word, and that card is one of the three consent points
  a user meets before a secret's reach widens (the section-band card and
  the dialog's Shows in are the others: see the recheck and the merge gate
  below). It now reads `commandHoldsSecret` and
  counts: its secret, or its N secrets, then ride every shell here
  (`secretsRideWords`, `lib/command-secret-save.ts`;
  `commandbar-secret-keys.test.tsx`: 1 red, then 1 more for the count).
- MINOR, the bar's Delete card said its secret goes only on `hasSecretArg`,
  while Settings' card counted every key. Both say it by one helper,
  `secretsGoWords`, so they cannot drift (3 red: the named-only and the
  three-secret cards, and the one-helper pin).
- MINOR, an empty name held Save with no state. It says Name needed, as an
  empty page watch address says Address needed
  (`command-dialog-secrets.test.tsx`: 1 red).
- MINOR, the switch always started the unnamed row, so a named-only text
  needed Add and a remove, and a missed remove left Save off. Turned on for
  a text holding a `{secret:NAME}` and no `{secret}`, it starts on that
  secret; any other text as before (1 red). The e2e step and the tip
  follow: the tip had told the order that left the unnamed row.
- NIT, a named secret whose reference the id rule refuses filled its token
  with an empty reference (the line typed `""`) and kept Save on.
  Unreachable today; it now stays literal and Save waits (1 red, under a
  mock that refuses one id's reference: "expected 'fetch --api "" --db …'").
- NIT, the merge with MENU38: no code here; the three conflicts and the
  tests that catch a wrong side are listed under Owed to MENU38 (PR 3).
- NIT, the surface pins never shown red: shown, under Red first and
  mutants. The pins this round adds were shown red on the copy before it.

ADR-009 note for this round: renderer only, no channel, preload, PTY argv
or key pattern change. Three consent points come before a secret's reach
widens: the scope card, which now covers named secrets; the section-band
card, which says it since the recheck (below); and the dialog's Shows in,
which says it since the merge gate (below). The dialog's refused reference
now fails closed.

### Recheck (independent recheck of the review round, settled at the beta.38 merge)

The recheck gave 2 MINORs and 1 NIT, each fixed on the aggregate after the
merge, each code fix with its test red first (logs kept outside the repo).

- MINOR, the section-band card. Moving a section into All configs (its
  label dragged onto a Global section, or its menu's Move) moves every
  button in it, so each of their secrets then rides every shell on this
  computer, yet the card said only "They will show in every config.". The
  gap predates PR 3 for `{secret}`; PR 3 widened it to named secrets. The
  card now says it in the scope card's words, "Their secret then rides
  ..." or "Their N secrets then ride ...", by `sectionSecretsRideWords`
  beside `secretsRideWords` (`commandHoldsSecret` over the section's
  buttons, the secrets counted by `commandSecretIds`); a section whose
  buttons hold none, and a move to This config only, say nothing of a
  secret (`commandbar-secret-keys.test.tsx`: 3 of 21 red, the named-only
  section, the count across its buttons and the one-helper pin).
- MINOR, a `{secret}` written later into a named-only text. With the
  switch on for named secrets only, it had no row and no state, the line
  showed it as written, Save stayed on and a press typed the literal; Add
  made only an empty named row, and the only way to the unnamed row was
  the switch off, which drops every named secret, stored ones included.
  For a `{secret}` that no secret fills, Add now offers the unnamed secret
  first: it turns the unnamed secret on and keeps every named one, and
  stays on for it at 8 named secrets (the cap is the named ones');
  otherwise Add makes a named row as before
  (`command-dialog-secrets.test.tsx`: 3 of 21 red, the new button, the
  stored named-only edit and the cap of 8). The token is not counted until
  then: the line shows it as written, Save stays on, and a press would type
  it so. Since the merge gate (below) the Secret row says No secret for it.
- NIT, "two places conflict" over a list of three, under Owed to MENU38
  (PR 3): it says three, with how each was resolved.

The surfaces were read again and stay true: the Feature Guide, the tip and
the user guide say what Add does for a named secret, which is unchanged,
and the cards' sentence is the scope card's, which no surface quotes.

### Merge gate (the beta.38 aggregate after this merge, settled before it moved)

The CI run of the merged tip (run 49382108133, d8695663c) was red on one
Snap e2e test, D12, from a weakness of that test and not of this lane (see
`2026-12-14-b38-snap-d12-reference-pictures.md`). Its independent check
also gave this lane a MINOR and a NIT, both fixed on the aggregate, each
code fix with its test red first (logs kept outside the repo).

- MINOR, a third widening with no word. Opened from the bar's Edit or from
  Settings' Edit (both open the dialog on the stored record), a This
  config only or Selected configs button holding a secret could be
  switched to All configs, or given more configs, and saved at once; main
  then gave each of its secrets to every shell on this computer, or to the
  new configs' shells. It predates PR 3 for `{secret}`; PR 3 extended it
  to named secrets. Shows in now says it as a state beside its switch,
  read off the stored record by the show rule main reads
  (`widenedSecretReach` in `lib/command-secret-save.ts`): Secret: every
  shell (Secrets: for more than one), the scope card's words on hover by
  `secretsRideWords` on the draft; or Secret: +1 config, +2 configs, the
  configs named on hover. Nothing for a new button, a button with no
  secret, or a save that does not widen; a secret turned on in the same
  edit counts (`command-dialog-secrets.test.tsx`: 7 of 32 red, the
  named-only and unnamed switches, the Selected configs one, more configs
  ticked and a secret turned on in the same edit among them).
- NIT, the recheck's wording above said a `{secret}` no secret fills
  "counts whenever the text holds it"; it does not, until Add fills it.
  The wording, and the code comment that said the same, now say what the
  code does, and the Secret row says No secret for such a token, its hover
  that it is typed as written (the same test: No secret for a stored
  named-only text and for a new text among the 7).
- The no-sentence guard holds both states to three words
  (`command-dialog-short.test.tsx`, three new states), and the Feature
  Guide says both (`app-knowledge.ts`, pinned in
  `button-dialog-release-copy.test.ts`); with the dialog and the Feature
  Guide as they were, those four were red.

ADR-009 note for the gate: renderer only (a state and its hover), no
channel, preload, PTY argv or key pattern change; the reach is read by the
same show rule main uses to load a shell's secrets, so the word and what a
shell gets cannot disagree.
