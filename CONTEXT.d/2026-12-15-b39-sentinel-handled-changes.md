## 2026-12-15 -- SENT39: Sentinel stops crying wolf (beta.39)

Sentinel no longer calls Codex 0.175.0's restriction of `-c` and `--config` to
legacy keys a break. Branch `fix/b39-sentinel-handled-changes`, base
`53518444c` (the beta.39 aggregate after the hygiene PR 2 and harness
definition PR 1). The owner asked "WHy am i still seeing this" about the Codex
row reading "1 breaking" on 2.1.3-beta.38. ADR-054 has the decision.

### What changed

- A reviewed list in code, `HANDLED_UPSTREAM`
  (`src/main/sentinel/sentinel-handled.ts`), of upstream changes the app is
  proven to handle: id (no assistant's name), assistant, upstream change, the
  upstream lines exactly as the notes print them, and the proof (a tracked
  test, the case in it, the record it reads, the ADR, the CI run). One entry,
  `config-overrides-legacy-keys` (openai/codex #65357, 0.175.0). `handledBy`
  matches an analysis finding of the entry's assistant by its EVIDENCE alone
  (never the title): a passage of one listed line by the analysis's own quote
  rule, a trailing author's mention and a leading list mark set aside. A quote
  that runs past the line stays a finding. A guard test
  (`tests/unit/main/sentinel-handled.test.ts`) fails when an entry's proof file,
  case title, record or ADR is gone.
- When a reply arrives (`parseAnalysisReply`) a matched finding is not raised;
  the entry ids come back as `handled`, and a handled finding is not
  unverified. `analyzeUpdates` logs `[sentinel] not raised: N finding(s) of a
  change the app handles (<ids>)`.
- At load (`SentinelState.repairAtLoad`, one pass with the leftover close, one
  write, only when something changed) an OPEN matched analysis finding becomes
  dismissed with `closedBy` set to the entry id; a muted one stays muted; the
  closed one still stands for its quote (`analysisFindingKey`), so a Re-run never
  raises it again. `initSentinel` logs `[sentinel] closed N finding(s) of a
  change the app handles (<ids>)` once.
- Severity: every analysis finding is stored as `warn`; `high` (Breaking) is kept
  for the app's own checks (a Codex older than supported, a Claude Code below a
  manifest minimum). At load a stored open or muted analysis finding of
  severity high becomes warn, its status kept, in the same pass and write.
- The Codex prompt's surface 1 says the app's `-c` keys are on the list Codex
  still takes and that CI proves each loads, so the deprecation is not a break;
  a release that drops one of them from the list, or stops taking `-c`, is. A
  test reads `tests/fixtures/cli-config-routes.json` and checks every `-c` key
  is named in the prompt, exactly or under a prefix ending in `.*`. The prompt is
  still ASCII and under 4,000 characters; the Claude Code prompt is unchanged.
- The finding row: severity dot, name, Mute, Dismiss, chevron. Dismiss is one
  press on `setStatus(id, 'dismissed')`, a channel and value main already takes
  (no IPC, preload or main change); a dismissed finding leaves the list and the
  count and stays in the file. The evidence toggle is the row's own chevron
  (`svc-exp`, labelled Details, turning at aria-expanded): no word reads Close.
- Surfaces: Feature Guide (the Sentinel reference), the tour step, and the
  2.1.3-beta.39 changelog entry (a fix line and an improvement line) with
  CHANGELOG.md. No known-issues line (nothing ships with a workaround). Tips,
  the guided tour's cards, README and USER_GUIDE needed nothing (red for
  breaking and amber for warnings are still true; the tested version does not
  move).

### Defaults taken for the three open owner questions

1. Severity of an analysis finding: always Warning; Breaking only from the app's
   own checks. (The other reading: the model grades each finding from a closed
   set; rejected, see ADR-054.)
2. Dismiss: on every finding row, one press, no confirm and no undo (Mute is the
   reversible one). (The other reading: on analysis findings only.)
3. The tested Codex version stays 0.177.1.

### The tested version, why it waits

`CODEX_MAX_TESTED_VERSION` stays 0.177.1. The proof for 0.177.4 exists (CI run
49240226541, the Codex CLI rc legs green on Windows, macOS and Linux), but the
b38 Codex parity lane recorded why the raise waits (its fragment, Step 1.9): the
`-c` route record holds four releases in four roles and its test requires the
max-tested role to be the constant; 0.177.4 fills the newest-published role, and
on 15 Dec 2026 it is still the newest stable Codex (0.178 and 0.179 are alphas),
so a raise now puts one release in two roles. The raise lands with the next
stable Codex after 0.177.4, in a lane of its own. It would not clear this finding
anyway: a Codex newer than tested raises nothing; this finding is the analysis's.

### Changed on the way

- The beta.38 changelog case in `tests/unit/shared/app-knowledge.test.ts` read
  `changelog[0]`, the entry at the top; it now finds the beta.38 entry by its
  version, so writing the next release's entry does not break it.
- A leading list mark of a quote is set aside by `handledBy` (a partial quote
  that starts at the "- " of a notes line): its own red and green commits.
- Two cases of `tests/unit/sentinel-state.test.ts` that held an analysis finding
  stored as breaking now hold it as the regrade rules say.
- `src/shared/sentinel-result.ts` has a comment that says "an earlier update's
  break"; it is not in this lane's files and was left (the words are the
  analysis's own, and the code beside it does not depend on them).

### Owed to the orchestrator

- The legacy Codex ledger and manifest are the orchestrator's, so this lane did
  not edit them. The gate (`tests/wp1/legacy-codex-gate.test.ts`) reads, at this
  tip, and no other line: `UNMATCHED (no ledger entry):
  src/main/sentinel/sentinel-handled.ts [P14]` and
  `tests/unit/main/sentinel-handled.test.ts [P13]`, with the manifest digest
  drift those two files cause. Two 'added' rows in
  `tests/wp1/legacy-codex-ledger.json` and `node
  scripts/wp1/legacy-codex-manifest.mjs` on the merged tip clear it. The e2e
  spec, the leftover-log test and the overlay test name no assistant (ids are
  built from `SENTINEL_PROVIDERS`).
- The ADR's number (054) is the next free one on this lane's base; renumber at
  merge if another lane took it.

### CI

See the lane's report for the dispatch (`ci.yml` with `windows_tests`,
`snap_e2e` and `codex_rc_version=0.177.4`): the rc leg re-proves, at this tip,
the `-c` fact the handled entry rests on. The entry keeps citing run
49240226541.

### ADR-009 note (for the one pre-stable round)

ADR-009 paths touched: none. No IPC handler or channel, no preload, no Conductor
MCP server, no PTY argument, no credential or keychain code, no updater path, no
`webPreferences`, no dependency bump. The renderer sends `dismissed` on
`SENTINEL_SET_STATUS`, a value main already takes. The analysis run's argv, env
and notes fence are unchanged; only the surface text outside the fence changed.

One note for the round: `HANDLED_UPSTREAM` is a suppression list. A finding is
not raised, and an open one is closed at load, when its quote is a passage of a
listed upstream line for its assistant. Hostile release notes cannot widen it:
the lines live in code, nothing is read from the network or a file, and the match
is containment within them, after the analysis's own quote check against the
notes sent. Residual risk: a real break whose quote is a passage of a listed line
(an upstream reversal worded like the original). The guard ties each entry to a
named CI proof, and the conformance case's control key fails CI if Codex stopped
taking `-c`. Also: an analysis finding no longer shows red, so a real break the
analysis finds is amber until the app's own checks or CI see it. SSH statusline
blast radius: none of its files is edited.
