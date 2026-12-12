## 2026-12-11 -- beta.36 lane SVB, PR 1: usage on click in the Services overlay (Services and Sentinel v4)

Lane SVB (branch feat/b36-services-sentinel-v4, base a8cad29fa). The owner
approved the Services and Sentinel mockup v4 with no notes ("Approved v1,
canvas 2db7e0ab91292cecba6c3577", 2026-12-11). This is PR 1 of the brief: the
Services usage reads (parts 1, 2 and 3) and their share of the user-facing
surfaces (part 6). PR 2, the Sentinel panel in the Services place and format
(parts 4 and 5), is the next lane's. The decision is ADR-038.

### What was built

- **Helper 0.4.0, capability `usage`** (helper/src/usage.rs): offered last
  in the holder hello, asked for in the ack. `usage.read {t, id}` is answered
  by `usage.report {t, re, at, own: {cpu_us, rss}, session: {cpu_us, rss,
  procs}}`, measured only when asked (no timer, no state between reads).
  Windows reads the session's job accounting; Linux walks /proc for the
  session's process session; macOS lists pids and reads each one's task
  info. At most 512 bytes (194 at the largest figures), numbers only, the
  walk capped at 256 processes and 32768 entries. A figure the system did
  not give is null. Frozen in docs/remote/helper-protocol.md section 15 and
  helper/fixtures (frames.json, limits.json, hello.json).
- **Main** (src/main/services/app-usage.ts, src/main/helper-usage.ts): the
  app's own read (getAppMetrics twice, 400 ms apart: main = Browser and
  Utility, window = Tab, GPU) and a machine's read (every usage-acked holder
  link of that machine, all at once, twice, 400 ms apart, under one 3 s
  deadline). Two invoke-only channels, serviceHealth:appUsage and
  serviceHealth:machineUsage (one string, capped at 128 in preload and
  checked again in main). HolderConnection acks `usage` and gains
  readUsage(), refused on a link that did not ack it.
- **Renderer** (ConductorServicesPanel.tsx, services/UsageBlock.tsx,
  services/useUsageRead.ts, servicesModel.ts, ServicesParts.tsx,
  servicesCss.ts): in Advanced, the App head's chevron (its whole line) and
  one after each machine card's name; one read per open, figures and time
  together; a card's stats line led by Helper; the sections scroll under the
  head with a fade at the foot, bounded 160 to 866 px as the page's fit
  bounds it; an opened read is brought into view once, on its fold's own
  transition end (at once under reduced motion), not before the block has
  grown; the panel reads its layout when the reads, cards, services or view
  change, on a scroll, a resize and a section's resize, never on every
  render; v3's pixel fixes (panel 8 px under the title bar, the state pill's
  own wrapper with the word in its own span, the note's 10 px check before
  its words and its ellipsis, the chevrons' focus rings). Ids are unique: two
  machines whose names slug the same get -2, -3 after the first.
- **Surfaces:** changelog 2.1.3-beta.36 (and CHANGELOG.md), the Feature
  Guide's Services entry and two known issues (a pre-0.4.0 helper's dashes;
  the console host and setsid processes in no figure), the Services tip, the
  Settings training step, docs/USER_GUIDE.md. The Machines step's pointer
  (training-steps.ts, Services -> Session helpers) needed nothing.

### Decisions and deviations

