## 2026-12-11 -- beta.34 lane UH: recheck fixes, one corner column for the pane's cards (planning #532)

An independent recheck of the lane's fix round (2026-12-11, see
2026-12-10-b34-update-handover-notices.md) found one MINOR and one NIT. Both
are fixed here.

1. MINOR: the restore notice and the Switch Account cards sat on each other.
   The fix round moved the notice into the shown tab's main terminal pane. That
   pane already draws SwitchAccountTabHost, whose cards (the note on Claude
   Code's account prompt, with Hide, and the end note, with Dismiss, Switch
   back and Start a new conversation) each parked at `absolute top-2 right-2
   z-30`, as the notice did. The notice, later in the page, painted over the
   card, and until Dismiss the card and its actions were hidden. A restore that
   resumes a conversation is the moment the account prompt can appear.

   Now the pane's top-right corner is ONE column, components/PaneCornerStack.tsx
   (an absolute, right-aligned flex column with an 8 px gap, at most 70% of the
   pane, taking no clicks itself; each card takes its own). The Switch Account
   cards come first, nearest the corner, then the restore notice. The cards no
   longer position themselves: SwitchAccountChoice's CARD and the notice keep
   their widths (340 and 320 px) and their look, and lose absolute, top, right
   and z-index. With no card up the column is empty and has no size.

2. NIT: the lane fragment's Limits section did not name this race: the tab on
   screen starts while main asks its machine, so its start can replace an ended
   holder before main's question arrives, and the tab then counts as kept
   running. One line added there. No code change.

Not security-sensitive (ADR-009 not triggered): renderer layout only. No IPC,
preload, main-process, PTY argv, credential, updater or webPreferences file
is touched, and none of the SSH statusline blast-radius files.

Tests:
- tests/unit/renderer/pane-corner-stack.test.tsx (new): both cards up at once
  in the one column, the card first, neither positioned on its own, every
  action of both present and working; App draws the host and the notice only
  inside the column, host first.

Each pin turned red under its mutant (a card absolute again, the notice
absolute again, the column without flex-col, without the gap, taking clicks,
App without the column, with the order swapped, with a second loose notice);
journals kept outside the repo.
