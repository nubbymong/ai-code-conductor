## 2026-12-03 -- beta.26: SSH Persistent through the helper where logind ends processes at logout (planning #489)

Premise OPEN at 540a87d45: `routeSshTab` (route.ts) sent an SSH Persistent tab with no saved mark
to the usual SSH path (`cleanUpOn` / `cleanUpUnread`) on a machine whose logind ends a login's
processes at its end or gave the Check no answer, and a Codex one started nothing. Worse, found
while building it: on such a machine no tab of any kind could go through the helper, because the
one-shot `hold` exec ends at once and ADR-030's P3 on a clean-up host (2026-12-01) found every
holder gone 10 s after its exec ended. #496 cannot delete the tmux path while those hosts need it.

What changed (with the switch on; the old path is untouched and still taken with it off):

- **The anchor.** A new fixed script, `anchor` (scripts.ts): the same `hold` with the away clock,
  not by exec; its status other than 0 is the script's (3: a holder runs already); once the record
  is out it prints `anchored yes` and reads its standard input to its end. `runScript` gains
  `openWhen` (ssh-exec.ts): it answers as soon as that line is out, with an `open` handle whose
  `close()` ends stdin and kills the ssh 5 s later if it is still running. Its sign-in lease ends
  at that answer, so a saved password or a live askpass token is not held for the tab's life.
- **The route.** On a machine whose logind reads `on`, every helper tab is `anchored`; an
  unmarked SSH Persistent tab there takes the helper path with the away clock, `noReattach` (not
  kept, no saved mark, not listed as kept). A restored unmarked tab goes through the helper there
  too (no tmux session the app started there outlived its connection); only a tab of the config
  that started on the usual path in this run holds the config there. `unknown` (a record no Check
  of beta.19 or later wrote) keeps the usual path until a Check. A marked tab on such a machine
  stays until-ended, as before. (As first built, `unread` was routed as `on`; the review round,
  2026-12-03-b26-remote-logind-review.md, put it back as it was, but for a Codex tab.)
- **The session.** RemoteDriver (session.ts) holds the anchor for the tab's life, closes it last
  (after the folder's removal) and on every failure; an anchor that ends first ends the tab's
  session, and the tab and the log say why ("the connection that held it there was lost").
- **Resume.** A noReattach tab's next start carries on its conversation once it showed it, was
  restored or is a Re-attach: Codex by its conversation id (`resume --last` with none saved);
  Claude Code by `--continue` (the newest conversation in that folder, not by id), which the
  review round changed to `--resume <id>` (2026-12-03-b26-remote-logind-review.md).
- **Live.** The dispatch-only Remote helper e2e job gains a logind check: a drop-in setting
  KillUserProcesses=yes (read back from logind), linger off, a third sshd on 127.0.0.1:2224 with
  UsePAM yes whose logins are logind session scopes, and `tests/live/remote-logind.live.ts`
  (P3 again on the runner; an anchored tab alive past it and ended with its anchor; the anchor's
  ssh killed ending the tab with its line). Not run yet: it runs at the next dispatch.

Not reached by the live check (named in ci.yml): a machine whose logind gave no answer, a real
Codex tab's next start carrying on (a real Claude Code tab's was added by the review round), the
app's restore of such a tab, a link that drops on the network with neither end ended, and macOS
or Windows machines.

Corrected by the review round (2026-12-03-b26-remote-logind-review.md): the build said here that the CI job's other sshds (2222,
2223, UsePAM no) read `unread`, and the card and the known issue named "ssh logins that are not
logind sessions" with UsePAM yes as the workaround. That was wrong: the Check's
`loginctl show-session -p ... --value` names no session, so it reads the logind manager's own
settings, and dispatched run 47007864093 recorded 2222 (UsePAM no) as kill no, linger yes, which
reads `off`. An sshd's UsePAM changes nothing the Check reads; no surface names it now. The
helper itself is unchanged (no cargo on this host). The ADR-009 pass is deferred to pre-stable (planning #320): session.ts,
ssh-exec.ts, scripts.ts, route.ts, index.ts and machines.ts are on its list.
