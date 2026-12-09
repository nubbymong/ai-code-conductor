## 2026-12-08 -- beta.32 lane L19 second recheck: a restored decision keeps "app restarted", start notes wait for the screen, the needs-you mark as drawn (planning #553)

Premise: the independent recheck of the lane's first recheck round
(2026-12-08-b32-l19n-toast-recheck.md) left one MAJOR open and found a MINOR and three NITs.
MAJOR: the toast spec had never run green in CI. Its first dispatch (run 48140387347) failed on
the decision's hint: the real app said "session ended" for a decision the app's last run did
not deliver, and the round after that let the spec take either reason, so it could no longer
catch a wording regression. MINOR: a start note's time started while a page (Machines,
Accounts, Settings) hid the sessions column, so it could be gone before the user came back.
NITs: the needs-you mark differed from the approved mockup, two doc comments sat above the
wrong functions, and the hand-off to lane L10 missed a tip.

### What changed

- The decision record (src/main/canvas/decision-inbox.ts sessionEnded): an item the app's last
  run did not deliver keeps "app-restarted" when its tab's new run starts. Orchestrator
  decision, recorded here: a restored tab is live, so "session ended" is false there. Before,
  spawnPty's kill before the new run (killPty, launch-bindings.ts unbindLaunchRegistrations,
  canvas-marker-delivery.ts forgetCanvasMarkers) turned it into "session-gone". The rule as
  built: such an item was never in a session of this run (nothing hands an ended item to one
  on its own), so no end of a session here changes why it was not delivered. Send again or a
  new filing brings it into the run, and from then on its session's end makes it
  "session-gone", as for every decision filed in this run. Nothing else moves: the item stays
  ended, with Send again and Copy.
- The spec (tests/e2e/tab-toast.spec.ts) holds the hint to "app restarted" again, with no
  alternation.
- A start note's time (TabToast's seen effect) starts only while the sessions column is on
  screen: useSurfaceOnScreen(), the same TabOnScreen reading the column's menus and key
  listeners use. The store's untilSeen comment and sayStartNote's say so.
- The needs-you mark (TabBar TabNeedsYouMark), checked against the WHOLE mockup file, not only
  its base tab rules: its v7 tab layer (index.html :777-801) overrides them, and that is what
  the owner approved. As drawn there: the tab is lit in its own colour from its left edge while
  the mark is on (:389, :783-785), but not the open tab (:800); the mark keeps its soft amber
  halo (:801, at the beat's peak: 20% and 50%); it gives the close button its place under the
  pointer and on the close button's focus ring (:398), and the close button now shows on its
  own focus ring (it stayed at opacity 0 for the keyboard before); the light beats with the
  mark (.tab-toast-beat, three beats, an asking signal). The recheck asked for no halo, reading
  only :384-399; the halo is kept because :801 draws it. The mark says "Needs you"
  (role img, its label and title), and the tab button is described by it while it is on, since
  a button's own children are not read out.
- TabGlyph's and sayStartNote's doc comments sit above their own functions again.

### Proof

Each mutant was applied, run through the safe runner, and its file restored by byte check
(logs in the lane's scratch folder): sessionEnded rewrites "app-restarted", 1 red; seen()
whatever TabOnScreen says, 1 red; the light never drawn, drawn on the open tab too, or its
rule gone, 1 red each; the halo gone, 1 red; the hover rule or the focus ring rule gone, 1 red
each; the close button not shown on its focus ring, 1 red; the shell, the close button or the
mark without its class, 1, 1 and 2 red; the label, the title, the role or the description
gone, 1 red each. The spec's pin is red without the record's rule: run 48140387347 received
"session ended" there. Typecheck, the WP1 gate and the guards are green. The spec runs in one
dispatch on this round's tip (windows_tests and snap_e2e). (2.1.3-beta.32 lane L10: that
dispatch is run 48149043319 on d9a82a821, green at attempt 1; its Snap e2e (windows-2025) job
ran tests/e2e/tab-toast.spec.ts, 5 passed.)

### ADR-009 notes for #320

decision-inbox.ts is not on ADR-009's path list, but it holds the session teardown invariant
of the 2026-09-01 review (a decision filed in one conversation is never written into another).
That is untouched: the item stays ended, nothing delivers it on its own, and only the reason
word it shows changes. The renderer changes read the renderer's own stores and draw text and
attributes; no IPC channel, preload line, PTY argv, credential or webPreferences change.

### For lane L10 (changelog, tips, app-knowledge; not edited here)

- Add to the toast's changelog line: "a tab that needs you lights in its own colour, and a
  restored tab's decision says app restarted."
- The quotes routed by the first recheck's fragment (app-knowledge.ts :29, :397, :475 and
  tips-library.ts :1357) still stand.
