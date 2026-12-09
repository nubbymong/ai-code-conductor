## 2026-12-09 -- beta.32 round F3n, the independent recheck of F3 (lane L16 and the Accounts and Machines pages): seven findings (planning #567, #540, #534)

Branch fix/b32-f3-followups, base 1d0ab3bb7. The owner approved the beta.32 scope on 2026-12-08
("Yes") and said "Dont worry just get on with it i trust your judgement" to the build. The
owner's standing rule for bugs that were already there, quoted exactly (2026-11-01): "pre existing
issues need to be fixed ... not left ... we dont just leave things as issues what are they - if
they need to be fixed we fix them". The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (#565). An independent Opus recheck of F3 found five
NITs (one of them the F2n fragment's wording) and the orchestrator added two MINOR items from the
L16 and L6 open points. All seven are fixed here.

### What changed

- NIT 1, the reveal pad (`TabBar.tsx`). A tab brought into view stopped 16px in from the strip's
  edge, under the 28px edge fade where its close button and alert mark are drawn. `REVEAL_PAD` is
  34 (v7's `reveal()`). A middle tab is pinned to end at least 28px inside the edge, from the
  start of the strip and from its end.
- NIT 2, the tab overflow list. It closed on Esc, a press outside, a resize and the window losing
  focus, but not when keyboard focus left it. Tab inside it now closes it and gives the keys to
  its button; focus moving to anything outside the list and its button (from the list or from the
  button) closes it too.
- NIT 3, two comments. `PrereleaseChip.tsx` no longer names the deleted ui/StatusPill; the
  watchdog manager's cleared-state comment names the session card's retry and gave-up states in
  place of the deleted WatchdogBadge. Comments only; no code in `src/main`.
- NIT 4, the Signed in hover. The Other account row (a sign-in sits in its folder there, as
  someone else) no longer says "Signed in" on hover; the count still includes it (the approved
  "4 signed in" pin). `AccountRow.signedIn`'s doc says what true means for that row. Pinned on the
  Shared row (no title) against the Work row ("Signed in").
- NIT 5, this round's predecessor fragment (F2n): "two MINOR findings and four NITs", and "44 test
  files". The F2n fragment is edited because the finding names it; no other fragment is touched.
- MINOR 6, Quick Start and the switch follow the Accounts page mockup v1 (approved 2026-12-08, no
  notes), the latest approved surface that draws the sidebar. The switch is one sunken track (2px
  padding, `--surface-sunken`, the view showing raised in it, its icon in the accent, the count
  plain text); the icons give way below 12rem (worked out again from the new parts). Quick Start's
  rows are in a tray (3px padding, 9px radius, the card surface), 28px with a 6px radius, lit by a
  new `--row-lit` token under the pointer; folded, the list is empty and draws no tray; the head
  is 24px. The 10px Quick Start label stays (the orchestrator's ruling; the same file's R2b draws
  it). A running row draws its count where the page draws it and no start in sight; the start is
  still there, over the count, under the pointer or the keys (see open point 1).
- MINOR 7, one harness pill (`sidebar/Badges.tsx` `HarnessPill`, the stylesheet's `.hpill`). The
  session card's pill (now `CardHarnessPill`), the Accounts mark and the Machines mark are all
  it: flat dark `--pill-dark`, the logo in the harness colour from one `[data-harness]` rule, no
  gradient, no ring (a ring only for more contrast). The Accounts pill's inset ring, both pages'
  copies of the fill and the card pill's own ring are gone; each place passes its size (`mark`),
  its class and its parts as props, and the card keeps its fit steps. The Accounts page v1 draws
  the card light on its cards, so the Accounts cards share the Machines cards' light
  (`machineCardStyle`, `stepBackClass`): lit in the account's own colour while its bar is open
  (the brand ring is gone), the colour's faint line down the left edge off, the others stepping
  back while one is open.
- A time-of-day flake found on the way and fixed (the owner's rule): the Machines test for
  "Checked yesterday" took 26 hours ago, which is two calendar days ago between 00:00 and 02:00
  local, so it failed in that window. It takes noon of the day before.
  The same class showed in this round's first CI run (windows-2025 part 1): the Machines self-test
  answer test took an hour ago, which is yesterday's date in the first hour after midnight, and the
  page then gives the date with the time ("Passed Dec 8, 11:59 PM"), which `/^Passed \d/` does not match.
  `machines-page-518.test.tsx` accepts the page's date-then-time form in either locale order for
  the one-hour case, and pins the dated form on its own with a reading three days old. That first
  run was the only failure in it; nothing else in it failed. Because the clock had passed the first
  hour by the next run, its green says nothing about this fix; the regexes were checked against the
  failing text itself.

### Tests

Each changed pin was run red under its own mutant (the reveal pad back at 16; no Tab branch; an
inert blur handler; the hover back on the Other account row; row height 30; no tray padding; no
`:empty` rule; the running start visible at rest; a track that is not sunken; a switch threshold
below what the parts need; the count back in a pill; the raised view on the old surface; a changed
`--row-lit`; a ring on `.hpill`; a fill of the card pill's own; a logo not in the harness colour;
the Machines mark without `mark`; the shared pill without `data-harness`; the Accounts card without
its edge line; the others not stepping back; the neutral light on an account's card). New and
changed pins: `tab-overflow`, `remote-machines-accounts`, `quick-start-panel`,
`sidebar-panel-tabs`, `sidebar-card-contrast` (the track, the tray surfaces and the shared pill's
logo at 3:1), `sidebar-card-states`, `remote-machines-section`, `machines-page-518`, `accounts-cards-page`, and the new
`harness-pill`.

### Open for the owner's ruling

1. The Accounts page v1 draws a running Quick Start row with its count and no start control. The
   panel keeps the control (a running Multi Spawn pin starts another with it, and a running
   one-at-a-time pin raises the refusal that offers Multi Spawn with it): hardening never removes
   a feature. So it is out of sight at rest and shows over the count under the pointer or the
   keys.
2. The mockup's Quick Start rows have no identity line at the left edge and say the machine by
   name; the panel keeps v7's line and its transport chip. Neither was in the finding.
3. The Quick Start logo (`.q2-logo`) is a fourth harness pill, with its own markup and test ids; it
   is not one of the three places and is not moved here.
4. The mockup raises an account's faint left line from 30% to 60% under the pointer; not drawn.

### Security (ADR-009, #320)

Renderer only (one comment in `src/main/watchdog/watchdog-manager.ts`, no code). No IPC, preload,
main code, PTY argv, credential or updater change. Nothing in the SSH statusline blast radius is
touched.
