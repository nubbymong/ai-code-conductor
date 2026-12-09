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
  red from 90, grey with no reading. The Accounts page, its bar and Switch Account all read it,
  and so do the status line's multi-account footer dots (minimal mode,
  MultiAccountStatusline.tsx): a 55% dot there is now amber where it was green.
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
  in the mockup's mono meta (17); the Add panel as drawn, with Fill from config and the sign-in's parts
  bordered, Cancel the mockup's filled `.gb` with no border (as drawn; the fix round took off the
  border this round had added), a divider before the Name, and "No other machines" centred (18); the toast
  one 28 px line (19); every time of day on the 24-hour clock, as the Services overlay writes it
  (20).

No IPC, preload or main-process file changed, so no ADR-009 pass applies. Nothing in the SSH
statusline blast radius changed.

### Surfaces for the beta.33 sweep (not this lane's files)

Every user-facing text the band change and the Machines changes made wrong, found by searching
src, README.md and docs/USER_GUIDE.md for the old 70% point and for "Go to tab only":

- In-app Settings help, `src/renderer/components/SettingsPage.tsx:1143` ("Multi-account footer
  style"): "Green under 70%, amber to 89%, red at 90% and above: the same points the bars change
  colour". It should read green under 50%, amber from 50%, red from 90%. The "same points" claim is
  no longer exact: the bars turn yellow at 50, orange at 70 and red at 90, so the dot turns amber
  where the bar turns yellow and red where it turns red. SettingsPage.tsx is not on AGENTS.md's
  sweep list, so it is named here.
- Tips, `src/renderer/tips-library.ts:1492` (the footer dots tip): the same words and the same
  claim; the same fix.
- Tips, `src/renderer/tips-library.ts:1606` (the Accounts tip): "a dot that turns yellow from 70%"
  is now one pie of the week per card, yellow from 50%, red from 90%.
- Feature Guide, `src/shared/app-knowledge.ts:71`: each card shows "64% used" and "yellow from 70%";
  it should be a pie of the week with its share, yellow from 50%, red from 90%, and the red 5h mark.
- Feature Guide, `src/shared/app-knowledge.ts:187`: "A tab the helper does not hold has Go to tab
  only"; it now has End too, asked once.
- README, `README.md:77`: the minimal footer's dots "green under 70 %, amber to 89 %, red from 90 %"
  are now 50 and 90, and the Accounts card "its usage mark (the 5-hour window over the week), its
  figure" is now one pie of the week with its share and the red 5h mark. A README screenshot of the
  v1 cards would be superseded.
- Changelog: none from this lane; the release's entry should say the Accounts cards are one weekly
  pie each and the bands, footer dots included, moved to 50 and 90.
- Known issues: none new.

### Open

- The usage history read went in the fix round (see the fix round's fragment); the bridge's
  channel stays.
- GATE for the beta.33 aggregate: the e2e spec `tests/e2e/accounts-page.spec.ts` is rewritten for
  v2 and is the only check of the real layout (two columns from a 1136 px page, cards never
  stretched, opening the bar moves no card). It runs only in the snap e2e job (ci.yml input
  `snap_e2e`), and no run of this lane had it: the aggregate must pass a `snap_e2e` dispatch
  before beta.33 is cut. Its 1432 px two-column window assumes the sidebar's default width.
- The week column's floor is 120 px where the mockup draws 117: the share and the mark measure
  117.4 px in Inter.
- The bar's window label track is 88 px (`layout.ts` WINDOW_COLS) where the mockup's `.wins .win`
  draws 72 px: it is the app's own FORM_LABEL_TRACK, as the mockup's comment asks, so the pie
  starts where the bar's other values start.
- The Fable review of the real UX the owner asked for (note a3) is still to run.
