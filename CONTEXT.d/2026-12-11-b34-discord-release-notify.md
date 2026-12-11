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
  merged into the body as it is now. The edit states make_latest exactly as it already is for a
  stable release (true when it is the latest, false otherwise) and sends nothing for a
  prerelease, so recording an announcement never moves "Latest".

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

### ADR-009 note for planning #320 (betas skip the pass; one round before stable)

This lane touches a security-sensitive neighbourhood: release.yml's `release` job, which holds
contents: write and the publish path. What it adds there: one step after the publish, with two
new repository secrets in its env and GITHUB_TOKEN used to read the release and to edit the
published release's body (the record line, with make_latest kept as it is). What it does not
touch: build, signing, the gate, the manifest gate, the publish, withdraw and failsafe steps,
the updater and its verification path. The attack surface for the pre-stable round: the
webhook secrets' exposure in logs (masked and redacted, tested), mention injection through
changelog text (allowed_mentions empty and neutralised, tested), and the body edit on a
published release (read-merge-write after the post; a lost record means at most one repeat post).

### Owner action

Add the two repository Actions secrets (Settings, Secrets and variables, Actions):
DISCORD_STABLE_WEBHOOK_URL and DISCORD_BETA_WEBHOOK_URL. Until then every release run ends with
one warning naming the missing secret, and the release itself is unaffected.
