## 2026-12-23 -- A terminal that is left gives its graphics context back at once (#848, the graphics part)

- Read first, in the terminal memory job (new `tests/e2e/terminal-graphics.spec.ts`,
  windows-2025 and macos-15, the built app, 1, 6 and 12 plain terminals, 5
  rounds through the tabs; CI run 51434436712, before the change). Windows draws
  in software there (ANGLE over SwiftShader), macOS on a virtual GPU (ANGLE over
  Metal); neither is a real graphics card. The after columns are the same check
  on the merged beta.43 build, with the change (CI run 51456088228). Each pair
  is Windows / macOS; MB is the graphics process's working set.

  | tabs, reading | contexts not lost, before | MB, before | contexts not lost, after | MB, after |
  | --- | --- | --- | --- | --- |
  | 1, any | 1 / 1 | 141 to 166 / 82 to 117 | 1 / 1 | 145 to 171 / 105 to 116 |
  | 6, 0 rounds | 4 / 5 | 267 / 125 | 1 / 1 | 152 / 120 |
  | 6, after 1 round | 3 / 5 | 229 / 128 | 1 / 1 | 152 / 122 |
  | 6, after 5 rounds | 7 / 5 | 377 / 133 | 1 / 1 | 155 / 127 |
  | 12, 0 rounds | 1 / 3 | 161 / 140 | 1 / 1 | 154 / 134 |
  | 12, after 1 round | 5 / 7 | 299 / 147 | 1 / 1 | 154 / 142 |
  | 12, after 5 rounds | 5 / 2 | 302 / 156 | 1 / 1 | 158 / 153 |
  | 6 and 12, after two forced collections | 1 / 1 | 164 to 169 / 132 to 156 | 1 / 1 | 155 to 158 / 128 to 153 |
  | earlier lines closed | 2 / 2 (1 after a forced collection) | 178 / 88 | 1 / 1 | 150 / 106 |

  Working set; on Windows the private bytes move the same way (12 tabs: 137,
  200, 209, then 147 before; 123, 125, 133, then 133 after).
- With 6 and 12 tabs after 5 rounds the graphics process reads lower on Windows
  (377 to 155 and 302 to 158 MB of working set) and about the same on macOS
  (133 to 127 and 156 to 153). The window's own process, read at the same
  moments, is lower in working set on Windows (509 to 376 and 501 to 460 MB),
  higher in private bytes there (257 to 269 and 296 to 351) and higher in
  working set on macOS (335 to 387 and 418 to 448). The two added together,
  after 5 rounds, are lower on Windows (6 tabs 886 to 532 MB of working set,
  488 to 394 private; 12 tabs 804 to 618 and 505 to 484) and higher on macOS
  (468 to 514 and 574 to 601). After 60 s at rest they are close to unchanged
  on Windows (408 to 388 and 452 to 478 of working set) and higher on macOS
  (386 to 436 and 477 to 486). One run on each side, and the after build also
  holds the other beta.43 work, so this does not say what a rise is from.
  Nothing judges the window's process.
- After the change, lost contexts wait in the window for a collection. Before
  it none was lost. On Windows after 5 rounds 13 are still alive with 6 tabs
  and 16 with 12, 1 of each not lost; before the change 7 and 5 were alive,
  all of them not lost. After two forced collections 1 is alive in every run,
  and the window's private bytes on Windows then differ by 8 and 19 MB (176 to
  184 and 235 to 254).
- Before the change every visit to a tab made a new context; the count did not
  climb to Chromium's limit of 16 (the window's own collections ran in between),
  and no context was ever evicted.
- Confirmed cause: `@xterm/addon-webgl` 0.19.0's dispose takes its canvases out
  of the terminal and never loses the WebGL context, so a tab that was left, and
  the earlier lines after they close, kept their context (and on the Windows
  runner, in the graphics process, about 35 MB of working set, 15 MB of private
  bytes, each) until a collection.
- The change, in `terminalWebgl.ts`'s handle (the terminal on screen and the
  earlier lines both use it): after the addon's own dispose, each canvas it took
  out of `.xterm-screen` loses its context (WEBGL_lose_context) and becomes
  1 x 1. The handle is marked detached first, so this is not a loss to recover
  from. Nothing runs on the way to showing a tab: a tab shown again makes a new
  context as it did before.
- Held by `tests/unit/renderer/terminal-webgl-release.test.ts` and the graphics
  check's bounds, with no forced collection: at most 1 context not lost after
  any tab change, the graphics process after 5 rounds within 20 per cent of after
  1, the earlier lines' context given back as they close, and a cut of a tab's
  first rows the same pixel by pixel after it is shown again.
- Not read: what a real graphics card's driver adds or gives back, and the glyph
  atlas by itself. The counting starts after the window loads and before any
  terminal is made, not before the page loads.
- ADR-009 note: renderer only. No preload, IPC handler, tool server, launch
  argument, credential or updater code. To attack: a canvas another addon put in
  the terminal (none is loaded today) is not touched; a release that would be
  taken for a lost context and start a new renderer; a tab changed so fast that
  the release and the next renderer cross.
- Left of #848 from this part: the figures, before and after, on the issue once
  reviewed.