- The report carries `re` (the read's id), as every other reply does, not
  the brief's `id`.
- A machine read asks one link per holder (session id and start time), a
  usage-acked link first, so a holder with two links is counted once.
- Main reports each session by the holder's session id; the renderer names
  it as the sidebar does (This computer: the held sessions' tab ids; a
  machine: each remote tab's helper id, the SHA-256 main makes, worked out in
  the window). A partner terminal reads as its tab's name and "terminal"; a
  holder no tab names reads Session.
- Owner-question defaults used: Q5 (a session with an older helper or no
  link is a line of dashes, totals add what answered, the chevron stays on,
  a known-issues entry); Q8 (the helper goes to 0.4.0); Q9 (the 10 s health
  ask is left as it is).
- The note's tick is drawn for a note that worked only. The page draws one
  tick (its notes are all successes); the build also says Not copied, Not
  opened and Not restarted, and a green check on a refusal would be wrong, so
  a refusal has none (padding 0 9px, the page's 7px only with a tick). The
  words stay while the note fades, so the tick is never left over empty
  words.
- The helper-id derivation of a remote tab is still written twice (main's
  remoteSessionId in src/main/remote-helper/session.ts and the renderer's
  WebCrypto copy in useUsageRead.ts): session.ts is outside this lane's list,
  and tests/unit/renderer/services-usage.test.tsx pins the two to the same
  bytes and to main's source text, so a change on one side is red. The cache
  of the renderer's copy now drops a tab that is gone.
- A Windows job process the holder cannot open or read while it runs (an
  elevated one) makes that session's memory and count null, never the sum of
  the rest (helper/src/usage.rs, protocol section 15). Unit-pinned as source
  text and by the Helper legs' compile and live read only: no Windows job in
  CI holds an elevated process.
- Files outside the lane's list, each for a reason:
  - .github/workflows/ci.yml: the two steps that run the new Snap spec and
    fail a retried or flaky run, the job timeouts (70/102/102 raised to
    76/108/108 for the spec's slots), the dispatch input's text and the
    comment on what the job uploads.
  - helper/src/holder.rs: the holder answers usage.read (it only tries the
    terminal's lock, never waits on it); helper/src/lib.rs: the module's
    declaration; helper/Cargo.lock: follows the 0.4.0 bump in Cargo.toml.
  - helper/tests/fixtures.rs, health.rs, hooks.rs and unsafe_notes.rs: the
    offered-capabilities order and the unsafe-note check now include usage;
    helper/tests/usage.rs is the new integration test (a real holder, a real
    grandchild).
  - tests/unit/scripts/helper-status-line.test.ts: its helper version and
    capability pins moved with 0.4.0; tests/unit/scripts/helper-usage-line.test.ts
    is the new contract pin of the Rust and the shared contract.
  - tests/unit/remote-helper/no-electron-import.test.ts: the live device check
    imports the new module and the plain-Node import pin lists it;
    tests/live/remote-helper-device.live.ts reads a real machine's usage;
    tests/e2e/remote-app-machine.spec.ts (S1) presses both chevrons over a
    real helper, the one e2e with real held sessions.
  - tests/unit/scripts/snap-e2e-job.test.ts counts the new spec's slots (76,
    108 and 108 minutes) and its shots; tests/unit/main/session-helper-connection-usage.test.ts
    and tests/unit/services/service-health-handlers.test.ts are the new tests
    of the connection's usage flag and the two handlers.
  - tests/unit/renderer/beta34-release-copy.test.ts pinned beta.34 as the top
    changelog entry; with beta.36 on top it pins the order only, as the
    beta.33 test does.

### Security-sensitive touches (for the round before stable, planning #320)

Betas skip the ADR-009 pass; these are the touches that round must attack:

1. Two new IPC channels, serviceHealth:appUsage (no argument) and
   serviceHealth:machineUsage (one string: a machine key, capped and checked;
   an unknown key answers empty and sends nothing).
2. A new helper protocol capability, `usage`: a new request a connected app
   can make of a holder, refused unless acked, its report bounded and
   numbers only.
3. The helper's process walk: /proc reads on Linux, proc_listallpids and
   proc_pidinfo on macOS, job accounting and process memory on Windows (new
   unsafe FFI, each site with its SAFETY note, held by
   helper/tests/unsafe_notes.rs).

### Review round (2026-12-11)

An independent review of the build (head 64e236961) found 14 items: 13 fixed
in new commits on top (each code fix with a test that goes red without it; the
Rust rule pinned as source text and by the Helper legs' compile, with no Rust
mutant; the ADR and fragment wordings untested; the second helper-usage test
is extra coverage that passes on the old code too), and 1 (D1 START) analysed
with no code change:

- A machine read was all or nothing: the first reads of every holder waited
  together and the second reads started after, so one silent holder let the
  3 s deadline pass with no second read sent and blanked the whole machine.
  Each holder now reads, waits its own 400 ms and reads again on its own
  chain, the chains side by side under the one deadline; only a holder that
  did not answer both reads in time is unread, the totals add what answered.
- The notice's tick, the 160 to 866 px bound of the sections' room, the card
  chevrons' focus ring (1 px out, the App head's 3 px in) and the pill's word
  span (.svc-st-w) now match the approved page; unit pins on each of the v3
  pixels (the 8 px top, the pill's wrapper and span, the note's tick and
  ellipsis) in conductor-services-panel.test.tsx.
- Tests the brief lists as extended and this lane left alone in this round,
  each for a reason: services-overlay.test.tsx, services-view-setting.test.tsx and
  latest-helper-cards.test.tsx test the cards, the views and the setting,
  none of which changed (the pill's new wrapper and word span keep its text,
  so they stayed green unchanged; round 2 below did change
  services-overlay.test.tsx); helper-health.test.ts tests the collector,
  which this lane does not touch. The new reads and the v3 pixels are pinned
  in services-usage.test.tsx and conductor-services-panel.test.tsx.
- The known issue for a session with no tab open in the window (a line of
  dashes) was missing from the Feature Guide; added with its workaround, and
  the user guide's line names it.
- Ids and test ids are unique when two machines' names slug the same.
- The panel read its layout on every render; it reads it on a change.
- The helper-id cache drops a tab that is gone; the design's stand-in name is
  out of a source comment.
- A Windows job member the holder cannot read makes the memory null.
- ADR-038's two wordings; the e2e's sessions now carry tab ids and identity
  colours, and one shot has the title bar's AICC group above the panel, the
  8 px gap measured.
- The Snap e2e job's D1 START (snap-windows.spec.ts) failed in two of the
  build's four dispatches; see the proof below. No code change: it runs
  before this lane's steps and on a path this lane does not touch.

### Review round 2 (2026-12-11)

The recheck of the fixes (two NITs), the ADR number, and the Fable review of
the real shots (one MAJOR, three MINOR, four NITs). New commits on top; each
code change has a test that goes red without it (mutants run, each red),
except where a line says otherwise.

- Recheck NIT 1: a second identical note (Copied after a faded Copied) was
  the same text, so the status region said nothing; each note now keys its
  words with a sequence number, a new text node every time.
- Recheck NIT 2: the Review round paragraph above is reworded to say 13 fixed
  and 1 analysed, and what each kind of fix is held by.
- ADR number: beta.35 ships first and holds ADR-037 (the Windows
  sandbox), so this lane's decision is ADR-038 (file renamed, title and the
  two references changed; no other ADR touched).
- UX MAJOR, the opened machine read was cut off in a short window: the block
  opened with two group totals and the session lines came when the answer
  landed, after the one reveal. While the read is under way the block now
  lists the sessions the app already knows there (This computer's held
  sessions; a machine's remote tabs and their partner terminals), named and
  coloured, empty cells, and the answer fills the same lines in place. If the
  answer changes how many lines there are, the read is shown once more, only
  when its card then ends below the box and not before its first reveal. The
  Snap stand-in answers after 500 ms and checks the card is whole in the box;
  S1 checks the card is inside the box before its usage shot.
- UX MINOR, the app's read under the App head: drawn as a card of its section
  (the tray's surface and line, radius 9, padding 3 and 5, the top highlight,
  its head at the section's own top); the Snap spec compares its colours and
  radius with the tray's.
- UX MINOR, a black band between the columns: the panel's scrollbar tracks
  (panel, sections, event log, tables) are transparent as on the page.
- UX MINOR, the Session header cell of the PTY and Watchdog tables was 11 px
  and bright: the header rule names it, after the row rule (carried since
  beta.32).
- UX NIT, one terminal had two names: the PTY and Watchdog lists now name a
  partner terminal as Usage does (its tab's name and "terminal"), from one
  function (terminalName in servicesModel.ts).
- UX NIT, the panel stood 15 px short in a short window: its height is 100vh
  less 49 and its sections' room 100vh less 103 (12 px clear of the foot, as
  the design's fit() leaves it). The sideways rule (the panel moves left by what
  the window lacks) is carried from beta.32 and is left to the orchestrator.
- UX NIT, nothing snaps on the Simple and Advanced switch: the chevrons, the
  Helper word and the usage blocks are always mounted and the panel's styles
  ease them with the view; out of sight, room, focus and press in Simple. A
  shut block keeps what it showed while it eases away. This changed
  services-overlay.test.tsx (its parts() helper skips the Helper word and one
  text pin reads the line without it), services-usage.test.tsx and the two
  e2e specs (they count what is in sight in Simple).
- UX NIT, three carried colours (a hot figure yellow, "reachable" green,
  section labels text-secondary): not changed. They have been in since
  beta.32, outside this lane's diff, and the Services v3 record (owner
  2026-12-08, R2: colour on the states, charts and times, not grey) can
  account for the first two; the third is a token the eye cannot tell apart.
  The orchestrator's call.

### Review round 3 (2026-12-11)

The recheck of round 2 found two MINORs; new commits on top, one line each.

- MINOR 1, a phantom partner line: the list of lines a machine's read shows
  while it is under way named "<tab> terminal" for every remote tab, but a
  partner terminal starts only when the user first opens it (App mounts it
  lazily), so a tab whose partner was never opened showed a line for a
  terminal that does not run, and the line vanished with the answer. A partner
  line is now listed only when the renderer's record of started terminals
  (ptyTracker's hasSpawned, set at the spawn and cleared at an exit or a close;
  the integrity snapshot would lag, it comes from throttled reports) holds it.
  The partner is still named when the helper's answer lists it. Two tests are
  red without it (a partner never opened, a partner that has ended); three
  mutants run, each red (the old rule: 2 failed; no partner line ever: 3
  failed; naming gated on the record: 1 failed). Held back: the record is read
  at each render and is not a subscription, so a partner opened while a read
  is under way is listed from the next render, and the answer lists it anyway.
- MINOR 2, run 48871428966 red outside the lane: Test part 1 on windows-2025
  ended two cases of tests/unit/main/secret-ref-shell-parse.test.ts at the 30 s
  default (44.6 s and 64.2 s); the file took 152.6 s against 13.3 s in run
  48860145919 (bfffa72bb), every shell-starting file in the job was slower
  (session-folder-real-shell 448.3 s against 368.0 s, launcher-lookup-powershell
  148.3 s against 122.1 s, user-args-powershell 95.0 s against 64.8 s), and the
  same part passed on windows-11-arm. The lane does not touch the file. Its
  cases start a real shell per runnable shell (two on Windows), each start
  bounded at 60 s, so a case may spend 120 s inside its own bounds; the cases
  and the probe now have that plus 30 s (vi.setConfig, as the owner-only folders
  suite on the beta.35 line gives its cases room), the bound of each start and
  the assertions unchanged. Not run here: the file is host-quarantined (CI
  only), so there is no mutant for it; the typecheck covers the new config.
  vitest.config.ts is not touched: its note on this file's arm64 cases stays as
  it is.
- Commit 859e3d4d4's header is 155 characters, over commitlint's 120. It is
  already pushed, so history is not rewritten; only the pull request title is
  checked in CI and the beta pull request is squashed. Every commit of this
  round has a header under 100.
- Security-sensitive paths: none touched in this round (one renderer file, one
  renderer test and one quarantined main-side test).
- Local guards: the one known red of this PC (installer-branding-guard,
  expected 26.15.3 to be 26.18.0, the shared install predates DEP); all else
  green. The run of this round's tip is in the lane's return.

### Proof so far

Dispatches of ci.yml on this branch (a push starts nothing; no job was ever
re-run):

- 48834475458 (23111d42f, helper only): every Helper leg green (Windows x64
  and arm64, Linux x64 and arm64, macOS arm64 and x64 under Rosetta); each
  printed a real report before and after a grandchild (procs 1 then 2,
  session memory up).
- 48840808924 (e36579bf1): all remote legs green (S1 with both reads);
  Snap e2e red on this lane's test 3, where main's live service updates
  overwrote the stand-in helper row (fixed in 6747b3007); Test part 2 on
  Windows arm64 red in two files outside the lane, green in the next runs.
- 48845091777 (6747b3007): all green but Snap e2e, where test 4 caught a real
  bug: opening a read scrolled about 25 px early because the scroll ran
  before the block had grown (fixed in 68c47e1f3, on the fold's own
  transition end).
- 48847597876 (68c47e1f3): remote legs green; Snap e2e red on D1 START
  (snap-windows.spec.ts) and on this lane's test 4 (it looked for the fade
  without scrolling to the top first; fixed in 64e236961); Test part 2 on
  Windows x64 red in tests/unit/main/insights-run-terminal.test.ts, outside
  the lane, green in runs 2 and 4.
- 48849160117 (64e236961): 29 jobs green; Snap e2e red on D1 START only, all
  five of this lane's tests passing in that job.
- 48857682400 (a483b7453, helper only): the Windows job-member rule compiled
  and ran on every Helper leg.
- 48860145919 (bfffa72bb): every job green, attempt 1.
- 48871428966 (d32edf1ae): every job green but Test part 1 on windows-2025
  (secret-ref-shell-parse, review round 3 above); not re-run.

D1 START, read from the run's own files: the Claude Code tab sits at the
PowerShell 5.1 banner for 31 s and the stand-in never launches. The step
that runs the spec is the Snap step, first in the job, before every step of
this lane, and the Services panel mounts only once it is opened, so the
failing path is not on this lane's code. Its main lines in the two red runs
show a slow runner (main loop stalled 1767 ms and taskkill took 1072 ms to
start in run 48849160117; taskkill 776 ms in 48847597876), none in the green
run 48845091777. The spec's own header names this class (planning #513). The
spec has not failed at D1 in the 32 earlier Snap dispatches of the last two
days on other branches (one red there, a press on a slow runner).

Unit: the helper-usage line pins, the main reads (grouping, two reads, each
holder on its own chain, the shared answer, no timer left, the deadline, an
unknown key, the collector untouched, the preload's two functions), the
renderer (services-usage, conductor-services-panel), the known issues.

## 2026-12-11 -- beta.36 lane SVS, PR 2: Sentinel in the Services place and format (Services and Sentinel v4)

Lane SVS (branch feat/b36-sentinel-v4, on PR 1 at 5ef6b0d14). The owner
approved the Services and Sentinel mockup v4 with no notes ("Approved v1,
canvas 2db7e0ab91292cecba6c3577", 2026-12-11; the ask: "We should probably
uplift the sentinel UX as well to align with services location/format").
This is PR 2 of the brief: Sentinel's main side (part 4), its overlay
(part 5) and their share of the user-facing surfaces (part 6). The decision
is ADR-039.

### What was built

- **Main** (src/main/sentinel/index.ts, sentinel-state.ts,
  sentinel-analysis.ts, sentinel-account.ts; shared/sentinel-types.ts,
  shared/sentinel-result.ts, shared/sentinel-account-pick.ts): one record for
  each assistant (versions, models, checked at, running, why it could not
  run, the account it ran on and whether Auto picked it); each assistant
  checked on its own account, unset meaning Auto (least weekly used of the
  usable accounts; the primary only on a Mac for Claude Code), a check that
  stops for its account under Auto retried once on the next pick;
  `rerun(harness?)`; `setStatus(id, 'open')` for Unmute.
- **Renderer**: the Services frame shared (services/useOverlayFrame.ts);
  sentinel/SentinelPanel.tsx rewritten as the overlay (one row for each
  assistant in use; why, Use <account>, findings with Mute and Open, Checks,
  the account line), sentinelCss.ts, sentinelAccounts.ts (the Switch
  account parts over the Accounts page's lines, read only while open),
  HarnessMark.tsx (the count on an assistant's group), SentinelDot.tsx (dot
  only, toggles the overlay), sentinelStore.ts (a mirror; never opens),
  TitleBar.tsx (mounts the overlay beside Services, one open at a time),
  App.tsx (the modal mount removed), SettingsPage.tsx (Enable Sentinel and
  one Account select for each assistant in use, Auto first),
  TransparencyStep.tsx and sentinel-report-text.ts (the report a section for
  each assistant, the open row first; the last check's note at its end).
- **Surfaces**: changelog 2.1.3-beta.36 (highlight, one warning line that
  unset now means Auto, five changes) and CHANGELOG.md; app-knowledge
  Sentinel entry and its known issue; tips (tip.sentinel rewritten, the new
  tip.sentinel-mark; the Ask Conductor tip no longer says Sentinel follows
  it); the training Sentinel card (rows, marks, an Account for each; the stale
  Apply lines dropped, the panel had no apply flow since beta.30); README.
  docs/USER_GUIDE.md needed nothing: its two Sentinel mentions (turning a
  provider off; the pointer to the README) still hold.

### Owner questions, answered by the brief's defaults

- Q1 each assistant on its own account: yes. Q2 Claude Code's Tested is the
  highest version checked. Q3 Use <account> only for an account reason (a
  limit, signed out, inactive), on a set account; never on Auto, nor on a
  check Auto ran. Q4 an assistant with no group in the title bar (its service
  status not read) has no mark; no new place is made for it. Q5 and Q8 PR 1's
  (the frame, helper 0.4.0). Q6 a finding that reaches nothing here is
  neither listed nor counted; it stays in the copied report under "Not
  reaching this setup". Q7 Models says "N new". Q9 the 10 s ask is
  untouched. Q10 Auto-open is removed, unset means Auto, one changelog
  warning line.

### Decisions and deviations

- An info finding is listed (and counted as info) when it would reach this
  setup as a warning; it raises no mark and keeps the dot green.
- The Codex account that must be confirmed at each launch maps to Check
  failed (no offer): it is not one of the account reasons.
- The overlay no longer shows the last check's sentences (lastAnalysisError,
  lastAnalysisNote); the copied report ends with each as "Note:".
- Files outside the brief's list, each needed by a guard: the provider-name
  ceilings (tests/wp1/provider-name-ceilings.json and the ratchet's TOTAL:
  SettingsPage 6 to 5 comparisons, SentinelDot and sentinel-report-text out);
  the motion census (SentinelDot's pulse gone); menus-register-over-native-
  panes (SentinelPanel pinned beside Services, one layer while open);
  onboarding-transparency-recap and app-knowledge tests (the new wording).
- The new test files never name the second assistant: they run over
  SENTINEL_PROVIDERS by position (the WP1 gate allows no new file to); the
  named cases stay in sentinel-panel-copy and settings-sentinel-codex.
- Commit 42e5a36dc (the frame refactor) also carries the new Sentinel files
  and three new tests, staged early; 9e6f7c6d4 completes them. History is
  not rewritten.
- A limit reads Limit reached; the mockup's one drawn reason reads Weekly
  full. Kept: Limit reached is true for the 5 h and the weekly limit, and the
  account line beside it shows which (UX review NIT, 12 Dec).
- v4's shown() hides a failed assistant's findings; the build keeps them
  listed, counted and marked (owner answers review E-S3: a finding that
  reaches the setup keeps its colour). The UX review of the shots found a row
  that said not checked beside a red mark, and proposed wording within the
  design's words, applied in review round 2 below: the row names the findings
  it counts first, and says not checked only when it counts none. STILL FOR
  THE OWNER: v4 as drawn (hide them) or this.

### Security-sensitive touches (for the round before stable, planning #320)

- Review round 2 (12 Dec): main reads the launch rule once more for a
  Re-run it refused (providerProbeRefusal, read only) and writes one short
  code (`unreadable`) to that assistant's record; the state push carries one
  more code, never a message, an address or a path. Nothing else is new on
  an IPC, preload, credential or argv path.
- IPC and preload: `sentinel.rerun` takes an optional assistant (checked in
  main with isSentinelProvider; anything else is a full Re-run);
  `sentinel.setStatus` takes 'open' besides 'dismissed' and 'muted' (checked
  against that list in main).
- The state push (sentinel:stateUpdate) carries an account id and an Auto
  flag for each assistant, never an email, a token or a path.
- Credential paths are read only through resolveHeadlessProfileHome and
  prepareLaunch (read only, not edited); the renderer never sees one.
- The renderer's Use <account> writes one setting through the settings store
  and starts a Re-run of that assistant: nothing else.

### Mutants (journal, baseline green first: 5 files, 55 tests)

- M1 info raises a mark: killed (sentinel-result, titlebar-harness-mark).
- M2 muted is counted: killed (sentinel-overlay, titlebar-harness-mark).
- M3 an offer without a set account: survived first; the test "nothing set
  now (Auto), though the check ran on an account set before" added; killed.
- M4 a check Auto ran offers: killed (sentinel-overlay).
- M5 a state push opens Sentinel: killed (sentinel-store-autopen,
  titlebar-aicc-group).

### Shots (CI only, dark; tests/e2e/sentinel-v4.spec.ts)

A step of the dispatched Snap e2e job (Windows runner) after the Services
shots, retries off, its report checked by playwright-no-retry; the job's
timeout takes its 5.5 minutes (81, 114 and 113; snap-e2e-job.test.ts reads
them). Seven shots from review round 2 (five before), each asserted before it
is taken and each taken at rest (focus on the overlay, pointer away):
sentinel-findings, sentinel-offer, sentinel-offer-findings and sentinel-marks
at 1600 by 1000, sentinel-checking and sentinel-settings at 1280 by 720, and
sentinel-in-titlebar (the title bar with the overlay open). Scope: Windows only (the job's one
runner); macOS and Linux draw no shot. Sentinel's state and the service
status are answered by the spec in main; nothing runs a real check.

### Review rounds of PR 2 (2026-12-11)

- Code review (correctness), four findings, all fixed in 7ff87542f: a Re-run
  of one assistant cut short the other's start-up analysis and its early
  ends cleared the other's checking state (the start-up check and Re-runs
  now run one at a time); a Re-run whose version check threw kept Claude
  Code's run counted for the session (ended there; only the assistant
  reached is marked failed); the analysis note was shown nowhere (Copy
  report ends with it).
- Spec review against v4, five findings. Kept as the brief's defaults: Claude
  Code's Tested is the highest version checked (Q2), so its Version check
  reads in range after an analysis; an assistant with no group in the title
  bar has no mark (Q4); the Codex account to confirm at each launch is Check
  failed with no offer (Q3). Open: a Re-run refused by the launch rule says
  nothing in the overlay; main refuses only on the same on/off switch the
  window reads, or when the saved setting cannot be read, so only that last
  case reaches it. Fixed, then reverted: the design's shown() hides a failed
  assistant's findings (8f8d8d657); the re-review showed it hid live ones
  (a version below the minimum, a model the app cannot run), so f9ff656bb
  restores the owner answers review rule (a finding that reaches the setup
  still raises its colour). A deviation from v4, for the owner.
- Re-review of the fixes: a double press of Re-run queued two analyses with
  checks one at a time; a Re-run asked while one covering it is queued or
  running joined it (9f3e938fa). Its re-review: joining a running one lost
  a Use press (that run had read the old account), so a32e72677 joins only
  a Re-run that has not begun, and a Re-run marks its assistants checking
  at its first step, before the press is answered (the window's Re-run is
  busy from the press on). Its re-review: a Re-run held the one-at-a-time
  turn while its model-list read waited (up to 10 s) after its records had
  ended, so asks in that gap queued unmarked; the read now holds no one's
  turn (the Re-run still ends once it has finished), and the first-step
  mark skips an assistant with no record, so one never in use gets none.
  Left open, each needing a press in the few milliseconds before the
  start-up check marks its assistants checking: one waiting Re-run slot,
  and Checked said from the start-up check's end.
- Red then green for each fix: the new tests failed against the code before
  it (3, then 3, then 2 failures; two mutants of a32e72677 and two of the
  turn fix, each killed) and pass after.

### Fix round after the independent review (2026-12-12)

Every finding of the review was taken in one round, new commits on top (no
amend, no rebase), each regression test shown red without its fix.

- MINOR, a not checked row beside a red mark: the deviation from v4 stays
  (a finding that reaches the setup keeps its colour after a check that could
  not run; owner answers review E-S3), and now says so everywhere it should:
  sentinel-result.ts's header no longer claims the row, the dot and the mark
  "never disagree" (they read one rule; the row says not checked while the
  mark keeps its count, and the dot says N breaking before it says not
  checked), the Sentinel entry of app-knowledge says a not checked row can
  still carry a count and a mark, and sentinel-result.test.ts pins the
  difference. STILL FOR THE OWNER: v4 as drawn (hide a failed assistant's
  findings) or this rule.
- MINOR, Ask Conductor's entry still said Sentinel's analysis follows its
  choice: dropped from app-knowledge, and the stale comments with it
  (SettingsPage, askConductorGate, settingsStore, ask-conductor-provider).
  The helper that served both is now askConductorProviderFor (it serves Ask
  Conductor alone); sentinel-codex.test.ts follows the name. app-knowledge.test
  checks that no knowledge entry, tip or tour step says Sentinel follows it.
  The historic changelog line of the release that introduced it is left.
- MINOR, Models "N new" was always amber: the tone is now the worst of the
  `models:` findings listed for that assistant (sentinel-result.ts
  modelsTone; the new .sen-check-s[data-state="high"] rule). Note for the
  owner: today every model finding is a warning (sentinel-models.ts keeps
  them off high on purpose), so it still reads amber; the tone follows the
  finding if that ever changes.
- NIT, the mark's clip: titlebar-harness-mark.test.tsx now pins that every
  rule styling .cap and .cap-logo in styles.css carries no position and that
  no title-bar group or logo carries a positioning utility class, and the
  e2e spec asserts that each mark stands above its group's top edge and that
  the point between them hits the mark itself (a clipped mark would hit the
  bar). The e2e line runs on the next dispatch.
- NIT, SENTINEL_OFFERED is no longer exported (a test pins the panel module
  to its default export alone).
- NIT, TitleBar reads the assistants in use through useSentinelInUse (kept
  in SentinelDot.tsx, exported beside the dot), so the dot, the rows, the
  title bar and Settings share one rule. A first try put it in a file of its
  own; the legacy-assistant gate matched that new file (its map names the
  second assistant) and CI part 4 failed with MANIFEST DRIFT (run
  48906220489), which the local gate had missed because the manifest reads
  `git ls-files` and the file was not yet tracked. Moved back; the five
  tests that stand SentinelDot in with a bare default now export the hook
  too (onboarding-shell-beta-mark, onboarding-shell-window-controls,
  titlebar-open-machine, titlebar-provider-status,
  update-channel-follows-build). The gate is now run on the committed tree.
- NIT, the Account line vanished during the closing fade: useSentinelLedger
  holds the lines it last drew once the overlay shuts (sentinel-ledger-hold
  test; nothing is read or made while shut).
- NIT, the Account line's hours were styled through ResetHours' Tailwind
  classes: now by place (SEN_HOURS_NUMBER and SEN_HOURS_UNIT in sentinelCss,
  the rule built from them), and the overlay test checks them against the
  real ResetHours (a swapped number and unit fail it).
- NIT, a Claude record for a Codex-only user: the model check's figures are
  recorded only while the assistant is in use. MODEL_CHECKS is per assistant
  and told whether it is in use (the start-up check knows; a Re-run asks the
  launch rule once and shares the answer with its version checks), so no new
  provider-name comparison was made (the ratchet counts one). A Codex-only
  user gets no Claude record at start or after a Re-run; turned on, the next
  Re-run gives its figures.
- NIT, tip.sentinel's focusHint now names the title bar as well as Settings.
- NIT, titlebar-surface.test.tsx (brief-listed, not extended before): a
  breaking mark keeps the bar's panel fill and sits inside its assistant's
  logo.
- NIT, history and integration, not fixable by a new commit: b487023df's
  header fails commitlint's subject-case (only the PR title is linted in CI;
  use a lower-case PR title) and 42e5a36dc's tree does not pass its own
  tests alone (the squash into the aggregate is one tree). The lane is on
  5ef6b0d14 while the aggregate has moved (HF and CXSB merged): a merge-tree
  of the two was clean, but CI has not run on the merged tree, so the
  aggregate PR needs its own dispatch.
- Files this lane changed that the brief's list does not name (complete,
  from the diff against 5ef6b0d14): .github/workflows/ci.yml (the Sentinel
  shots step, the job timeouts); src/main/sentinel/sentinel-account.ts (the
  account words); src/renderer/components/services/useOverlayFrame.ts,
  sentinel/sentinelAccounts.ts and sentinel/sentinelCss.ts (the shared frame
  and the overlay's own parts); src/shared/ask-conductor-provider.ts and
  src/renderer/lib/askConductorGate.ts (the renamed helper, comments);
  tests/wp1/provider-name-ceilings.json; and these tests: provider-name-ratchet,
  menus-register-over-native-panes, motion-census,
  onboarding-transparency-recap, app-knowledge, settings-select-focus,
  sentinel-model-findings-retire, sentinel-runs-folder-checked,
  sentinel-account-message, sentinel-analysis, titlebar-provider-status,
  snap-e2e-job, sentinel-codex, onboarding-shell-beta-mark,
  onboarding-shell-window-controls, titlebar-open-machine,
  update-channel-follows-build, plus the new sentinel-ledger-hold.

### Review round 2 (2026-12-12: the recheck and the UX review of the shots)

One round, new commits on top (no amend, no rebase). The shots of run
48908207830 were read by the Fable UX reviewer; the recheck passed with two
NITs. A line for each item:

- Recheck NIT 1, comment leftovers of "Sentinel follows Ask Conductor's
  choice": the test comment in sentinel-codex-service.test.ts, the word "for
  both" in ask-conductor-provider.ts and the unwrapped blocks (askConductorGate,
  settingsStore, ask-conductor-provider) are reworded and rewrapped.
- Recheck NIT 2, modelsTone counted muted findings: only open ones count
  (f.status === 'open'); a muted breaking model finding beside an open warning
  reads amber, beside an open breaking one red (sentinel-result.test.ts).
- Open edge case, a Re-run the launch rule refused showed nothing in the
  overlay (owner rule: a refusal says why where the user looks): the
  assistant's record now carries a new fail code, `unreadable`, when main
  could not read whether it is on, so its row shows the reason in three words
  (Setting unread) beside the not checked pill, with no Use offer, and keeps
  the time of its last check. The next Re-run that the rule lets run clears
  it. An assistant that is off or not set up has no row and shows nothing, as
  before (a test per case). Red without it in sentinel-codex-service.test.ts
  and sentinel-overlay.test.tsx.
- The deviation (a not checked row beside a red mark): the UX review said it
  reads wrong on screen and proposed wording within the design's words, now
  applied. The row's pill names the findings it counts (N breaking, N
  warnings) before it says not checked, and says not checked only when it
  counts neither (so the pill and its list never disagree, and the row, the
  mark and the dot are one reading). The dot says not checked only for a row
  whose pill does. The Checks head says not checked (the pill's muted ring)
  where the time stands. The reason line stays first (Limit reached, Use).
  Words used are all the design's. The owner's call between this and v4's
  hiding of a failed assistant's findings is still open.
- UX MAJOR, the open row was not lit: styles.css registers --lamp as a
  number (the sidebar cards' light) and the Services frame set it to a colour,
  so the colour was dropped and the whole background of the lit layer was
  invalid; only the hover fill showed. The frame names its own colour
  --svc-lamp, and a lit item's small text steps up to the secondary colour
  (the design's rule). The Services rows and cards share the fix. A unit test
  pins the cause (no property styles.css registers as a number or length is
  set or read by the frame) and both e2e specs assert that an open row's
  ::before layer paints, with the pointer and the focus off the row.
- UX MAJOR, the deviation on screen: see the item above.
- UX MINOR, the offer shot showed a state main never writes (failed with no
  time): main now stamps the time only when a check ran (endCheck, failRunning)
  and the shot is seeded as main writes it (the failed record keeps the time
  of the last check that ran). A unit test pins the record after a failed
  check, after a check that threw, and before any ran (no time).
- UX MINOR, Settings, both rows read Account: each now reads Claude Code
  account and Codex account beside its logo (no sentence; the select keeps its
  aria-label).
- UX MINOR, outside the lane (Services, PR 1), the Tokenomics Measured cell
  was cut: it takes two of the counters' four cells (a wide flag on that
  figure and a grid rule); a test pins it to that cell alone.
- UX NIT, the marks shot caught the Sentinel part mid hover fade: every shot
  now moves the pointer off and waits before it.
- UX NIT, no shot had the title bar: sentinel-in-titlebar (the title bar with
  the overlay open under the AICC group, the Sentinel part pressed).
- UX NIT, the reason word: Limit reached is kept, see the deviations list.
- UX NIT, the settings section label sat about 5 px above its icon's centre:
  the label is flush (no bottom margin) in a section header; a test pins it.
  Pre-existing and shared by every Settings section.
- Also: the copied report says Last checked (not Checked) for a failed check
  that still holds an earlier time; the Sentinel entry of app-knowledge says
  the new reading and the Setting unread word.
- Files this round changed that the brief's list does not name (from the
  diff against 9369dfd1a): src/renderer/components/ui/SectionLabel.tsx,
  src/renderer/components/services/servicesCss.ts, servicesModel.ts and
  ServicesParts.tsx (the shared frame's lamp, the Measured cell),
  src/renderer/components/SettingsPage.tsx (the labels, the flush label),
  src/main/sentinel/index.ts and shared/sentinel-types.ts (the refused
  Re-run's code, the time rule); tests: services-lit-row-css and
  section-label-flush (new), conductor-services-panel, settings-sentinel-codex,
  settings-sentinel-accounts, app-knowledge, snap-e2e-job, and the Services
  e2e spec (the lit-row assertion).
- Local verification of this round: typecheck clean; every test that imports a
  changed module (123 files) green; the repo-wide guards green but for the one
  known local red, installer-branding-guard (the shared install predates the
  dependency lane: expected 26.15.3 to be 26.18.0; CI passes it); the two
  HOST QUARANTINE files were not run; the legacy assistant gate and the
  traceability test green on the committed tree, first and last.
- Commit headers: one of this round's headers (the e2e shots commit) is 104
  characters, over the 100 asked for; it cannot be shortened without an
  amend. Use a lower-case PR title for the aggregate, as before.
- Mutants of this round: journal F:/CLAUDE_TEMP/aicc-b34/SVS/mutants.log
  (each killed by the test named for it).
- Checked again on the final tip before the push (journal
  F:/CLAUDE_TEMP/aicc-b34/SVS/fin/mutants-final.log): the models tone counting
  a muted finding, the refused Re-run showing nothing (the code before this
  round) and the Setting unread words missing are each red in their tests and
  green once restored; typecheck exit 0; the 123 test files that import a
  changed module, the legacy assistant gate and the traceability test green.
- Not run here: the shots themselves (CI only, Windows, dark). They are
  re-taken by the dispatch of this round's tip.
