## 2026-12-14 -- Codex parity, part 1: the footer gate, names and levels, the -c line (beta.38)

The owner's words of 14 Dec: "parity means the same as Claude". This part
makes the Codex session's own commands work on any model Codex runs, shows
the model and its reasoning level as Codex shows them, and moves the line
where Codex's -c starts refusing keys to the release that drew it.

### What landed

- **The gate.** A Codex footer ("<model> <level>[ fast|flex] <dot> <folder>")
  is Codex's by its shape and its place: the one row under the composer, a
  level from Codex's list after the model. Which model names pass is one
  type, `CodexFooterModels { listed, unlisted }` (src/shared/codex-screen.ts),
  carried by every reader that takes models: readCodexScreen,
  codexComposerState, the composer text and typed checks, the Plan mode
  reading, codexFooterReading, the image screen, main's composer-submit and
  session-screen, and the remote helper's tabModels. `listed` is every name
  the registry's Codex rows go by (id and display name) plus the tab's own;
  each must be at most 64 characters of the model charset and single spaces,
  or it never reaches a pattern. `unlisted` lets a name on no list pass in
  the any-model shape (one or two words): every run on this computer, and a
  run on another machine until Codex there has reported a model. A list
  that lets no name pass reads no footer (fail closed).
- **Levels.** The footer's `persistent` level and its `fast` / `flex` tier
  (Codex 0.177.4 status_surfaces.rs) are read as Codex draws them. This is
  a change to the footer's SHAPE, beyond the brief's "only the model
  names": see the ADR-009 note.
- **Names and level shown.** codexFooterReading gives the footer's model,
  level and Plan mode. The status strip reads it once a second for the one
  shown live Codex session and keeps it on the session record (runtime only,
  cleared by Restart). codexModelShown (src/shared/model-registry.ts): the
  name is the footer's, else the reported, else the config's, each by its
  registry label; the level is the footer's when there is a footer, else the
  reported, and the config's only on the pill. The Model pill shows name and
  level as Claude's pill does; the sidebar card shows the same name and never
  the config's level alone. Claude's pill and card are unchanged.
- **The list's name wins.** A name the installed Codex's list gives a model
  beats the shipped row's label; an overlay row keeps its own.
- **GPT-6.3-Astra** has a shipped row (first among Codex rows, levels low to
  ultra) and a snapshot entry for 0.177.4.
- **GitHub Copilot.** The usage chip says GitHub Copilot in every label,
  placeholder and spoken text.
- **Sentinel's source words.** With a list from the installed Codex, the
  evidence and the Models check's figures say the list is the one bundled in
  the installed Codex (read with debug models --bundled), or an account's
  own list over it (see "The live list").
- **The -c line.** Codex's frozen list of legacy -c fields and its refusal of
  any other key ship in rust-v0.175.0, not 0.177.0. Moved in one commit: the
  conformance control, the record (legacyFrom), the record tests, the
  session-flags comment, Sentinel's analysis words, ADR-049 (dated
  correction) and the -c lane's fragment (correction line).
- **Surfaces.** One What's New line; the Feature Guide's Codex text names the
  list's source, says a model on no list works, says what the pill and card
  show, and the remote known issue names the registry's names. No tip said
  the pill shows an id; the tour and the Feature Guide cards need nothing.

### Defaults taken

The brief's two open owner questions, each built with its stated default:

- **"I would keep it": which thing?** Both readings are honoured. The
  Copilot chip is kept and relabelled GitHub Copilot: this PR (5886c12eb).
  Pick a conversation is kept and moves from the header's caret into the
  Restart warning, and only the caret goes, replaced by Claude's refresh
  button: PR 2 carries that. If the owner meant the caret itself, it stays
  and the refresh is added beside it.
