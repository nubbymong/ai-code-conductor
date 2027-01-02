## 2026-12-28 -- The window lets go of what its terminals drew

- The fault (#918): xterm's WebGL addon (0.19.0) keeps two things for longer than it needs them, and the app sets off both. A rebuild of the glyph atlas empties each page's picture and leaves the page's list of glyphs, so one more record of every glyph on screen stays; the app rebuilds it while a terminal prints, and four times a second while it is scrolled up. And the cursor's blink timer is not ended with the renderer, so a terminal left with the keyboard still in it (Ctrl+Tab, Ctrl+1 to 9) kept its renderer and atlas for as long as the window lived.
- `terminalWebgl.ts` is the one place an addon is made, rebuilt and taken off, so both mends are there. `rebuildAtlas` lets go of the records from before the rebuild, only of a page the rebuild emptied (its version changed) and all but the first: the addon reads a page's place from its first record when it merges pages. `disposeAddon` ends the blink timer after the addon's own dispose, also where a lost graphics context is replaced.
- Measured on GitHub's Windows runner with an earlier form of the same two mends, 30 minutes of drawing in the built app: from about 180 MB the window ends at 295 MB instead of 438, at 313 instead of 1,249 when scrolled up for 20 of them, and at 301 instead of 534 with a tab change by keyboard every 3 minutes. It rises for the first minutes and then stays level.
- Where a program draws in very many colours, the addon's merging of atlas pages failed after some minutes, on lists grown too long, and now works. The pages are then larger, and the graphics process ended 75 to 125 MB higher while the window ended about 650 to 700 MB lower; it goes when the tab is left.
- Both reach inside the addon by private names, since it has no public way. `terminal-webgl-memory.test.ts` runs the real addon on a canvas that draws nothing, and its premises ask the addon itself first: a version that names them otherwise, or that no longer keeps them, is red there. The addon's next version (0.20, in beta) carries a fix of its own for each; with it, these two go.

Lines for the 2.2.0-rc.1 entry:

- What is new (fix): The window's memory no longer keeps growing with long output, with scrolling up while a program prints, or with changing tabs from the keyboard (#918).
- app-knowledge: none (no sentence there is made untrue).
- Tips: none.
- README: none. `docs/USER_GUIDE.md`: none.
