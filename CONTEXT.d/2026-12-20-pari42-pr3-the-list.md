## 2026-12-20 -- a closed list of what a remote session shows and does differently, and a test that fails when a new difference appears (PARI42 pull request 3, 2.1.3-beta.42, #829)

**What was missing.** A session on another machine should show and do what a local one does. Nothing held that: the
differences were found by reading, 85 of them (the comparison of 20 December), and the next new field, setting, tool or
question about where a session runs would have made another one with nobody told. The harness contract (ADR-045) holds what
a package claims, and the session contract's lock (ADR-050) holds a tab's stores by count; neither knew a field, a flag or a
question.

**What was built (tests and a list only; no product code changed).**
- `tests/wp1/remote-parity.json`: 115 entries and 258 places. Entries: the 85 differences (24 different with their closing
  pull request, 39 missing with their issue, 21 natural with their reason, and D53, which is the same since the broadcast lane),
  14 sames, the twelve kinds of the issue and three more (connection and machine, what a start is given, configs and pages),
  and N1, which the scans found and the comparison had not: agent templates reach a local start only (`--agents`). Places: every
  line of `src/main` and `src/renderer` that asks whether a session is remote, with the reason it asks, each read in its context.
- `tests/unit/architecture/remote-places.ts` (and its own tests on made-up source): the finder of those places.
- `tests/unit/architecture/remote-parity.test.ts` (+ `tests/wp1/remote-parity-drivers.ts`, where the provider-specific functions
  live, as the legacy-assistant gate leaves that folder out): the form of the list, then scan A (status fields, each provider's
  local mapping against the keep list and the remote mapping, on one recorded status), scan B (what a start is given: the real
  remote launch on a fixture machine against the local launch's source), scan C (tools: every row of the remote tool list not
  served), scan D (the places), and the tie to the harness contract's helper-there gaps. Each both ways round, each with a
  control. Run time about 6 seconds.
- ADR-067 (the rule, the three states, why it extends ADR-045 and ADR-050, what the test cannot see) and a line in CONTRIBUTING.

**What the scans found at this base (18 findings, each on an entry).** A: effort level and fast mode (Claude Code), cost, credits,
the model buckets and their age (the second assistant). B: the setting that turns workflows off, the canvas tools' permissions,
the session id, the Ask and secret variables, the plugin folder and agent templates. C: the Ask tool alone is not served.

**Where it differs from the plan.** The base is newer than the plan's (it holds GITS42 PR 1, REACH41 PR 1 and 2, MACP41 stages
1 to 3, ASKS41 PR 1 and WAIT42 PR 2): 258 places in 98 files, not about 245 in 89. The finder reads `ssh-tmux`, `where` and
`conn` as well as `sessionType`, and a read that is turned to a boolean. Scan B reads the local side from source, because the
local start writes under the owner's folder with its permissions hardened and types into a terminal; the remote side is the real
function. The second assistant's start is not scanned (its places and status fields are). The tie reads the claims of the
registered packages directly instead of exporting from the conformance test. D53 is closed in this base, so it is `same`.

**Pull requests of the lane not in this base.** PR 1 (`fix/b42-remote-git-guard`) makes D1 the same and adds four places, which
the merge must put on the list: `runs-elsewhere.ts` (runsElsewhere), `github-handlers.ts` (rememberSavedType, elsewhereIn),
`useRunsOnAMachine.ts`. PR 2 (`fix/b42-limits-age`) makes D2, D3, D9, D10 and D24 the same and adds no place. D6 is REACH41 PR 3;
D11 stays until PARI42 PR 7. Each later pull request takes its own entries from different or missing to same in its own change.

**ADR-009 note.** PR 3 touches no ADR-009 path (no IPC, preload, MCP server, PTY argv, credential, updater or webPreferences
code; it reads sources and writes tests and a list). What an attacker should try: a scan that passes on nothing (each has a
control; try emptying a keep list or the tool list); a second question in a function that already has a line (the number is part
of the key); reasons copied from line to line (they must be unique); a difference hidden by a wrong `covers` (a kind says same
only when everything under it is); the run time.

**User-facing surfaces (the sweep).** Changelog: none, nothing a user reads changes. app-knowledge, tips, the Feature Guide and
README: nothing made untrue. CONTRIBUTING: one line.

**Left for later.** PR 4 to 9 of the lane close their entries (4 conversations at a start and a Restart; 5 account and sign-in
state; 6 what a start is given and the status fields; 7 words and offers; 8 the helper's Codex status and limits; 9 the machine
reads its own figure). 19 entries carry `closes: later`: 15 missing ones no pull request of beta.42 builds (transcripts and counts of a machine, the
choice of account at a start, the Memory notes, the canvas's built site and others), D62 to D64, which stay unsettled until the one
recorded look each names, and N1 (agent templates).
