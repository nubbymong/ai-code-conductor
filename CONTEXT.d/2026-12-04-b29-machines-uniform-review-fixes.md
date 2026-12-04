## 2026-12-04 -- planning #518 step 1: review fixes (Resets column, header row, hot model line, light marks, strip height)

One fix round on the planning #518 step 1 build, every review finding taken in its own commit on
top. Read with 2026-12-04-b29-machines-uniform.md; where the two differ, this one is the later.

Accounts page:

- Used-up words. A used-up window reads "back today 6:40 pm", "back tomorrow 9:00 am" or "back 10
  Dec 8:00 am": the day leads its time, so no "at". The longest Resets value is now "back tomorrow
  12:59 pm", 144.3 px in the page's Inter (24-hour clock: "back tomorrow 10:59", 123.2), inside the
  164 px track with about 20 px to spare.
- Widths measured. accounts-widths.test.ts reads the bundled Inter (its advance widths after the
  tabular-figure substitutions, tests/helpers/font-advance.ts) and measures every value the Resets
  column can show, in both clocks, every month and hour, against the track; and the background
  check's wait against the 228 px the Usage heading has before Resets. jsdom lays nothing out and
  the e2e seed has no reading, so neither of those saw a reset or the wait.
- Header row. It had a fixed 24 px height, and the wait (about 302 px of words with "Usage" against
  228 of room) wrapped onto a second line that ran over the row's rule and the lines under the
  sticky header. The row is now at least 24 px (COLUMNS_ROW_HEIGHT) and grows to 43 with the
  wrapped wait. The e2e spec also measures the header's height and that no heading crosses its
  bottom edge.
- Hot per-model window. A closed line named a per-model window at 90% or more ("Opus 92% used") in
  the last line's reset cell (#517), so on exactly the accounts running hot the weekly reset
  vanished and the Resets column showed something that is not a reset. That window now has a line
  of its own on the closed line, after the account-wide ones, with its own figure and its own
  reset. Such a line is 84 px instead of 64: the one case a closed line is not one shape. This
  reverses #517's "takes no line" and is for the owner to confirm. The Feature Guide sentence
  follows; beta.28's changelog entry is released history and keeps its words.

Machines page:

- Light theme marks. The five --mark-* tones were tuned on the dark panel only; on the light panel
  the same strengths gave a 7.2:1 black shade and a 1.07:1 light edge. The light theme now has its
  own five, mirroring the dark relief by WCAG contrast with its panel (the strong edge 1.75:1, the
  other three quarters of the room its side has, faces 1.05 to 1.12). machine-mark.test.tsx
  measures both themes from styles.css. Measured, not seen: a look at the light theme is owed in
  the pre-stable review.
- Header strip. The Machines strip reached 43 px through a 30 px box round Refresh, and the
  Accounts strip is 43 px only while it shows a Segmented (two accounts or more), 37 px otherwise.
  Both pages now stand their controls in one shared 30 px box (rows/layout.ts), so the two are 43
  px with any number of accounts. PageFrame is unchanged: the design note gives its strip the 43 px
  floor, but eight other pages draw with it and it mirrors the session tab bar's height; that wider
  change is for the owner.
- The card class's comment said the mark sits behind the text (v3); v4's mark is beside it.

Corrections to the step 1 record (commits cannot be rewritten, so they are recorded here):

- a81161f5 (the Resets column) is not the branch's last commit: 61df8930, d28c4eee and e34b3476
  follow it, and this round's commits follow those.
- 397b9912's body describes an account pick by provider (a Claude Code tab's profile id, the other
  provider's account id). 61df8930 replaced it: main passes the registry account id when the tab's
  save names one, else the profile id, and compares no provider.
- 61df8930's body says its test is "red under either other order". The mutants actually run were
  one swapped order and a pick of the registry id alone.

Still open:

- HeldSession.tabId and accountId cross the preload bridge: the ADR-009 adversarial pass is owed
  in the pre-stable round, as recorded in the step 1 fragment.
- The e2e header and reset checks run only on a CI dispatch with snap_e2e.
- The user-facing surface sweep (tips, tour, README) for the Resets column and the hot model line
  is for the release.

Round 2 (one MINOR left by the recheck): the third line is out again.

