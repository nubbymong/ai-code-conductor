## 2026-12-15 -- SENT39: Sentinel stops crying wolf (beta.39)

Sentinel no longer calls Codex 0.175.0's restriction of `-c` and `--config` to
legacy keys a break. Branch `fix/b39-sentinel-handled-changes`, base
`53518444c` (the beta.39 aggregate after the hygiene PR 2 and harness
definition PR 1). The owner asked "WHy am i still seeing this" about the Codex
row reading "1 breaking" on 2.1.3-beta.38. ADR-055 has the decision.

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
  CHANGELOG.md. No known-issues line (nothing ships with a workaround). The
  count tip (`tip.sentinel-mark`) is reworded in the review round below. The
  guided tour's cards, README and USER_GUIDE needed nothing (the tested version
  does not move).

### Defaults taken for the three open owner questions

1. Severity of an analysis finding: always Warning; Breaking only from the app's
   own checks. (The other reading: the model grades each finding from a closed
   set; rejected, see ADR-055.)
2. Dismiss: on every finding row, one press, no confirm and no undo (Mute is the
   reversible one). (The other reading: on analysis findings only. The review
   asked for it; the brief's default is kept as the owner's call, and the
   Feature Guide now says that dismissing one of the app's own checks silences
   it for that version. See the review round.)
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

### Review round (one round, new commits on top)

An independent review of the build (spec compliance and UX) found 17 points.
What each became:

- **Ledger rows (MAJOR)**: not done here, by the rule of this round (the
  orchestrator owns `tests/wp1/legacy-codex-ledger.json` and
  `docs/wp1/legacy-codex-manifest.json`; nobody else edits them). Done by the
  orchestrator at the merge; see below.
- **The proof guard (MAJOR)**: it read the case title with `includes`, and the
  conformance test holds those words twice (a comment and the title), so the
  guard stayed green with the case deleted. It now needs an `it(` or `test(` at
  the start of a line whose title starts with the case; a comment, a skipped or
  pending case and a commented-out case are not one. Proved red two ways: the
  in-memory cases fail under the old `includes`, and renaming the real case's
  title fails the guard. The file check is named `exists` (CI's checkout holds
  tracked files only).
- **The service case (MINOR)**: two cases in
  `tests/unit/main/sentinel-codex-service.test.ts` cover how `analyzeUpdates`
  treats a handled finding (nothing stored, the version recorded as checked, no
  unmatched tries, the one log line once; beside another finding of the same
  reply only that one is raised). The log line removed, and a handled finding
  counted as unmatched, each fail both.
- **Focus and a word after Dismiss (MINOR, UX)**: the pressed button goes with
  its row, so the focus moves first, as Use moves it to Re-run: to the next
  finding's Dismiss, else the previous one's, else the assistant's row (only
  when the press is on the focused button). The head's note says Dismissed, or
  Not dismissed when the call fails, as Copy says Copied.
- **The prompt key check (NIT)**: it read the whole prompt, where
  `windows.sandbox` is named again further on; it now cuts out the sentence
  about `-c` first. The mutant that drops the key from that sentence fails it.
- **One list-mark rule (NIT)**: the quote check's helper is exported as
  `withoutListMark` and `handledBy` uses it; the cases pin every mark (dash,
  asterisk, plus, heading) and a helper that strips nothing fails six. A mark
  inside quotation marks stays, so that quote is not matched and stays a finding
  (it fails safe).
- **Severity of a closed finding (NIT)**: the handled close now also sets
  warn, so no analysis finding is left stored as breaking; the e2e reads it back.
- **The name cut to about 24 characters (MAJOR, UX)**: while a finding's details
  are open its name wraps and its line grows (`.sen-find[data-open]`), the same
  rule the evidence follows ("read whole"); closed, it stays one cut line. Taken
  instead of moving Dismiss into the details: the brief's row (dot, name, Mute,
  Dismiss, chevron) stays. A press on the name opens the details too (a pointer
  convenience; the chevron stays the one keyboard control), unless the press ends
  a text selection.
