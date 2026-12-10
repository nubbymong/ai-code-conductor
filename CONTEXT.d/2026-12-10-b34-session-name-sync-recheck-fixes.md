## 2026-12-10 -- beta.34 lane NS: the recheck round on the session name sync

An independent recheck of the review round (fragment
2026-12-10-b34-session-name-sync-review-fixes.md) found three points: one
MINOR in the Feature Guide, one NIT in a test and the protocol doc, and one
MINOR the review round had left open (a /rename on a legacy SSH tab). This
round fixes all three.

### Fixed

- Feature Guide, sessions section: it said a name given to the tab "reaches it
  at the next Restart" as fact. Whether Claude Code 2.1.332 applies `--name`
  to a resumed conversation that already holds a name is not recorded live. The
  clause now claims what is proved: a name given to the tab reaches Claude
  Code at the next start; after a rename in the app, a conversation it resumes
  may keep the name it already holds (not checked yet), and then a /rename in
  that run does not reach the tab (the pickup takes a name only in a
  conversation that has carried the tab's name). The capture leg that would
  settle it was not run in this round.
- A /rename on a legacy SSH tab now renames the tab. Both remote status line
  shims (providers/claude/ssh-shim.ts, SSH_STATUSLINE_SHIM and
  SSH_STATUSLINE_SHIM_WINDOWS) add two fields to their status object, from one
  shared snippet (SHIM_NAME_FIELDS_JS) so they cannot drift:
  `sessionName` (Claude Code's `session_name`, its first 128 code points, so
  inside the watcher's 256-unit bound on a status string, which drops a longer
  one whole) and `conversationId` (its `session_id`). The second is beyond the
  one field the review asked for, and needed: the shim sends no transcript
  path, so without it every conversation of the tab falls under one key in the
  pickup, and after a /clear the new conversation's generated title would
  rename the tab (the defect the review round fixed for helper tabs). Both ride
  the tunnel POST and the legacy OSC sentinel. The parse path needed no
  change: the /status ingest and the terminal parser both end in the watcher's
  shape filter, which keeps a string field of at most 256 units, and the
  renderer's subscription is per session whatever its kind.
- The changelog entry and the Feature Guide no longer say the usual SSH path
  is left out of the /rename sync (changelog.ts and CHANGELOG.md, one clause).
  No new entry: the cut writes it.
- remote-signals.test.ts: the status test used a fixture session id that is
  not UUID-shaped, so it passed only because the id was dropped. It now uses a
  real UUID, asserts the host's id arrives only as `conversationId`, that the
  line carries no `sessionId`, and is retitled. statusline-helper-status.test.ts
  adds the dispatch half: the delivered `sessionId` is still the tab's, with
  the host's id as `conversationId` and the name as `sessionName`.
- docs/remote/helper-protocol.md, the status keep list, now names
  `session_name` and what `session_id` becomes (`conversationId`, UUID shape
  only, a display key for the name pickup). A test ties the list to
  CLAUDE_STATUS_KEEP, so a field added there without the doc goes red.
- Comments in shared/types.ts and renderer/lib/sessionNamePickup.ts say the
  usual SSH path's shims carry the name too.

### Proved

Unit tests only for the shims: tests/unit/providers/claude/ssh-shim-session-name.test.ts
runs each shim's real source (taken from the setup script that writes it to the
host) with stand-ins for its modules, by the POST and by the OSC sentinel, and
ties what it sends through the /status ingest and the terminal parser's call to
the payload the renderer is sent; session-name-pickup.test.tsx adds a tab on
the usual SSH path (rename, /clear, account fields on the same tick). No live
SSH run: the owner retired test:live:ssh on 2026-11-22, so neither shim has run
on a real host or under tmux in this round. Each new pin was run red against a
mutant of the code or words it pins (logged outside the repo) and green after.

### Still open

- Whether Claude Code applies `--name` to a resumed, already-named
  conversation (one capture leg: scripts/ci/b32-capture.cjs, not this lane's).
- A /rename typed after a /clear or an in-session /resume is not taken until
  the next start, on every tab kind (unchanged).

### ADR-009 notes for planning #320 (betas skip the pass)

- providers/claude/ssh-shim.ts is in the SSH statusline blast radius and is
  listed for #320. The change is two host-controlled fields on a status the
  host already controls: `sessionName` (display text, cut to 128 code points
  by the shim and bounded to 256 units by main's shape filter, cleaned and cut
  to 80 characters by the renderer before a tab takes it) and `conversationId`
  (any string up to 256 units on this path; the helper path checks UUID shape).
  Neither is a route: the tab's id comes from the authenticated token (POST)
  or from the terminal the sentinel arrived on (OSC), and the host's id is
  never read as it. A host can now rename its own tab, as a helper host
  already could; the name reaches a launch line only through the app's own
  quoting (session-name-launch.ts).
- docs/remote/helper-protocol.md says a remote CLI session id is "never a local
  map key". The name pickup keys on it (`conversation:<id>`, in one tab's own
  memory, at most 32 a run). The keep list now says so as the one exception;
  the general sentence is left as it was.
