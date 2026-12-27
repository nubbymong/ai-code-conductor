# ADR-053: Model and Effort, two controls on every harness's bar, fed by one optional member

- Status: Accepted (2.1.3-beta.38, lane PICKM38, PR 1). The owner's question
  on an older Codex was open when it was built and took the brief's stated
  default (see the lane's fragment, "Default taken").
- Date: 2026-12-14
- Related: the one menu part (`ui/ItemMenu.tsx`, lane MENU38); ADR-052 (the
  Codex model list the rows come from); ADR-009 (the lane's fragment has the
  note). Numbered 053 because ADR-052 is the last ADR on the beta.38
  aggregate at this lane's base.

## Context

The status bar had a different model control per harness. Claude Code's
Model pill was one menu holding the models and the efforts, numbered for
digit keys, its effort tick read from one app-wide `lastEffort` (a level
picked on one tab showed ticked on the next). Codex had its own Model pill,
which typed the bare `/model` (Codex's picker) on a live run, and a native
select for the next start. Codex 0.164.0 takes the model and its reasoning
level on one line (`/model <slug> --reasoning=<level>`), so a Codex pick
can apply at once, as a Claude Code pick does.

## Decision

1. **One optional member.** `RendererProviderDescriptor.modelControl`
   (`src/shared/providers/model-control.ts`), set in each harness's own
   package and read through `tryGetRendererProvider`: `models` (id, label,
   `older`, an optional `end`), `levels` (lightest first; every level when
   the model cannot be placed; none when it runs none), `current` (the
   model and level ticked, the name shown, `byDefault`, `picker`),
   `applyModel` and `applyLevel` (each answers `line`, `picker`,
   `nextStart` or `refused` with a state of 1 to 4 words) and `send` (the
   harness's existing typing door). No harness is named in the types or
   the shared control; a scan test holds that. No new per-tab store.
2. **One shared component.** `strip/ModelEffortControls.tsx`, mounted once
   in `SessionStatusStrip.tsx`, keyed by `sessionViewKey`, in the control
   pill's look (no new colour, no icon). Model (`strip-model`) and Effort
   (`strip-effort`) are each their own menu trigger on the one menu part.
   When the harness answers `picker`, either control opens the harness's
   own picker and no menu is drawn. On a model with no levels Effort is
   held, with the hover Not on this model.
3. **The menus.** Model (menu row 15): the rows not older, in the
   harness's order, then one fold, More versions, holding the older ones,
   open at first when the tick is inside it; one tick; no headings, no
   hint lines, no digit keys. Effort (menu row 42): only the levels the
   running model runs, the tick from the session's own record. Both list
   Default first for the next start.
4. **Claude Code.** The five aliases (Opus, Opus 1M, Fable, Sonnet,
   Haiku), each ending in the version it runs, then the 16 pinned models
   under More versions. Lines `/model <v>` and `/effort <v>` through
   `typeAtClaudePrompt`, which adds the Enter that runs them (2.1.3-beta.43:
   a carriage return, not the line feed the pill ended them with), each value
   held to `isWritablePickerValue`; a level is kept on the record only once
   typed.
5. **Codex.** The registry's Codex rows in Codex's order. Older: a model's
   line is its id's last part when that part is letters only, else the
   plain line; the highest number in a line is newest, a tie goes to the
   first in Codex's order, and a model with no number is never older. A
   live run of 0.164.0 or later types `/model <slug> --reasoning=<level>`
   (the level only when the record reads one the picked model runs, else
   `/model <slug>`) and, for an Effort pick, `/model --reasoning=<level>`,
   through `typeIntoCodexComposer` with its gates unchanged. The slug must
   pass `isCodexModelId` and be a drawn row; the level must match
   `^[a-z][a-z0-9_-]{0,31}$` and be one of that model's levels; only the
   `=` form is built. A live run of an older or unknown version, and a run
   on another machine, answers `picker` (the bare `/model`). No live run
   answers `nextStart`: the pick is saved on the session's options for its
   next start, and a saved level the new model cannot run goes back to
   Default.
6. **The run's version.** `launchedCliVersion`, one runtime-only fact on
   the session's record (the autosave does not keep it), set where
   `launchedCodexPreset` is set and cleared where that is cleared (Restart,
   and Ask Conductor's revive). It is this computer's installed CLI as the
   provider snapshot reads it, stamped only on a fresh local start: main's
   spawn does not report a version, and a restored start may re-attach a
   kept terminal whose CLI is older. A start can also take over a session
   the session helper kept for the tab (ADR-048) with no resume target on
   the tab, so the window cannot tell it from a launch: main reads the
   helper's own question (`keptForItsTab`) just before the spawn and says
   `keptAtStart` in the answer (one boolean in the existing object, beside
   `withoutAppTools`), and the window then records no version. No fact
   means `picker`.

## Consequences

- The Codex Model pill, its native select and the Claude Code pill's menu
  are gone; the strip's provider-name comparisons fell to 2.
- The Permissions pill stays a native select: the bar's one control off the
  menu part.
- A restored or re-attached Codex session answers `picker` until its next
  Restart (PR 1). PR 2 brings the far machine's version through its own
  door.
- MENU38's row 15 (headings, hint lines, digit keys) is overruled by
  point 3.
- Out of scope: the config editor's model and effort fields, Compact,
  Restart, `--speed`.

## Added 2026-12-22 (2.1.3-beta.42, lane CTRL42 PR 2, #847): the mode, on the same seam

- **A third control, one rule.** `RendererProviderDescriptor.modeControl`
  (`src/shared/providers/mode-control.ts`): `modes`, `current`, `apply`,
  `send`, `waiting`, `answered` and `observed`, set in the harness's own package;
  `strip/ModeControl.tsx` is the one pill, a menu on the one menu part. The
  harness checklist owes it (`mode`, ADR-045); Codex names one and Claude
  Code's is a known gap.
- **It shows what the session says.** Codex's pill reads the rights of the
  conversation's record (`Session.rights`), never what was asked: a mode's
  name only for exactly its rights, Custom for anything else, the running
  turn's rights while it runs. `src/main/providers/codex/rights.ts` is the one
  reading, held with the session helper's to one table of record lines.
- **A pick** types Codex's own `/permissions` line by main
  (`pty:submitCommand`) from 0.164.0, counting from the next message; on an
  older or unknown version it opens Codex's menu; Default, Auto, and any pick
  with no live run are saved for the next start. Nothing is written to a
  config.
- **What the tab keeps for its next start** is one rule, in `observed`: the
  pick, once its line is typed, while a record says it (Unrestricted from any
  report, as Codex asks first and the app never sees the answer); else any
  record that may do less than the kept mode (a Custom one by its sandbox); else
  the same sandbox, only where the setting is new, an earlier one was read and
  no pick is on record. A kept Default stays, and so does a pick that waits for
  the next start.
  `tests/unit/renderer/codex-mode-walk.test.ts` asks it after every short
  sequence over every start, against a small model of Codex.
- **The run's version (supersedes point 6, and the far-machine part of point
  5).** `launchedCliVersion` is what the start was made with: main's launch
  says it in the start's answer (`launched.cliVersion`, absent where it read
  none), a machine's last Check says it when its holder starts a launch
  (`ProviderRemoteLaunch.runFacts`), and it is saved with the tab, so a
  session that is kept keeps its own. Model, effort and mode read it alike, on
  this computer and on a machine: D39 of the remote list closes.

## Added 2026-12-22 (2.1.3-beta.42, lane CTRL42 PR 4, #853): one place types

Point 5's `typeIntoCodexComposer` is gone, with the window's other typing into
Codex. Main types the model line (`pty:submitCommand`) on this computer as on
another machine, and `providers/codex/composer-submit.ts` is the one rule that
decides whether Codex may be typed into
(`tests/unit/architecture/codex-one-typing-door.test.ts`). The line's own rules
(a drawn row, the level's form, the `=` form only) are unchanged.

## Added 2026-12-23 (2.1.3-beta.43, lane GOAL43, #880 and #881): type unless something is in the way, and Persistent

The composer rule's question changed from "is every row one the app knows?" to
"is there a reason not to type?". There are two reasons: a question or a list is
open, so Enter would answer it; or the user's own unsent text is at the prompt,
so it would be sent along. A turn under way is no reason: one way of typing
serves every text that may go into a turn, at an idle prompt too (the "/" first,
read at the prompt, then the text in one write and Enter after a last look). It
proves that keys reach the prompt, so a dialog over it, or a view the app does
not know, gets a "/" and nothing else. This holds in Plan mode, where Codex
takes the message itself, and for Snap's sentence. One case still waits for the
turn to end: on Windows, a text holding a digit, a tab or a line break, in a run
started with a Codex older than 0.174.0 (the first that holds a question back,
as it holds an approval, for a second after a key at its prompt) or with a
version the app does not know.

- **Codex.** The last row with the prompt glyph is the composer; under it the
  draft's wrapped rows, then the footer with the model and effort. Any other
  row there (a goal's mark, "IDE context", a row a later Codex adds) is no
  reason. With no footer the app looks for a reason only: a question's words, a
  list, or the question Codex's permission hook reported. After the text, a
  prompt that cannot be read gets its Enter unless a question or a list came up.
  A typing that has seen the composer on its footer gives no Enter while no
  footer shows there (the screen is half drawn), except where a command's popup
  or the queue hint stands in the footer's place.
  Still refused beside the two reasons: Codex still starting, and no prompt on
  the screen at all. A goal tab whose prompt is read and shows no question
  answers none, so an answered mark may clear; Codex's own report that it is
  asking stays above the screen.
- **Claude Code.** The same rule (`readClaudeForTyping`): a row under the prompt
  box that the app does not know is no reason. A question or a picker, vim mode,
  the history view, the user's own text, and a shell or a password prompt left
  where the program was stay reasons. A prompt button that sends, and Announce,
  type nothing over unsent text. The status strip's Compact, Model and Effort go
  into a running turn too. A canvas note still waits for the turn to end, and
  its tab says so. It also waits while auto mode's "Run anyway?" box stands
  above the prompt (#882): a question, which the note's Enter would end.
- **After a paste** the app says nothing unless it knows the picture did not
  arrive.
- **Persistent.** Codex keeps the mode as a reasoning level in place of the
  others. A `LevelChoice` may be a `mode`: its menu row stands last under a
  line, ticked while on. `/persistent` turns it on. Turning it off gives the
  level before by name (the footer's this run, else the conversation record's
  last turn outside the mode, else the saved tab's), and `/persistent` only
  where none is known, because Codex remembers the level before only while it
  runs. A level the menu does not hold has a ticked row by its own name.

## Added 2026-12-26 (2.1.3-beta.45): on a busy computer the turn still takes the text

Type unless something is in the way: slow reads are not in the way. Each key of
the turn typing still goes only on a read made no longer ago than the hold, so a
computer that answers reads late gets what was typed taken back. One rule says
which tries count: A TRY COUNTS ONLY WHERE THE APP LOOKED IN TIME AND CODEX DID
NOT SHOW WHAT IT SHOULD.

Where no read answered in time, nothing was learned about Codex. What was typed
is taken back once a screen can be read (no key goes on a screen that was not
read), and the text stays a text for the turn: the run's keys are given up for a
pause (1, 2, 4, 8, then 15 seconds), and it is typed again inside the turn, or
at the prompt where the turn has ended meanwhile. That is not counted, and goes
on until the text's longest wait ends. The tab reads that it waits for Codex from
the first take-back on.

A read that gives no screen neither starts nor ends a take-back's wait for the
box to read clear, nor the wait for the ready prompt that follows a pause: only
the longest wait bounds those. The tries stop before the longest wait, and the
answer says why, for what a read showed or what happened:

- a question;
- no empty prompt on the screens read for the door's own wait (a list, text at
  the prompt);
- the user's own text or key;
- the session gone, or the press taken back;
- a take-back the screen does not show done: two seconds after a screen is first
  read the box still holds what was typed, unchanged, or no prompt box can be
  read; or the box did not show the text at all when it was to be taken back, so
  the take-back goes behind it and it is not typed again.

Counted, two in all, in a turn and at a prompt at rest alike:

- A "/" missing on a prompt box read in time (a view that does not take it).
  After the first such try the text waits for the turn's end; after the second
  it is said not sent.
- A text too tall for the view: the same, the turn's end after the first, said
  not sent after the second; once its longest wait is over it is said not sent
  at once.
- A "/" read in time that stands without reading as typed, or that the read
  ending the wait for its Backspace still shows standing, and a text not whole
  within its own wait on reads in time: typed again inside the turn; after the
  second it is said not sent.

Nothing of the safety moved: the same hold and the same take-back, no Enter on a
text not read, no retyping unless the prompt was read clear, and none once an
Enter has gone.
