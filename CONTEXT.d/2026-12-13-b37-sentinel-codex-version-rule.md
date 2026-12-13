## 2026-12-13 -- beta.37 (SENTVER): one version rule for Codex and Claude Code in Sentinel

Branch fix/b37-sentinel-codex-version-rule, base 4ce3c4bf0 (loop/beta/beta37-aggregate).
Authority: the owner, 13 Dec, on beta.36, looking at Sentinel's Codex row (Codex 0.177.1: a
breaking finding from the release-notes check and an amber "newer than AI Code Conductor was
tested with"): "didnt we get around this in claude code in a better way in terms of version
management. Still some simplifiction to go in functionality?", and to the proposal (drop the
amber finding, judge Codex as Claude Code is judged, keep found and tested under Checks): "Yes if
it maakes sense to".

### What changed

- Sentinel judges Codex by a minimum alone, as it judges Claude Code (sentinel-codex.ts
  codexVersionFindings): only a version below the minimum is a finding (high, surface 1), and its
  evidence now names the minimum alone ("needs Codex 0.153.4 or newer"), not a range. A Codex
  newer than the newest tested raises nothing; the release-notes analysis judges it, untouched
  here (the breaking 0.177.1 finding is a separate question).
- The Checks line is unchanged and already shared by both rows (SentinelPanel.tsx Checks,
  sentinel-result.ts versionStateOf): Version, Found against Tested, with in range, newer (green:
  its notes were analysed) or untested (amber until they are). The owner's screen showed the green
  newer; kept.
- Upgraders: an open `codex-version:too-new:<v>` finding an earlier version stored in
  sentinel-state.json is dropped at the next start (initSentinel, through SentinelState.retireOpen
  and retiredCodexVersionFindingIds), before any check and whether or not Codex is on; one file
  for beta and stable upgraders alike. A muted or dismissed one keeps its status, and nothing
  raises one again. Written only when one was dropped, so a later start writes nothing.

### Every other reader of too-new, decided from the code

- Launch and use: codexCompatibilityAllowsUse (discovery.ts) allows too-new for sign-in, managed
  launch and the model list; remote-launch.ts refuses only unknown and too-old; Hello Codex and
  launchAccount.ts say nothing for too-new. Kept: no launch is blocked, none warns.
- The closed-account usage read (auth-operations.ts readUsage, sameProven) runs on supported
  only. Kept: it is a protocol read pinned to proven versions that fails closed to the last
  reading, not a launch and not a message; the known-issue entry says a closed account then shows
  its last reading.
- Providers card (providerAccountsStore.ts providerStatus): said "newer than the versions this
  app was tested with; it will still be used", amber. Nothing there to act on (no commands, no
  Check again for too-new). Now "<Codex v> - ready", as supported and as Claude Code.
- Set up Codex (CodexSetupStep.tsx): said the same as a caution row. Nothing to act on. Now
  "Version supported"; the tooNew flag is gone.
- Restart warning (program-update-handlers.ts maxTested, restartControl.ts): the "newer than
  tested" chip beside an update past the newest tested. Kept: the user acts there (Restart
  installs it, or Restart without update), and it is state words only.
- cli-contract.ts: the classification is unchanged; its comment said "warned and allowed, never
  silently called compatible (design 8.4)" and now states the owner's rule. Comment only.
- Conformance tests (tests/wp1/cli-discovery.test.ts, codex-auth-adapter.test.ts, the real-CLI
  conformance) still prove too-new is classified and allowed; unchanged.

### Words

- Feature Guide (app-knowledge.ts): Sentinel says a newer version of either assistant raises
  nothing by itself, the analysis of its release notes judging it, and a Codex older than the app
  supports is a breaking finding. Providers drops "with a note saying so". The known-issues entry
  keeps its workaround and says a newer Codex runs with no notice, as a newer Claude Code does,
  with what Sentinel's version check reads. One line in the 2.1.3-beta.37 changelog entry.

### Tests

- Red first (5c6a77318: 8 failed, 225 passed), green after the change: a newer Codex raises no
  finding (pure and through the real service, its Checks still newer and its row ok); too old
  still raises its high finding with the minimum; a stored open too-new finding is gone after the
  next start, on disk, with Codex on or off; a muted one stays muted and a dismissed one
  dismissed; a later start rewrites nothing. The Providers card and Set up Codex cases moved to
  ready and Version supported.

### ADR-009 (#320)

No security-sensitive path is touched: no IPC or preload, no Conductor MCP server, no PTY argv,
no credential code (cli-contract.ts changes a comment only), no updater, no webPreferences, no
dependency. No adversarial pass is required for this lane.

### Open

- A too-old finding is never closed once Codex is updated past the minimum (nothing retires a
  `codex-version:too-old:<v>` of another version), and Claude Code's minimum findings
  (`minver:`) are not either; none fires for Claude Code today (no manifest entry has a minimum).
  Not changed here.
- docs/USER_GUIDE.md still says a newer Codex "still runs, with a note saying so"; the install
  recipe note (install-recipes.ts) says the version "is checked against the tested range"; the
  program-update-handlers.ts header says the supported range "warns at launch". Not given to
  this lane.
