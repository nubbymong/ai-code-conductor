## 2026-12-14 -- Model and Effort controls, PR 1 (beta.38)

Every harness's status bar gets two controls, Model and Effort, each a menu
on the one menu part (`ui/ItemMenu.tsx`), both fed by one optional member of
the renderer descriptor (`modelControl`, ADR-053). Branch
`feat/b38-model-effort-controls`, base `d2e3f0e89`. PR 2 (the far machine's
version through its own door) is a later run.

### What moved

- New: `src/shared/providers/model-control.ts` (the member's types),
  `src/renderer/components/strip/ModelEffortControls.tsx` (the shared
  control and its two pure menus), `src/renderer/components/strip/
  stripParts.tsx` (the pill's look and note that the Permissions pill and
  these controls share), `src/renderer/providers/claude/model-control.ts`
  (Claude Code's member).
- Placements that differ from the brief's file list, and why. Each is one
  reason: a NEW file whose path or text names Codex is matched by the WP1
  legacy Codex gate and needs a ledger row, and the ledger is not this
  lane's to edit; an existing file the gate already matches takes the code
  with no new row.
  - The Codex member (the brief's NEW `providers/codex/model-control.ts`)
    and the older rule (`codexOlderModels`, with its two helpers) are in
    the Codex package's index. The rule first sat in `codex-models.ts`,
    which the brief lists as read, not edited; it moved into the package
    (the brief's placement) in the review round, and `codex-models.ts` is
    back to its base content.
  - The Codex line builder (`codexModelLine`, `CODEX_MODEL_LINE_MIN_VERSION`)
    is in `shared/codex-screen.ts` (the brief's NEW `shared/codex-model-
    line.ts`), beside the screen reader the door shares; its test is in
    `codex-composer.test.ts` (the brief's NEW `codex-model-line.test.ts`).
  - The next-start patch (`codexNextStartPatch`) is in `lib/codexComposer.ts`
    beside `codexModelSources`: the package index may not name the options
    field (predicate P07 of the gate; its ledger row is unchanged).
  - `.github/workflows/ci.yml` gained one step (below). It is not in the
    lane's list; it needs the integrator's acceptance, or its revert.
- Gone: `components/modelMenu.tsx` and its test, the strip's Claude Code
  pill code, the Codex Model pill, its native select and its note
  (`codex-model-note`; a note now goes to the strip's one note), the menu
  part's digit keys. ToolbarPopup and its test had already gone with the
  menu lane's second part.
- `launchedCliVersion`: one runtime-only fact on the session's record, set
  beside `launchedCodexPreset` in TerminalView's spawn settle and cleared
  where that is cleared (Restart, Ask Conductor's revive). It is the
  provider snapshot's version (the reading Restart shows), stamped only on
  a fresh local start; the autosave does not keep it.
- The 1280 strip probe (`tests/e2e/session-strip-1280.spec.ts`) draws the
  Effort pill; no CI job ran that spec, so snap-e2e gains one step for it
  (`ci.yml`, outside the lane's file list: the step ran green in the
  build's first CI run; reverting it leaves the probe edit unrun).
- Review round: the older rule moved into the Codex package; main's
  `pty:spawn` answer gained `keptAtStart` (below); the pill look and note
  moved to `strip/stripParts.tsx`; the core's open model-control type has its
  cast contract written down; the third-harness test also runs under the
  other harness id; the next-start wording says the pick is saved on the
  session (not the config), as the code does.

### The menus

- Model (row 15): the rows not older, in the harness's order, then one
  fold, More versions, holding the older ones, open at first when the tick
  is inside it; one tick; no headings, no hint lines, no digit keys. This
  overrules MENU38's row 15 (its headings, hint lines and digit keys).
- Effort (row 42): only the levels the running model runs, labels from the
  registry, else the id; the tick is the session's own level (the shared
  `lastEffort` bug: a level picked on one tab showed ticked on the next).
- Claude Code: Opus 5.5, Opus 1M 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5 on
  top, the 16 pinned models under More versions. The 27 lines it types are
  the ones the old pill typed, byte for byte (step 1's table, unchanged).
- Codex: GPT-6.3-Astra, GPT-6.2-Sol, GPT-6.1 Terra, GPT-6-Luna and GPT-5.5
  on top, eight under More versions; Default first when no run is live.

### Default taken

The owner's question on an older Codex was open when this was built, so
the brief's default holds: on a Codex older than 0.164.0, or of a version
the app did not read, both controls open Codex's own picker; from 0.164.0
both menus apply at once. A Known issues entry says so, with its
workaround.

### ADR-009 note

Betas skip the adversarial pass; this note stands in for it. The change
types lines into a running CLI's prompt through the existing doors; it adds
no IPC channel, preload member, MCP tool, PTY argv, credential or updater
code. ADR-009 paths touched: the lines typed into Claude Code and Codex on
this computer (existing doors; for Codex a wider set of lines), and, from
the review round, one checked boolean (`keptAtStart`) in the existing
`pty:spawn` answer, with its two types in `src/preload/index.ts` and
`src/renderer/types/electron.d.ts`. It carries no text from the window to
main and none from main to a terminal. Properties kept and tested:

1. A Codex line is built only from a slug that passes `isCodexModelId` and
   is a row the menu drew, and a level that matches
   `^[a-z][a-z0-9_-]{0,31}$` and is one of that model's levels; only the
   `=` form. A seeded 200-case fuzz finds no quote, shell metacharacter,
   control character or second `=` in a built line; five mutants (no drawn
   row check, no level rule, the space form, no id check, the level not
   held to the model) each turn a test red.
2. Claude Code values pass `isWritablePickerValue`; the lines are the old
   pill's, byte for byte.
3. Every line goes through `typeIntoCodexComposer` or `typeAtClaudePrompt`
   with their gates unchanged (the ready, empty prompt; the run's
   identity). On another machine only the bare `/model` is typed, through
   the existing machine door; a built line is refused there.
4. The run's version is stamped only on a fresh local start and is never
   saved: a restored or re-attached run answers the picker, so an older CLI
   is never handed a line it does not take (three mutants: a restored start
   stamped, a revive keeping it, a Restart keeping it; each red). A start
   that took over a session the helper kept for the tab (ADR-048) shows no
   resume target when main's save did not find its conversation, so the
   window cannot tell it from a launch: main reads the helper's own question
   (`keptForItsTab`) just before the spawn and answers `keptAtStart`, and
   the window then records no version (three mutants: the window ignoring
   the flag, the claim read after the spawn, the flag on a refusal; each
   red). A take-over that is refused and launches afresh is also left
   unstamped until the next Restart: never worse than the picker.

### Open

- A restored or re-attached Codex session answers the picker until its
  next Restart; PR 2 reads the version a far run started.
- `keptAtStart` is wider than a take-over: any start made while the helper
  kept a session for the tab is left unstamped and answers the picker until
  its next Restart (never worse than today); PR 2 owns the real fix, the
  version kept across a re-attach.
- Codex 0.177.4 and the wrapped footer (the real-CLI check 10, CI runs
  49328350026 and 49328428864): once the thread has a name, the line under
  Codex's prompt wraps over two rows on the Windows and macOS legs (and on
  Linux after a model pick), and the app's footer reader reads none. Codex
  applies the pick (its own "Model changed to ..." row), but the controls
  keep the earlier reading, since nothing is claimed after typing, and on
  macOS the door could not confirm the model line and would not press Enter
  (`typedExactly` false on that one line of 12). This is the existing
  wrapped-footer gap (`codex-screen-wrapped-footer.test.ts` holds its
  `it.fails` pins), not a new one, and no gate was widened. App-knowledge's
  known issues now say it, with the workaround. Check 10 asserts that the
  door confirmed the line wherever the footer reads (7 of the 12 recorded
  lines, all true), and records the rest.
- The older rule reads "Codex's order on a tie, or where no number reads" as
  a tie of numbers only: a model with no number in its id is the one the
  rule cannot place, so it is never older and makes no other model older
  (`codexOlderModels`, pinned by `codex-models.test.ts`). Two unnumbered
  models of one line are therefore both shown on top, not folded by their
  place in Codex's list.
- The Permissions pill stays a native select, the bar's one control off the
  menu part.
- The config editor's model and effort fields, Compact, Restart and
  `--speed` are untouched.
