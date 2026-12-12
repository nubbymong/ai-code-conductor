## 2026-12-12 -- beta.36 lane RNU: the updater is ready for the repository rename, and never says Up to date when it could not ask

Lane RNU (branch feat/b36-updater-rename-ready, base 2e350bbe0). The repository is NOT renamed in
this lane, and no user-visible product name, installer file name, appId, exe, folder, registry key,
marker or data path changes (the display rename is a later lane). What changes is how the in-app
updater finds the repository and what Check for Updates says when it could not ask GitHub.

### Why

The next rename (nubbymong/ai-code-conductor to nubbymong/ai-dev-conductor) would have repeated the
October 2026 problem: an app reading the old name either misses the move or, worse, adopts whatever
repository holds the new name. GitHub keeps the repository id across a rename and answers the old
name's API path with a 301 to /repositories/<id>/..., so the id is the identity to trust. Separately,
a check that reached no leg (no network, proxy, rate limit) used to answer Up to date.

### What the updater does now (src/main/github-update.ts)

- Names: ORIGINAL_REPO (claude-command-center), PREVIOUS_REPO (ai-code-conductor, the default),
  RENAMED_REPO (ai-dev-conductor); all three stay allowed in the GitHubRepo setting. REPO_ID
  1154156419 is the repository's id.
- Adopt by id: the startup probe GETs /repos/<RENAMED_REPO> (no redirect follow) and adopts only a
  2xx object whose `id` is exactly REPO_ID. A live repository of that name with another id is not
  adopted. A saved RENAMED_REPO wins without a probe; a saved older name no longer stops the probe.
- Redirect follow (pinnedRenameRedirect + httpGetJson): only on the release-list requests (public and
  token legs), only for 301/302/307/308, only from an https api.github.com /repos/<allowed name>/...
  request, and only to exactly https://api.github.com/repositories/<REPO_ID><same rest><same query>
  (no port, no user info, no fragment, no other host or id). One hop; the followed request never
  follows again. The probe never follows. A 3xx answer is destroyed, not read.
- After a followed redirect the adopt probe runs once more in that session.
- Installer pick: INSTALLER_PREFIXES ranks names oldest to newest (ClaudeCommandCenter-,
  AI-Code-Conductor-, AI-Dev-Conductor-); a release holding two names offers the newest. On macOS the
  floor still decides first. CHECKSUMS.txt verification is unchanged and still decides.
- Failed check: checkGitHubRelease rejects with UpdateCheckFailedError(reason) when it could not ask
  (reasons unreachable, rate-limited, moved, not-found, empty, error); null still means GitHub
  answered and nothing is newer.

### Every updater surface touched (for the pre-stable adversarial round)

Betas skip the ADR-009 pass (owner rule, 2026-11-15); these are the surfaces that round must attack.

1. src/main/github-update.ts: getRepo and ALLOWED_REPOS (names), repoIsLive (id probe),
   adoptRenamedRepoIfLive (adopt rule, setting write), reprobeOnceAfterRedirect, pinnedRenameRedirect
   (the pinned shape), httpGetJson (follow flag, 3xx destroy, settle guard, one hop, token carried
   only to the pinned api.github.com path), fetchReleasesPublic / fetchReleasesAuthenticated /
   fetchReleases (leg results and reasons), installerNameRank / INSTALLER_PREFIXES /
   MAC_FLOORED_DMG (installer pick), UpdateCheckFailedError, checkGitHubRelease.
2. src/shared/update-check.ts (new): the update:check result shape, reason labels, and
   updateCheckResultFrom / updateCheckFailureOf, which fail closed (any other shape is a failed
   check, reason error; a reason outside the set is error).
3. src/main/ipc/update-handlers.ts: update:check now answers {state: available | none | failed}.
4. src/preload/index.ts and src/renderer/types/electron.d.ts: update.check typing.
5. src/renderer/components/SettingsPage.tsx: Couldn't check with the reason label, and a Releases
   button that opens RELEASES_PAGE_URL (a constant) through the existing shell:openExternal handler.
6. src/renderer/components/BottomBar.tsx: the Update pill shows only for state available.

### Tests

New: tests/unit/main/github-update-rename-ready.test.ts (adopt by id, every rejected redirect shape,
probe never follows, second hop refused, re-probe once, installer pick, failed check never Up to
date) and tests/unit/main/updater-frozen-identity.test.ts (appId, name, executableName, artifact
names, release.yml installer line, old updater prefixes; mutants self-tested). Existing updater,
handler and renderer tests moved to the new contract; each new pin was shown red against the old
source first. tests/unit/main/github-update-repo-rename.test.ts is host-quarantined and runs in CI
only.

### Known limits and skipped findings

- No ci.yml dispatch input runs the updater tests on macOS; Test (macos-latest) runs on a push to
  main or a PR carrying ci-run.
- A Store build still answers none; a newer release with no installer for this platform still
  answers none.
- The Releases link uses the current name and relies on GitHub's web redirect after the rename.
- Display-rename-only review findings are left to the display rename lane: B1 rename-day, M2, M3
  doc corrections, M4 naming, m1, m2, m4 to m9, n1 to n7.

### User-facing sweep

Changelog: one fix line in 2.1.3-beta.36. app-knowledge: the update-check known issue now says what
the app does (Couldn't check, with the Releases workaround). Tips, tour, Feature Guide cards and
README: nothing needed (no tip or card describes the check's answers; no product name changed).
