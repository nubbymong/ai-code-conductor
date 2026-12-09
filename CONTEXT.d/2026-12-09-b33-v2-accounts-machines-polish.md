## 2026-12-09 -- beta.33 lane V2, the Accounts page v2 and the Machines page polish

Lane V2 of beta.33, on branch fix/b33-v2-accounts-machines, base fb8685b05 (the beta.33
aggregate with lane L8 merged). Sources: the owner approved the Accounts and Machines mockup v3 on
2026-12-08 (canvas 0ea53e5e, R3, note a3: "Approved but please reduce the group header fgont size
to be the sane as quick start - ensure fable does a review of the real UX after"), and the
Accounts page v2 on 2026-12-09 (Approved v1, canvas ba7f756cc922d4c5915f4098), which answered
the owner's note "I hate the little graphs and the bars. and the two column is still too wide. WHy
didnt we just go for a simple pie charts. Can we re-look at this?". Accounts are ordered and judged
by the WEEK (#564).

### What changed

- One band rule for every share used (`usage-dots.tsx` ragFor): green under 50, yellow from 50,
  red from 90, grey with no reading. The Accounts page, its bar and Switch Account all read it.
- Accounts page v2. Each card is one filled 30 px pie of the week used with the share beside it
  ("53%"); no spark, rail, meter or curve (Spark.tsx and UsageMeter.tsx are gone). A red "5h" mark
  sits beside the pie only when the 5-hour window is used up and the week is not. Resets stay one
  number of hours. The bar's Usage rows are pies too, the 5-hour row only when it is the one the
  account is judged by. Cards are a fixed 360 px, in two left-aligned columns that never stretch,
  one column under a 1136 px page (a 1432 px window), so opening the bar never moves a card.
  A running account with no reading says "No reading". The account colour dot is round.
- Hover lift on the account cards and the machine cards (`.card-lift` in styles.css): the surface
  rises 36% to the raised colour and the edge from 30% to 60%, over 220 ms.
- The Machines page, from the review of the real page against mockup v3: the header's close cross
  (6); End, asked first, on a tab no helper holds, through the tab's own close (7); each machine's
  Accounts fold in the Accounts page's weekly order, least of the week used first, from the page's
  figures and main's last known ones, each harness's rows together (8); Add a machine opens on its
  Address field and gives the focus back to Add a machine as it closes (9); a Running row's account
  in the mockup's mono meta (17); the Add panel as drawn, with Fill from config, the sign-in's parts
  and Cancel bordered, a divider before the Name, and "No other machines" centred (18); the toast
  one 28 px line (19); every time of day on the 24-hour clock, as the Services overlay writes it
  (20).

No IPC, preload or main-process file changed, so no ADR-009 pass applies. Nothing in the SSH
statusline blast radius changed.

### Surfaces for the beta.33 sweep (not this lane's files)

- Changelog: none from this lane; the release's entry should say the Accounts cards are one weekly
  pie each and the bands moved to 50 and 90.
- Feature Guide, `src/shared/app-knowledge.ts`: line 71 still says each card shows "64% used" and
  "yellow from 70%"; it should be a pie of the week with its share, yellow from 50%, red from 90%,
  and the red 5h mark. Line 187 says "A tab the helper does not hold has Go to tab only"; it now has
  End too.
- Tips, `src/renderer/tips-library.ts` line 1606: "a dot that turns yellow from 70%" is now 50%.
- Known issues: none new.

### Open

- The ledger's `history` read is no longer drawn by the Accounts page (no curve); it is left as is
  rather than touching the IPC that loads it.
- The e2e spec `tests/e2e/accounts-page.spec.ts` is updated for v2 but runs only in the snap e2e
  job, not in a windows_tests dispatch. Its 1432 px two-column window assumes the sidebar's default
  width.
- The week column's floor is 120 px where the mockup draws 117: the share and the mark measure
  117.4 px in Inter.
- The Fable review of the real UX the owner asked for (note a3) is still to run.
