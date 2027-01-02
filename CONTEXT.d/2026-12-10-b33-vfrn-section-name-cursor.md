## 2026-12-10 -- beta.33 lane VF, the recheck's NIT: the cursor in the New, Section name

The independent recheck of lane VF (branch fix/b33-vm-review, tip 6c3166429) found one NIT, in
the fix for finding 8. That fix replaced the ref plus a 0 ms timer with `autoFocus` on the
section-name input, so the cursor was placed whenever the input was drawn, not when New,
Section asked for it. Two rare cases, both with a name typed and left unsubmitted (a non-empty
name keeps the input open on blur):

- New, Section pressed again while the input was open: it is already drawn, so autoFocus did
  nothing, and the focus fell to the body when the menu went. Before finding 8 it went back
  into the input.
- Switching to Running and back to Saved with ArrowLeft on the tab list: the open input is
  drawn again 170 ms after the key, and autoFocus took the focus from the Saved tab the key had
  just moved it to.

Fix (src/renderer/components/Sidebar.tsx): the ref is back and autoFocus is gone. The Section
item sets a one-shot request (newSectionFocusWanted); an effect keyed on the request and the
drawn view focuses the input once the view is Saved, then clears the request. Waiting for the
drawn view is what the autoFocus was for: Saved may not be drawn yet when the item is pressed
from Running (it fades in). A request Saved never came up for (Running pressed back mid-fade)
is dropped by the next press of a view, so a later arrow to Saved does not move the cursor.
The Section item sets the request after its own view press, in the same event, so that press
does not drop it.

Tests (tests/unit/renderer/sidebar-v8-states.test.tsx, three new, red on the code before this
change): New, Section pressed again with a name typed refocuses the same open input, its text
kept; ArrowLeft back to Saved leaves the focus on the Saved tab with the section name open;
a request Saved never came up for does not move the cursor on a later ArrowLeft. Each pin was
run red under its mutant (autoFocus back on the input; the drawn-view guard dropped; the drop
in a view press removed; the focus call removed; the item's request removed).

### Gates

- No security-sensitive path is touched (a renderer component and its test only: no IPC,
  preload, main-process spawn code, helper or webPreferences), so no ADR-009 pass applies and
  there is nothing for #320. No file in the SSH statusline blast radius is touched.
- Local: the typecheck, the touched tests and every sidebar test that mounts this component,
  the WP1 legacy gate first and last, and the repo-wide guards, through the host's safe runner.
  No CI was dispatched; the aggregate PR's own CI runs after the merge.
