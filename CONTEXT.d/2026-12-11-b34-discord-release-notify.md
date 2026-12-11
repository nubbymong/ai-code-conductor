## 2026-12-11 -- beta.34 lane DS: Discord release notifications from the release workflow

Lane base 802fd8e10 (the beta.34 integration tip), branch feat/b34-discord-release-notify,
aicc_planning#575. The owner, 2026-12-11, is setting up a Discord server for AICC and asked for
automatic release notifications: two repository Actions secrets (DISCORD_STABLE_WEBHOOK_URL,
DISCORD_BETA_WEBHOOK_URL), wired into the existing release workflow's successful publication
path, routed by the selected channel, dev builds, dry runs and failed publications skipped,
version + short summary + release link with mentions disabled, no duplicate on retries, rolling
releases and repaired drafts handled, failures a warning that never invalidates a published
release, tests for both destinations and duplicates, no release published to test it.

### What changed

1. `ci(release)`: scripts/release-discord-notify.mjs (Node built-ins and the global fetch only)
   and one final step in release.yml's `release` job, "Announce the release on Discord". The
   step's `if` is success(), not a dry run, not dev, the manifest gate (`verify`) green and
   `publish_final` reporting published=true; continue-on-error: true; timeout-minutes: 5; the
   two webhook secrets and GITHUB_TOKEN reach it through env only; it runs
   `node scripts/release-discord-notify.mjs`. Nothing else in release.yml changed. It sits in
   the release job, not in a workflow on `release: published`, because a release published
   with GITHUB_TOKEN starts no other workflow. A second `ci(release)` commit added the time
   limit and an exact reason when a release fails the published check; a third made the
   command-line wrapper an exported runCli (same behaviour), so its test needs no process.
2. `test(release)`, four commits: tests/unit/scripts/release-discord-notify.test.ts, 45 tests
   (see below); the middle two added the checks four mutants asked for (a partial token, an
   API draft, an answer under another tag, the time limit); the last replaced the two checks
   that spawned node (see "CI" below).
3. `docs(release)`: docs/versioning.md, "Discord announcements".

### The script

- Routing: routeFor(channel, dryRun, published) gives 'stable', 'beta' or null; only an explicit
  dry_run false and published true let a post through, so a missing value never announces.
  Before posting it reads the release from GitHub's tags endpoint, which serves published
  releases only (a draft has no tag yet), and also requires draft false, the same tag and at
  least one asset.
- Message: content "AI Code Conductor [Beta] v<version> is out." plus the release link in
  angle brackets (no second unfurl), one embed (title, link, summary, channel footer).
  The summary is the release's highlights paragraph from the generated notes (RELEASE_NOTES.md,
  written by the job's own gen-changelog --notes step), else its first change bullets, cut to
  600 characters on a sentence or word boundary, plus one line when the release has warnings.
  allowed_mentions parses nothing and the text is neutralised as well (@everyone, @here,
  <@id>, <@!id>, <@&id> get a zero-width space), so no mention survives either way.
- Discord: POST with ?wait=true so Discord confirms the message; a 429 waits out retry_after
  (body, else the Retry-After header; longer than 30 s is not waited out), a 5xx or a network
  error is retried, 4 attempts in all; any other 4xx is final. Every failure is one
  `::warning title=Discord announcement::` line with a plain reason and exit 0.
- Secrets: both webhooks (and their token segments) are masked with ::add-mask:: before any
  other line, and every printed line is redacted (webhooks, token segments, GITHUB_TOKEN) and
  only then cut to 1000 characters, so a cut can never leave part of a secret behind.
  A secret that is not a https Discord webhook address is refused with a warning.

### Where the "already announced" record lives, and why

One hidden line in the release's own body:
`<!-- discord-announced <tag>@<commit> [...] (keep this line: ...) -->`, holding every
announced key for that release (the newest 20). Why there:

- The job already holds what it needs: the workflow's permissions are contents: write and the
  release job does not narrow them; that token creates and publishes the release today.
  An Actions cache is evictable and branch-scoped; an asset would show on the download list
  beside the installers; a tag or ref would clutter a public repository and a tag push is an
  event of its own.
- It lives and dies with the release: the rolling re-release path replaces assets and leaves the
  body as it is (release.yml, "Create GitHub Release"), so the line survives it; a fresh create
  writes a new body, so a deleted and re-made release is announced again. The app never reads
  release bodies (github-update.ts reads tag, draft, prerelease and assets), and GitHub does not
  render HTML comments.
- It is written only after Discord answers 2xx: the body is read again first, so the line is
  merged into the body as it is now. For a stable release the edit states make_latest (the edit
  API would otherwise make the release latest): false only when the latest is another release
  whose tag outranks this one, true otherwise, so a latest read that lags the publish can only
  confirm the release just published (see "Review round"). A prerelease sends nothing.

Behaviour: a retry or re-run on the same tag and commit finds its key and posts nothing; a
rolling re-release built from a new commit posts once, saying "re-released"; a repaired draft
has no line (nothing was posted while it was a draft) and posts once, when it is published.
If the post succeeds but the record cannot be saved, the warning says a re-run would post again.

### Tests and mutants

tests/unit/scripts/release-discord-notify.test.ts drives main() through one fake fetch for
GitHub and Discord (no network) and drives the command line (runCli) in-process. It covers
both destinations, dev / dry run / unpublished / draft (nothing sent, exit 0), mentions,
sizes, the key and record, retry / rolling re-release / repaired draft, the record only after
a 2xx, 429 then 2xx, 5xx exhausted, a refused webhook, a failed record write, missing and
malformed secrets, no secret or any 12 characters of a token in any printed line, and the
release.yml step as GitHub runs it (final step, after verify and publish_final, its `if`
evaluated, continue-on-error, a time limit, env-only secrets, the env the script reads,
contents: write). Twenty mutants on a green baseline, each red on the final tree: route
swapped, dev routed (script and workflow), mentions allowed, mention text kept, duplicate check
removed, record written before the 2xx, warning path exiting 1, URL printed, redaction off, a
cut before redaction, continue-on-error removed, dry_run guard removed, a secret passed in
`run`, unpublished not skipped, re-release not said, a draft accepted as published, an answer
under another tag accepted, the time limit removed, the command line's failure path exiting 1.

### CI

ci.yml dispatch 48712143748 (windows_tests) on 487176160: Test part 1 of 4 failed on both
windows-2025 and windows-11-arm at tests/unit/meta/host-quarantine-headers.test.ts, which named
tests/unit/scripts/release-discord-notify.test.ts (processes): its two command-line checks
spawned node. Fixed by the runCli commits above, not by a re-run. The same run's Test part 2 of
4 (windows-2025) failed at tests/unit/providers/review-support.test.ts, "100 KB of near-miss
input is redacted in well under the time a run waits" (best of three 182.5 ms against a 150 ms
bound), a wall-clock check on code this lane does not touch; the same part passed on
windows-11-arm. Left to its owner: the lane's scope does not include that file.

ci.yml dispatch 48714809074 (windows_tests) on 9e9dd1301: every job green but Test part 4 of 4
on windows-2025, at tests/unit/sessions/run-input.test.ts:283 ("the text is never logged"), a
file this lane does not touch or import; the same tree passed it on windows-11-arm. Left to its
owner. The new suite passed on both runners (45 tests), and so did the host-quarantine check.

### Review round

An independent review of the build found one MAJOR and six NITs; each is fixed with a test
that is red without its fix.

