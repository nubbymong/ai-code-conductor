## 2026-12-10 -- beta.34 lane AC: Ask Conductor with mods (the approved v2)

Builds the approved "Ask Conductor with mods" v2 mockup (canvas 5811407c,
approved 2026-12-10 with no notes; scope-freeze direction of the same day puts
every approved, unbuilt design into beta.34). Lane base 1bfe445af.

What the Ask Conductor session on Claude Code now gets, and no other session:

- A Claude Code plugin of one hooks module, written by the app
  (`src/main/ask-conductor/mod/register.mjs`, `view.mjs`): the AICC mark as a
  13 by 6 cell Raster in the Welcome, the Spinner word "Conducting", the
  Placeholder "Ask Conductor", a band above the prompt (machines online,
  helpers healthy / needing a check, accounts by weekly band, live mark),
  read-only `/machines` and `/accounts` panes (Esc or the command again
  closes them), and the transcript row under the model's `app_state` call
  as one muted line of figures ("3 machines · 3 helpers · 10 accounts"; the
  full answer under ctrl+o, errors as the engine draws them). The welcome
  names the app's version from the folder itself (`hooks/app.mjs`, a
  version string alone), so it shows before the first read answers. Widths
  follow the band's and pane's own `bodyColumns`. Width steps are the mockup's:
  one row from 67 columns (84 with a check needed), words from 96 (113),
  the "needs check" words go under 57, the live mark under 45, the band under
  40; `/machines` drops Claude Code at 90 and under, Helper at 77 and under;
  `/accounts` drops Session at 71 and under. Nothing is drawn under the
  prompt and the hint line and status line are left alone.
- Its data: a read-only `app_state` tool on the existing Conductor MCP server
  (`src/main/ask-conductor/app-state-tool.ts`), offered only on a connection
  the server authenticated as a session that pty:spawn marked as Ask
  Conductor on Claude Code (`ask-sessions.ts`), with the built-in tools on,
  and asked again at each call. It answers what the window last handed main
  (`askConductor:state`, app window only), rebuilt field by field by the
  allowlist in `src/shared/ask-app-state.ts`: names as the Machines,
  Services and Accounts surfaces write them, states as words, shares and
  hours. No path, address, id or e-mail. This computer's Claude Code version
  is main's own last reading.
- Scoping: the mod folder (`<resources>/ask-mod`, rebuilt from nothing before
  each such launch, as the help folder is) reaches Claude Code through that
  session's environment alone (`CLAUDE_CODE_PLUGIN_DIRS`, appended after any
  list the user's environment already names). Nothing is written to the
  user's Claude Code folder. `mcp__conductor__app_state` is pre-allowed in that
  session's settings file only.
- Version gate: `ASK_MOD_MIN_CLAUDE_CODE` 2.1.337 (the engine types the design
  was drawn against carry Welcome, Placeholder, Spinner, AbovePrompt, Pane,
  Raster and `$.mcp.call`; 2.1.337 is the oldest version whose typings were
  read, so the floor is inferred from them, not from a run). The launch
  judges Claude Code's version by main's last reading when that already
  takes the mod: no wait, and a fresh `claude --version` reading starts
  beside the launch (`askModAhead`) only so main's reading is current for
  the next one (a roll-back below the floor is then judged on the next
  Ask start). A version main does not know, or knows to be older, is read
  afresh and waited for, bounded at 3 s beside the wait for the folder's
  agents, so a Claude Code installed or updated since start-up is judged by
  what is installed now; no answer in time falls back to main's last
  reading, and an older or unread Claude Code starts plain Ask Conductor, no
  error. The folder is hardened off the main thread
  (`hardenCredentialDirOffThread`) in the same window. Ask Conductor on the
  other assistant is not marked and keeps working unmodded.
- The busy reader (`src/shared/claude-screen.ts`) passes over up to two of
  the band's rows (a `▎` lead) above the prompt box, so a retry or a
  background-agent row the band pushed up still reads as busy.
- Load: the window hands the helper cards the title bar's Services cap
  computed (`latestHelperCards.ts`) rather than running the same reads a
  second time, reads the accounts' figures again each minute (the Switch
  Account list's own `reloadKnown`: `accountUsage.lastKnown` alone, not a
  second opening of its sign-in, session and machine reads), and the
  server writes no debug line per `app_state` read (the mod reads it every
  few seconds).
- The session's reads stop only when the session ends for good (exit, a
  restart of the process, the mod turned off); a /clear or a resume goes on
  in the same load and raises no new start, so the reads go on through it.

The header: the sentence under the title is gone, and Past discussions is the
18 px neutral pill of the mockup (`data-ux-id="ask-band-history"` kept).

Planning #320 list (security-sensitive surfaces this change touches; betas
skip the ADR-009 pass, one round before stable):

1. Conductor MCP server: a new tool, `app_state` (read only, no arguments),
   gated per connection on the authenticated session's Ask mark.
