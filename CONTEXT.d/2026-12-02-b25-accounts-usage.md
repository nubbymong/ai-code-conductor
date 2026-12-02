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
- **Open.** A helper tab's strip shows no bars for an account idle on this
  computer until the background check has a fresh reading. The page
  re-reads main every 10 s (list, sign-in state, usage; all local). The
  ADR-009 pass for the credential-path files is deferred to pre-stable, per
  the owner's rule for betas.
