## 2026-12-07 -- beta.31 lane L8: the command row, Announce and the pills on the strip (planning #538, #539)

Premise: the owner approved the beta.31 scope on 2026-12-07 and plan v4 the same day, and
approved command row mockup v1 (#538 Announce and #539 neutral buttons) on 2026-12-06 with no
notes. This lane is part 1 of #538: changes 1 to 8. Change 9 (the user-facing surfaces) is
lane L11's.

### What changed

- Change 1: Announce, a megaphone in the accent outline, is the first child of the Global band
  on every bar but Ask Conductor's. It is not a saved command: never dragged, never folded,
  not in Manage commands, no edit menu.
- Change 2: its compose box has the argument popover's shape and holds one draft for the whole
  app (the command bar store), at most 8,000 code points. A main test keeps that bound equal
  to the prompt door's tightest bound (one provider's), so no session refuses an announcement
  for its length.
- Change 3: Send opens the broadcast chooser titled "Send announcement to"; each line puts the
  tab's host badge before its agent's name.
- Change 4: the send rides the existing broadcast path. Its gate is "is there an open agent
  session", so a terminal-only tab can announce. A clean send is confirmed in a neutral tone
  with a tick; a miss keeps the warning tone.
- Change 5: no agent mark. Only the two shell clusters open with a mark.
- Change 6: cluster order inside a band is agent, page, main shell, partner.
- Change 7: the bar, the command dialog, the chooser and Snap name no harness: a prompt is
  "sent to the agent", the main pane is "the agent's terminal".
- Change 8: a session's Permissions and Model pills moved from the command row to the status
  strip's controls, each with its note in a box that gives way first. With them gone, every
  agent session's row holds the same items, so the same Global buttons fold the same way.

### A message with line breaks and emoji (fact F6)

Measured in CI on Windows, macOS and Linux at the minimum, pinned and release-candidate CLI
versions, against the real composer of the provider that takes a bracketed paste:

- A line feed, written plainly or in a bracketed paste, keeps the line; it never submits. The
  Enter is its own write, sent once the composer shows the text.
- On Windows only, that composer drops each character outside the BMP (an emoji) from a paste.
  The fallback (D24): a composer showing the rest whole is left as it is, unsent, and the bar
  says "it holds characters ... cannot take, so it was left in the prompt. Check it, then press
  Enter." Nothing is typed again.
- One Ctrl+U clears only the cursor's line, so a paste of several lines is taken back a line at
  a time (Ctrl+U, then Backspace and Ctrl+U), each key only once the last change is read and
  only while the composer holds nothing but a part of the app's own text.
- The release candidate words its folder trust prompt "Trust this folder?"; it now reads as a
  prompt on screen.

The ticket's other two causes (the button kind resolving to a shell line, and the shell-line
refusal on an agent session) are the same for every harness, so they are not this provider's
cause; both stand as they were.

### The 1024 px guard (Q23 parked)

The folding rule in useBandFolding.ts is unchanged. The guard is a unit test with the row's
widths set (jsdom lays nothing out): two agent sessions of different harnesses with the same
twelve Global buttons show the same buttons. It is green; it is red with the two pills put
back on one row. session-strip-1280.spec.ts gains two cases for the pills' note at 1024 px and
with room; no CI leg runs that spec yet.

### ADR-009 note for #320 (the pre-stable pass)

What this lane gives the attack surface, for that pass to attack:

- Announce sends free text, written on the spot, to every open agent session (or those picked
  in the chooser), never to a shell, a terminal-only tab, Ask Conductor or an ended session.
  It is bounded at 8,000 code points in the renderer; in main the prompt payload is bounded at
  100,000 characters and the bracketed-paste provider's door at 8,000 code points.
- The bracketed paste: every control character but a line feed, a carriage return and a tab is
  refused before anything is written, the escape character with them, so a message cannot
  carry a paste-end marker, close the paste early and run the rest as keys.
- The "left in the prompt" answer never retypes and never presses Enter.
- The take-back keys go only while the composer holds nothing but a part of the app's own
  text; text the user typed beside it stops the take-back.
- Cases to attack: a message that holds control characters or a paste-end marker, a draft at
  and past the bound, a session that ends or changes between the chooser and the send, a
  composer redrawn mid take-back.
