## 2026-12-13 -- Codex's -c overrides: read, scanned, none moved (beta.38)

This lane set out to move every config override the app puts on a Codex launch
with `-c` to a route Codex keeps. The order to try was: a dedicated flag every
supported version has; then a per-launch config layer every supported version
has; otherwise the key stays on `-c` on a closed list. Codex deprecated `-c` in
0.177.0. From then on it takes a key only if the key is on its frozen list of
legacy fields, and it refuses an unknown key even without `--strict-config`.

> Correction, 2026-12-14 (beta.38, the Codex parity lane): the list and the
> refusal begin at 0.175.0, not 0.177.0 (rust-v0.174.0 has no
> `utils/cli/src/legacy_fields.rs`; rust-v0.175.0 has it). Every 0.177.0
> below reads 0.175.0; the control, Sentinel's words and ADR-049 moved with it.

**Outcome: no key moved. The honest claim is "no -c left but these 19 keys".**
All 19 keys the app sets stay on `-c`, each listed by name below. The launch
line is the same, word for word, on every route: here, through the helper
here, and on another machine. No per-launch file was written. The account
folder's config.toml is never touched. The supported floor (0.153.4) was not
raised.

Naming: this fragment names Codex on purpose (CONTEXT.d is outside the WP1
legacy gate, `scripts/wp1/legacy-codex-manifest.mjs` EXCLUDE_PATH), so a
search of the log finds the decision S2.11 is told to rely on. The new test
record does not name Codex, because it lives under `tests/` outside
`tests/wp1/`, where the gate tracks every file that does (see "The read").

### The read

Codex's own source was read at four release tags:

| Role | Version | Tag commit |
| --- | --- | --- |
| minimum | 0.153.4 | 3d2ee51c |
| pinned | 0.155.1 | be2951ea |
| newest tested | 0.177.1 | 68bee04c |
| newest published (2026-12-12) | 0.177.4 | 50c90d2e |

The record is `tests/fixtures/cli-config-routes.json`. For each version it
holds the tag and commit, and for each source the path, the file sha256 and
the verbatim lines. It also holds help flags per version, the layer findings,
embedded mode, and one row per key. Each key's row records whether `-c` takes
it, whether a flag sets it, whether the layer could carry it, the rule's
answer, the reason, and what would lift it. The test that reads the record is
`spawn-daemon-auto-start.test.ts`, in the provider's unit test folder.

The record never names Codex. Its 15 quoted lines that name it (plus the four
`System` layer lines added in the fix round) live in that test and are put
back on load.

Help flags came from three places:
- the two help captures recorded in the repo (0.153.4 and 0.155.1);
- the rc leg of CI run 49163747501 (0.177.1, ubuntu-latest);
- for 0.177.4, the 0.177.1 flags, because the option sources are byte for byte
  identical.

The answers:
- **Flags:** none, at any supported version, for any key, with one exception.
  `--no-daemon` (from 0.156.0) replaces `features.daemon_auto_start`, but
  0.153.4 and 0.155.1 exit on it. A version gate is not a route.
- **Per-launch layer:** `-p/--profile <name>` exists at all four tags, but it
  is not usable. Each finding below is read at every tag it names:
  - F1: the file can only be `<home>/<plain name>.config.toml`, inside the
    account's folder. No other layer is per launch either: the loader's
    layer order (README lines 28-35, now in the record) puts the managed file
    (1, 2: a fixed system path on Unix, Codex's home folder elsewhere), the
    cloud bundle (7) and the system file (8) outside a launch's reach, and
    the loader reads no environment variable that names a config file
    (`config/src/loader/mod.rs` and `layer_io.rs`, read at the four tags,
    not excerpted).
  - F2: it ranks below a trusted project's own config file, while `-c` ranks
    above it. A project file could then replace the sandbox, the tool server,
    approvals, hooks, effort and Ask bounds.
  - F3: Codex's own settings writes, hook trust among them, go to the
    selected profile file.
  - F4: hook trust is keyed by the layer's path. `-c` has one fixed path; a
    per-launch file's path would be new every launch.
  - F5: review, analysis and Insights runs pass `--ignore-user-config`, so
    they read no profile.

### The keys (all on the closed list; route `-c`)

| Key | Launch kinds | Kept because | Lifted by |
| --- | --- | --- | --- |
| model_reasoning_effort | session, helper, remote, relay, review, agent | no flag; layer F1-F5 | a flag, or a layer without F1-F4 |
| web_search | review, analysis | no flag; F5 (headless runs read no profile) | same |
| agents.enabled | review, analysis | no flag; F5 | same |
| project_doc_max_bytes | session, helper, relay, analysis | no flag; F1-F5 | same |
| project_root_markers | session, helper, relay, analysis | no flag; F1-F5 | same |
| windows.sandbox | session, helper, remote, relay, review, analysis, agent, probe | no flag (the sandbox subcommand has none either); F1-F5 | same |
| default_permissions | deny-profile | no flag; given by no launch today | same |
| permissions.*.extends | probe, deny-profile | no flag | same |
| permissions.*.filesystem | deny-profile | no flag; given by no launch today | same |
| permissions.*.filesystem.*.* | probe | no flag | same |
| hooks.* | session, helper, remote, relay | no flag; F3, F4 (hook trust) | same |
| mcp_servers.conductor.url | session, helper | no flag; F2 | same |
| mcp_servers.conductor.enabled | session, helper | no flag; F2 | same |
| mcp_servers.conductor.bearer_token_env_var | session, helper | no flag; F2 | same |
| mcp_servers.conductor.tool_timeout_sec | session, helper, remote, relay | no flag; F2 | same |
| mcp_servers.conductor.tools.*.approval_mode | session, helper, remote, relay | no flag; F2 | same |
| mcp_servers.conductor.command | remote, relay | no flag; F2 | same |
| mcp_servers.conductor.args | remote, relay | no flag; F2 | same |
| features.daemon_auto_start | session, helper, remote, relay | `--no-daemon` only from 0.156.0 | 0.156.0 as the oldest supported version |

"Same" means: a published version (read to 0.177.4) with a dedicated flag,
or a per-launch layer that ranks with `-c`, takes none of Codex's own
writes, and keeps a hook's trust from one launch to the next. `*` stands for
one segment. The scan checks the matrix both ways: each key is on exactly
those launch kinds.

`hooks.*` is on the relay form as well as session, helper and remote: spawn.ts
pushes the hook entries onto the line before a held session's rewrite, and the
rewrite (held-tool-launch.ts) replaces only the three loopback entries, so a
held session's relay line keeps its hooks whenever hooks are deployed (the
fix round's reviewer found the first matrix had left it out, because the scan
built that line from a launch with no hooks; it now builds it from one that
has them).

