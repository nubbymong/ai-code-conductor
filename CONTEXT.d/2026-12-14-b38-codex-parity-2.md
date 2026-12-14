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
  validated fields, or null when the report gives none to show). A status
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
  `useCodexWebStore.refresh`; held while they run, and with nothing to
  check. Pick a conversation is a chip choice in the Restart warning
  (`restartFlowStore.setPick`), offered where the caret was: a harness whose
  plain Restart opens no list (`restartPicksConversation`), on a tab its
  machine does not keep. Menu 14 is retired in the one-menu guards.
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
- **The bottom bar.** The account pill at the foot of the window still waits
  (its placeholder) for an account whose report has no window, and does not
  show credits.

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
machine is untrusted input: its keys are cut to a keep-list, the mark is
main's own reading of a count, and its credits are never read (nested, so the
shape filter drops them from any host, helper or file payload; tests pin
both). No IPC channel and no preload line are added: the two fields ride the
existing `statusline:update` payload. The header refresh calls two existing
checks (`providerAccounts.refreshStatus`, `codexWeb.status`). No PTY argv
change: the warning's pick uses the existing `pickConversation` path.