- The recheck of the round above left one MINOR: 6e9f6fe5 gave a hot per-model window ("Opus 92%
  used", 90% or more) a line of its own, making that closed line 84 px, while LINE_HEIGHTS_PX
  still said [64], the e2e width walk checks every closed line against it, and three file headers
  and the beta.28 pin say 64 px. The line reversed the rule of the Accounts ledger the owner
  approved on 3 Dec (planning #517): a closed line has one shape, 64 px, and a hot model takes no
  line of its own. The orchestrator took the recheck's second branch, under the owner's standing
  rules (no option rounds on wording or data; the agreed design first).
- Every closed line is 64 px again; layout.ts's comment says one shape. The hot model is named on
  the last account-wide line, as beta.28 does, but over that line's bar, in the bar's own track
  (a 16 px caption in the warning colour over the 4 px bar, so the line keeps its 20 px), never
  in the Resets track: every line keeps its own reset there and the column stays whole, which is
  what the earlier "hot model took the reset cell" finding asked for. It also stays when the
  weekly window is the used-up one (its "back" is in the Resets track). accounts-model-hot, -name
  and -figure are back; the name is cut first (whole in the toggle's tooltip), the figure never.
  The step 1 fragment's open point that the note "still takes the line's reset cell" is no longer
  true.
- The room (Round 3 below replaces these numbers): the bar's track is 96 px at the Usage floor (402 px). accounts-widths.test.ts measures
  the caption in the page's Inter, en-US and en-GB: the figure is whole beside the name; Fable,
  Opus and Sonnet fit with any figure to 99% used, Fable and Opus with 100% used. The decision
  asked that the longest label plus "100% used" fit its tracks: it does not, by 4 px for a used-up
  Sonnet and by most of the name for a Codex limit's "GPT-5.3-Codex-Spark Weekly" (the bar's
  track is 96 of the 228 px that label, bar and figure share, and the line's own label and
  figure keep theirs). Both are cut at the floor only; the tooltip says them whole. A wider bar
  floor would take room from the Resets column or move the Usage floor, which the decision left
  alone: for the owner.
- Measured, not seen: how the caption sits over the bar (baseline 2 px above the line's other
  words) is owed a look in the pre-stable review, with the light-theme marks.

Round 3 (owner-directed): Resets as the time from now, a Resets soonest sort, the widths.

Where this round differs from the rounds above or from 2026-12-04-b29-machines-uniform.md (the
day-and-time wording, the 164 px Resets track, the 96 px bar floor, the 228 px before Resets,
the used-up Sonnet cut), this round is the later.

- Why. The day and time needed a 164 px track and read slowly. The owner, 4 Dec 2026: "WHy dont
  you simply have resets represented in a number of hours from now", and, of the sort it makes
  possible: "Yes then you have a good numeric people can ordeer by if they wish".
- What the column says. The time from now, in whole units rounded UP at the unit shown (Round 4
  below corrected this from "rounded down", which said the opposite of its purpose), so a reset is
  never said to be sooner than it is: "in 42m", "in 2h 14m", "in 2h" on the hour, "in 3d 4h" from
  a day; "in 1m" under a minute, never "in 0m". A used-up window: "back in 2h 14m" (still the one
  red phrase). A window past its reset (0% used): "reset 12m ago", "reset 3h ago", "reset 2d
  ago", "reset just now" under a minute; at its reset time exactly it has reset. The heading
  stays "Resets" and the cell does not repeat the word. The words call no locale formatting, so
  they are the same in every locale.
- Tooltip. The exact day and time is the cell's title, in resetDayTime's words: "Resets Tomorrow
  8:50 am", "Back Tomorrow 8:50 am", "Reset Today 1:05 pm". The line's toggle covers the cell,
  so the toggle takes that title while the pointer is over a reset, cut or not.
- Live. The page's one clock (every 30 s; every second while a rate limit counts down) redraws
  the countdown. It keeps no timer while the page is kept open behind another tab or is closed,
  and draws afresh when it is shown again (fake-timer tests: two page timers for eleven lines,
  none hidden, none closed).
- Sort. A fourth choice, Resets soonest ('reset'): the line whose 5-hour or weekly account-wide
  window resets soonest comes first, a used-up one by when it is back, lines with no reset ahead
  last, ties by name. The reset that set a line's place is in medium weight and the primary
  colour (a used-up one stays red). The medium window label, the Most room now line and the free
  group's room rule stay Room's (the 5-hour window, else the week); the free group's note says
  "soonest reset first". Room stays the default; a saved 'reset' is read back; an unknown saved
  value opens on Room. Entries carry the reset time, not a countdown, so the clock ticking never
  moves a line (red under a mutant that stores whole minutes from now).
- Widths, measured in the page's Inter at 12 px with tabular figures (font-advance.ts now takes
  a weight: fvar, avar and HVAR). Widest Resets value: "back in 23h 59m" (every used-up value in
  two-digit hours and minutes is as wide), 95.92 px regular and 96.74 px medium. With 2 px for
  kerning the track is 99 px (was 164). The 65 px went to the bar's floor (96 to 161), so the
  Usage floor stays 402 and WIDE_FROM_PX stays 1150. Others, for scale: "back in 6d 23h" 84.98,
  "reset 59m ago" 82.58, "reset 999d ago" 87.20, "back in 99d 23h" 92.76. A reset 100 days or
  more away would be cut; no window reaches that (a week, or a month for Codex).
- Caption at the 161 px floor: every Claude name (Fable, Opus, Sonnet) fits whole beside every
  figure it can show, 90% to 100% and the "~" estimates, widest "Sonnet ~100% used" at 107.36
  px. Codex's "GPT-5.3-Codex-Spark Weekly" is still cut (222.82 px with "92% used"); its figure
  is whole and the tooltip holds the whole phrase. The used-up Sonnet cut is gone, and with it
  the open point that a wider bar floor was for the owner.
- Header wait: the tracks before Resets are 293 px at the floor (were 228). "Usage" and a wait
  under ten minutes are 285.01 px and fit on one line; a wait of an hour or more is 302.23 px
  (316.50 for a 30-day wait) and wraps to two lines. A wait of ten minutes to an hour is 292.15
  px, within kerning of the track: one line or two, never three (Round 4 says what is pinned).
- NIT (a), from the Round 2 recheck, for the pre-stable look. The caption puts the hot line's
  bar at the bottom of its 20 px row instead of the middle. The review put it as the gap between
  the 5h and Weekly bars growing from 20 to 24 px. From the classes: a plain line's 4 px bar sits
  8 px down its row and the caption's bar 16 px down, so the space between the two bars grows
  from 16 to 24 px and their pitch from 20 to 28. The caption's descenders end about 1.5 px above
  the bar. Both are measured from the classes, not seen; the pre-stable look checks both, with
  the light-theme marks.
- NIT (b): the release sweep item for this work is now "the caption over the bar" and "Resets as
  time from now", and beta.29's changelog must say both. No changelog entry is in this branch;
  beta.28's released entry and its pin (beta28-release-copy.test.ts) are left as they are.
- Surfaces. The Feature Guide (Accounts and the Codex line) says the new reset words and the four
  sorts; the Account usage tip, the tour step and the user guide's Codex usage section name the
  four sorts (they never described the reset wording).
  beta27-release-copy.test.ts now pins only the three sort labels beta.27 shipped. Still owed at
  the release sweep: README.md's Accounts paragraph (it lists Room, Weekly or Name) and the
  changelog.

Still open after Round 3:

- The ADR-009 pass for HeldSession.tabId and accountId over the preload bridge is unchanged:
  owed in the pre-stable round.
- The medium-weight measure relies on the helper's HVAR reading; its own check is that tabular
  figures keep one width at 400, 500 and 900 and that text widens with weight.

Round 4 (the Round 3 recheck: 1 MINOR, 3 NITs): the rounding, the header, two records, two docs.

- MINOR, the rounding. Round 3 (681253bb) rounded the time still to wait DOWN and recorded that as
  "so a reset is never said to be sooner than it is". The two halves contradict each other:
  rounding a wait down makes it shorter, so 2h 14m 59s read "in 2h 14m" and 3d 4h 59m read "in 3d
  4h", up to a minute and up to an hour early, and a used-up window's "back in 3d 4h" could show
  up to an hour before the account was back. The test under that title pinned the early reading.
  Reading kept: the stated purpose, never sooner, over the mechanism, rounding down. The
  decision gives the purpose twice and the harmful direction is a used-up account's "back in";
  keeping the floor would have meant striking the purpose from the decision and from three
  records. The wait now rounds UP at the unit shown, the minute under a day and the hour from a
  day: 2h 14m 1s is "in 2h 15m", 3d 4h 1m is "in 3d 5h", 59m 30s is "in 1h", 23h 59m 30s is "in
  1d", 6d 23h 30m is "in 7d"; a time exactly on the unit says itself; under a minute is "in 1m"
  with no special case. It can be later than the truth by less than the unit shown, never
  sooner. "reset ... ago" stays rounded down, which is the safe direction for a time since. The
  widest value is still "back in 23h 59m", so RESETS_PX (99) and METER_COLS do not move. Seed
  values that carry 42 minutes now read one hour more (1d 19h, 3d 17h, 4d 21h), and the sort
  test's fixture is half a minute short, not over, so the minutes it names are the ones shown.
  A sweep from 1 ms to 8 days holds "never shown sooner, never a unit later, no unit of 0"; the
  rounding test and the sweep are red against the old source (10 of 164 failed). Commit
  681253bb's body still says "rounded down" and cannot be amended; 6077fe59 supersedes it, and the
  PR body must not repeat it.
- NIT, the header's two lines. Reading kept: "never more than two lines", and two lines from an
  hour at the Usage floor, not "exactly two lines for every wait". A steady two-line header would
  put the wait on a second line at every Usage width, including the wide ones where it sits
  beside "Usage" on one line today, a layout change nobody approved; and the flip with the wait's
  length is old (before Round 3 it happened at Usage widths of about 459 to 476 px, by the
  recheck's figures). Measured, not pinned: at the floor a wait of 10:00 to 59:59 is 292.15 px
  against 293 px of room (one line, within kerning); a wait of 1:00:00 or more is 302.23 px, 9.2
  px more than the floor gives. So between Usage widths of 402 and about 411 px the header row is
  43 px while a wait of an hour or more shows, and drops to 24 px when the countdown goes under
  an hour: the ledger moves up 19 px once. The widths test holds one line under ten minutes, two
  lines from an hour and never more than two between; its title no longer says "within a pixel
  of one line" as if that were asserted, and layout.ts says the same. Whether a header that stays
  at two lines was meant is the orchestrator's call; nothing here prevents it.
- NIT, two records that said more than was proven. The Round 3 "Surfaces" bullet now says that the
  Feature Guide has the new reset words and the tip, the tour step and the user guide name the
  four sorts. "The words are the same in every locale" now says what it rests on: the Resets words
  call no locale formatting, so they cannot differ, and the test checks en-US against en-GB (the
  widths test header, its title and the Round 3 bullet).
- NIT, two stale docs. The accountUsageSort setting's doc lists 'reset' (Resets soonest).
  resetDayTime's third argument, which lower-cased the day after a word and no caller used, is
  dropped with its one test line; the function, its other tests and the tooltip are as before.
  The widths test's value sweep was written for a wait rounded down, each probe half a minute in.
  Once the wait rounded up its last hourly probe (99 days 23 hours and half a minute) read "in
  100d", one day past the 99 days its header names. Its probes are half a minute short now, and
  the test holds both ends of the range: "in 1m" and "in 7d" at the short end, "in 99d 23h" at
  the long one, and no "in 100d" (against the old probes that last line is the only red; see
  Round 5 for a correction to what this paragraph first said).

Still open after Round 4:

- The two pending items from Round 3 stand: the ADR-009 pass for HeldSession.tabId and accountId
  over the preload bridge (pre-stable round), and README.md's Accounts paragraph (it lists Room,
  Weekly or Name) with beta.29's changelog at the release sweep: it must say "the caption over the
  bar", "Resets as time from now" (counting down, rounded up, the exact time on hover) and the
  fourth sort.
- A 10:00 to 59:59 wait at the Usage floor is one line or two by kerning; the two-line header
  between 402 and about 411 px is measured, not seen.

Round 5 (the Round 4 recheck: 2 NITs, both records): one false claim struck, one title reworded.

- NIT, a false claim in the Round 4 record. This fragment, and commit 9cb1ce76's body, said the old
  sweep probes (half a minute in) "missed 'in 1m'". They did not. The first probe, 30 s, reads
  "in 1m" under the rounded-down wait and under the rounded-up one alike, and the old minute probes
  hold "in 1m" (checked against the real resetText). The likely source of the slip is vitest
  printing the list, which starts with 'in 1m' (with the old probes the failure reads "expected
  [ 'in 1m', 'back in 1m', ... ] to not include 'in 100d'"). What the old probes do reach, once the wait
  rounds up, is "in 100d": the last hourly probe, 99 days 23 hours and half a minute, rounds up
  to 100 days. Against the old probes the only red is the `not.toContain('in 100d')` line; the
  "in 1m" line passes (run with the two probe lines swapped back, then restored and compared
  byte for byte). The Round 4 paragraph above now says it that way. 9cb1ce76 is pushed nowhere
  but cannot be amended: its body's "misses 'in 1m'" is superseded by this note, and the PR body
  must not repeat it. The red the commit claimed is genuine; only the second half of its reason
  was wrong.
- NIT, a test title that claimed more than the loop samples. The test in accounts-usage-cell was
  titled "across every wait from 1 ms to 8 days", but its loop steps 12,345 ms from 1 ms. That
  step shares only a factor of 15 ms with a minute, so none of its 55,991 samples lands exactly on
  a minute (counted). The behaviour is sound (the recheck checked every whole second from 1 s to
  8 days against the real function, 0 violations, and the exact-unit cases are pinned by the test
  above it); the title now says "sampled every 12,345 ms from 1 ms to 8 days", with a comment
  saying why the exact units are not this test's. Title and comment only; no assertion moved.
  This is the same class as Round 3's "every locale". The Round 4 line "A sweep from 1 ms to 8
  days" describes the range, not a sampling claim, and stays.

Still open after Round 5: unchanged from after Round 4 (the ADR-009 pass for HeldSession.tabId and
accountId, the release sweep's README and beta.29 changelog entry, the 10:00 to 59:59 header wait
at the Usage floor).