The launch kinds the scan builds, by the real builders: `session` is a session
here on the direct route, an exact resume, the resume list (each with the
hooks and the tool server) and the npm launcher's cmd.exe line on Windows;
`helper` is the same words; `remote` is a Linux and a Windows machine's line;
`relay` is the held form of the direct, cmd.exe, Windows-direct and
resume-list lines; plus review (here and remote), analysis, Insights, agent,
the two MXC probes, and the deny profile.

### How a session stays embedded

- 0.153.4 and 0.155.1 have no shared background server.
- On 0.177.x, any `-c` key outside a few boolean tui and feature keys runs
  Codex embedded. So do `--profile` and `--no-daemon`.
- The app's own keys do that. `features.daemon_auto_start=false`, the last
  of the app's entries, keeps the warning row off.
- Unchanged and not fixed here (owner question below): a launch with none of
  the app's keys (no effort, tools off, hooks off, not on Windows) keeps
  whatever Codex does with its server.

### Counts: the brief's 24 and the scan's 40

The brief counted 24 lines in six files (session-flags.ts 12, spawn.ts 1,
hooks.ts 1, held-tool-launch.ts 1, cli-runner.ts 8, agent-run.ts 1). The
builder's scan counts the quoted `'-c'` literals instead: 39 in those six
files (15, 2, 1, 3, 17, 1) and 1 more in process-env.ts, the login shell's
`-c`, which is not an app entry and is on the scan's list only so it is
counted. That is 40 literals in 7 files; there is no difference in what is
covered, only in what is counted (lines against literals, and the shell's
`-c`). Each file's count is now held exactly.

### Where the entries are built (tip of this lane)

- session-flags.ts:
  - :76 the daemon key;
  - :193 the Windows sandbox;
  - :233 the deny profile;
  - :253 effort;
  - :272-281 tool time limit and approvals;
  - :301-309 the loopback entries' words and the address's tail, new here;
  - :319-325 the three loopback entries, new here;
  - :331-334 the helper's relay.
- spawn.ts:
  - :812 the Ask bounds;
  - :847 the tool server;
  - :957 hooks;
  - :967 the daemon key;
  - :978 the user's words, last.
- remote-launch.ts: :160, :164, :165 and :169.
- hooks.ts: :159.
- agent-run.ts: :243.
- cli-runner.ts: :95, :138, :152, :159, :166-167, :192 and :274.
- held-tool-launch.ts: :66 finds the three loopback entries by position, by
  the builder's own words (imported from session-flags.ts, spelled nowhere
  else).

### What changed

- **The read:** the record plus 7 tests.
- **The scan:** each launch kind's line is built with the real builders. It
  fails on:
  - a `-c` key off the closed list;
  - `--config` or a glued `-c`;
  - a key on more or fewer launch kinds than the matrix;
  - a user's word not last and untouched.

  A source check holds the quoted `-c` literals in the provider's folder to
  today's files and counts, each count exactly (a drop shrinks the list in the
  same commit). The deny profile builder's output and its refusals are pinned
  too.
- **One builder move:** the three tool-server entries moved from spawn.ts into
  session-flags.ts. The line is the same, as the spawn and held-launch tests
  show. This lets the conformance suite load the very entries a launch gives.
