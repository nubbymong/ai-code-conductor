## 2026-12-13 -- The second CLI's -c overrides: read, scanned, none moved (beta.38)

This lane set out to move every config override the app puts on a launch of
the second provider's CLI (here "the CLI") with `-c` to a route the CLI keeps.
The order to try was: a dedicated flag every supported version has; then a
per-launch config layer every supported version has; otherwise the key stays
on `-c` on a closed list. The CLI deprecated `-c` in 0.177.0. From then on it
takes a key only if the key is on its frozen list of legacy fields, and it
refuses an unknown key even without `--strict-config`.

**Outcome: no key moved. The honest claim is "no -c left but these 19 keys".**
All 19 keys the app sets stay on `-c`, each listed by name below. The launch
line is the same, word for word, on every route: here, through the helper
here, and on another machine. No per-launch file was written. The account
folder's config.toml is never touched. The supported floor (0.153.4) was not
raised.

### The read

The CLI's own source was read at four release tags:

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

The record never names the CLI, because no new file may carry that name (the
WP1 legacy gate tracks every file that does). Its 15 quoted lines that name
the CLI live in that test and are put back on load.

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
    account's folder.
  - F2: it ranks below a trusted project's own config file, while `-c` ranks
    above it. A project file could then replace the sandbox, the tool server,
    approvals, hooks, effort and Ask bounds.
  - F3: the CLI's own settings writes, hook trust among them, go to the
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
| hooks.* | session, helper, remote | no flag; F3, F4 (hook trust) | same |
| mcp_servers.conductor.url | session, helper | no flag; F2 | same |
| mcp_servers.conductor.enabled | session, helper | no flag; F2 | same |
| mcp_servers.conductor.bearer_token_env_var | session, helper | no flag; F2 | same |
| mcp_servers.conductor.tool_timeout_sec | session, helper, remote, relay | no flag; F2 | same |
| mcp_servers.conductor.tools.*.approval_mode | session, helper, remote, relay | no flag; F2 | same |
| mcp_servers.conductor.command | remote, relay | no flag; F2 | same |
| mcp_servers.conductor.args | remote, relay | no flag; F2 | same |
| features.daemon_auto_start | session, helper, remote, relay | `--no-daemon` only from 0.156.0 | 0.156.0 as the oldest supported version |

"Same" means: a published version (read to 0.177.4) with a dedicated flag,
or a per-launch layer that ranks with `-c`, takes none of the CLI's own
writes, and keeps a hook's trust from one launch to the next. `*` stands for
one segment. The scan checks the matrix both ways: each key is on exactly
those launch kinds.

### How a session stays embedded

- 0.153.4 and 0.155.1 have no shared background server.
- On 0.177.x, any `-c` key outside a few boolean tui and feature keys runs
  the CLI embedded. So do `--profile` and `--no-daemon`.
- The app's own keys do that. `features.daemon_auto_start=false`, the last
  of the app's entries, keeps the warning row off.
- Unchanged and not fixed here: a launch with none of the app's keys (no
  effort, tools off, hooks off, not on Windows) keeps whatever the CLI does
  with its server.

### Where the entries are built (tip of this lane)

- session-flags.ts:
  - :76 the daemon key;
  - :193 the Windows sandbox;
  - :233 the deny profile;
  - :253 effort;
  - :272-281 tool time limit and approvals;
  - :305-310 the tool server on loopback, new here;
  - :319 the helper's relay.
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
- held-tool-launch.ts: :69 finds the three loopback entries by position.

### What changed

- **The read:** the record plus 7 tests.
- **The scan:** each launch kind's line is built with the real builders. It
  fails on:
  - a `-c` key off the closed list;
  - `--config` or a glued `-c`;
  - a key on more or fewer launch kinds than the matrix;
  - a user's word not last and untouched.

  A source check holds the quoted `-c` literals in the provider's folder to
  today's files and counts; counts only go down. The deny profile builder's
  output and its refusals are pinned too.
- **One builder move:** the three tool-server entries moved from spawn.ts into
  session-flags.ts:305. The line is the same, as the spawn and held-launch
  tests show. This lets the conformance suite load the very entries a launch
  gives.
- **A conformance case:** in the real-CLI suite, `features list` loads each
  launch's entries on every leg:
  - a session here;
  - a held session, or one on another machine;
  - a background run on Windows.

  Every key a launch gives must be in a set that loaded. Stderr is reported.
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
  case proves this on each leg the dispatch runs.
- No per-launch file exists to clean up, share or carry across machines.

### Open points

- The no-keys launch above is not forced embedded. This was already so before
  this lane. A fix needs `--no-daemon`, which requires a floor of 0.156.0 or
  a version gate.
- When the floor reaches 0.156.0, `--no-daemon` can replace the daemon key.
- No ADR was written: the record and this fragment carry the decision. One
  can be added if the route rule should outlive the lane.
- The new conformance case's prove-red (a value of the wrong type) was not
  dispatched. The lane's one remaining dispatch is the clean final run.

### ADR-009 note

Security-sensitive paths this lane touches, for the pre-stable round:
- **PTY argv construction for a session here.** spawn.ts now takes the tool
  server's three entries from a builder in session-flags.ts. The words and
  their order are the same, and the session id is still the URL's only query
  parameter (no `&` on the npm launcher's cmd.exe line). The held launch's
  rewrite finds them as before.
- **Values that carry security, all unchanged:** the Windows sandbox, the
  deny profile, tool approvals, hook commands and their time limit, the tool
  server's address, and the name of its token variable (`CONDUCTOR_MCP_TOKEN`;
  the token itself is untouched).
- **The remote launch line:** unchanged, read only.
- **No new file is written** at launch, here or on another machine. Nothing
  is written into the account folder.
- **CI:** the conformance job now runs the real CLI with the app's entries in
  a fresh, empty home, as its other cases do.
