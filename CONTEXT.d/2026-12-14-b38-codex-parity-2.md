## 2026-12-14 -- Codex parity, part 2: credits on the strip, the header refresh, Pick a conversation in the warning (beta.38)

The owner's words of 14 Dec: "we are not tracking codex credits (this i slike
extra usage credits in claude but its credits based not cash based)", "Bit
confused by this dropdown here - pick a conversation this is a divergence
from what claude has", then "I would keep it". Standing rule: parity means
the same as Claude.

### What landed

- **Main (2.2).** `normaliseCodexRateLimits` keeps a report whose only
  content is a credits figure (`creditsShowAFigure`: unlimited, or credits
  with a balance). The local tail (`telemetry.ts`) marks the account's report
  (`RolloutReadState.allowanceReported`: a counted token_count, by the carry
  mark, carrying rate_limits or a reply's counts) and `withAllowance` puts on
  the update `allowanceReported` and `allowanceCredits` (a copy of the three
  validated fields, or null when the report gives none to show). A later
  report that says "none now" with no window and no plan is no reading, yet
  it ends the figure an earlier one gave (`codexCreditsStatement`, read by
  the rollout merge). A status
  from another machine (`remote-status.ts`) with the conversation's token
  totals and no five-hour or weekly window sets the mark; never credits.
- **The strip (2.3).** "credits: 1,250" or "credits: Unlimited" where
  Claude's extra: sits, after the meters, muted and tabular, from the Accounts
  page's own words (`codexCreditsText`, `creditsCount`, now in
  usage-parts.tsx). Once the report has arrived, neither window: the credits
  alone, or "Limits: not reported" once, never "--%" for ever and never a zero
  bar (ADR-042). The subscription keeps the credits only through
  `allowanceCreditsOf`; null clears, anything else is ignored; the strip
  checks again at the point of use. Both fields are runtime only and a
  Restart's `newRunFields` clears them.
- **The Accounts page (2.4).** The app-server read answers ok for a
  credits-only answer, the port and the last-seen tail keep it with no
  buckets; the cell shows the credits as its figure (no pie, no bar) and
  keeps its Credits row; the card shows the count and "credits" with no pie
  (LineFigure kind `credits`); Switch Account shows no share and the credits
  as the hover.
- **The header and the warning (2.5).** The Codex CLI part loses its caret
  and gains Claude's refresh (same glyph, `cap-mini`, "Refresh auth
  status"), which re-checks both sign-ins:
  `providerAccountActions.checkSignIn` (`codex login status`) and
  `useCodexWebStore.refresh`; held while they run, and not drawn when the tab
  has no account of this computer to check. Pick a conversation is a chip
  choice in the Restart warning (`restartFlowStore.setPick`), offered where
  the caret was: a harness whose plain Restart opens no list
  (`restartPicksConversation`), on a tab its machine does not keep; pressed
  while on, and then the only place that says so. Menu 14 is retired in the
  one-menu guards.
- **Texts (2.6).** One changelog line; the Feature Guide (status line, Codex,
  known issues), the restart tip, the Codex card, Hello Codex, the showcase
  page, the user guide and the README no longer point at a caret. No README
  shot showed the caret, so none is re-shot. ADR-023 gains a dated amendment
  (round 1's C4, credits off the status line, is reversed).

### Defaults taken (owner: "Don't block work on questions which can be answered later")

- "I would keep it": both readings are honoured. The caret goes (the
  divergence) and is replaced by Claude's refresh; Pick a conversation is
  kept, as a choice inside the Restart warning. If the owner meant the caret
  itself, it comes back beside the refresh.
- The choice's words are "Pick a conversation" (the old menu item's, so the
  tips and the guide keep one name). It sits in the warning's chip row: the
  button row has no room at the warning's 360 px.
- The strip's word with neither window is one "Limits: not reported", not
  one per window, with the provider's name in its hover.

### Gaps, by name

- **A remote tab's credits.** The session helper on another machine posts no
  credits, so a remote Codex tab shows none: helper parity work owed in
  2.1.3. A known issue with its workaround ships until then.
- **Claude's Restart has no pick choice.** Main resumes the conversation a
  Claude tab is on over the picker mark (pty-manager.ts, out of this lane),
  and the mark cannot say "explicit", so an explicit pick would not reach
  Claude Code's list without a main change. Claude's Restart stays as it
  is: a parity gap, the other way round.
- **The bottom bar. OWED in 2.1.3 (not dropped).** The account pill at the
  foot of the window (MultiAccountStatusline.tsx, its pending placeholder at
  :736-743) still waits for ever for an account whose report has credits and
  no window, and shows no credits. Owed: the bar takes `allowanceReported`
  and `allowanceCredits` the way the strip does (the same one rule for "a
  window left out is not coming"). The file is not this lane's.

### Review round (one fix round, new commits on top)

An independent review of the lane found nothing above minor. Fixed: the
Ask revive's list of what a new run clears (`PREVIOUS_RUN_CLEARED`,
askConductor.ts, outside the lane's list: it must clear whatever a restart
clears) now holds `allowanceReported` and `allowanceCredits`, and the
parity test's fixture holds both with values, so the test covers them; a
restart's clear of both is pinned; the strip reads the report mark and the
credits only on a Codex session (`accountReported`, SessionStatusStrip.tsx),
so a frame on another provider's tab cannot end its waiting meters; a later "none now"
report with no window and no plan ends an earlier figure; the warning no
longer says "pick a conversation" twice (the head says it only on a tab with
no such choice); the Codex refresh is not drawn when there is nothing to
check; a header comment, a blank line and a test title were corrected.