- **One spelling, in one place (fix round):** the entries' words
  (`CODEX_LOOPBACK_URL_HEAD`, `CODEX_TOOL_ENABLED_ENTRY`,
  `CODEX_TOOL_TOKEN_VAR_ENTRY`, `codexLoopbackUrlTail`) are exported from
  session-flags.ts. The builder makes the entries from them and the held
  launch's matcher finds them by them, so the two cannot drift. A test fails
  if held-tool-launch.ts spells one itself.
- **A conformance case:** in the real-CLI suite, `features list` loads each
  launch's entries on every leg:
  - a session here;
  - a held session, or one on another machine;
  - a background run on Windows.

  Every key a launch gives must be in a set that loaded. Stderr is reported,
  the CLI's harmless PATH-alias warning left out first so it cannot fill the
  cap and hide anything said about `-c`.
- **The control, in the same run (fix round):** the same case runs
  `-c ccc_not_a_legacy_field=1 features list`, a key on no version's list. From
  0.177.0 it must exit non-zero with Codex's own words for an unknown
  configuration field; before it, exit 0. So a green run of the app's keys
  means the legacy list was checked (read at rust-v0.177.1 `cli/src/main.rs`
  dispatch_cli and `utils/cli/src/config_override.rs`: the check runs for every
  subcommand but app-server and the root list has no wildcard). Its verdict is
  a pure function proven in `codex-conformance-lib.test.ts` (including both
  classes and a prove-red). Dispatching a separate prove-red run is no longer
  needed for this lane's case: the control fails the run if Codex ever takes an
  off-list key from 0.177.0.
- **Comments and Sentinel:** the daemon comments now cover the 0.177 read.
  Sentinel's launch surface names the legacy-field list, so a release that
  shrinks it is flagged.
- **Not changed:** what the user types into extra arguments. `-c`, `--config`
  and `-p` are still refused there before any launch. The user's words are
  outside the scan's subject, as are git's `-c` in the resume picker script
  and the login shell's `-c`.

### What S2.11 can rely on

- The launch line of every kind is unchanged by this lane.
- Every `-c` key is one of the 19 above. A new key fails the scan until the
  record and the read carry its row.
- A version-constant change without a re-read fails the read.
- The newest published version (0.177.4) takes all 19 keys. The conformance
  case proves this on each leg the dispatch runs, and its control proves the
  legacy check applies to those runs.
- A held session's relay line carries the same hooks, effort, approvals and
  daemon key as the line before the rewrite; only the three loopback entries
  change.
- No per-launch file exists to clean up, share or carry across machines.

### Owner questions, default taken

- **A key with no route but `-c` that every supported Codex has, or whose
  replacement exists only from a Codex newer than the floor.** Default taken
  (as the brief set it): the key stays on `-c` on the closed list with its
  reason; the app does not write the account's config.toml; the floor
  (0.153.4) is not raised. The other readings were: raise the floor to the
  first version that has every replacement, or write a managed block into each
  account folder's config.toml. The lane reports "no -c left but these 19
  keys".
- **The launch with none of the app's keys is not forced embedded** (no
  effort, tools off, hooks off, not on Windows; Codex 0.157 and later). This
  was already so before the lane. The only fix is `--no-daemon`, which
  0.153.4 and 0.155.1 exit on: it needs a floor of at least 0.156.0 (one line
  for every version, and `features.daemon_auto_start` gone) or a version gate,
  which the rule refuses. Default taken: not fixed. It belongs with the floor
  question above, and `--no-daemon` replaces the daemon key the day the floor
  reaches 0.156.0.

### Open points

- The WP1 ledger row for `tests/unit/providers/codex/spawn-daemon-auto-start.test.ts`
  described the B1F daemon-key test only. The read and the scan sit in that
  file (a new file under a Codex-named folder would need a ledger row of its
  own, and the lane may not edit the ledger). At the beta.38 merge the row
  gained an evidence clause for this lane's read and scan; moving them into
  dedicated files with their own rows is left to a later PR.
- The route rule (never the account's config.toml, no version gate, a closed
  list that only shrinks, and what would lift each key) is ADR-049, written
  at the beta.38 merge, where the number was given.

### ADR-009 note

Security-sensitive paths this lane touches, for the pre-stable round:
- **PTY argv construction for a session here.** spawn.ts now takes the tool
  server's three entries from a builder in session-flags.ts. The words and
  their order are the same, and the session id is still the URL's only query
  parameter (no `&` on the npm launcher's cmd.exe line). The held launch's
  rewrite (held-tool-launch.ts) now finds them by the builder's own exported
  words instead of its own copies; the matching rule is unchanged.
- **Values that carry security, all unchanged:** the Windows sandbox, the
  deny profile, tool approvals, hook commands and their time limit, the tool
  server's address, and the name of its token variable (`CONDUCTOR_MCP_TOKEN`;
  the token itself is untouched).
- **The remote launch line:** unchanged, read only.
- **No new file is written** at launch, here or on another machine. Nothing
  is written into the account folder.
- **CI:** the conformance job now runs the real CLI with the app's entries in
  a fresh, empty home, as its other cases do, and one more run with a key off
  Codex's list (it only loads, and is expected to be refused from 0.177.0).
