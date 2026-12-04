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
- The room: the bar's track is 96 px at the Usage floor (402 px). accounts-widths.test.ts measures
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