- **Dismiss on the app's own checks (MINOR, UX)**: kept on every row, as the
  brief's owner-question default says ("each finding row gets Dismiss"); the
  other reading (analysis findings only) is the owner's to switch. As the review
  asked for that case, the Feature Guide says that dismissing one of the app's
  own checks, such as a Codex older than the app supports, silences it for that
  version (the id of a version check holds the Codex version; a Claude Code
  minimum's holds the manifest entry, so it stays quiet below that floor).
- **Screen reader (MINOR, UX)**: a finding row is a group named by its title, so
  Mute, Dismiss and Details read with the finding they act on.
- **Dismiss is for good (MINOR, UX)**: the button's tip says Remove for good; the
  Feature Guide and the changelog say Re-run does not bring it back and Mute can
  be undone.
- **Busy rows (NIT, UX)**: while an assistant is checking, its dimmed findings
  are inert, so the keyboard cannot dismiss a row drawn as off.
- **The open state in a shot (NIT, UX)**: the Snap spec opens one finding before
  the existing dismissed shot (no new shot, so the shot and test counts hold)
  and reads the name's wrapping closed and open.
- **The count tip (NIT, UX)**: `tip.sentinel-mark` said red is for findings "in
  that assistant's new version"; a new version's analysis gives amber and red
  comes from the app's own checks. Reworded. `src/renderer/tips-library.ts`,
  `src/renderer/components/sentinel/sentinelCss.ts` and
  `src/main/sentinel/sentinel-quote.ts` are outside the brief's first list; each
  was touched for the reason above.
- **ADR-009 wording (NIT)**: the residual case is named (below) and the control
  key is no longer called the thing that fails.

### Done at the merge (the orchestrator's)

- The legacy Codex ledger and manifest. This lane did not edit them; the gate
  (`tests/wp1/legacy-codex-gate.test.ts`) read, at the lane tip `0a55a451c`, three
  lines and no other: `UNMATCHED src/main/sentinel/sentinel-handled.ts [P14]`,
  `UNMATCHED tests/unit/main/sentinel-handled.test.ts [P13]` and the manifest
  digest drift those two files cause. Two 'added' rows now sit in
  `tests/wp1/legacy-codex-ledger.json`, next to the other Sentinel rows (an
  'added' row is accepted in the candidate phase). The bare
  `node scripts/wp1/legacy-codex-manifest.mjs` only prints its usage: the rebind is
  `--write docs/wp1/legacy-codex-manifest.json` (the manifest alone), then
  `--skeleton tests/wp1/legacy-codex-ledger.json` (the ledger's own digest and
  head; 0 undecided, 0 new, 0 dropped), then `--check ... --phase candidate`, which
  says the ledger is complete (1286 matched paths). Always the candidate phase:
  the default one prints a stale line for each retired delete row. It was done
  on the lane branch before the merge (commit `c3a5bbee7`), so the lane's own CI
  could go green. The e2e spec, the leftover-log test and the overlay test name
  no assistant (ids are built from `SENTINEL_PROVIDERS`).
- The ADR's number. 054 was taken on the aggregate by the container ADR; this
  lane's ADR is ADR-055 (file name, heading and the two references above).
- The changelog. The aggregate already had a 2.1.3-beta.39 entry; the lane's two
  lines (a fix and an improvement) are appended to its changes, and
  `CHANGELOG.md` is regenerated from it.

### The recheck's four NITs, folded at the merge

Each red before it was fixed (a test commit, then the fix commit).

- **The count tip's cause (NIT)**: `tip.sentinel-mark` said amber means "what the
  analysis of a new version finds"; the model checks raise amber warnings too
  (one is a model the app cannot run). It now says amber is for warnings, and
  `tests/unit/shared/app-knowledge.test.ts` holds that.
- **Focus lost when a check starts (NIT)**: the findings go inert while their
  assistant checks, and Chromium drops the focus of a control inside to the
  page, which ends Escape. A layout effect on the row's busy state hands the
  focus to the assistant's row first, only when a finding control holds it
  (Dismiss, Mute and the chevron are each pinned; a focus on Re-run stays).
- **Focus after a refused Dismiss (NIT)**: the focus has already moved to the
  neighbour's Dismiss when main refuses, so a press of Enter again would dismiss
  the neighbour, which cannot be undone. `dismiss` now hands back whether main
  took it, and a refused one puts the focus back on its own Dismiss, only if the
  focus is still on the neighbour it moved to.
- **Two test gaps (NIT)**: the focus case now pushes the snapshot without the
  dismissed finding after each press, so it proves the focus survives the
  re-render (keying the rows by position instead of by id turns it red); and
  `caseIsTitled` blanks block comments first (lines kept), so a case commented
  out in a block comment that opens at the start of a line is not a proof. A `/*`
  inside a string is read as the start of a comment, which can make the guard
  refuse a real proof or, in a contrived case (a later line comment that holds
  the end mark, right before a commented-out case), accept a commented-out one.

### CI

Three dispatches of `ci.yml` on the lane branch, none re-run.

- Run 49499071199 at `bdee2506c` (`windows_tests`, `snap_e2e`,
  `codex_rc_version=0.177.4`): the Codex CLI rc legs green on Windows, macOS and
  Linux (each: `-c entries of ...: exit 0; nothing on stderr` for the three
  launch sets, and the control `-c ccc_not_a_legacy_field=1 (on no legacy list):
  exit 1` with Codex's "unknown configuration field" words), so the `-c` fact the
  entry rests on holds at this tip as well as at 49240226541, which the entry
  keeps citing. Snap e2e green: the Sentinel spec read, before it took over,
  `handled-at-start [{"id":"codex-update:0.177.4:e2e0handled1","status":"dismissed",
  "severity":"high","closedBy":"config-overrides-legacy-keys"}]` (the seeded
  beta-stored finding, closed by the app's own start). Red: Test part 1 of 4 (the
  new guard suite imported child_process, which the host-quarantine header guard
  reads as a suite that starts processes) and Test part 4 of 4 (the legacy ledger
  gate, below).
- Run 49502405746 at `79b7e7252` (`windows_tests`): the guard suite starts no
  process now, so part 1 is green on both Windows runners; parts 2 and 3 green;
  part 4 is red on the legacy ledger gate alone (577 of 584 files passed, the two
  failed tests being the gate's), as it is on every lane that adds a file naming
  the second assistant until the orchestrator's rows land.
- Run 49523500313 at `c3a5bbee7` (`windows_tests`, `remote_helper_e2e`,
  `snap_e2e`), the tip with the two ledger rows: green on every job, part 4 of
  4 included.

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
(an upstream reversal worded like the original). The concrete case: the highlight
line's second sentence, "Use dedicated flags or `config.toml` for other
settings. (#65357)", is generic and longer than the 16 characters a quote needs;
a later release that dropped `-c` and reused that sentence, with the model
quoting only it, would be suppressed. The guard ties each entry to a named CI
proof, and the conformance case (the app's own keys loading on the newest Codex)
fails CI if Codex stopped taking them; the control key expects a refusal and is
the check that the list was really read. Also: an analysis finding no longer shows red, so a real break the
analysis finds is amber until the app's own checks or CI see it. SSH statusline
blast radius: none of its files is edited.
