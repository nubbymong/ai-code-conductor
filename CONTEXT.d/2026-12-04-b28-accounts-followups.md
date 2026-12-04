## 2026-12-04 -- beta.28: a plain SSH tab's usage reaches its account (planning #516), and the Accounts page's rows (planning #517)

Premise: after beta.27 shipped the Accounts page, two faults were open. (1) An account used only
from another machine over plain SSH read "Not in use" at its last background reading, while the
tab's own status line showed live figures (#516). (2) The page's closed lines came in two heights,
said the same thing several times, and opened one at a time (#517). Both are built on one branch
(fix/b28-accounts-followups, from beta 591eb8fb) and go to beta as one PR.

What changed, #516:

- **Cause.** The usage sink's no-local-profile branch (account-usage.ts, recordLiveUsageForSession)
  returned when a report carried no transcript path, before it read the email or marked the session
  open. The SSH status line shim never sends a transcript path (only the local bridge does), so
  every plain SSH report was dropped. The gate was there to keep a session helper tab's frames out,
  whose bars are this computer's own reading. Evidence: every plain SSH tab logged the usual SSH
  path and no refused status post, and the account's snapshot was not rewritten while its tab
  reported. The drop left no log line.
- **Fix.** The check that tells a helper frame apart is fixed, not the shim (a shim change would
  need every remote's shim pushed again, would feed a remote path to the local transcript binder,
  and lands inside the SSH blast radius). deliverStatus (session-signals/status.ts) takes an
  optional { usageIsThisComputers }; both helper delivery points in statusline-watcher.ts pass it,
  so a helper tab's joined bars never loop back as its live reading (its own windows still come in
  by noteHelperReading / recordHelperTabUsage). The transcript-path gate in account-usage.ts is
  gone; the email check, the profile match by email and noteRemoteSessionProfile stay.
  ssh-shim.ts and pty-manager.ts are unchanged.
