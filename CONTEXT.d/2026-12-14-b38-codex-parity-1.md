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
  (Codex 0.177.4 status_surfaces.rs) are read as Codex draws them.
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
  the installed Codex (read with debug models --bundled), not one read from
  the account.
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

Every open owner question took its default: the pill shows the level after
the name in the muted colour Claude's pill uses for its part after the
name; `persistent` is read but not offered in the pickers (they are the
picker lane's); the remote rule after a report stays strict.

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
  out, the bundled list with no network). This is the source part 2 reads.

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
- The live model list (`debug models` without --bundled, in a closed managed
  account's folder under ADR-022 bounds 2 to 4), its 7-day store, its
  registry layer, its Sentinel words, its ADR and its PRIVACY.md sentence
  were not built in this part: they follow as part 1.2. Until then a model
  only the account's list has reaches the picker only when the shipped list
  or the installed Codex's bundled list has it (the gate types into it
  anyway on this computer).
- The Codex card no longer reads Claude's model field as a Codex source.
- tests/e2e/session-strip-1280.spec.ts still has an old "Copilot" chip
  layout probe (not run in CI).

### ADR-009 note

Betas skip the adversarial pass; no pass was run. Security-sensitive paths
touched: what is typed into a Codex terminal (the typing gate):
src/shared/codex-screen.ts, src/renderer/lib/codexComposer.ts,
src/main/providers/codex/composer-submit.ts, src/main/providers/codex/
session-screen.ts and src/main/providers/types.ts (types only), and the
remote helper's typing gate (src/main/remote-helper/index.ts tabModels,
which now reads the registry's names). The gate's place and shape checks
are unchanged and pinned; a name reaches a pattern only escaped and bounded.
No IPC, preload, argv, credential, updater or webPreferences change: the -c
line moved in the conformance control, the record, comments and Sentinel's
words only. Not touched: the SSH statusline blast radius.
