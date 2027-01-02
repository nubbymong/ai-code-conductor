## 2026-12-24 -- A tool call that runs through in a held Claude Code session on this computer starts no process (lane HOOK43 PR 3, ADR-061)

Why: the two hook events of a tool call each started a process of the helper's.
The holder can take them as local requests (PR 2); this makes the app ask.

What changed:

- A holder for a Claude Code tab on the app's computer is started with
  `--hook-port`. Before the launch the app asks `hook.listen` and writes
  `PreToolUse` and `PostToolUse` as http entries (127.0.0.1, `X-CCC-Hook-Token`,
  `timeout` 5). Every other kind stays the command, so a tool call that fails or
  asks for permission (`PostToolUseFailure`, `PermissionRequest`) still starts
  a process for that event. Remote start lines are unchanged, and Codex
  declares no http form.
- Whether a launch may post is the Claude package's answer
  (`providers/claude/tool-post.ts`): the CLI is a known version of the
  package's floor (2.1.278) or later, and no settings file it reads, decoded as
  Claude Code decodes it, turns on the sandbox, lists `allowedHttpHookUrls` or
  cannot be read. Otherwise every kind is a command and the app log says why,
  once, with no address and no token.
- The same if the holder offers no port or refuses, or if a session of this run
  ended five turns with no tool event by http.
- The listener takes a request's head as its bytes come (a read with a 5 ms
  limit), where it looked for them every 5 ms.

Read from the real CLI (2.1.278 and 2.1.358; Windows, Linux, macOS; CI run
51565353433):

| What | Reading |
|---|---|
| Request | `POST /event HTTP/1.1`, `Content-Length` (no chunks), `Host: 127.0.0.1:<port>`, `Content-Type: application/json`, no `Origin`, no `Expect`, the token header as written |
| A proxy in the environment (15 settings) | no hook request went through it |
| Listener answers 401, closes, or is absent | the tool runs; the CLI notes a hook error |
| Listener takes the request and never answers | the tool runs, held about 10 s with a 5 s limit (5 s before, 5 s after) |
| The holder is killed hard | the program in its terminal ended within 0.35 s, started directly or typed into a shell |

So the holder needed no change, and no fall-back for a proxy was built (the
plan had one; the CLI does not send a loopback hook through a proxy).

The time limit is 5 s and not 2: the holder answers a body that waits out its
own time only after 2 s. The worst a person would feel, from a holder that
takes a request and never answers: each tool call of that tab held by at most
5 s before it runs and 5 s after, until the tab is restarted (such a holder has
the tab's terminal too, so the session is no worse off for the port).

Where something the app cannot read keeps the posted events away while the
command ones still arrive: after five turns with no tool event by http,
sessions started later in that run of the app use the command form. A chat that
used no tool in five turns is taken for one too: it costs speed, nothing else.
In a session that is really blocked, Needs you clears and the canvas queue
moves at the next prompt or Stop only.

Tests: `tests/unit/providers/claude-tool-post.test.ts` (who may post);
`tests/unit/main/session-helper-manager.test.ts` (flag, order before the
launch, each fall-back and its one line, gateway off, `disableAllHooks`, the
five turns, take-over); `session-helper-launch-prepare.test.ts` (the awaited
step); `tests/unit/hooks/session-hooks-helper-block.test.ts` (the file, and no
token left after a refused launch); `boot-cleanup-own-files.test.ts` (the
mixed file); `session-signals-helper-intake.test.ts` (a posted event may
overtake a command one). `tests/integration/claude-cli-http-hooks.test.ts`
(CI only): the real CLI and a real holder, one tool call and one subagent's;
events posted while no app is connected; helper starts and, on Linux, processor
time by command and by http. `helper/tests/hook_http.rs`: a head that comes in
pieces, a place given away while a head is waited for, a head that never ends.
No baseline test's assertions changed.

Red first: no commit of the first round shows a test failing. Of those added
after the review, the version floor, the UTF-16 file and the Windows build check
failed before their change; the take-over one was checked by changing the code
so that it fails; the listener's three were not run against the old code (Rust
builds in CI only).

Measurements (one event: Linux, 400 each way, the helper's side):

| | By command | By http |
|---|---|---|
| Helper processes the CLI started, one conversation with 3 tool calls (Linux, macOS; not counted on Windows) | 11 | 5 |
| Processor time of one event (run 51565353433) | 2.0 ms | 0.3 to 0.4 ms |
| Wall time of one event, with the head read as it now is (run 51584428681) | 3.7 to 4.3 ms | 0.7 ms |

Before the head read was changed the wall time by http was not better: 5.5 to
5.6 ms against 3.3 to 3.8 ms by command (run 51565353433), because the listener
looked for a request's head every 5 ms. The later run read 2.2 to 2.5 ms of
processor by command and 0.4 ms by http.

Programs started and processor use, this build against 2.1.3-beta.42 (the perf
job of run 51565353433, on a Windows runner):

two hours, ten tabs, the stand-in Claude Code with 2 tool events a second in
each tab, one run each of 2.1.3-beta.42 and this branch at 320ec52a3. Programs
started in ten minutes, counted from Windows' own trace: beta.42 about 24,000
(the first forty minutes; after that the recorder no longer kept up with it,
so its later counts are too low and are not used), this branch about 670, the
same from start to end. In each tab this branch started one helper about every
20 seconds, for the events that still run a program. The app's processor use
in the four readings: beta.42 104, 105, 103 and 2.7 at rest, this branch 98,
90, 95 and 2.8, in percent of one core; one run each, so a difference of this
size may be chance.

Adversarial pass (ADR-009): owed to the one pass over the release candidate.
What it has to look at from this change: the token and port written into the
session's settings file and taken out again (`helper-hook-commands.ts`); the
reading of the user's and the machine's settings files (`tool-post.ts`); the
`hook.listen` request and its reply (`connection.ts`, `protocol.ts`); the step
before the launch and its fall-backs (`manager.ts`, `helper-pty.ts`); the
listener's head read, changed here (`helper/src/hook_http.rs`); and what PR 2
named. The author does not attack it.

Left for later: nothing of this plan. Machines other than this computer and
Codex keep the command (ADR-061).