- **The not-filed log line.** A report that is not filed now logs one line per session, saying why
  ("its status line names no account email", or "no account profile on this computer has the email
  its status line names"). It carries neither the email nor a path, and later reports of the same
  session are not logged, so a session reporting every few seconds cannot fill the log.
- **Not security-sensitive (ADR-009).** No IPC, preload, MCP server, PTY argv, credential or
  updater code is touched. The removed gate never stopped a hostile remote: the transcript path
  came from the same remote-controlled payload and any short string passed it. The reading is
  display only. statusline-watcher.ts is on the SSH live-matrix list, which the owner retired on
  2026-11-22, so unit tests cover it.
- **Follow-up owed: CLAUDE_CONFIG_DIR.** A tab over SSH is matched by the email in the .claude.json
  file in the remote home folder (the gather reads it; the shim is unchanged by decision). A
  CLAUDE_CONFIG_DIR set there, signed in as another account, files that tab's figures under the home
  folder's account and counts it In use. #516 made this visible, because those reports used to be
  dropped. For now it is a known issue with a workaround in app-knowledge (leave CLAUDE_CONFIG_DIR
  unset for the tabs the app opens). The follow-up makes the statusline gather prefer
  CLAUDE_CONFIG_DIR. Also open: the gather reads .claude.json only under 5 MB, and above that no
  email is sent, so such a tab is still not filed (the new log line names it).

What changed, #517:

- Lines open and close on their own; Escape closes only the open line that holds the keyboard
  focus. Every closed line is one shape (64 px, two lines); "N running" is on the open line's
  Running row only; a per-model window at 90% or more is named on the last account-wide line; an
  estimate's figures read "~"; every note is on the open line's Usage read row; the background
  check's rate limit is said once, in the Usage heading; a strong rule between lines
  (ROW_RULE); what isolation changed is one entry at the page's foot (AccountIsolationChanges),
  grouped only where id, title and detail are all equal.

Where the build departs from the spec (517-spec.json) on purpose, and why:

- **The heading's words.** The spec said "Rate limited", a middle dot, "next check in 9:32" beside
  "Usage". That read as the usage being limited, which is false and alarming: only the app's
  background check of idle accounts waits and no session stops. The heading is now "Usage" alone at
  the left and, at the column's right end over the reset times, "Background check rate limited", a
  middle dot, "retries in 9:32" ("background check" is the page's own term). An open line's Usage
  read row keeps "Rate limited", a middle dot, "next check in 9:32", since its label gives the
  subject. The countdown sits in a child with aria-live off, so a screen reader does not announce
  it every second for a wait of up to 4 hours.
- **Line 2 is a flex row of three items, not one span cut at its end.** At the wide layout's own
  threshold the single span lost "Reviewer", and the roles are said nowhere else. The email
  truncates first (shrink-[1000], down to 4 characters), the separator is its own shrink-0 item,
  the roles truncate last.
- **The hot per-model phrase is a name and a figure.** A long name ("GPT-5.3-Codex-Spark Weekly")
  pushed its figure out of the reset track, so the name truncates and the figure (" 92% used") is
  shrink-0.
- **Tooltips under the toggle are data-cut with titleOfCutUnder, not titleWhenCut.** The toggle is
  stretched over the whole line (after:inset-0) and takes every pointer event there, so a
  titleWhenCut handler under it never ran. The line's text that can be cut is marked data-cut,
  holding its whole words, and the toggle's onMouseMove gives the toggle that text as its title
  while it is cut. Its onMouseLeave takes the title away, because a fast exit can skip the move
  that would have cleared it and a stale title is read out as the toggle's description.
  titleWhenCut stays on the open part, which the toggle does not cover.
- **The open part's region has tabIndex -1 (the Expand wrapper in LedgerRow).** A click on its
  plain text moved the focus to the page body, so Escape, which closes the line holding the focus,
  closed nothing. It is never a tab stop, and a mouse focus shows no ring.
- **The summary marks its estimate with "~" too.** "Most room now: Family, 0% of 5h and 18% of
  the week used." sat over a line reading "~0% used". One rule, figuresAreEstimate in usage-parts,
  is shared by the line and the summary. How readings work also says what "~" means.
- **pausedUntil leaves out parked, off, pending and sign-in lines as well as lines in use.** Spec
  2.7 says only "not in use". Those lines never drew the countdown before #517 and no check of
  theirs waits, so the heading does not count down for them.
- **READINGS_NOTE_ROOM_PX is 240 (was 220).** The note gained the "~" sentence and is one 20 px
  line taller.
- **With no account-wide window, the one per-model window used most is shown, not "the one at 90%
  or more".** The spec's own aim is that the cell is never empty, and a reading whose only windows
  are lower per-model ones would otherwise be empty.
- **Smaller additions from the UX review.** The first note of a Usage read row with no source line
  is the row's value in the row's own 12 px style (a note after a source line stays quiet); its
  container is a div, since a paragraph is not phrasing content; the isolation list scrolls into
  view when opened at the page's foot and its sentences are capped at 720 px; the lead note and the
  window-ages span take a title while they are cut.

Tests retired, each replaced by one that holds the new behaviour:

- #516: "a frame with no transcript path ... is never filed" (it encoded the bug; the shape a real
  shim sends, with no transcript path, is now filed and the account is in use), and the helper
  test's assertion that the sink is offered the tab's bars with no transcript path (the sink is now
  offered nothing).
- #517: "keeps info findings behind a toggle rather than dropping them" (the row notice keeps only
  a refused or unchecked launch; the foot's grouping tests hold the info findings); "one line open
  at a time" (independent opening and focus-scoped Escape); the three-line Account cell tests (the
  email alone on line 2 with the roles on line 3, no roles and nothing running: no third line, no
  email: the roles are line 2), the third-line per-model test, and the "quiet notes: at most one on
  the closed line" group (every note is on the open line now); and the e2e layout spec's 64 or
  84 px lines (every line is 64 px).

The review-round commits (d08ffc1f1 to a58e51194) name each mutant that turned its assertion
red, and each file was restored byte for byte. 2ec39cfea names the delivery-point mutant.
d40240bb9's mutants are not recorded. The e2e layout spec is not run locally; it runs in the Snap e2e job on
a dispatch.

Changelog: the user-facing lines for both go into src/renderer/changelog.ts and CHANGELOG.md with
the beta.28 release commit, as for beta.27, not on this branch. The other surfaces (app-knowledge,
the tips, the tour, README, USER_GUIDE) are already updated here.
