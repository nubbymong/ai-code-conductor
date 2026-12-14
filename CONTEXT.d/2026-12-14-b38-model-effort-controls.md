## 2026-12-14 -- Model and Effort controls, PR 1 (beta.38)

Every harness's status bar gets two controls, Model and Effort, each a menu
on the one menu part (`ui/ItemMenu.tsx`), both fed by one optional member of
the renderer descriptor (`modelControl`, ADR-053). Branch
`feat/b38-model-effort-controls`, base `d2e3f0e89`. PR 2 (the far machine's
version through its own door) is a later run.

### What moved

- New: `src/shared/providers/model-control.ts` (the member's types),
  `src/renderer/components/strip/ModelEffortControls.tsx` (the shared
  control and its two pure menus), `src/renderer/providers/claude/
  model-control.ts` (Claude Code's member); the Codex member is in its
  package's index, its next-start patch (`codexNextStartPatch`) beside
  `codexModelSources` in `lib/codexComposer.ts`, as the package index may
  not name the options field; the Codex line builder (`codexModelLine`,
  `CODEX_MODEL_LINE_MIN_VERSION`) in `shared/codex-screen.ts`; the older
  rule (`codexOlderModels`) in `codex-models.ts`.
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
  Effort pill; no CI job ran that spec, so snap-e2e gains one step for it.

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
code. Properties kept and tested:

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
   stamped, a revive keeping it, a Restart keeping it; each red).

### Open

- A restored or re-attached Codex session answers the picker until its
  next Restart; PR 2 reads the version a far run started.
- The Permissions pill stays a native select, the bar's one control off the
  menu part.
- The config editor's model and effort fields, Compact, Restart and
  `--speed` are untouched.
