# ADR-049: The app's own Codex keys stay on -c, on a closed list that only shrinks

- Status: Accepted (part of the approved beta.38 scope plan: the Codex `-c`
  lane). Built by that lane: the read, the scan and the conformance case.
- Date: 2026-12-13
- Corrected: 2026-12-14. The legacy list and the refusal of any other `-c`
  key begin at rust-v0.175.0, not 0.177.0: `utils/cli/src/legacy_fields.rs`
  is absent at rust-v0.174.0 (commit 2d42293d) and present at rust-v0.175.0
  (commit e238de1b), whose `utils/cli/src/config_override.rs` is byte for byte
  the 0.177.x file. The decision is unchanged; the line it names moved, with
  the conformance control, Sentinel's words and the record
  (`tests/fixtures/cli-config-routes.json` legacyFrom).
- Added to: 2026-12-22 (2.1.3-beta.42, #852). A twentieth key,
  `approvals_reviewer`: a named permissions choice says at the launch who
  answers Codex's questions, and a new session on Default says none. No
  flag sets it to the user (`--approve-for-me` sets `auto_review` only, with
  the sandbox and the approval policy), and it is on the legacy list (read
  at rust-v0.175.0, 0.177.1, 0.177.4 and 0.179.0). Also one exception to
  decision point 4: a launch that carries none of the app's `-c` keys gets
  `--no-daemon` where the CLI's version is known to be 0.156.0 or later, so
  that it runs embedded, with the environment of its own tab.
- Added to: 2026-12-23 (2.1.3-beta.43, #879). What a user chooses for Codex
  lives in `config.toml`: a new session's line on this computer leaves off its
  effort key where `config.toml` already says the same, and its approver key
  too except on Standard, Read-only and Plan (the app always says itself who
  approves where Codex asks you); a background run uses `codex exec`'s own
  flags where the version has them. The amendment at the end is the rule.
- Added to: 2026-12-26 (2.1.3-beta.45, GUIDE45). Three keys, given to the
  text-only analysis alone and from 0.179.0 alone:
  `include_environment_context`, `skills.include_instructions` and
  `tools.experimental_request_user_input.enabled`, each `false`, so that the
  request carries no environment block and no list of the account folder's
  skills, and offers no tool that asks the user a question. No flag sets
  any of them, and all are on the legacy list (read at rust-v0.175.0,
  0.177.1, 0.177.4, 0.179.0 and 0.180.0). Like the amendment of 23 Dec, an
  exception to decision point 4: an older or unread version keeps its line.
- Related: ADR-009 (the lane touches PTY argv construction; its note is in
  the lane's fragment). Numbered 049 because ADR-048 (a held agent session
  outlives the app) is the last ADR before this one on the beta.38 branch.

## Context

The app sets 19 config keys on a Codex launch with `-c key=value`: effort,
the Windows sandbox, the deny profile, the tool server and its approvals,
hooks, the Ask bounds, the headless runs' switches and the daemon key. Codex
deprecated `-c` in 0.175.0 (corrected 2026-12-14, above). From then on it takes a key only if the key is on
its frozen list of legacy fields, and it refuses an unknown key even without
`--strict-config`.

The lane read Codex's own source at four tags: 0.153.4 (the minimum), 0.155.1
(the pinned version), 0.177.1 and 0.177.4. No supported version has a
dedicated flag for any of the keys. The one exception, `--no-daemon` for
`features.daemon_auto_start`, exists only from 0.156.0. The only per-launch
layer, `-p/--profile`, fails five findings. Its file must live in the
account's folder; it ranks below a trusted project's config while `-c` ranks
above it; Codex writes its own settings, hook trust among them, into it;
hook trust is keyed by the file's path; and the headless runs read no
profile. Every key is on the legacy list at 0.177.4. The record is
`tests/fixtures/cli-config-routes.json`, and the lane's fragment
(`CONTEXT.d/2026-12-13-b38-launch-config-routes.md`) gives each finding.

## Decision

1. **Every key the app sets stays on `-c`.** A key moves to another route
   only when that route exists at every supported version and keeps what
   `-c` gives: a rank above a project's own config, none of Codex's own
   writes, and a hook's trust from one launch to the next.
2. **The list is closed and only shrinks.** The 19 keys are named in the
   record, each with the launch kinds it is on, why it is kept, and what
   would lift it. A scan builds every launch kind with the real builders
   and fails on a key off the list, a key on more or fewer launch kinds than
   the record, `--config` or a glued `-c`, or the user's words not last. A
   new key fails the scan until the record and the read carry its row. A
   key that moves off `-c` leaves the list in the same commit.
3. **The app's own keys are never written into an account's `config.toml`.**
   No managed block, no per-launch file in the account folder, here or on
   another machine.
   Dated 2026-12-22 (ADR-068, #846): the user's own settings are written into an
   added account's `config.toml` by the settings part. Those are the user's
   keys, not the app's, so this rule stands as it was.
4. **No version gate.** The launch line is the same at every supported
   version. A route that exists only from a version newer than the floor is
   taken when the floor reaches it, not earlier for some versions.
5. **What lifts a key.** For 18 keys: a dedicated flag for it, or a
   per-launch layer that ranks with `-c`, takes none of Codex's own writes
   and keeps a hook's trust, present at every supported version. For
   `features.daemon_auto_start`: a floor of 0.156.0 or later, when
   `--no-daemon` replaces it on one line for every version.

## Consequences

- No launch line changes with this decision; it records why each stays.
- A Codex release that shrinks the legacy list breaks a launch. Two things
  catch it: the real-CLI conformance case loads every kept key on each leg
  the dispatch runs, with a control key that must be refused from 0.175.0,
  and Sentinel's Codex launch surface names the list.
- Raising the supported floor, or writing an account's `config.toml`, are
  the other readings of the question; each needs its own decision.
- A launch with none of the app's keys (no effort, tools off, hooks off, not
  on Windows) is not forced embedded. Only `--no-daemon` would do it, and it
  waits for the floor in point 5. Replaced 2026-12-22: it gets `--no-daemon`
  where the version is known to take it (Added to, above).

## Amendment, 22 Dec 2026 (2.1.3-beta.42, #845): the warning from 0.179.0

From 0.179.0 Codex says once a launch that `-c` is deprecated for the keys
that now have a flag or a setting of their own. A session with an effort
(`model_reasoning_effort`) or a named permissions choice
(`approvals_reviewer`) shows it as a warning count under its prompt, which F2
reads; `codex exec` says it of `agents.enabled` in the background runs. The
keys still apply. A session's two keys stay on `-c`; the routes that were read:

- A flag on `codex`, `codex resume` or `codex fork`: no effort option at
  0.153.4, 0.155.1, 0.179.0 or 0.180.0-alpha.21, and no flag that names the
  user as the reviewer.
- `--profile`: the findings above stand.
- `config.toml`, the account's or the project's: not per tab, and rule 3.
- A Codex home for each tab: loses its sign-in, its conversations and the
  trust of its hooks.
- An environment variable or a defaults file: neither exists.
- An app server request once the tab is up: needs an app server of the app's
  own behind every tab, here and on other machines.
- Typing `/model --reasoning=<level>` once ready: only from 0.164.0 (two ways
  to start a tab), and it waits behind the start-up screens.

**What lifts it:** an effort flag on the interactive `codex` (and one for the
reviewer), at which the line moves by rule 4.

**Rule 4, made exact:** a background run whose Codex version the app has read
may use a flag from the version that has it. A session's line stays one for
all versions until its flag exists.

**The net:** the conformance run starts every launch line the app builds and
fails on a warning that names a key or a flag of that run and is not on the
reviewed list (`ALLOWED_APP_WARNINGS`, codex-conformance-lib.ts): the two
keys above on a session and `agents.enabled` on a background run, from
0.179.0, each required to be seen where the run passes it. On the real TUI it
reads the count and what F2 says of it.

## Amendment, 23 Dec 2026 (2.1.3-beta.43, #879): what a user chooses lives in config.toml

The owner's rule: what a user chooses for Codex lives in `config.toml`, the
account's or a project's, not on the command line. The app's own wiring (its
tool server, hooks, bounds and sandbox entries) stays on `-c`: written into a
user's file it would show in every Codex outside the app.

**What was proved** with the real CLI, 0.179.0 and 0.180.0, in a test home
(cases that stay in the conformance run):

- A `-c` of `model_reasoning_effort`, `approvals_reviewer`, `web_search` or
  `agents.enabled` on a session draws the warning; the same values in the
  account's `config.toml` draw none. `codex exec` warns of `agents.enabled`
  at 0.179.0, and of all four at 0.180.0, each naming its flag.
- With neither key on the line the account's file gives both, a trusted
  project's `.codex/config.toml` outranks it, an untrusted one's does not,
  and keys on the line outrank them all.
- A resumed conversation keeps its own approver and effort over every file;
  with a model named (`-m`) the file's effort counts.
- The interactive `codex` and `codex resume` of those two releases have no
  option for the effort or the approver.

**The rule, for a session on this computer** (0.179.0 on; below it there is no
warning and the line is as it was). One reader decides
(`codexStartFilesSay`, over the settings part's TOML reader, ADR-068):

- It reads the account's `config.toml` as it stands after the merge, and each
  project `.codex/config.toml` from the start folder up to the project root as
  Codex takes it (a `.git` file, or a `.git` folder that holds HEAD). A
  project's file can only keep a key on, never give one, so its trust is not
  judged. It reads only where a key could be left off, and only on a local
  drive. A start folder that cannot be resolved (a drive whose server is
  gone) keeps both keys.
- The effort is left off where the file says the tab's effort: on a new
  conversation, and on a resume that names a model.
- The approver is left off on a choice that never asks, and on a new
  conversation whose choice is Codex's own reviewer. Where Codex asks the user
  it stays on the line: the app always says itself who approves there.
- A file that cannot be read or is not TOML, project root markers of the
  user's own, or a `profile` selector: both keys stay. So they do on the list
  of conversations, where Codex takes the chosen one's values.
- A session on another machine is as before (#889): its project files are not
  read at a start, and the words of a launch may not depend on a further read
  there.

**Which new session on this computer still shows the warning** (0.179.0 on).
"Says" means the account's `config.toml`, with no project file saying
otherwise. Where the reason is Standard, Read-only or Plan, it is this: the
app always says itself who approves where Codex asks you.

| Permissions | No Effort of the tab's own | With an Effort of the tab's own |
| --- | --- | --- |
| Default | No warning. | Warns, until `config.toml` says that level. |
| Standard | Warns. Only another Permissions choice takes it away. | The same. |
| Read-only | Warns. Only another Permissions choice takes it away. | The same. |
| Plan | Warns. Only another Permissions choice takes it away. | The same. |
| Approve for me | Warns, until `config.toml` says `approvals_reviewer = "auto_review"`. | Warns, until it says that and that level. |
| Auto | Warns, until `config.toml` says `approvals_reviewer = "user"`. | Warns, until it says that and that level. |
| Unrestricted | Warns, until `config.toml` says `approvals_reviewer = "user"`. | Warns, until it says that and that level. |

**Rule 4, made exact again:** a session's line may leave one of these two keys
off by the version read; it never moves a key to another route. Background
runs, here and on another machine, by the version of the Codex that runs them:
`--no-subagents` from 0.179.0, `--effort` and `--web-search` from 0.180.0.

**A file of a tab's own (`--profile`), read again.** It does carry both values
to a new conversation. The five findings: it lives in the account's folder
(so); it ranks below a trusted project's file (so, proved); Codex writes its
own settings into it (not seen for the pick the proof made); hook trust is
keyed by the file's path (not read again); the headless runs read no profile
(`codex exec` takes `--profile`, but those runs pass `--ignore-user-config`;
not proved again). And on a resume a profile's effort counts, and the approver stays the
conversation's own.
So a tab whose choice differs from the files keeps `-c` for that key, and the
known issue says so.

**What lifts it:** an option on the interactive `codex` for the effort and for
the reviewer.

**The net:** the reviewed list holds the two keys on a session and nothing on a
background run; a session whose `config.toml` says its choice must draw no
warning naming either key.
