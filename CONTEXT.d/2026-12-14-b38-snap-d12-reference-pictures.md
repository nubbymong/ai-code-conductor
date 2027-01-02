## 2026-12-14 -- beta.38 merge gate: D12 takes its page pictures with no hover, and again until they are fresh

Test only: no product code. On the beta.38 aggregate, after the button
dialog's named secrets merge. Follows lanes SNAPD12, SNAPD12B and SNAPD12C
(see the two 2026-12-12 D12 fragments).

### What failed

CI run 49382108133 (windows-2025, Snap e2e, aggregate tip d8695663c, whose
merge changes no Snap, overlay or capture code) failed D12 at "every box
read: its two page pictures differ", for x20-whole-1 alone: its open and
closed page pictures did not differ (0 pixels), while its Snap picture
showed the bar under the menu. So the product held, and the test's
references were stale. The two pictures were each one change behind: the
open one held the menu before Rectangle was hovered, the closed one the
menu hovered, though the page had run two animation frames after each
change. That part read a slowing of 37.2 times. The aggregate's own run
before the merge (49371341230, d553ecd5d) passed D12.

The same run held a second weakness. Rectangle's hover fades in over 220 ms
(styles.css `.svc-mi` transition), and the open picture was taken two frames
after the hover: 14 of the 18 boxes caught its row at 37,45,57, but
control-whole-2 and x4-rectangle-3 caught it further in (43,51,62), past
the gap of 48 on the whole row (5261 pixels differing against 3337). The
control's copy of the menu, never hovered, then read nearer the closed
picture: seen false, which would have failed the control's check.

### What D12 does now

`tests/e2e/helpers/menu-reference.ts` (no Playwright, unit-tested in
`tests/unit/e2e-menu-reference.test.ts`):

- the open picture is taken with the pointer moved off the menu (200 DIP
  above it) and the menu's own transitions ended (bounded at 1 s), so no
  hover sits in it;
- each picture waits 2 animation frames scaled by its part's slowing, by
  the rule the overlay's waits follow (`referenceFrames`: 2 up to 10 times,
  7 at 37.2 times, at most 12);
- the open picture is taken again until two in a row agree, and the closed
  one, only after the menu is gone, again until it differs from the open
  one, at most 5 times each (`pictureUntil`). A box whose open pictures
  never agree, or whose closed picture never differs, fails as that, ahead
  of the box reads, never as the menu in a Snap. Each box's reading (the
  D12 log line, `readings.menuReads`) carries frames, openTries, settled,
  tries and repainted.

Every check D12 had stays word for word: the gap of 48, the 50 pixels, the
seen and app rules and the five expects; the unit test pins them.

### Red first

The red run's own pictures, read by D12's rule with a no-hover open
picture (x20-whole-1's, which is one) and a fresh closed one: every control
box read 2290 to 2292 of 2292 pixels nearer the open picture (seen), every
slowed box 1 or 2 (not seen), app true throughout; and the run's hovered
open pictures, read as a menu stuck in a Snap, still read seen (2292 of
2292), so moving the hover out of the reference keeps the check's power.
The unit test was 7 of 18 red on the spec before (its 11 helper cases
green, among them one picture reading x20-whole-1's 0), then 18 of 18 with
e2e-cpu-slowing's 107.