- **The official live list needs an account's sign-in.** `codex debug
  models` (without --bundled) run in a signed-in Codex account's own folder
  only while nothing is open on it, bound as the usage read is (ADR-022),
  recorded in a new ADR; the bundled list stays as the offline fallback.
  Its cost: an account that always has a tab open is never read. Reading
  beside an open session is not taken without the owner's word. Built at
  the end of this part (the fixer's commits 0e38dad17 to the fragment's
  last one; ADR-052): see "The live list" below.

The lane's own smaller defaults: the pill shows the level after the name
in the muted colour Claude's pill uses for its part after the name, and no
level after "Default" (as Claude's pill shows none without a model);
`persistent` is read but not offered in the pickers (they are the picker
lane's); the remote rule after a report stays strict.

### Source read (openai/codex, raw files at the release tags)

- Tags to commits: rust-v0.153.4 3d2ee51c, rust-v0.174.0 2d42293d (tag
  object 1aa9d8b4), rust-v0.175.0 e238de1b (tag object 740b6bc2),
  rust-v0.176.1 75de2b37 (tag object 91f96447), rust-v0.177.4 50c90d2e.
- utils/cli/src/legacy_fields.rs: absent at 0.174.0; at 0.175.0 355 lines,
  sha256 26186159...; at 0.176.1 and 0.177.4 sha256 b0f93d81..., whose only
  difference is one features word (tui_dots, line 149).
- utils/cli/src/config_override.rs: 0.174.0 sha256 72933da6... (no legacy
  check; -c at lines 30-36); 0.175.0 to 0.177.4 sha256 3cad4948...
  (legacy_keys line 39, the unknown-field error line 119).
- tui status_surfaces.rs at 0.177.1 and 0.177.4 (sha256 09a9feb8...): the
  footer is `{model} {label}{service_tier_label}`, the tier in lower case;
  status_controls.rs 0.177.4 lines 457-464: no level reads "default".
- protocol openai_models.rs 0.177.4 lines 79-89: ReasoningEffort::Persistent.
- models.json 0.177.4: gpt-6.3-astra, "GPT-6.3-Astra", levels low to ultra
  and persistent.
- cli/src/main.rs run_debug_models_command (0.177.4 lines 2245-2287): without
  --bundled the CLI asks the models manager for the account's list
  (models-manager manager.rs: online if not cached, a 300 s cache; signed
  out, the bundled list with no network). This is the source the live list
  reads (built at the end of this part, ADR-052; part 2 is credits and the
  header).
- cli/src/main.rs run_debug_models_command at rust-v0.153.4, the minimum
  (lines 2292-2319): the same two branches. `--bundled` prints the bundled
  catalogue; without it the models manager, built on the account's own
  AuthManager, gives `raw_model_catalog(RefreshStrategy::OnlineIfUncached,
  ...)`, printed to stdout as one JSON line, as at 0.177.4. 0.177.4 adds
  only a runtime sign-in behind its RuntimeAgentInstances feature
  (2261-2274). Both pass `enable_codex_api_key_env` true, which is why the
  read's environment is the usage read's allowlist (c29a059e5).
- app-server-protocol src/protocol/common.rs, re-read for the alternative:
  `model/list` (ModelListParams, ModelListResponse) at rust-v0.153.4 lines
  1043-1047 and rust-v0.177.4 lines 1242-1246. Not taken: ADR-052,
  "Alternatives considered".

### The -c table: each key the app keeps on -c, at four tags

| key | 0.174.0 | 0.175.0 | 0.176.1 | 0.177.4 |
|---|---|---|---|---|
| `model_reasoning_effort` | taken (no list) | listed | listed | listed |
| `web_search` | taken (no list) | listed | listed | listed |
| `agents.enabled` | taken (no list) | listed | listed | listed |
| `project_doc_max_bytes` | taken (no list) | listed | listed | listed |
| `project_root_markers` | taken (no list) | listed | listed | listed |
| `windows.sandbox` | taken (no list) | listed | listed | listed |
| `default_permissions` | taken (no list) | listed | listed | listed |
| `permissions.*.extends` | taken (no list) | listed | listed | listed |
| `permissions.*.filesystem` | taken (no list) | listed | listed | listed |
| `permissions.*.filesystem.*.*` | taken (no list) | listed | listed | listed |
| `hooks.*` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.url` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.enabled` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.bearer_token_env_var` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.tool_timeout_sec` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.tools.*.approval_mode` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.command` | taken (no list) | listed | listed | listed |
| `mcp_servers.conductor.args` | taken (no list) | listed | listed | listed |
| `features.daemon_auto_start` | taken (no list) | listed | listed | listed |

"listed": every word of the key's field is in that tag's legacy_fields.rs
(the record test's own word check). "taken (no list)": 0.174.0 has no list
file and its -c checks no key. No launch line changes.

### Gaps, by name

- A remote tab whose footer names a model on no list is refused once Codex
  there has reported a model (the strict rule); before the report, and for a
  name the registry lists, it is typed into.
- `persistent` is read from the footer but cannot be launched or picked (the
  pickers' level lists and the restore sanitiser lack it; the picker lane's).
- The live list's LIMIT: an account that always has a session open is
  never read, so its picker shows the bundled list and what other accounts'
  lists added (the Feature Guide says so as a known issue, with the
  workaround: close its sessions for a moment, then press Check again for
  Codex, once more if you have several idle Codex accounts, each press
  reading the one read longest ago). Check again and Re-run read one idle
  account, not a chosen one: the one whose
  list was never asked for, then the one asked longest ago (held in
  memory, so after a restart the first in the registry until each is
  read).
- The live list's real-CLI case (tests/integration/codex-real-cli-
  conformance.test.ts) runs only in CI and only signed out: it proves the
  argv and that the output is the JSON the reader takes, not a signed-in
  account's list. No signed-in read was run anywhere (the build PC runs no
  CLI, and CI holds no account).
- The Codex card no longer reads Claude's model field as a Codex source.
- The 1280 px strip layout probe (tests/e2e/session-strip-1280.spec.ts)
  now draws the chip as "GitHub Copilot 8.1k/20k", as the app does, about
  seven characters wider than the "Copilot" it measured. It was not run:
  CI does not run it and the build PC runs no Playwright. Its assertions
  are relative to the chip's own width, so they are expected to hold, but
  that the strip still fits at 1280 px with the wider chip is unproven
  until the probe next runs. The beta.38 aggregate's CI after this merge
  does not run it either: the Snap e2e job's spec list (ci.yml, snap-e2e)
  does not name it, and it was not added there at the merge.

### The live list (steps 1.6 and the rest of 1.7; ADR-052)

Built last, on top of the review fixes, so the commit before it
(94b0ec85e) is a clean merge point if the list is held back.

- **The read.** cli-runner.ts gains the constant `account-models`
  (`debug models`, nothing else). auth-operations.ts readModels runs it
  only in a managed realm, under ADR-022 bounds 2 to 4 as readUsage does,
  sharing its one-helper slot; it may run on a too-new CLI (as the bundled
  read). usage.ts and the Codex package carry it as `usage.readModels`.
- **When.** accounts-service.ts reads it after a closed account's usage read
  ended, under that read's lease and turn, the last word asked again, at
  most once per account in six hours (in memory), only while a keeper is
  registered (onAccountModelList); readAccountModelList (Re-run, waited
  for at most 45 s; every check that finds Codex, in the background: Check
  again, Add it to PATH for me, the Set up Codex page on entry and on each
  return from its terminal, an install or update tab's end, a row shown not
  found looking by itself, the app's own Codex update) reads one idle
  candidate's list now, with no usage read: the one whose list was never
  asked for, then the one asked longest ago (since the beta.38 merge; it
  was the first in the registry).
- **Kept.** installed-codex-models.ts keeps models, version and read time,
  never an account, seven days, in CONFIG/codex-account-models.json
  (model-registry-service.ts accountModelListFile), and hands the picker
  the bundled list overlaid with them (withAccountModelLists). A failed
  read changes nothing; no bundled list, no kept list offered. What the
  file's read or a later use drops (past seven days, or not a kept model)
  leaves the file too (since the beta.38 merge).
- **Sentinel.** A Re-run reads an account's list first; evidence names the
  source ("the model list of a signed-in Codex account (read <day>, with
  debug models), over the model list bundled in the installed Codex <v>").
- **Said.** PRIVACY.md (a stored-data bullet and a network row), the
  Feature Guide's Codex and privacy sections, and a known issue for the
  limit.
- **Mutants shown red.** M10: the list read's last word always yes (an
  account opened during its usage read is read): codex-usage-read.test.ts
  red. M11: an account read with no list clears the registry's list:
  installed-codex-models.test.ts red. Others: the managed-realm check
  dropped, the last word ignored at the read, `--bundled` or a -c kept on
  the argv, the spacing dropped, a failed read handed on, a refused read
  spending the spacing, the overlay dropped, the seven days dropped, an
  extra field kept, kept lists offered with no bundled list.

### Step 1.9, the newest tested version: why it waits

The condition is met (the 0.177.4 rc legs are green on Windows, macOS and
Linux in CI run 49240226541), but CODEX_MAX_TESTED_VERSION stays 0.177.1.
The -c route record (tests/fixtures/cli-config-routes.json) holds four
releases in four roles, read at their tags, and its test requires the
max-tested role to be the constant; 0.177.4 already fills the
newest-published role (published 2026-12-12, the newest stable release on
14 Dec 2026), so a raise now would put one release in two roles, which the
record's per-version key answers and its help-capture rule (the newest
tested from its CI capture, the newest published by identical sources)
do not hold. The raise lands with the next stable Codex release after
0.177.4: that release is read into the record as newest-published and
0.177.4 moves to max-tested, with 0.177.4's help taken from run
49240226541's help-capture artifact; in the same commit the constant, the
Feature Guide's "tested with Codex up to version 0.177.1", the too-new
pins of tests/wp1/cli-discovery.test.ts and app-server-read.test.ts, and
the codex-model-registry test's comment move. Until then the snapshot
(resources/codex-model-catalogue.json) carries 0.177.4 in its cliVersions
for GPT-6.3-Astra alone, read ahead of being the newest tested.

### Commit history this part leaves

- Commits e3d474fe4 to 4018face3 fail two architecture guards (the R1
  provider boundary and the provider-name ratchet) that 7b7b0f1e0 fixes:
  a bisect can land on a red commit there. Squash-merging avoids it.
- 5886c12eb's message credits "The owner, 14 Dec 2026" with a paraphrase
  that is not the owner's words; the owner's words are those quoted at the
  top of this entry. Commits are never amended, so it stays.
- Commits 764509b07 to cf3bd309e fail the WP1 legacy Codex gate: a
  service case named the ambient OpenAI key, a predicate (P09) the ledger
  does not hold for codex-usage-read.test.ts. c29a059e5 fixes it; the
  same advice holds (squash-merge).
- The beta.38 aggregate's merge commit of this lane names both spans, so
  a bisect skips them.

### ADR-009 note

Betas skip the adversarial pass; no pass was run. Security-sensitive paths
touched: what is typed into a Codex terminal (the typing gate):
src/shared/codex-screen.ts, src/renderer/lib/codexComposer.ts,
src/main/providers/codex/composer-submit.ts, src/main/providers/codex/
session-screen.ts, src/main/providers/types.ts and
src/shared/codex-image-screen.ts (types only), and the remote helper's
typing gate (src/main/remote-helper/index.ts tabModels, which now reads
the registry's names).

What the pre-stable round should read:

- **The model names a footer may carry (the brief's change).** On this
  computer the window's rule is the listed names (every name the
  registry's Codex rows go by, and the tab's own) plus a name on no list in
  the any-model shape (one or two words). Main's door (session-screen.ts
  footerModelsOf: null) and the Watchdog take any model in that one- or
  two-word shape. So the two are not exactly equal: a LISTED name of three
  or more words passes the window's gate (Compact, the Model pill, Plan
  mode's reading) and not main's door (prompt buttons, broadcast, canvas
  notes) on the same terminal. No listed Codex name has three words today.
  A name reaches a pattern only escaped, at most 64 characters of the
  model charset and single spaces.
- **The footer's SHAPE also changed (beyond the brief).** d22232876 adds
  the level word `persistent` to FOOTER_EFFORTS and an optional lower-case
  tier word, `fast` or `flex`, once, only after the level, in the shared
  footerRe. That widens the shape for EVERY reader of it: the window,
  main's composer door and the Watchdog's send gate (both null models),
  and the remote helper's check. Why: Codex 0.177.4 draws `{model}
  {label}{tier}` (status_surfaces.rs :1087-1095, the tier in lower case)
  and lists Persistent (openai_models.rs :89); without them a footer Codex
  really draws reads as no prompt. What still refuses (pinned in
  codex-screen-footer-model.test.ts): a tier with no level, a tier in
  capitals, a tier twice, any other word in the tier's place, a footer not
  the one row under the composer, no composer, a hint or warning row, a
  blocking prompt, a running turn, an ended run. The place checks are
  unchanged.
- **The live list: a new CLI run in credential territory (ADR-052).** A
  new constant argv (`debug models`, no --bundled/-c/--enable/--disable),
  run by the auth operations in a closed managed account's folder with
  that account's sign-in, under ADR-022 bounds 2 to 4 as the usage read
  (src/main/providers/codex/cli-runner.ts, auth-operations.ts readModels,
  usage.ts, core/package.ts, core/accounts-service.ts
  accountModelListStep and readAccountModelList). What the round should
  attack: the last word before the spawn (usageMayStart, asked again after
  the usage read), the realm hold (exclusive, released only after the
  chain ends), the executable re-check after the answer, the output
  parser on untrusted input (shared with the bundled read), the kept
  file read back from the user's CONFIG folder (each entry re-checked:
  id charset, label through safe text, levels, version, read time), and
  that nothing about the account reaches the kept file or the log.
- No IPC, preload, updater or webPreferences change. Not touched: the SSH
  statusline blast radius.

### Recheck, settled at the beta.38 merge

The recheck gave 4 MINOR and 3 NIT, settled on the aggregate after the
merge:

- MINOR, the privacy notice named only Check again and Re-run, while the
  forced read hangs off every check that finds Codex. The rule is kept and
  named: PRIVACY.md's OpenAI row, the Feature Guide's privacy text and its
  Codex section list each check (app-knowledge.test.ts red first);
  codex-usage-read.test.ts pins the rule.
- MINOR, with two or more idle accounts every forced read took the first,
  so the known issue's workaround never read the account just closed. It
  now takes the one never asked for, then the one asked longest ago
  (codex-usage-read.test.ts, two idle accounts, red first).
- MINOR, What's New had no line for the live list: one feature line in the
  2.1.3-beta.38 entry.
- MINOR, this fragment's source record and ADR-052: the 0.153.4 lines and
  the model/list re-read are in "Source read"; ADR-052 has "Alternatives
  considered".
- NIT, the Sentinel bullet above names an account's list over the bundled
  one.
- NIT, an expired kept model stayed on disk: the file is rewritten when its
  read or a later use drops one (installed-codex-models.test.ts red first),
  and PRIVACY.md says when.
- NIT, readAccountModelList's doc says it answers true when a read was
  asked of an account.
- Still open: open point 3, CODEX_MAX_TESTED_VERSION, waits for the next
  stable Codex after 0.177.4 ("Step 1.9" above).
