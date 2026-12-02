## 2026-12-02 -- beta.26: the Account usage page reads used, groups by in use, and sends nothing

Tickets: nubbymong/aicc_planning#507, #509, #510, #511.

- **#509, the main change.** The page no longer asks Anthropic for anything.
  Its channels (fetchAll, fetchAllStream, fetchOne) and a helper tab's strip
  return what main holds. An account in use reads live from its session's
  status line only (local, or over SSH by the account email the status line
  reports), the newest of several sessions winning, with no expiry. An idle
  account shows its last reading with its age, a window past its reset
  reading 0% used.
- **Background check.** Main's checker (`src/main/usage/usage-checker.ts`)
  reads usage only, for an idle account whose stored access token is still
  valid (the expiry is read from its credentials file, read only): one
  request at a time, at least 10 minutes between any two, each account at
  most every 3 hours and not while its newest reading is younger. It never
  queues an account in use, the renderer cannot start it, and it stops on
  quit. The app renews no sign-in (nothing under `src/main/usage` posts to
  the OAuth token endpoint or writes `.credentials.json`; pinned by
  `usage-path-no-sign-in-write.test.ts`): Claude Code renews it when a
  session opens. An idle account whose token lapsed shows its last reading
  as an estimate, or, with none, says it reads when a session opens on it.
  Idle Codex accounts go through the same queue (`backgroundUsageRead`),
  with a pause key of their own.
- **Rate limits.** A 429 from the usage host pauses every background call to
  it (`src/main/usage/usage-rate-limit.ts`). The pause lasts until the
  Retry-After (seconds or an HTTP date, no cap), else a back-off from 15
  minutes doubling to 4 hours, with jitter. A success resets it. The log
  gets one line per pause and one on resume, naming the host only. A read
  refused for its sign-in (401, 403) is not tried again until that account's
  credentials file is written again, and then not before 3 hours after the
  refused request. The pause's end is written beside each status line cache
  (`ccc-usage-pause.json`) so the status line scripts hold off too, and a
  restart carries the latest end the files name over as the new run's pause.
  That carried pause (`HostPauses.adopt`, beta.26 aggregate) logs that it
  was carried over a restart, names no Retry-After, and leaves the back-off
  at its first step: a restart is no new 429, so the next 429 with no
  Retry-After waits about 15 minutes, not 30. An idle card shows that it is rate limited, with a live countdown to its
  next check.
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
  - An account that must sign in again waits 3 hours, or a sign-in again,
    before the next check.
  - The page re-reads only while its tab is on screen, quietly. The sign-in
    check runs once per pass, not once per account.
  - Switch account no longer reads usage, and `noRefresh` is gone from the
    IPC surface.
- **Open.**
  - While a helper tab is the only session on its account, the strip and the
    card show its 5-hour and weekly windows only. Claude Code there reports
    no limits by model and no extra usage, and polling an account in use is
    what #509 removed.
  - The usage IPC requests have no `read` key any more (the preload sends
    none, main refuses one), so nothing in a renderer can start a Codex read.
    The accounts service's own in-process `read` option has no production
    caller left; it stays for `codex-usage-read.test.ts`, and removing it
    means reworking those tests.
  - The status line script's User-Agent is unchanged: it needs a VM test
    first.
  - The ADR-009 pass for the credential-path and IPC/preload files is
    deferred to pre-stable, per the owner's rule for betas.