### Lines that moved from the plan's citations

The strip's waiting rule (SessionStatusStrip.tsx, was 424-430) is now
`reportsUsage` and `awaitingStatusline` at 439-447; its meters (was 661-725)
at 685-762. The caret (SessionHeader.tsx, was 112-151 and CARET_GLYPH at
242) is gone; the Codex group (was 595-635) starts at 543 and holds the
refresh. UsageCell's `ok` (was 454) gained the credits-only read at 456 and
its body at 465; app-server-client.ts's verdict (was 219) is at 221;
usage.ts's `toUsageReading` check (was 972) at 975.

### statusline-watcher.ts is not edited

A local Codex update goes straight to the window (lifecycle.ts sends
`statusline:update` itself); only the OSC/MCP path and the helper's status
pass `sanitiseSentinelPayload`, which already drops a nested object it does
not check by name. A test pins that a frame cannot set the credits there.

### ADR-009 note

Betas skip the adversarial pass (owner rule); this is the note for the
pre-stable round. Main side: rate-limits.ts, telemetry.ts, types.ts,
remote-status.ts, app-server-client.ts, usage.ts. A status frame from another
machine is untrusted input: its keys are cut to a keep-list, and its credits
are never read (nested, so the shape filter drops them from any host, helper
or file payload; tests pin both). The report mark is different: it is a
scalar, so on the Codex helper path it is main's own reading of a count, but
on the sentinel path (a Claude helper tab's frame, an SSH sentinel, a file)
any host or file payload can carry `allowanceReported` for its own tab. The
strip reads it only on a Codex session (`accountReported`), and all it can
do there is end that tab's own waiting meters and show "Limits: not
reported"; the pre-stable round should list this place beside the others.
(The gate is the strip's, not the subscription's: the subscription and
usage-parts.tsx carry no provider name, which the provider-name ratchet and
the WP1 gate both count.) No IPC channel and no preload line are added: the two fields ride the
existing `statusline:update` payload. The header refresh calls two existing
checks (`providerAccounts.refreshStatus`, `codexWeb.status`). No PTY argv
change: the warning's pick uses the existing `pickConversation` path.

### At the beta.38 merge

Merged into the beta.38 aggregate after one menu PR 3, the button dialog
PR 3 and the Agent tools PR 2. One menu PR 3 had put every menu of the
inventory, 1 to 42, on the part; with this lane's retirement of 14 the
merged truth is 1 to 42 with 14 retired: MOVED and the menu pins hold the
41 live menus (1 to 13, 15 to 42), RETIRED holds 14, and OWED stays gone.
The beta.38 menus line (changelog.ts, CHANGELOG.md) no longer names the
conversation caret; the user guide's menu keys paragraph and the README's
Codex line keep the aggregate's words (Switch account) without it.

Fixed at the merge, each red first:
- The recheck's finding 1. The step that a later report of no credits ends
  an earlier figure is one helper, `mergeRolloutRateLimits` (rate-limits.ts),
  which the live tail (telemetry.ts applyRolloutLine) and the last-seen tail
  (usage.ts allowanceInTail) both use, so the Accounts page no longer keeps
  a figure the strip has cleared.
- The recheck's finding 2. The warning's head chip and openWarning's `pick`
  option are gone (no caller could reach them); the pressed choice is the
  one place a pick is said.
- The bottom bar (the gap above, no longer owed). The account pill takes
  the strip's rule through a FooterProviderRules flag, `accountReport`: a
  Codex group shows its credits after its meters, and once an account has
  reported with no window and none of the group still owes a first report,
  its credits, or "Limits: not reported" once, never a waiting meter or dot.
  The bar (MultiAccountStatusline.tsx liveIdentityUsage, the footer rule
  `accountReport`) is a second reader of the report mark and the credits:
  it reads them only for the account-attributed provider and only for a
  tab of this computer (`sessionProviderAccount` skips an ssh tab), so its
  reach is inside the strip's; the pre-stable round lists it beside the
  strip.
- The revive's list. What a new run starts without is one list,
  `NEW_RUN_CLEARED` (sessionStore.ts), read by the restart's newRunFields
  and the Ask revive. The revive now also clears codexFooter,
  reasoningEffort, remoteAccountNotShown, remoteUsageNotShown and
  sandboxState, and the parity test seeds every field the restart clears.

Still open: a remote tab's credits, helper parity work for beta.39 (the
known issue and its workaround ship until then); Claude's Restart has no
pick choice (the parity gap above).

Cited lines, read at the merged tree. The aggregate moved none of this
fragment's files. The strip's waiting rule is `reportsUsage` and
`awaitingStatusline` at 443-452 (the report mark `accountReported` at 442)
and its meters at 689-766, 4 lines below where the build cited them (the
review round's report mark); usage.ts's `toUsageReading` check is at 976
(the merge's fold of the tail); the header's Codex group (543),
UsageCell's credits-only read (456) and body (465) and
app-server-client.ts's verdict (221) are where cited. The bar's pending
placeholder the gaps cite at :736-743 (MultiAccountStatusline.tsx) is now
at 802-816, after the reported branch at 791-801. In the other
fragments this merge moved telemetry.ts by 6 lines and remote-status.ts by
2 (the harness contract), the known issues the Agent tools page names by 2
(app-knowledge.ts) and the beta.36 security line by 1 (changelog.ts).
