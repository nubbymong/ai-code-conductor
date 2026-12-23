# ADR-055: Sentinel's analysis findings are warnings, and a change the app proves it handles raises none

- Status: Accepted (2.1.3-beta.39, lane SENT39); amended 22 Dec 2026
  (2.1.3-beta.42, #845)
- Date: 2026-12-15
- Related: ADR-049 (the app's own Codex keys stay on `-c`, on a closed list that
  only shrinks); ADR-009 (the lane's fragment has the note). Numbered 054 because
  ADR-053 is the last ADR on the beta.39 aggregate at this lane's base; the
  number is the next free one at merge.

## Context

On 2.1.3-beta.38 Sentinel's Codex row read "1 breaking" for a finding titled
"CLI configuration overrides restrict...": the analysis of Codex 0.175.0's release
notes, which deprecate `-c` and `--config` and restrict them to legacy
configuration keys. The finding is not a real break. All 19 keys the app passes
with `-c` are on Codex's frozen legacy list (`tests/fixtures/cli-config-routes.json`,
read at four releases), and a real-CLI case in CI loads each launch's set on
Codex 0.177.4 beside a control key that must be refused (CI run 49240226541).
ADR-049 records why they stay on `-c`.

It was still shown for four reasons, each in code. Every finding the analysis
returns was stored as severity high ("breaking"). Nothing closed an analysis
finding: only the version and model checks retire their own, and the load's
cleanup took only info and page-tag leftovers. Mute only dims a finding and
stops it counting. And the row's evidence toggle read Close, which the owner read
as closing the finding; main already takes the status `dismissed`, but no screen
sent it. The prompt also named the legacy list and never said the app's keys are
on it.

## Decision

1. **A change the app is proven to handle raises no finding.** One reviewed list
   in code, `HANDLED_UPSTREAM` (`src/main/sentinel/sentinel-handled.ts`): each
   entry has a stable id (no assistant's name), the assistant, the upstream
   change, the upstream lines exactly as the release notes print them, and its
   proof (a tracked test, the case in it, the record it reads, the ADR, the CI
   run on the newest release). `handledBy(finding)` matches an analysis finding
   of the entry's assistant by its evidence alone, when the evidence is a passage
   of one listed line by the analysis's own quote rule (a trailing author's
   mention and a leading list mark set aside); never by title. A quote that runs
   past the line is not matched. The list is applied when a reply arrives
   (`parseAnalysisReply` drops the finding and returns the entry id; it was
   matched to the notes, so it is not unverified) and at load (an OPEN analysis
   finding becomes dismissed with the entry id as `closedBy`; a muted one stays
   muted). Dismissed, never dropped, so a Re-run never raises the same quote
   again. A guard test fails when an entry's proof is gone, so the proof cannot
   rot silently. The prompt's surface 1 also says the app's `-c` keys are on the
   list and that dropping one of them, or a release that stops taking `-c`, is the
   break; a test checks every `-c` key of the route record is named in it.
2. **An analysis finding is a warning.** The analysis reads release notes alone
   and cannot see what the app depends on, and the model is asked for severe
   breaks only, so every item it returns already claims breaking: that claim is no
   grade to carry. Breaking (severity high) is kept for what the app checks
   itself and so proves: a Codex older than the app supports, and a Claude Code
   below a manifest minimum. At load a stored open or muted analysis finding of
   severity high becomes warn, its status kept (one pass, one write, with the
   handled close); a check's own high is never touched.
3. **Dismiss, and the chevron.** Each finding row gets Dismiss, after Mute, in
   Mute's own style: one press, on the channel and value main already takes (no
   IPC change); no confirm and no undo, since Mute is the reversible one. The
   evidence toggle becomes the row's own chevron (Details), with no word that
   reads as closing the finding. Dismiss is on every row, the app's own checks
   included (the brief's default; the other reading is analysis findings only):
   a dismissed check stays quiet for its id (a Codex version for the too-old
   check; the manifest entry for a Claude Code minimum), which the Feature Guide
   says. The button says Remove for good on hover, moves the focus to a
   neighbour before its row goes, and the head's note says Dismissed. An open
   finding's name is read whole (it wraps).

## Rejected

- **The model's own grade from a closed set.** Another schema field and prompt
  rule to maintain, and the model's judgement is what produced this false
  Breaking.
- **"Check" by default, Breaking for a named surface.** This finding hit surface
  1, session launch, the very surface such a rule would name; and Check would be a
  fourth word beside the closed set Info, Warning and Breaking.
- **Raising the tested Codex version as the fix.** It would not clear this
  finding (a Codex newer than tested raises nothing; this finding is the
  analysis's), and the route record holds four releases in four roles, so a raise
  now would put 0.177.4 in two. The raise lands with the next stable Codex after
  0.177.4, in a lane of its own. `CODEX_MAX_TESTED_VERSION` stays 0.177.1.
- **Reading the list from the network or a file.** Hostile release notes would
  then widen it; the list is code, reviewed like code.

## Consequences

- A real break the analysis finds shows amber, not red, until the app's own
  checks or CI see it. The deterministic checks keep red.
- Residual risk of the list: a real break whose quote is a passage of a listed
  line (an upstream reversal worded like the original) is not raised. The
  concrete case is the highlight line's second sentence, "Use dedicated flags or
  `config.toml` for other settings. (#65357)": generic, and longer than the 16
  characters a quote needs, so a later release that dropped `-c` and reused it,
  with the model quoting only that sentence, would be suppressed. Each entry ties
  to a named CI proof, and the conformance case (the app's own keys loading on the
  newest Codex) fails CI if Codex stopped taking them; its control key expects a
  refusal, and shows the list was really read.
- One repair serves a beta's state file and a stable upgrader's alike (one file).
- The next handled change is one entry and its proof, in one reviewed diff.

## Amendment, 22 December 2026 (2.1.3-beta.42, #845)

Codex 0.179.0 warns at startup about `-c` keys the app passes
(model_reasoning_effort, and approvals_reviewer for a named permissions choice).
The keys still apply, so nothing is broken, and Sentinel said nothing: the prompt
asked for severe breaks only and the list silenced the line. Four rules now read
so:

- The reply holds two lists. A change that breaks is a warning, as above. A
  deprecation of something the app passes or reads that still works is one mild
  finding: severity info, with the app's own note, which says what was read:
  "The release notes call this a deprecation that still works. An update of the
  app moves off it once there is another way."
- A change the app is proven to handle raises no WARNING. The list silences the
  claim that a change breaks, never a mild finding; `handledBy` is asked about
  warnings only, on a reply and at load.
- A warning takes the place of a mild finding of the same passage (its id or its
  quote): what was dismissed or muted was a note, not a break. A dismissed one
  opens again, a muted one stays muted. A note changes no warning but one the
  app closed as handled (closedBy), whose place it takes: the user never chose
  to close that one. One the user dismissed or muted stays as it is.
- A mild finding carries a surface; an info finding with none is a leftover of
  before July 2026 and closes at load, as before.

The list holds a second entry, the line of 0.179.0's startup notice (CI run
50975073687 loads each launch's keys on 0.179.0).
