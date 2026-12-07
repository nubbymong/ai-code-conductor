## 2026-12-07 -- beta.31 lane L15: channels in a Claude Code session (planning #544, part 1)

Premise: the owner, starting a Claude Code session with the extra CLI arguments
`--dangerously-load-development-channels server:agent-orchestration`, was refused with the
single 2.1.1 reason ("is set by the app, or changes the conversation, ..."). The owner's words
(2026-12-07): "Why would you block something that is genuinly useful. Hardening should make it
safe not remove the feature!" and "I need that feature fixed asap so it has to be in beta 31".
Base fb68cbc16 (2.1.3-beta.30). Built ahead of the beta.31 plan because of the "asap"; it
touches only the extra-arguments rule, its tests and the session dialog's hint words.

### Claude Code's channel syntax (the facts the rule follows)

- Two options. `--channels`: "Space-separated list of `plugin:<name>@<marketplace>` entries"
  (code.claude.com/docs/en/cli-reference, the `--channels` row). `--dangerously-load-development-
  channels`: "Enable channels that are not on the approved allowlist, for local development.
  Accepts `plugin:<name>@<marketplace>` and `server:<name>` entries. Prompts for confirmation,
  so it takes effect in interactive sessions. With `-p`, Claude Code ignores the flag" (same
  page). The channels page adds: "You can pass several plugins to `--channels`,
  space-separated"; "Being in `.mcp.json` isn't enough to push messages: a server also has to
  be named in `--channels`"; the development flag "skips the allowlist only. The
  `channelsEnabled` organization policy still applies"; "The bypass is per-entry"
  (code.claude.com/docs/en/channels and /channels-reference, "Test during the research
  preview").
- Values: one word each, `server:<name>` (a server in the session's MCP config) or
  `plugin:<name>@<marketplace>`; several separated by spaces, never commas. No other form is
  documented. The rule takes both forms after either option: Claude Code itself says at start
  when an entry does not register (not on the allowlist, not installed, or blocked by policy).
- Neither option is in `claude --help` ("Neither `--channels` nor
  `--dangerously-load-development-channels` appears in `claude --help` while the feature is in
  preview", the channels page); the installed CLI's help, read on 2026-12-07, confirms it.
- The `=` form: the CLI's help is in the Commander parser's format (`Usage: claude [options]
  [command] [prompt]`, list options written `<directories...>`), and it shows options taken
  as `--option=value` (`--output-format=stream-json`, `--debug=hooks,mcp`, `--tmux=classic`).
  Commander takes one value after an `=` sign and reads the next word as the prompt, not as
  another entry, while a list option given as its own word takes every following word up to
  the next one that starts with a hyphen. The rule reads both the same way. That the CLI
  parses with Commander is read from the help's format, not tried: this lane runs no Claude
  Code command but `claude --help`.

### What changed

- A (386facc35). src/shared/extra-args.ts: `channels` left the refused list; the two options
  are taken by their exact names (CLAUDE_CHANNEL_LONG, :163), so the development option is an
  exact-name exception to the `dangerously` stem and every other dangerously- option stays
  refused, --dangerously-skip-permissions among them. claudeChannelOption (:187) reads the
  value place: one entry after `=`, or every word up to the next one that starts with a hyphen,
  at least one; each must match CLAUDE_CHANNEL_RE (:167): `server:<name>` or
  `plugin:<name>@<marketplace>`, each name of letters, digits, dot, underscore and hyphen, never
  first a dot or a hyphen, at most 64 characters, case kept, no backslash. A channel-shaped word
  anywhere else is still an address word (CLAUDE_ADDRESS_WORD_RE, :144). Another spelling of a
  channel option (another case, a backslash, `--chan`, `--channels-x`) is refused, as before.
- C (8be689d80). One reason per family (CLAUDE_REFUSED_FAMILIES, :60), each saying what the
  options do and naming the dialog's own control where it has one: Starting model, Starting
  effort, Permission mode, the Working directory (Remote directory over SSH) with Local, SSH and
  SSH Persistent, the resume list a session opens with and Restart. A one-letter form says the
  long option it is short for; a leading part says which family it starts; the longest stem
  decides the family (--bg-spare is a helper's). The same stems are refused as before. The
  dialog's hint for the field says where channels go (SessionDialog.tsx:1378).
- B (92a0373a8) and D (dd199ef02): tests, below.
- Review fixes (one round, new commits on top). (1) The development option cut short or
  extended (`--dangerously-load-development-channel`, `--dangerously-load`,
  `--dangerously-load-development-channels-x`) said the permission-mode reason, which is untrue
  for a channel option and pointed at the wrong control; it now says the spelling sentence the
  `--chan` near misses already said (claudeDevelopmentChannelsNearMiss, :179, read before the
  family lookup at :243). Bare `--dangerously`, `--dangerously-` and every other
  `dangerously-` option keep the permission reason. Refusal itself did not change. (2) The
  smuggling and still-refused pins now assert the exact reason of the option smuggled, not only
  that the value is refused, so a refusal for the wrong reason turns them red. (3) The value
  place no longer ends a list at a word with a backslash before its hyphen: a POSIX shell drops
  the backslash (the list ends) but PowerShell keeps it, and Claude Code would read `\-d` as one
  more channel. Such a word is now refused (claudeChannelOption, :187), with its own reason when
  the word is refused on its own (`\--resume` says the conversation reason) and a backslash
  reason otherwise; nothing the base rule accepted is refused (the channel options were refused
  outright before). (4) CLAUDE_CHANNEL_RE is no longer exported: nothing outside the file reads it.

### Every path an extra argument takes, and what the tests prove there

1. The dialog: claudeExtraArgsProblem (SessionDialog.tsx:446-451), Save held (:507), saved
   trimmed (:548).
2. The pty:spawn schema: charset regex and extraArgsRefineOk (pty-handlers.ts:491-497).
3. The restore sanitizer: claudeExtraArgsProblem (sanitize-restored-spawn-options.ts:149-151).
4. Local launch: pty-manager.ts:6607 hands them to buildClaudeLaunchCommand, which places them
   last (spawn-claude-command.ts:1021) by claudeUserArgsOnLine (:482): each word single-quoted
   for Windows PowerShell, bare for a POSIX shell. The resume list forwards them after its own
   `--resume <id>` (scripts/resume-picker.js:1142).
5. The usual SSH path: pty-manager.ts:3797 and :3835, bare and last on a POSIX host's line;
   the Windows host's cmd.exe line through windowsLaunchCommand (:3834); the tmux wrapper
   single-quotes the same command (ssh-tmux.ts:538).
6. The session helper: remote-helper/index.ts:540 to claudeRemoteArgs
   (providers/claude/remote-launch.ts:141, one argument per word, last; :512), an argv no shell
   reads; on a Windows host an .exe's argument list or an npm shim's cmd.exe line with each word
   double-quoted (remote-helper/session.ts:583).
No launch-path file changed. Tests: spawn-claude-user-args.test.ts (local lines, every
route), spawn-claude-user-args-powershell.test.ts (Windows PowerShell 5.1 runs them with a stub,
CI only), claude-channels-shells.test.ts (new, CI only: sh, bash, zsh, dash and ksh run the
macOS/Linux line and the SSH line, bare and through `sh -c` as tmux does), pty-ssh-continue-
order.test.ts (the real SSH branch's line: POSIX host bare, reconnect, tmux; Windows host),
remote-launch.test.ts (the helper's arguments and argv), extra-args-guard.test.ts (schema and
restore), the session dialog's extra-arguments test under tests/unit/renderer (the dialog),
extra-args.test.ts (the rule).
Ten mutants, one per family, each turned its pins red: the rule's eight (the channel branch,
the name shape, the value place, the exact spelling, the shortened spelling, the exact-name
exception, the reasons, the longest stem), the local line's word quoting and the helper's one
argument per word. Seven more covered the review fixes: the spelling reason, the cut-short names,
the bare stem, the list running past a word that starts with a hyphen (pins: the options that end
a list are taken), the backslash ending a list, its reason generic, and its reason never the
option's own. The SSH lines are built in pty-manager.ts and providers/claude/ssh-shim.ts,
inside the SSH status line's blast radius, which this lane does not touch even for a mutant:
their new pins in pty-ssh-continue-order.test.ts were not shown red here. The real-shell file is
skipped on Windows, so a Windows-only CI run does not run it; it runs where ubuntu and macOS
unit tests run.

### Attack list for #320 (no adversarial pass here: betas skip it, one round before stable)

The pre-stable ADR-009 round should try, against src/shared/extra-args.ts and every path above:
- option smuggling: a channel followed by another option or word (`server:a --resume x`,
  `plugin:a@b --settings=x`, a backslashed `\--resume`, a value-place word that is a command or
  a path), an option glued in a value with `=` or `,`, a second channel option with an
  `=`-form value followed by more words;
- a channel name the session does not have: `server:<name>` naming no server, or one that a
  project's `.mcp.json` adds unseen (Claude Code's own consent dialog, the development prompt
  and its startup notice are the checks; does any app path skip them?);
- a hostile local MCP server pushing into the session: what a channel can make the session do
  once loaded (permission relay, the permission mode the session runs in, Ask Conductor and the
  app's own MCP server beside it);
- remote launches: the SSH line on a POSIX host, inside tmux, on a Windows host's cmd.exe, and
  the session helper's argv and shim line; a restored session's saved value;
- PowerShell and POSIX quoting: any character a channel may hold that a shell, PowerShell or
  cmd.exe reads (the rule allows letters, digits, `. _ - : @` and an `=` after the option);
  case and backslash spellings of either option;
- the `=` form: `--channels=`, `--channels==x`, `--channels=x y`, and whether the CLI ever
  reads the word after an `=` form as another entry;
- a backslash before the hyphen of the word that ends a list (`--channels plugin:a@b \-d`):
  refused now, because PowerShell keeps the backslash and Claude Code would read it as another
  entry; re-try it, and the same word after an `=` form (`--channels=plugin:a@b \-d`, taken by
  the rule: the backslashed word is then not part of a list, and any backslashed word that the
  rule takes, with or without a channel, reaches Claude Code on Windows with its backslash, a
  divergence older than this lane).

### Release sweep: user-facing surfaces this lane did not touch (AGENTS.md, "User-facing surface sweep")

Not this lane's files; they need a line for beta.31 or they will say the opposite of the rule:
- src/shared/app-knowledge.ts:29 (the Sessions section; the Feature Guide and what Ask Conductor
  knows): it says a word that starts with an address is refused and names no exception, so Ask
  Conductor would tell a user channels cannot be used. Add one sentence: a channel goes right
  after --channels or --dangerously-load-development-channels, as server:name or
  plugin:name@marketplace, several separated by spaces (or one after an = sign).
- src/main/ipc/pty-handlers.ts:497: the schema's error message lists the refused kinds and does
  not mention channels; accurate, but a channel in the right place is not "a server address".
- src/renderer/tips-library.ts: a tip for channels in Extra CLI arguments.
- src/renderer/changelog.ts and CHANGELOG.md: the beta.31 entry (the cut writes it).
- The guided tour and Feature Guide cards: none names extra arguments, so nothing to change.

### Lane L15s: the release sweep done (same day, on top of 086ba11ee)

Text and data only; no behaviour changed. Three of the sweep items above are done:
- A (5076634cb). app-knowledge.ts:29, the Sessions section, after the comma sentence: a word
  that starts with an address is taken in one place, right after either channel option; what a
  channel is (an MCP server that can push messages into the conversation, so messages can arrive
  that nobody typed; load only channels you trust); its two shapes, several by spaces or one
  after an = sign; --channels for the approved list (Anthropic's or the organisation's),
  the development option for others, with Claude Code's own warning at start that waits for go
  on or exit; Claude Code's startup notice; the exact spelling, every other --dangerously option
  still refused; a refused argument says what the option does and names the app's control.
  Read against code.claude.com/docs/en/channels and /channels-reference on 2026-12-07 ("the
  development flag bypasses the allowlist for specific entries after a confirmation prompt";
  the "Development channels warning" offers "I am using this for local development" or "Exit";
  "If you pass something that isn't on the effective allowlist, Claude Code starts normally but
  the channel doesn't register, and the startup notice tells you why"). The other sentences on
  extra arguments (the other assistant's rule, the known issue at :469) still hold under the new
  rule.
- B (c24af9e6b). tips-library.ts:1923, tip.claude-channels: the Claude Code mark (listed in
  tips-provider-mark.test.tsx), no platforms (every system), one body for all.
- C (948f6ced8). pty-handlers.ts:497, the pty:spawn schema's message: says the session dialog
  gives each option's own reason, and where a channel is taken. The refine is unchanged.
- D (8328a58af). Pins: app-knowledge.test.ts:3774 (the sentences and their order; every example
  the section or the tip gives is taken by the rule, and what they say is refused is; each
  control named is named by a refusal; the tip's mark, platforms and words) and
  extra-args-guard.test.ts:144 (the message for five channel attempts). Eight mutants, each
  restored after its run, turned their pins red: the section's text removed, its example made a
  refused one, a control renamed, the tip's example made a refused one, the tip limited to
  Windows, its mark removed, its warning sentence removed, the schema message's old words.
ADR-009 note for #320: pty-handlers.ts is on the IPC path; this lane changed only the words of
one refine message there, so no attack surface moved. One item for the pre-stable round: the text
now promises Claude Code's own development-channel warning at start; confirm it appears on
every launch path the app has (local, SSH, inside tmux, a Windows host, the session helper).
No CI run: text and data only; the changelog is the cut's.

### Not in this lane

A mark on the tab for a session with a channel loaded (a screen change, owner-approved design
first); the per-option review of every other refused option (#544 part 2, its own lane).
