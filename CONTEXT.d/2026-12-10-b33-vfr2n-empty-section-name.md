## 2026-12-10 -- beta.33 lane VF, the second recheck's NIT: an empty section name left open

The second independent recheck of lane VF (branch fix/b33-vm-review, tip df3b2416c) found one
NIT in the cursor fix of the first. A press of a view drops a request for the section name's
cursor that Saved has not come up for, but it left the input itself open. Path: New, Section
from Running (the input is open, Saved fades in), then Running pressed again inside the 170 ms
fade. The request is dropped, so the input is never focused, and an input that was never focused
never gets the blur that closes an empty one. Reaching Saved later showed an empty "Section
name" input with no cursor in it. The window is tiny, so the harm was cosmetic.

Fix (src/renderer/components/Sidebar.tsx, selectPanelTab): when the drop finds a pending request
and the section name is empty (trimmed), the input closes and the name resets, as the blur path
does. A name with text is kept, as the earlier fix intends. The Section item's own
setShowNewSectionInput(true) comes after its view press in the same event, so that press still
opens the input.

Tests (tests/unit/renderer/sidebar-v8-states.test.tsx): the third test of the earlier round now
expects the input closed (it pinned the leftover as open), with its cursor-on-tab assertion
kept; a fourth pins the other side: a name with text survives the same dropped request, text and
cursor-on-tab intact. Each was run red under its mutant: the new line removed (third test red);
the empty-name condition dropped so the input closes whatever it holds (fourth test red). The
condition on a pending request is not pinned: without it the same close would run on a press of
a view with an empty input open, which only the bug above can leave behind, so no reachable
state tells the two apart.

### Gates

- No security-sensitive path is touched (a renderer component and its test only: no IPC,
  preload, main-process spawn code, helper or webPreferences), so no ADR-009 pass applies and
  there is nothing for #320. No file in the SSH statusline blast radius is touched.
- Local: the typecheck, the touched test and every test that mounts this component, the WP1
  legacy gate first and last, and the repo-wide guards, through the host's safe runner. No CI
  was dispatched; the aggregate PR's own CI runs after the merge.
