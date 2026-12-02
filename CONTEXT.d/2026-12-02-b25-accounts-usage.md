## 2026-12-02 -- beta.25: the Account usage page reads used, groups by in use, and sends nothing

Tickets: nubbymong/aicc_planning#507, #509, #510, #511.

- **#509, the main change.** The page no longer asks Anthropic for anything.
  Its channels (fetchAll, fetchAllStream, fetchOne) and a helper tab's strip
  return what main holds. An account in use reads live from its session's
  status line only (local, or over SSH by the account email the status line
  reports), the newest of several sessions winning, with no expiry. An idle
  account shows its last reading with its age, a window past its reset
  reading 0% used.
- **Background check.** Main's checker (`src/main/usage/usage-checker.ts`)
  reads one idle account at a time: at most one check every 3 minutes
  overall, each account at most every 3 hours and not while its reading is
  younger. It never queues an account in use, and stops on quit. Sign-in
  renewal now happens only inside that check, behind the guards it already
  had.
- **Rate limits.** A 429 from the usage or the token address pauses every
  background call to that host (`src/main/usage/usage-rate-limit.ts`). The
  pause lasts until the Retry-After (seconds or an HTTP date), else a
  back-off from about 2 minutes, doubling to a 30 minute cap, with jitter.
  A success resets it. The log gets one line per pause and one on resume,
  naming the host only. A refusal that is not a rate limit is backed off per
  account. An idle card shows that it is rate limited, with a live countdown
  to its next check.
- **#507, #510.** Meters read "N% used" and fill with use. The groups are In
  use, Not in use (most room first) and Not usable now. Room is the 5h
  window, else the weekly one for an account that reports no 5h window.
- **#511.** The plan pill is `oauthAccount.planDisplayName` from the
  profile's `.claude.json`, read at run time. The name map is gone; with no
  reported name there is no pill.
- **Review fixes.**
  - A tab through the session helper on an account this computer holds is a
    session open on that account: the page groups it In use, the checker
    never queues it, and the 5-hour and weekly windows its frames report are
    its live reading.
  - With several sessions on one account, a window the newest reading lacks
    comes from the newest one that has it, so a local session's limits by
    model stay on the card.
  - A helper tab's strip shows the reading main holds, stale or not, each
    window past its reset at 0%; Codex's stale reading is still none.
  - An expired sign-in waits 3 hours, or a sign-in again, before the next
    check, so its spent refresh token is not posted at each back-off step.
  - The page re-reads only while its tab is on screen, quietly. The sign-in
    check runs once per pass, not once per account.
  - Switch account no longer reads usage, and `noRefresh` is gone from the
    IPC surface.
- **Open.**
  - While a helper tab is the only session on its account, the strip and the
    card show its 5-hour and weekly windows only. Claude Code there reports
    no limits by model and no extra usage, and polling an account in use is
    what #509 removed.
  - Whether Codex's page-driven usage read (on opening the page, and Read
    usage again) is in #509's scope is a question for the owner.
  - The ADR-009 pass for the credential-path files is deferred to
    pre-stable, per the owner's rule for betas.
