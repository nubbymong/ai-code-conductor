## 2026-12-12 -- beta.37 lane MENU: menus stay open through a scroll no user made; a bar menu that does not open is provable

Lane MENU (branch fix/b37-menu-scroll-close, base 21aa102a7).

### What started it, and what is NOT proven

CI run 48991796144 (Remote helper e2e, macos-arm64) failed in tests/e2e/remote-app-machine.spec.ts, the
saved-password test, in removeMachine: after the click on the Machines bar's "..." trigger, the menu's
Remove item was absent at every poll for 30 s. The menu never opened, or closed within about a frame. It
is 1 failure in 89 runs of that test, and the only call that clicks a freshly mounted bar (its 200 ms
slide-in). **The cause of that red is not proven.** This lane does not claim to fix it. It fixes a real
defect that could produce it, and it makes the next such failure provable.

### The defect fixed

MachineMenu (the Machines page's menus), RowMenu (the shared row menu) and LineMenu (the Accounts page's
right-click menu) closed on ANY scroll anywhere in the document (a capture scroll listener on window that
never looked at the target) and on any resize. A user who pressed "..." while something else in the
window scrolled (the tab strip's smooth reveal, the sidebar bringing a row into view, a layout clamp)
saw the menu flash and go.

All three now take the rule the account identity editor (settings/accounts/IdentityEditor.tsx) already
kept, through one hook, src/renderer/hooks/useMenuFollowsAnchor.ts:
- a user's scroll outside the menu (wheel or touchmove) closes it;
- any other scroll, and a resize, place it again from its anchor (the trigger; for LineMenu the line it
  opened from, which the page now passes, by as far as the line moved), and close it only when the
  anchor is gone or out of view (outside the window, or outside an ancestor box that clips it, up to a
  fixed box);
- a scroll inside the menu is its own. Escape, Tab, an outside mousedown and unmount are unchanged.
Placed again, a menu keeps the focus where the user put it (the first item takes it once, on open).

Other menus and popovers checked (git grep of window scroll and resize listeners under src/renderer):
LineMenu was the only other one with the any-scroll close. The usage chip's popover and the tab strip's
two menus close on a resize (the strip's also on a window blur) and never on a scroll, so they are out of
this rule and unchanged.

### The e2e, made provable (tests/e2e/remote-app-machine.spec.ts)

removeMachine now watches the menu from before the click (menuWatch): every scroll and resize the window
hears (capture), every wheel, mousedown and click (with the pointer and the trigger's box), each change
of the trigger's aria-expanded and the trigger or menu coming and going, each with its time and target.
After the click it asserts aria-expanded="true" ("the bar's menu did not open or closed itself"), then
that Remove is enabled, under a message that says what that checks (the old "Remove is held back" named
the wrong thing). On a failure menuEvidence writes the events, the bar's data-mode, the card's
aria-current, the trigger and menu state, what covers the trigger's middle, a screenshot and the DOM to
OUT/menu-evidence/ (uploaded with the job's readings). No longer timeout, no retry.

### Tests, red first

Nine tests were committed red-first as it.fails (the suite green at that commit) and flipped as each menu
took the rule: three for MachineMenu (tests/unit/renderer/remote-machines-section.test.tsx), three for
RowMenu and two for LineMenu (tests/unit/renderer/menu-scroll.test.tsx, new), and one for the Accounts
page passing the line (tests/unit/renderer/accounts-page.test.tsx). Run as plain tests before the fix,
all nine failed on "the menu is still open: expected null not to be null". The wheel, touch-drag,
out-of-view, gone-trigger and Escape/Tab/mousedown cases pass before and after.

### Gates

ADR-009: none of the listed security-sensitive paths is touched (no IPC, preload, MCP server, PTY argv,
credential, updater or webPreferences code). SSH statusline blast radius: no file touched.
