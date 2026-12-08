# ADR-034: Extra CLI arguments are taken with a check and a mark, or refused with their own reason

- Status: Accepted (owner approval of the 2.1.3-beta.31 scope, "Yes", and of
  plan v4 on the Agent Canvas, "Approved", both 2026-12-07; planning #544,
  plan decision D18). Built by lanes L15 (channels), L16 (the table, the
  marks, the screen reading) and L16g (the named top border in the other
  readers); recorded by lane L11b.
- Date: 2026-12-08
- Related: ADR-009 (adversarial review; the passes for this change are
  tabled to the round before stable, #320), ADR-030 (one session helper on
  every machine), ADR-033 (canvas decisions, typed at the idle prompt)

## Context

A Claude Code config has one free-text field, Extra CLI arguments, whose
words go on the `claude` launch line after the app's own options. The 2.1.1
hardening held it to one rule (`src/shared/extra-args.ts`), read by the
session dialog, the `pty:spawn` schema and the restore step
(`src/main/sanitize-restored-spawn-options.ts`). That rule refused 65 option
names and families and four one-letter forms with one catch-all reason, and a
saved value it refused was dropped at start with only the app log saying so.

On 2026-12-07 the owner started a session with
`--dangerously-load-development-channels server:<name>` and was refused with
a reason that said the option "is set by the app", which is not true of it.
The owner's words, quoted exactly: "Why would you block something that is
genuinly useful. Hardening should make it safe not remove the feature!" and
"I need that feature fixed asap so it has to be in beta 31". The scope
comment that brought #544 into beta.31 asks, in its own words, that every
refusal names its own real reason, never the catch-all.

## Decision

**D18: an extra CLI argument is either made safe and taken (its value
checked, and the tab shows it), or it stays refused with its own true
reason.** Where the app sets the same thing from a control of its own, the
reason names that control as the screen does. Where no app control does the
same thing, the reason says so, and never points at a control that does
something else.

- One table decides every option of Claude Code 2.1.332's main command,
  shown in its help or not, and every argument it reads before its option
  parser runs (`CLAUDE_ARG_TABLE`; the census in
  `tests/unit/shared/extra-args.test.ts` walks the whole list against it).
  Each row has a decision and a reason of its own: `app-control` (the reason
  names Starting model, Starting effort, Permission mode, or the resume list
  and Restart), `not-a-session` (the session would not be a conversation in
  the tab; the reason says to run it in a Terminal only tab), `one-start` (a
  saved config would do it again at every start, Restart included),
  `internal` (one Claude Code, or a program that hosts it, passes for
  itself), `kept` (refused for a reason of its own) and `allow`. No
  catch-all reason is left.
- Taken, each spelled exactly, a value after its `=` sign checked
  (`CLAUDE_ALLOWED`): `--mcp-config`, `--plugin-dir` and
  `--plugin-dir-no-mcp` (a full path on the machine the session runs on: no
  relative path, which a cloned project could fill; no network path; no
  comma; no drive path for a Mac or Linux machine), `--strict-mcp-config`,
  `--agent` (an agent's name), `--teammate-mode=in-process` only, and
  `--allow-dangerously-skip-permissions`. With lane L15's two channel
  options, `--channels` and `--dangerously-load-development-channels`, each
  value `server:<name>` or `plugin:<name>@<marketplace>`.
- Word rules beside the table: the first word must be an option (Claude Code
  would read any other as one more of the app's own `--mcp-config` files);
  no word that starts with `=` (zsh reads `=name` as a program's path); the
  rules for an address word, a command word, a comma at a word's edge and a
  leading `@` stay.
- What a taken option shows (`src/shared/extra-args-marks.ts`): a tab that
  loads a channel, and its sidebar row, wear a small inbound-arrow mark whose
  tooltip names the channels and what a channel can do; the tab's tooltip
  lists the other taken options that change what the session reads or may
  do; the session dialog warns under the field for a channel, the
  development option and Bypass in the Shift+Tab cycle.
- Saved arguments the rule refuses are still left out at start, and the
  start says so on screen: the `pty:spawn` answer carries the note, shown
  once above the terminal, and the tab and its row wear a slashed circle
  whose tooltip gives the rule's reason.
- Nothing the app types reaches Claude Code's own questions. Claude Code's
  development channels warning is a blocking screen in the screen reading
  (`src/shared/claude-screen.ts`). A prompt button (sent or Type it only) and
  Announce go into a Claude Code session only while its prompt box is on the
  screen (`claudePromptRefusal`); a canvas decision typed at the idle prompt
  already waited for the ready, empty prompt. The app does not answer the
  warning for the user.
- The second assistant's refused list gives a reason per family too; nothing
  there became allowed.

**The hook fold-in, and why `--setting-sources` and `--restricted` stay
refused.** The app gives every Claude Code session a settings file through
`--settings`. That file copies the user's settings and folds in the hooks of
the user, project and local settings files, because a `--settings` hooks key
replaces the hooks Claude Code would otherwise apply. Claude Code reads that
file under `--restricted` and under `--setting-sources` too, so neither
option would keep out what it names: a cloned project's hooks would still run
under `--restricted`. The live check measured it on linux-x64 (lane L16's
fact F13): with both options started past the rule, the app's own
SessionStart, UserPromptSubmit and Stop hooks all arrived. The launch's
extra arguments do not reach the settings writers on this computer or over
SSH, so the fold-in cannot follow the launch yet. Both options are refused,
each with its own reason and a pointer to a Terminal only tab. The condition
to take them: the launch passes its arguments to the local writer and the SSH
setup, and the writers, the SSH setup script and the session helper's
settings fold only what the launch allows, with tests red without it on the
local, SSH and helper paths.

The same check measured `--mcp-config` beside the app's own (fact F14): it
adds the file's servers, and the app's own tool server stays, so the app's
`--mcp-config` needed no move.

## Consequences

- Every refused option says why under the field, and the Feature Guide, the
  tips, the user guide and the changelog say which seven options are taken
  and that each refusal is the option's own.
- A path with a space, an accented letter, an apostrophe or `~` cannot be
  given in the field (its character rule has none of them, and a space ends
  a word), so `--mcp-config` and `--plugin-dir` cannot name such a file or
  folder. Lifting it is launch-line quoting on four paths, a piece of work of
  its own (plan D28). Known issues says so, with the workaround.
- An option that belongs to one start (a resume by id, a fork, a pull
  request's conversations) stays refused in the saved field; a "for this
  start only" control is a later design (plan D28).
- The tab has no mark of its own yet while Claude Code waits at its
  development channels warning (plan S35); Known issues says to open the tab
  and answer it.
- Started with the real Claude Code only through the session helper on
  Linux: the development option on x86-64 and arm64, each other taken option
  on x86-64. A start on this computer, on the usual SSH path, and on a Mac or
  Windows machine through the helper is checked by unit tests only, and the
  live starts never showed the warning, so typing nothing into it is held by
  unit tests. Known issues says so.
- The rule, the `pty:spawn` schema and the words a launch line carries are on
  ADR-009's path list. Betas skip the pass by the owner's rule of 2026-11-15;
  the pre-stable round takes plan rows A16 and A17 and the lines lane L16's
  fragment adds, the fold-in among them.
