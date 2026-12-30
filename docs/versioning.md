# Versioning & release channels

How the app versions builds, what the prerelease suffixes and
channels mean, and — importantly — when a rebuild ships to users versus when you
must bump the version. This documents the behavior encoded in
`.github/workflows/release.yml`, `scripts/release.js`, and the in-app updater
`src/main/github-update.ts`.

## Scheme

[Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`, with
dot-numbered prerelease suffixes:

- `-beta.N` — in testing on the `beta` line (e.g. `2.1.0-beta.2`)
- `-rc.N` — release candidate, stabilizing toward stable (e.g. `2.0.0-rc.2`)
- no suffix — final stable release (e.g. `2.0.0`)

## The line in work: 2.2

The release that was to be 2.1.3 ships as 2.2.0 (2026-12-26): it holds more than a
patch release does, so it takes the next minor number. The betas published as
2.1.3-beta.N keep their numbers and tags, and 2.2.0-beta.1 followed them:
2.1.2 < 2.1.3-beta.44 < 2.2.0-beta.1 < 2.2.0-rc.1 < 2.2.0. Issues and pull
requests of this line carry `release-2.2` (CONTRIBUTING.md, "Release-line
labels"). In code comments, 2.1.3-beta.45 is 2.2.0-beta.1 (nothing was published
under that number), and 2.1.3 alone is the release that ships as 2.2.0.

## Single source of truth

`package.json` `version` is authoritative:

- The release workflow derives the git tag `v<version>` from it.
- `scripts/release.js` syncs the top `version:` line in
  `src/renderer/changelog.ts` (the in-app "What's New" + generated `CHANGELOG.md`).
- Tag rule (`release.yml`): if `package.json` already carries a prerelease suffix,
  the tag is `v<version>` verbatim; a bare version gets the channel suffix appended.

## Channels

**Release side** — `gh workflow run release.yml -f channel=<...>`:

| channel  | meaning                          | GitHub release |
| -------- | -------------------------------- | -------------- |
| `stable` | final release                    | Latest         |
| `beta`   | pre-release on the beta line     | Pre-release    |
| `dev`    | experimental pre-release         | Pre-release    |

**Client side** — the in-app updater (`github-update.ts`) serves two channels:

- `stable` — final releases only (`vX.Y.Z`).
- `beta` — final **plus** `-beta.N` and `-rc.N` prereleases.
- Tags ending in `-dev` are **not** served by the updater (manual download only). Only a bare version gets one: with a suffix in `package.json`, `channel=dev` uses the tag `v<version>`, so the beta channel is offered it, and a release already out under that tag has its files replaced. For a trial build use `dry_run`.

Which channel a build starts on: the user's own choice when they made one (either way), otherwise `beta` if `beta` is saved or the running build is a beta or rc, otherwise `stable` (`effectiveUpdateChannel` in `src/shared/build-identity.ts`).

## Ordering: which build is "newer"

The updater ranks by **semver, not by date**:

- final > `rc.N` > `beta.N`; within the same base version a higher `.N` wins.
- A `beta`-channel user is therefore offered the `rc` and final of a line as they
  publish; a `stable` user only ever sees finals.
- Someone on the beta channel gets the final version when it is out and, once
  `beta` is saved (any change in Settings saves it), stays on that channel and
  is offered the next betas too. For finals only, pick Stable at Settings,
  General, Update Channel.

## Rolling re-release vs. a new version (read this)

Re-running the release workflow with the **same** `package.json` version does
**not** create a new version. `release.yml` detects the existing `v<version>`
release and **replaces its assets in place** (`gh release upload --clobber`),
leaving its release notes untouched — a *rolling re-release*.

- **Use it** to refresh a build for **manual download** (e.g. fold in a
  just-merged fix without a version churn).
- **The auto-updater will NOT notify existing users** — same version = same
  semver rank = "not newer".
- **To push an update users actually receive, bump the version first.**

## When to bump

- Each new beta you want the updater to **deliver**: bump the prerelease number
  (`2.1.0-beta.1` → `2.1.0-beta.2`). The bump rides in the last content PR of
  that beta, with its changelog entry; there is no separate version-bump PR
  (`AGENTS.md` "Beta cadence", ADR-028).
- Stabilizing a release: move to `-rc.N` on a `release/vX.Y.Z` branch.
- Shipping stable: drop the suffix (`2.1.0`) and release from `main` with
  `channel=stable`.

## Release gate (the cut is refused until it passes)

`scripts/release-gate.mjs` runs before any release is made — as the first step
of `scripts/release.js` (before `package.json` is touched) and as the first job
of `release.yml` on every dispatch (`gate`; every build job `needs` it). It has
no bypass. Four checks, all must pass (a carry-forward adds a fifth, and every
stable cut is also held to the paths changed since `boundHead`, both below):

1. **Milestone (#375).** A GitHub milestone titled exactly the version being cut
   (e.g. `2.1.0-beta.17`) must exist and have **no open issue** without the
   `excluded`, `in-beta`, or `in-release` label (the lifecycle labels mark work
   that is already merged — on beta or in a cut rc — so it is shipping, not
   outstanding; see CONTRIBUTING.md "Issue lifecycle"). Open issues are printed
   by number; pull requests on the milestone are ignored. A missing milestone
   **fails closed** — the gate cannot tell "nothing outstanding" from "nobody
   made the list". To clear it: merge the fixes (label `in-beta`), close the
   issues, move them to a later milestone, or have the owner label them
   `excluded` (owner-excluded from the current milestone gate).
2. **Model registry (#385).** `resources/model-registry.json` must cover every
   model in the copy of Anthropic's model list,
   `resources/claude-code-model-configuration.json` (see
   [The model list is copied from one page](#the-model-list-is-copied-from-one-page)).
   A dated id (`claude-opus-4-5-20251101`) is covered by the undated registry
   entry (`claude-opus-4-5`). A missing model **fails** with a diff; a registry
   Claude model a picker offers that the copy no longer names is a **warning**
   (flagged for the owner, not fatal) unless the entry is marked
   `"articleExempt": true`, which is how a model we offer on purpose (a `-fast`
   variant, say) stays quiet. An entry marked `"pickable": false` is offered
   nowhere and is not warned about. A copy of
   either model list (check 2's or check 3's) more than 90 days old, or with no
   date, is a **warning** too: read the source again before cutting.
3. **Codex models.** The Codex model list,
   `resources/codex-model-catalogue.json`, must be there, no id in it may also be
   a Claude model's id or alias, and the registry may list no id twice.
4. **macOS floor.** `resources/macos-release-floors.json` must give this
   version at least the oldest macOS its Electron opens on.

**The Feature Guide's pictures.** `release.yml`'s `gate` job asks one thing
more, which `release.js` does not: the guide's accepted pictures must show the
commit being cut. So set the version and write its changelog entry first, then
record and accept the pictures, then release. Without that take, or after any
later change to a file of the app, the gate refuses the cut (a dry run goes
on). How: [`scripts/guide-walks/README.md`](../scripts/guide-walks/README.md#how-a-release-takes-the-pictures).

**Carry-forward (ADR-027).** A targeted stable patch may keep the previous
stable's WP1 evidence when a committed `tests/wp1/carry-forward.json` (read
from git at HEAD, never the working tree) declares every non-neutral file
changed since the WP1 `boundHead`, with named regression tests, an owner
decision and an ADR-009 PR. The suite's candidate check judges it: at most 16
files, and in counted paths (outside `tests/`, `.github/` and two release
scripts proven never packaged) at most 600 lines, no added line over 1000
characters and at most 64 KiB added, all counted cumulatively from
`boundHead`; only Markdown and the manifest may change under the neutral
paths. Only when that file names the version being cut, the gate adds check
5: ci.yml's newest push run on the released commit completed and its three
Test jobs (Windows, macOS, Linux) green, the declared PR merged as that commit
(a merge of its final head onto the base) with an ADR-009 PASS at that head,
and the base tag the repository's latest published release, made by
release.yml (author `github-actions[bot]`), on the declared base commit. On
every stable cut, and every carried one, the gate also reads the paths
changed since `boundHead` from git on its own, outside the test suite: with
the file, `boundHead` must be the one it and its base's manifest name, and
the paths exactly the declared ones (plus Markdown and the manifest);
without it, nothing outside the neutral paths may have changed. The suite's
repository-wide checks (packaging, `src/` reach, builder config) run only at
the candidate phase, so a declaration merged back to beta does nothing
there. Delete the file before the next qualified stable; the suite fails
until it is gone.

Run it by hand at any time: `node scripts/release-gate.mjs [--version X]`
(exit 0 pass, 1 refused, 2 could not evaluate — also a refusal).

### The model list is copied from one page

**The source** is the *Model status* table of Anthropic's
[Model deprecations](https://platform.claude.com/docs/en/about-claude/model-deprecations) page, read in its plain-text form
(`https://platform.claude.com/docs/en/about-claude/model-deprecations.md`). It lists every current and recently retired model by its API
id, with its state. It was chosen on 2026-12-23, after reading the other public
pages that name models:

| Page | On 2026-12-23 |
|---|---|
| Claude Code's model configuration page (`code.claude.com/docs/en/model-config`) | ids in running text only, without the two newest models |
| The models overview of the platform documentation | ids for the newest four only; its full table has names, not ids |
| The support article read until then | no model ids |
| **Model deprecations** | every current model by id, with its state |

**How it is read** (`src/main/sentinel/sentinel-model-article.ts`): the first
table headed *API model name* and *Current state*; a row counts when its first
cell is a model's id and nothing else (`claude-<family>-<numbers>`). The
*mythos* family is left out: Anthropic offers it only to organisations it has
verified. The app offers those models only to an account that is served them,
from `resources/model-registry-where-served.json` (never published; each price with the pricing page and the day it was read). The copy is every row whose state is not *Retired*. The running app
reads only the *Active* rows as new models, and fewer than three of them means
the page could not be read, not that models went away.

Before cutting, read it again and refresh the copy if it has moved:

1. Open the page, or `curl -sL https://platform.claude.com/docs/en/about-claude/model-deprecations.md`.
2. Rewrite `models` in `resources/claude-code-model-configuration.json` from the
   table as above, in the table's order, each with a label made from its id
   (`claude-opus-4-5-20251101` is *Opus 4.5*), and set `fetchedAt` to today.
3. Add any new model to `resources/model-registry.json` `models`. **The picker
   rows are derived from it** — alias rows first, then a pinned row per version
   grouped under its family — so no `dropdown` edit is needed for a new version.
   `dropdown` holds only the family *alias* rows ("Opus" = the newest Opus).
   When the page retires a model the app still offers, the maintainer decides
   whether it leaves the picker: on Anthropic's own platforms a request to a
   retired model fails. One that leaves keeps its entry, marked
   `"pickable": false`, so its name and price still read in old sessions and in
   the usage pages, and a saved choice of it still starts as it did. Only a
   model kept in the picker by that decision is marked `"articleExempt": true`,
   with the reason recorded in that change's `CONTEXT.d` fragment.
4. Run `node scripts/release-gate.mjs` until the model check passes, and
   `tests/unit/sentinel-models.test.ts`, which holds the copy to the saved page
   in `tests/fixtures/model-article/`: save the table as it is now.
5. Whenever `resources/model-registry.json` changes, set its `"revision"` to the
   date of the edit as a whole number (`20261120`), and after the release publish
   a file made from it to the `model-data` branch as `model-registry.v1.json`
   (each publish is the maintainer's own decision). Installed apps read that
   branch file at each start and use it only when its revision is **not older**
   than their own bundled file's; an older file is ignored with one log line, so
   a branch that lags behind a release costs nothing but also adds nothing until
   it is brought up to date. A unit test pins the file's content beside its
   revision (`tests/unit/model-data-schema.test.ts`), so an edit that forgets the
   revision fails until both are updated.

   **The published file is not a plain copy of the shipped one.** Every installed
   build reads it against the registry and the list it shipped with, so it
   differs in two ways:

   - **A model that some installed build does not ship gets only its own names
     and patterns.** An installed copy keeps its own aliases, name patterns and
     family for every model it shipped with: a change to them in the file is left
     out. And a **new** entry that claims a name such a model holds (`opus`,
     `sonnet[1m]`, `fable`, a shipped pattern) gets the **whole file refused**.
     So do not move an alias to a new model in the file you publish: add the new
     model under its own id, as the file of revision 20261222 does, and move the
     alias only in the file the next release ships.
   - **`articleExempt` stays on every entry that a build still in use shipped
     with it.** Builds up to 2.1.3-beta.42 take the mark from the published file,
     and without it report the model as no longer listed. Today a plain copy of
     the shipped file would lack it on `claude-fable-5-2`, `claude-opus-5-6` and
     `claude-sonnet-5-6`, which those builds need. From 2.1.3-beta.43 a build
     takes the mark from its own bundled file, so the published file can neither
     add nor remove it there.

#### What the list does and does not govern

**Scope honesty:** the page gives **model ids and their states only**. It
carries **no alias list, no 1M-variant syntax and no effort levels**. So:

| Surface | Source of truth | Guarded? |
|---|---|---|
| Model ids / versions | the page | yes — release gate + Sentinel |
| Family aliases (`opus`, `sonnet`), 1M variants (`opus[1m]`) | maintained in the app, from `claude --help` | no |
| Effort levels, and which models accept which | maintained in the app | no |
| `fallbackPricing` | maintained in the app, from published rates | no (see #411) |

The per-model `efforts` list gates the effort pickers (unsupported levels are
shown disabled), so it is load-bearing but **unguarded** — keep it honest by
hand. An **absent** `efforts` means "unknown, assume every level is valid"; an
**empty** one means "this model rejects effort". Do not guess: leave it absent
rather than invent a list.

#### The same check at runtime

The comparison also runs as a Sentinel check
(`src/main/sentinel/sentinel-models.ts`) so an installed build whose registry has
fallen behind tells the user. It has two modes, because the copy and the
registry ship together and the gate guarantees they agree at cut time — meaning
"Anthropic added a model" is empty by construction from the copy alone:

- **live** — it reads the page and compares against what it lists as active *now*.
  The read asks one host, follows a redirect only on it, takes at most 256 KB,
  waits 10 s and sends no credentials.
- **snapshot** — the page could not be read: it compares against the shipped
  copy, and Sentinel's Models line says *could not be read*.

No installed copy says how old its list is: a user could do nothing about it, and
the gate says it to the person cutting. Every finding states which mode produced
it, so a claim about what Anthropic "currently" offers is never made from a file
baked in months earlier. The "possibly retired" arm always uses the
human-verified copy: a page that quietly stopped matching would otherwise accuse
every model we ship. `tests/unit/model-coverage-parity.test.ts` holds the gate's
standalone copy of the comparison and the app's shared one to identical verdicts.

## End-to-end flow

1. Bump `package.json` `version` and add the matching `src/renderer/changelog.ts`
   entry. For a beta both go into the last content PR of that beta (`AGENTS.md`,
   "Beta cadence", rule 5): there is no separate version-bump PR or commit.
2. `npm run changelog` to refresh `CHANGELOG.md`; commit both (CI gate:
   `Changelog in sync`). Then record and accept the Feature Guide's pictures and
   commit `src/shared/guide/recorded.json`
   ([how](../scripts/guide-walks/README.md#how-a-release-takes-the-pictures)):
   the release's gate refuses a cut without them.
3. Release. For a beta, once the owner has merged that PR:
   `gh workflow run release.yml --ref beta -f channel=beta -f skip_vt=false`.
   The version is already bumped, so `scripts/release.js` is not needed here.
   If it is used anyway, never without `--no-bump`
   (`npm run release -- --beta --no-bump`, from a clean checkout of `beta`):
   on its own the script increments the version a second time and commits
   `build(release): <version>`, which is the separate bump commit rule 5
   removes, and a commit whose tree CI never tested, so the release cannot
   reuse green CI (step 4). For a release line or a stable promotion:
   `gh workflow run release.yml --ref <branch> -f channel=<...>`, as
   `AGENTS.md` ("Release Process") gives it.
4. `release.yml` tags `v<version>` at the exact built commit (`--target`, so the
   updater orders it correctly), builds Windows + macOS + Linux, and publishes the
   GitHub release with notes generated from `changelog.ts`. On `channel=beta` it
   does not run the test suite again when `ci.yml` already passed it on the same
   git tree (the `Reuse green CI (beta only)` job names the run it reused); in
   every other case, and always on `channel=stable`, it runs the suite itself.
5. The updater compares the published tag against the installed version for the
   user's channel and offers it only if it outranks what's installed.

## Discord announcements

The last step of `release.yml`'s `release` job announces a published release on
Discord (`scripts/release-discord-notify.mjs`), after the
manifest gate passed and the release is published. Two repository Actions
secrets hold the webhooks: `DISCORD_STABLE_WEBHOOK_URL` for `channel=stable` and
`DISCORD_BETA_WEBHOOK_URL` for `channel=beta` (which is how `-beta.N` and `-rc.N`
are cut). A dev build and a dry run are never announced. The message carries the
version, a short summary from the generated notes (with one line when the release
has warnings) and the release link, with mentions off. There is one announcement
per tag and built commit: after Discord accepts the post, a hidden
`<!-- discord-announced ... -->` line is added to the release body, so a re-run
of the same commit skips, a rolling re-release built from a new commit posts once
as a re-release, and a repaired draft posts once, when it is published. Delete
that line and the next run posts again. A release published before this step
existed has no line, so its first rolling re-release is announced once as a new
release ("is out"), not as a re-release. A missing secret or a Discord failure is
a warning on the run, never a failed release; nothing is posted later on its own.

Post a missed announcement by hand. Do not re-run the release job only to
announce: the re-run is a rolling re-release of a live release, and
`gh release upload --clobber` deletes each live installer before it uploads it
again, so a failed upload leaves the release without that installer (and the
manifest gate then pulls the release back to a draft).

See also: `CONTRIBUTING.md` (release process, issue lifecycle, changelog) and the
ADRs under `architecture/decisions/`.
