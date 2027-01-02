## 2026-12-12 -- beta.37 lane TFONT: a terminal font change reaches the terminals already open

Lane TFONT (branch fix/b37-terminal-font-live, base b080d92d3). Found by the beta.37 UX lane
on the settings sliders: Settings > Appearance > Terminal, a new Font Size or Line Height (or
font family) changed nothing in the session in front of the user; only a terminal opened after
it drew the new size.

### Premise, re-checked at the base

- src/renderer/components/TerminalView.tsx:903-930 reads `settings.terminal` once, in
  initTerminal, and builds the xterm Terminal from it: fontFamily, fontSize, fontWeight and
  fontWeightBold from terminalFontOptions(ts), and `lineHeight: ts.lineHeight || 1.2`.
- After that the view sets only the theme and the contrast floor on a theme flip (:640-689),
  the cursor options of a shell tab once (:1162-1167) and the link handler (:989). The file has
  no `useSettingsStore(` selector and no settings `subscribe`: nothing hears a later change.
- The Settings page writes each change into `settings.terminal` (SettingsPage.tsx:1519-1558:
  family select, Font Size range, Line Height range). So the store holds the new value and only
  a terminal built afterwards reads it. Not fixed at the base: still open.

### What changed

- src/renderer/components/terminal/liveTerminalFont.ts (new): terminalLiveFontOptions (the
  font options xterm is given, with the line height: one source for a new terminal and a live
  change), terminalFontKey (the five options as one string), setTerminalFontOptions (sets only
  the options that differ; a value xterm refuses, a line height under 1, is left as it is) and
  FONT_APPLY_SETTLE_MS (80 ms, the resize observer's debounce).
- TerminalView.tsx:699 selects terminalFontKey from the settings store, so the view renders
  again only when the family, size, weight or line height changes; its effect calls the live
  terminal's handler (applyFontRef), set by initTerminal (:2295) and cleared on teardown
  (:2470).
- TerminalView.tsx:2219 refitToPane is the resize observer's fit and size, moved into one
  function unchanged (no size for a pane with none, none while a replay's fit is owed, a size
  to main only when the fit changed it); the observer calls it (:2261).
- TerminalView.tsx:2285 applyFontNow: after the settle wait and, for a face not loaded yet, the
  capped font wait the new terminal uses, it sets the changed options, re-hides the
  caret of an agent tab, and refits once (:2293). A terminal before its first fit only takes
  the options (its first fit measures the new cell, and the PTY starts at that size). A hidden
  tab takes them and its resize observer sends the size when it is shown.
- A new terminal is built from terminalLiveFontOptions (:924, :949): the same values as before.

The size goes through the same pty.resize call as the resize observer's, so a local, an SSH
and a helper tab are treated alike (main routes it). No change to how a new terminal starts.

### The WebGL renderer and the glyph atlas (what was found)

xterm handles the option set itself (@xterm/xterm 6.0.0, @xterm/addon-webgl 0.19.0):
CharSizeService measures again on fontFamily or fontSize; RenderService clears, resizes to
the new cell and redraws on any of the font options or lineHeight; the WebGL renderer's
_handleOptionsChanged updates its dimensions and calls _refreshCharAtlas, which takes the atlas
for the new configuration from CharAtlasCache (keyed on family, size, both weights, line
height, the cell and the pixel ratio). The terminal leaves its old cache entry, which is
disposed only when no other terminal owns it. So no clearTextureAtlas is needed, and none is
made: it would empty the texture every terminal still on the old font draws from (the shared
atlas lesson behind the atlas coordinator). Only the terminal on screen holds a WebGL context;
a hidden one takes its atlas when it is shown and its renderer attaches.

### Proof

tests/unit/renderer/terminalview-font-live.test.tsx mounts the real view with a real zustand
settings store and a headless xterm screen per terminal (it refuses a line height under 1, as
xterm does). 15 tests: Font Size, Line Height, family and weight each reach the open terminal
with one fit (and one size when it changed); a local, an SSH and a helper tab each fit once and
send one size per commit; three commits within the settle wait give one fit, one size and one
option set; a commit and its revert inside the wait give no fit and no size; 300 lines of
scrollback and the cursor's line and column survive, on the same terminal, never reset; no atlas
clear; a hidden tab sends its size only when shown; a terminal before its first fit starts at
the new size; a face still loading is waited for. At the base 10
fail (the option never reaches the terminal); the 5 guards pass by design (a new terminal
starts with the settings, another setting does nothing, no atlas clear, a torn-down view does
nothing, a commit and its revert does nothing). tests/unit/renderer/live-terminal-font.test.ts
(3 tests) pins the line height default to the store's, the font key (a change of each of the four
settings changes it, another setting does not) and that setTerminalFontOptions sets only the
options that differ and says so. Mutants: no settle wait reds 3 (one fit per burst, the face
wait, teardown); a refit before the first fit reds 1; an atlas clear on apply reds 1;
setTerminalFontOptions always reporting a change reds 2 (the revert test and the helper test); a
line height default of 1.3 reds 1 (the parity test).

### Merge order: the one-resize-per-drag guarantee is the slider's

The settle wait (FONT_APPLY_SETTLE_MS, 80 ms) applies commits closer together than 80 ms once, at
the last value. Commits further apart each get their own fit and one PTY resize per open terminal
(a console reflow plus a redraw of a TUI). At this lane's base (b080d92d3) the Font Size and Line
Height sliders in SettingsPage.tsx (:1532-1554) still save on every onChange step, so a SLOW drag
costs one resize per step per open terminal. The beta.37 UX lane's slider rework commits on
release, which gives exactly one commit per drag and so one fit and one size per terminal. So
merge TFONT into the beta.37 aggregate with or after that rework, not without it. Nothing in this
lane changes the sliders.

### Release surfaces

- src/renderer/changelog.ts: a 2.1.3-beta.37 entry (the base had none) with the fix line;
  CHANGELOG.md regenerated, in sync.
- src/shared/app-knowledge.ts and src/renderer/tips-library.ts: no line says the terminal font
  or its sizes apply to new terminals only (their "opened after the change" lines are about the
  session helper switch and GPU rendering); nothing to change. Tour, guide cards, README:
  nothing names this behaviour.

ADR-009 (the pass owed before stable): no security-sensitive path touched (renderer view only; the size uses the
existing pty.resize call). Outside the SSH statusline blast radius.
