## 2026-12-21 -- What a start on another machine is given (2.1.3-beta.42, #828, #829, PARI42 PR 6)

A session on another machine now gets, from the same code, what a local one gets: its settings, the canvas and browser skills, the
session id variable, the tool list notice after an attach, the effort and fast mode on its strip, the Codex cost and the word
that no limits are coming, and the count of Codex reviews. The app's side only for the status fields; no helper change.
The parity list (`tests/wp1/remote-parity.json`) closes D14, D17, D18, D33, D35, D41, D42, D44, D47 and D48, and keeps D45 (the
second assistant's half) and D46 (the worktree variable) as `missing` with a reason, each closed "later".

**One function writes the settings of both starts (D17, D44).** `src/main/hooks/session-settings.ts` `sessionSettings` is the pure
body of what `writeLocalSessionSettings` wrote; the local tests are unchanged. `claudeRemoteSettings(..., app)` calls it, so the
workflows switch, the status line kept when off, the three allow entries for the canvas reading tools (canvas_snapshot, canvas_review, canvas_inbox; canvas_render still asks, and Ask Conductor's own tool is never sent to a machine), a malformed `permissions`
value left alone and `deny` left alone are one rule. `claudeRemoteSettingsApp(o)` maps the app's three switches to the function's inputs: the workflows switch, the status line switch and whether the app serves its tools to the session.

**An account with only a machine tab is checked in the background (D18).** `account-usage.ts` `statusSeenOnMachine` (a per-tab
store, listed in `tests/wp1/session-contract.json`, not held 119): a tab on a machine that has sent no status line in this run does
not count as an open session of its account, also after an app restart and an attach, so the background check reads it; from its first
status it does not, and a new start clears the mark. One question in `openSessionsOn` for both sides. With the app's status
line off, a tab loses what only that line carries (context, cost, model and the session's name after a rename), as a local one does; it keeps
its conversation, which comes from its hook events (`claudeRemoteConversation`, kept by the tab's signals), and its account's limits still
reach the strip from this computer's reading of the account (the parity text says so).

**The canvas and browser skills on a machine (D45, the first assistant's half).** `src/main/canvas/canvas-plugin-text.ts` is the pure
text of the plugin (plugin.json and three skills), moved byte for byte out of `canvas-plugin.ts` (SHA-256 of each pinned in
`canvas-plugin-text.test.ts`). The launch gains `--plugin-dir <session folder>/plugin` and four more files; a NEW fixed script
`plugin` (not a step of `files`: the Windows `files` script had 7 of its 2,900 characters free) moves the four names into `plugin/`
on the machine, in both tables (`scripts.ts`, `scripts-windows.ts`, 2,690 of 2,900). One extra exec per start with tools.
`plugin` takes a closed set of four names (`PLUGIN_NAMES_RE`, built from the one tree), a 0700 folder, `mv -f`, no `rm`;
`unsession` and `sweep` already remove the whole session folder. The second assistant's half is left (`missing`, closes later).

**The session id variable (D46).** The main launch's environment gains the app's session id variable (`CLAUDE_SESSION_ID_VAR`,
kept in the provider package); the sign-in launch gets none. The worktree variable is left, with its reason in the list.

**The tool list notice after an attach (D47).** `tool-links.ts` `toolsChangedOn` is the one pure rule (given back, first
connection, the package says its CLI lists tools again: `ProviderRemoteLaunch.listsToolsAgain`); the local take-over and a start that
attached both ask it. `serve(..., opts)` gained `toolsChanged`.

**Canvas work of a machine's session (D48).** `pty-handlers.ts` stamps the canvas link for both kinds of session with the folder and
the conversation left out for a machine (they name a path there). This replaces the old condition.

**Status fields (D14, D42, D33).** The Claude mapping keeps `effort.level` and `fast_mode` and maps them as the local line does (a
short plain word, else dropped, so a level the app does not know yet passes on as it does locally; a boolean only). The Codex mapping adds `costUsd` from `computeCodexCostUsd` over the counts that
arrive (whole numbers, a known model; a missing cached count is none cached). A new test (`remote-status-fields.test.ts`) is scan A as
a plain test: per provider the one-sided fields are only the named ones.

**The word that no limits are coming (D35) and the review count (D41).** The provider package says the wait
(`ProviderRemoteLaunch.noReadingAfterMs`, from `providers/codex/no-reading-deadline.ts`, the constant the local tail now uses); the
tab's signals arm ONE unref'd one-shot timer per start, cancel it at the first status line that shows anything or the first hook event that names the conversation (the remote side of a claimed rollout, which keeps a local tab from being told), at the tab's end
and on a stop, and never arm it for a tab that waits for a pick, whose launch keeps no status line, or whose package names no wait.
`noteHelperNoReading` sends `{sessionId, usageUnavailable: 'no-reading'}`. The lane brief allowed no new
timer beyond three named ones; this timer is the plan's own D35, it was ruled accepted at the merge, and it is on the named list of
timers under `remote-helper` with its reason, which names the same four cancellers. The strip asks for the review count of a tab on a machine as for a local one (the old gate is gone).

**ADR-009 note (what this touches, what an attacker should try).** Touches: (1) the settings file a start on a machine is given: the
three allow entries, now the same as a local start's (try a `permissions` value of another type, an allow list that already holds the
entries, a `deny` the user wrote); (2) the environment and arguments of a CLI started on a machine: `--plugin-dir`, the app's session
id variable (try a session id with a space or a newline; it is the app's own id, never taken from the machine); (3) the two fixed
scripts: a new `plugin` script in each table with a closed pattern of the four names (`PLUGIN_NAMES_RE`) (try a name outside the four, a path,
a name with a control character, a run before the session folder exists, a link in the folder); (4) the tool server's serve option
`toolsChanged` (try a stream given back to a run that did not attach, a second connection, a package that does not list again);
(5) status input from a machine: `effort.level` and `fast_mode` and the Codex counts are untrusted (try an object, a huge
number, a negative count, a word that is not a short plain lower-case word). Not done here, for later PRs: PR 7, PR 8 and PR 9 of this lane, and
the second assistant's half of D45. No adversarial pass is run here; it is held to the RC round.