2. IPC/preload: a new renderer -> main channel, `askConductor:state`, app
   window only, payload rebuilt by an allowlist, never logged.
3. PTY env for a launch: `CLAUDE_CODE_PLUGIN_DIRS` set for a marked Ask
   launch (providers/claude/spawn.ts), from a folder main rebuilt.
4. Per-session settings: one more pre-allowed tool, Ask launches only.
5. The mod's `hooks/app.mjs`: the app's version written into module code;
   only a version-shaped string is written (anything else writes `""`).
6. Ask launch: a fresh `claude --version` probe (the existing probe, no
   shell; started on every such launch, waited for only while main's
   reading does not already take the mod) and the folder's ACL hardening
   off the main thread, both bounded.
7. Shared screen reader (`claude-screen.ts`): what reads busy above the box.

What is and is not proven. Unit tests (with a stand-in engine) cover each
hook's tree, the widths, the toggles, the stop reasons, the tool row, the
gate, the fresh reading and the allowlist; each fix of the review round has
a test that goes red without it. The real-CLI conformance leg (dispatch with
`claude_rc_version`) checks that the generated folder passes `claude plugin
validate` on Windows, macOS and Linux for a Claude Code that takes it, and
that the floor version is handed none. It also runs the mod under that
Claude Code's own test kit (`claude plugin test`,
`tests/integration/ask-conductor-mod.plugin-test.ts.txt`); that run is a
gate (see the third run below). Not proven at all: the drawing in xterm,
which needs a signed-in Claude Code in the app's own terminal on each OS.

Review round (independent review of the build): the session.end stop
reasons, the tool row, the band rows in the busy reader, the fresh version
reading, Esc and toggle on the panes, the one helper-card read, the minute
account re-read, the off-thread hardening, the quiet `app_state` debug log,
`bodyColumns` first, the welcome's version from the folder, and the unused
`askBandSummary` removed. The lane's two changelog lines were taken out:
the cut writes the changelog.

What the first CI run of the lane found (run 48675726498): Claude Code
2.1.341's `claude plugin validate` refused the hooks module on all three
systems, because `$` was handed to a helper declared inside `register`
(the validator follows `$` statically: only `$.noun.event(...)`, or handed
to a function declared at the top of the file). The helpers that take `$`
now sit at the top of `register.mjs` with the load's state handed to them,
and `tests/unit/main/ask-mod-dollar-rule.test.ts` reads the written module
by that rule, so the shape is held by a unit test too. The same run's
host-quarantine meta test flagged the folder test that plants a junction;
that test moved to `ask-mod-links.test.ts` with the quarantine header, so
`ask-mod.test.ts` plants nothing. The second run (48678889781) was green:
`claude plugin validate` passed on all three systems, and under the
kit's own engine the welcome's mark, the band, both panes and the tool row
passed; the placeholder case failed on the test's own stand-in (it drew a
tree where the engine takes only the rewritten words, which is what the
mod hands it), and the stand-in was corrected after it.

The third run (48680944566, on the lane's tip 709b710e6, dispatched with
`claude_rc_version` 2.1.341) was green on every job it ran: `claude plugin
validate` passed, and the kit's test passed, 4 pass and 0 fail, on
windows-2025, macos-latest and ubuntu-latest; the floor legs (2.1.278) were
handed no mod, as designed. That is what the kit's run was held back for,
so `claude-cli-conformance.test.ts` now requires exit 0 from it, and a
run that does not run is red too. The validator's only note on the hooks module in
every log was "gating hook without .catch" for both `command.run` hooks.

Second review round (independent recheck of the review round, ACr):
- the kit's run is a gate, as above;
- a Claude Code that main already reads as taking the mod is not waited on at
  an Ask launch: the fresh `claude --version` reading starts beside it and
  only updates main's reading for the next launch; only an unknown or older
  version is read afresh and waited for, bounded (pinned in
  `ask-mod.test.ts` and, at the launch, `ask-mod-launch-ipc.test.ts`);
- `/machines` and `/accounts` answer `{}` when an open or a close is
  refused, and both registrations carry a `.catch` (the validator's rule for
  a hook that answers for itself; `ask-mod-dollar-rule.test.ts` reads the
  written module for it);
- the minute's re-read of the accounts is `reloadKnown` on the list
  (`switch-list-reload-known.test.tsx`), not a second opening of all four of
  its reads, so none of the duplicate polling the one helper-card read removed
  is back;
- fixtures use only stand-in names (acct_N, mac-studio, pi5-1-nvme): no name
  from a mockup or from the owner's machines in any test or note.

Not run yet: the unit legs on Linux and macOS (the lane's dispatches run the
Windows test parts only, `Test (matrix.os)` was skipped). `ask-mod.test.ts`
(the POSIX chmod path), `ask-mod-links.test.ts` (a real symlink off
Windows) and `claude-screen-ask-mod.test.ts` first run there on the
aggregate PR, and are to be read there.
