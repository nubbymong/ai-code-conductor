## 2026-12-24 -- b43: kept tabs marked by id, the crash page has a Close, selected text stands out

### What was wrong, and the mend

- **Update and restart marked the wrong number of tabs.** Main answered two
  counts (agent tabs, terminals) and the question ticked a kind only when every
  tab of it was kept, so one tab that was not kept left the whole kind unticked
  while the number still counted the others. Main now answers the ids it keeps,
  only ids the window named, and the window reads the answer against what it
  asked. It ticks exactly those, and the number is the size of the set of
  ticks (machine tabs kept and the ids main named). The counts, their reader and
  the old close dialog (imported nowhere) are gone.
- **A crash page had no window buttons, and a close seemed dead.** The crash
  page now draws the window drag strip and keeps its clearance, fills the window
  as a fixed layer on the close layer and holds the native panes. The four
  layers of a close moved into a boundary of their own, so the question is asked
  over the crash page. If a close layer itself fails, its own crash page shows
  over the app and a second Close goes through, as before.
- **The crash page takes the keyboard**, as every surface that covers the window
  does: the focus is on Try to recover, Tab stays on the page, and it says it is
  modal, so the terminals' focus and key chords and the browser pane's Escape
  leave what may still run under it alone. A close question over it keeps its own keys
  and focus. Go to tab, from such a question, closes it and the page tries to
  recover, so the tab is seen. As a modal surface its colours are now the
  app's tokens, as every dialog's are.
- Settings named a button that is not there (Save sessions): both help texts
  say Keep running.
- **Selected text could hardly be seen** (1.07 to 1 against the dark terminal,
  1.06 in light). One token, `--terminal-selection`, in each theme: `#386ca9`
  (3.11 to 1 against the terminal, its text 4.81) and `#4f88c5` (3.13 and 4.89).
  The second theme builder is gone; the setup screen's terminal reads the one
  builder, so its other colours are now the ones every terminal has.

One difference from the plan: the close layers stand AFTER the app's boundary in
the tree, not before it. The Resume sessions window and the Restoring cover are
on the same layer and inside the app's tree, so a close question drawn before
them would be painted under them. The end notice still takes Escape first: it
listens from a layout effect, the other dialogs from effects.

### Smaller

- The changelog's beta.43 entry is in order: what a person sees first, then the
  faults, one line each. Lines about the app's own files are left out.
- The known issues follow the lane's mends (below).
- The Auto known issue names `canvas_inbox`, the third tool that runs unasked.
- One test bound on real time now runs on a clock of its own.
- `docs/wp1/evidence/ci-matrix.md` no longer says better-sqlite3 is built from
  source; its recorded digest is bound again. CONTRIBUTING.md already said so.
- The feature map's own check passes; the crash page, a window of its own now,
  is on the map, and no ceiling moved.

### Measured, and not checked

Unit tests on Windows. The selection colours were computed from the tokens and
drawn once by xterm's own DOM renderer in a headless browser, both themes, plain
and coloured text (selected text takes the one terminal text colour, as before).
The app was not run: the WebGL renderer's selection, the crash page in a real
frameless window and its drag strip have not been seen. After a crash the
terminals are gone from the window, so a working session is known to the
question only from what was last heard of it.

### ADR-009 note

`update:sessionsKept` changed its answer's shape: ids instead of counts. The
ids are ones the window itself sent, filtered in main and again in the window;
no path, no new channel, no widened right. The close question can now be shown
over a crash page. For the round before stable: an answer with ids the window
never asked about.

### Left

PR 8 is the main session's. `closeDialogText.ts` keeps its name though it now
holds only the rules.

### Surface lines

All done in this PR:

- Known issues gone: the Something went wrong page with no window buttons (the
  crash page mend above); a data or resources folder outside plain English
  letters on Windows, and the sentence pointing at it (the folder reading of the
  lane's second PR); the fish PATH sentences and the two Node.js entries, now one
  short entry (the login shell mend); the restored tab with indexing off, reworded
  to the Hooks Gateway and status line cases.
- Known issue new: a Codex sign-in that cannot save its file.
- Changelog: the lines of every PR of the lane, in the beta.43 entry, and
  `CHANGELOG.md` regenerated.
- Tips: none. Feature Guide: the reopening paragraph no longer needs Indexing;
  the same in the user guide, which also loses the folder bullet.
