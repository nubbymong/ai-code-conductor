## 2026-12-26 -- GUIDE45 PR 8: the parts of the six walks on the feature map, two faults of the light theme

### The list, counted again on this base

The plan counted 56 parts that the six walks name and the feature map does not hold.
On the finished beta.44, with the recorder's own rule (the targets of a step's acts and
what it shows, a test id and its file), the six walks name 54.

- No longer named that way by the walks: composer-clear-focus, the command button window,
  the model and effort lists of the editor and of the status strip, the editor window and
  its colour field, the account pill of the status strip, the New menu.
- Named now and not counted then: the three assistant tabs of the config editor and their
  row, the Running list, the Weekly and Fable limits, the title bar's "Show sidebar".

The map takes both sets, so nothing that was counted on 25 Dec is left behind.

### What changed

- Light theme: the command button window, the note window and the delete question dim the
  app with the veil that knows the theme. + Add on the command bar, Add note in the notes
  list and the chosen place of a note take one new token for words on the brand's pale wash:
  the pale blue they had in the dark theme, so dark is unchanged, and the brand's own value
  in the light one (they measured 1.2 to 1.7 to 1 there). A test computes the contrast
  (4.5 to 1 at least), fails on a file that writes that blue itself and on a window that
  writes its own black.
- Settings: an empty Tokenomics list says "No account recorded yet", and the status line
  preview names the model a new session starts with, read from the assistants.
- The map holds the parts the walks name, in four new layers (Agent Canvas, Command row,
  Config window, Transcripts) and three old ones. Unmapped elements 1239 to 1200 on this
  change's own base, 1191 in 235 files with the rest of beta.45; menus not on the map 38 to
  34.
- The judge reads a menu's row function, a menu entry's own test id and an id a file hands
  to a shared control, and reads the guide from its walks. A title written beside a handed
  id is that control's hover: the account part of the header, the assistant tabs of the
  config editor and its Create button say theirs now.
- `tests/unit/architecture/guide-walks.test.ts`: every feature has a guide entry (or is on
  a list with why), every page is opened by one, no walk names a part that is gone, every
  step keeps the rules. A feature names an entry only where a step shows or presses
  something of it, and the test holds that. 14 entries are claimed by no feature yet.
- Walks that named a left panel button or a part of the config window another way name its
  new test id: command buttons, status line, transcripts, assistants, code review, credits,
  GitHub, machines and remote sessions. A session is still named by itself.
- The Dynamic workflows walk, four steps, with a stand-in that runs on the recorder's stage
  only. A running workflow counts as one thing on the card, as the app counts it.

### ADR-009

No pass needed: no IPC or preload change, no MCP server, no PTY argument, no credential
code, no web preference, no runtime dependency. The renderer changes are test ids, two
colours and two sentences.

No change to app-knowledge, tips or README: none of their lines became untrue.

### Left for PR 9

- The parts the three walks of PR 6 name that are not in a file this change touched.
- `first-config.json` and `session-marks.json` still name some parts by their UX id; those
  parts have a test id and a place on the map now (config groups, machine field, assistant
  tabs and colour), so the walks can name the test id.
- Features with no guide entry yet: the More tabs count, the left panel's show or hide
  button, the status line's mode, the row above a terminal's earlier lines, the notice
  after a launch, the setup token, the question where there is no key store, a machine's
  Setup section, the page tab, the crash page, and the guide's own page (it is the guide
  itself).
- The older sketch pad and the Artifacts button are on no map, so they are not on the list
  of things nobody opens.
