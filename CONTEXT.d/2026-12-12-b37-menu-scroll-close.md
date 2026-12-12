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
The looking (the anchor's box and its clipping ancestors' boxes, a layout read) runs once per animation
frame however many scrolls and resizes came in it, and a look still waiting when the menu closes is
cancelled: a terminal streaming output scrolls its viewport about once a frame and each of those scrolls
reaches the window listener. The wheel and touch-drag close stays immediate.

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

### Review round (same lane, new commits on top)

An independent review of the lane found no defect in the product code and these gaps, all closed:
- The anchor-gone branch was pinned by no test (the "trigger gone" cases unmounted the menu with its
  trigger, which React does, not the hook; one title said more than its test did). Now: LineMenu with its
  line taken out of the page while the menu stays mounted (the page gives it nothing), LineMenu holding a
  line that has left the document but still answers with a box, and RowMenu and MachineMenu with a
  trigger collapsed to no size or hidden with display none. Each goes red under its own mutant (the null
  anchor counted as in view; the isConnected check dropped; the no-size check dropped).
- Keeping the focus where the user put it when a menu is placed again was pinned for RowMenu only. Now
  also MachineMenu and LineMenu; each goes red when its focus effect runs on every placement.
- The one-look-a-frame change above, with a test that a frame's worth of scrolls and resizes costs one
  look at the trigger and that a look waiting for its frame is never made once the menu has closed
  (written red-first against the previous hook, then flipped).
- The e2e's click on the bar's trigger is inside its try, so a click that fails also writes the menu
  evidence and stops the watch. The click has its own 20 s bound (no action timeout is set, so a click
  that never lands would otherwise retry until the app closes and write nothing). Recheck NITs, fixed by
  the orchestrating session: that bound, and a unit test title that claimed no stale listener without
  an assertion that could catch one (the claim is dropped).
- The LineMenu test helper puts the box reading it patches on the prototype back in afterEach, so a menu
  that fails to open cannot leak it into later tests.
- Two comments (AiUsagePopover.tsx, ai-usage-chip.test.tsx) that said the popover closes on a resize by
  RowMenu's rule now say what is true; the popover's behaviour is unchanged. Comment-only edits in two
  files the lane was not first given.
Not done, and why: IdentityEditor keeps its own copy of the rule (it closes on a resize where the hook
places again); it was not in this lane's scope and its behaviour is correct.

### Gates

ADR-009: none of the listed security-sensitive paths is touched (no IPC, preload, MCP server, PTY argv,
credential, updater or webPreferences code). SSH statusline blast radius: no file touched.