- MAJOR, make_latest after a fresh stable publish. The record edit chose make_latest from one
  /releases/latest read taken seconds after publish_final. When that read still named the
  previous stable, or none, the edit sent false and took Latest off the release just published;
  the release gate needs a carry-forward base to be the latest. Now makeLatestFor sends false
  only when the latest is another release whose tag outranks this one, true otherwise. The tag
  order is a copy of the updater's compareTags, as scripts/release-gate.mjs keeps one (this
  script imports nothing outside Node); a test holds it to the gate's order for every pair of a
  tag table, through the gate's exported macosFloorForTag.
- The run's time. The script's retries could add up past the step's 5 minutes, and a kill
  between the post and the record means a re-run posts again. The run now has a 4-minute budget
  (RUN_BUDGET_MS) on an injectable clock: a request starts, and a retry waits, only when it can
  end inside it. Until the post, time is kept for one try of each of the record's three calls
  (45 s), so a post is never made with no time left for its record. A GitHub failure during the
  record can still use that time up and leave a post unrecorded; the run then ends with a
  warning that says so. Tests drive the worst case on a fake clock, and the workflow test holds
  the budget a minute under timeout-minutes.
- The docs offered a re-run of the release job to announce a missed release; that re-run
  clobbers a live release's installers. They now say to post it by hand, and that a release
  published before this step is announced once as new on its first rolling re-release. The
  post-failure warning says the same.
- The zero-width space is written as an escape; plain log lines fold line breaks, so an error
  text cannot start a workflow command; a highlights paragraph that opens in bold is kept; the
  body of a 2xx or 5xx Discord reply is cancelled.

The suite is now 54 tests. Mutants on the final tree: the build's twenty, all still red, and
fourteen for this round, all red: the old make_latest rule, no latest read as not latest, rc
ordered below beta, no budget, no time kept for the record, GitHub retries or Discord waits
ignoring the budget, a step limit closer than the budget, the warning pointing at a re-run, an
invisible space literal, unfolded log lines, the old highlights pattern, and a 2xx or 5xx body
kept. One guard the mutants showed could never trigger (a wait before the tags read's 404
re-asks) was dropped, with the reason written in its place.

A second independent check of that round found two NITs, both fixed. The test file had
moved the invisible characters into itself (two zero-width spaces in an expected string and
four invisible characters in a regex, one of them a byte-order mark); every one is now a
JavaScript escape, and a scan of the file finds none of U+2000 to U+206F or U+FEFF as a
literal. And the log over-claimed on the time kept for the record: the reserve is one try of
each of the three record calls, so a GitHub failure during the record can still leave a post
unrecorded. The log now says that, and the first time-budget test pins the warning that names
the unsaved record. Mutants, all red in the test that owns the pin: a literal U+200B, U+200D,
U+2060 and U+FEFF in the script, a different zero-width character, and the unsaved-record
warning reworded.

### ADR-009 note for planning #320 (betas skip the pass; one round before stable)

This lane touches a security-sensitive neighbourhood: release.yml's `release` job, which holds
contents: write and the publish path. What it adds there: one step after the publish, with two
new repository secrets in its env and GITHUB_TOKEN used to read the release and to edit the
published release's body (the record line; for a stable release the edit sends make_latest,
false only when a newer stable is the latest). What it does not
touch: build, signing, the gate, the manifest gate, the publish, withdraw and failsafe steps,
the updater and its verification path. The attack surface for the pre-stable round: the
webhook secrets' exposure in logs (masked and redacted, tested), mention injection through
changelog text (allowed_mentions empty and neutralised, tested), workflow-command injection
through an error text (every printed line is one line, tested), and the body edit on a
published release (read-merge-write after the post; a lost record means at most one repeat
post; make_latest decided by tag order, so a lagging read cannot demote a fresh stable).

### Owner action

Add the two repository Actions secrets (Settings, Secrets and variables, Actions):
DISCORD_STABLE_WEBHOOK_URL and DISCORD_BETA_WEBHOOK_URL. Until then every release run ends with
one warning naming the missing secret, and the release itself is unaffected. A missed
announcement is posted by hand: a re-run of the release job only to announce it would also
upload the live release's installers again.
