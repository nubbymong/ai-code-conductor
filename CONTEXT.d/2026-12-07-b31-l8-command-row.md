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
- Change 7: the bar, the command dialog, the chooser, Snap and Settings name no harness: a
  prompt is "sent to the agent", and an agent session's main pane is "the agent" (or "the
  agent on <host>") everywhere.
- Change 8: a session's Permissions and Model pills moved from the command row to the status
  strip's controls, each with its note in a box that gives way first. With them gone, every
  agent session's row holds the same items, so the same Global buttons fold the same way.

### A message with line breaks and emoji (fact F6)

Measured in CI on Windows, macOS and Linux at the minimum, pinned and release-candidate CLI
versions, against the real composer of the provider that takes a bracketed paste:

- A line feed, written plainly or in a bracketed paste, keeps the line; it never submits. The
  Enter is its own write, sent once the composer shows the text.
- On Windows only, that composer drops each character outside the BMP (an emoji) from a paste.
  D24 applies: once the composer shows the rest whole (its rows, or the placeholder naming the
  rest's count), the rest is sent, and the answer counts what was left out. The bar says so:
  "Sent to 2 of 2 sessions (1 sent without 1 character it could not take)." for Announce, and
  "The prompt was sent without 1 character the session could not take (an emoji, say)." for
  one button. A text of emoji alone is never sent empty. The shared answer type names no
  count yet, so the count rides as an extra field of a sent answer.
- One Ctrl+U clears only the cursor's line, so a paste of several lines is taken back a line at
  a time (Ctrl+U, then Backspace and Ctrl+U), each key only once the last change is read and
  only while the composer holds nothing but a part of the app's own text. A line of nothing but
  white space shows no change when cleared, so its round is read once and passed.
- The release candidate words its folder trust prompt "Trust this folder?"; it now reads as a
  prompt on screen.

The ticket's other two causes (the button kind resolving to a shell line, and the shell-line
refusal on an agent session) are the same for every harness, so they are not this provider's
cause; both stand as they were.

### The 1024 px guard (Q23 parked)

The folding rule in useBandFolding.ts is unchanged. The guard is a unit test with the row's
widths set (jsdom lays nothing out): two agent sessions of different harnesses with the same
twelve Global buttons show the same buttons. The widths are chosen so the base's two pills
cross a fold step: eight fixed items take 256 px, six buttons fit with 10 px to spare, and
64 px more folds a seventh. The test proves that by a third render with that room taken. It
is green; with the two pills put back on one row the button comparison goes red (5, not 6).
session-strip-1280.spec.ts gains two cases for the pills' note at 1024 px and with room; no
CI leg runs that spec yet.

### Fix round 1 (the lane's review)

- D24 as approved: an emoji the composer drops is left out and the rest is sent and counted
  (above); the build had left such a message unsent.
- A text the bracketed paste refuses is no longer typed at all; Announce drops control
  characters before it sends (below).
- The take-back passes a blank line (above).
- Announce is the Global band's one tab stop, and the band's arrow keys reach it.
- The guard's sensitivity is pinned; the note's tone and tick, and Snap's line in both
  harnesses, have tests.

### ADR-009 note for #320 (the pre-stable pass)

What this lane gives the attack surface, for that pass to attack:

- Announce sends free text, written on the spot, to every open agent session (or those picked
  in the chooser), never to a shell, a terminal-only tab, Ask Conductor or an ended session.
  It is bounded at 8,000 code points in the renderer; in main the prompt payload is bounded at
  100,000 characters and the bracketed-paste provider's door at 8,000 code points.
- Announce's text carries no control character but the line feed and the tab: a CRLF or a
  lone CR becomes a line feed, and every other C0 control, DEL and C1 is dropped in the
  renderer before the text goes to any session.
- The app's own bracketed paste (the provider that takes one): every control character but a
  line feed, a carriage return and a tab is refused before anything is written, the escape
  character with them. A text it refuses is not typed at all; the answer is "not sent". So no
  paste-end marker inside a message can close the app's bracketed paste early.
- A paste sent without the characters the composer dropped is confirmed on screen first and
  sent once; the count is the only thing added to the answer.
- The take-back keys go only while the composer holds nothing but a part of the app's own
  text; text the user typed beside it stops the take-back.
- Cases to attack: a message that holds control characters or a paste-end marker (through
  Announce and through a saved prompt button), a draft at and past the bound, a session that
  ends or changes between the chooser and the send, a composer redrawn mid take-back, a
  forged count field on a sent answer (the bar reads only a whole positive number).
