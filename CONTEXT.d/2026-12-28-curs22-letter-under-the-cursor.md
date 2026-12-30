## 2026-12-28 -- the letter under the cursor in a Claude Code or Codex tab is always drawn

- The fault: an agent tab hid xterm's cursor afterwards, by a stylesheet and by painting it in the background colour. xterm's DOM renderer puts the character under the cursor inside the cursor's element, so hiding that element hid the character (shown in a test with the real library: 15 of its cases were red against the old rule, a Codex hint reading "> sk Codex to do anything"). The GPU renderer was read, not tried, on the old code (addon-webgl `WebglRenderer.ts`, `RectangleRenderer.ts`): under a focused block cursor it paints the character in the cursor's accent colour, which was the background colour too; with blink on, the character comes and goes; a bar covers two pixels at its left, an underline its lowest row. The picture in the built app tries the new code.
- Now an agent tab's terminal holds its own cursor-hidden state on (`terminalLooks.ts` `keepAgentCursorHidden`), for the tab's terminal and the earlier lines' one. Neither renderer draws or paints anything at the cursor. The cursor's place is untouched, and a plain terminal is as before.
- Why in the terminal and not in the stylesheet: no stylesheet reaches what the GPU renderer paints.
- Gone with it: the stylesheet's cursor rules, the two background colours, the inline stamping in `TerminalView`, the `useCursorLayerVisibility` hook (xterm 6 makes no cursor layer) and the `claude-session` class on the pane.
- The state is held on the library's own field (`_core.coreService.isCursorHidden`, which the WebGL addon reads too), as xterm has no public option for it. So nothing is written into the output, and a show in a list with other modes or a soft reset changes nothing either. The unit test runs against the real library and goes red if a new xterm version moves the field; whether the WebGL addon still reads it is tried by the picture in the built app.
- `stripCursorSequences` still runs on the output of an agent tab; it now changes nothing that is seen. It is on the output path, which this change does not touch.
- Nothing is left for a later pull request.

Lines for the 2.2.0-rc.1 entry:

- What is new (fix): In a Claude Code or Codex tab, the letter under the cursor is always drawn. A hint such as "Ask Codex to do anything" no longer loses its first letter.
- app-knowledge: none (no sentence there is made untrue, and nothing is left to work round).
- Tips: none.
- README: none. `docs/USER_GUIDE.md` is changed here.
