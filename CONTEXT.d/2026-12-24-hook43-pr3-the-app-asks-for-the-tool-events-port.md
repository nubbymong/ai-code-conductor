## 2026-12-24 -- A tool call in a held Claude Code session on this computer starts no process (lane HOOK43 PR 3, ADR-061)

Why: the two hook events of a tool call each started a process of the helper's.
The holder can take them as local requests (PR 2); this makes the app ask.

What changed:

- A holder for a Claude Code tab on the app's computer is started with
  `--hook-port`. Before the launch the app asks `hook.listen` and writes
  `PreToolUse` and `PostToolUse` as http entries (127.0.0.1, `X-CCC-Hook-Token`,
  `timeout` 5). Every other kind stays the command. Remote start lines are
  unchanged, and Codex declares no http form.
- Whether a launch may post is the Claude package's answer
  (`providers/claude/tool-post.ts`): the CLI is a known version of 2.1.278 or
  later, and no settings file it reads turns on the sandbox, lists
  `allowedHttpHookUrls` or cannot be read. Otherwise every kind is a command and
  the app log says why, once, with no address and no token.
- The same if the holder offers no port or refuses, or if a session of this run
  ended five turns with no tool event by http.

Read from the real CLI (2.1.278 and 2.1.358; Windows, Linux, macOS; CI run
51561019312), before anything asked for the port:

| What | Reading |
|---|---|
| Request | `POST /event HTTP/1.1`, `Content-Length` (no chunks), `Host: 127.0.0.1:<port>`, `Content-Type: application/json`, no `Origin`, no `Expect`, the token header as written |
| A proxy in the environment (15 settings) | no hook request went through it |
| Listener answers 401, closes, or is absent | the tool runs; the CLI notes a hook error |
| Listener takes the request and never answers | the tool runs, held about 10 s with a 5 s limit (5 s before, 5 s after) |
| The holder is killed hard | the program in its terminal ended within 0.3 s, started directly or typed into a shell |

So the holder needed no change, and no fall-back for a proxy was built (the
plan had one; the CLI does not send a loopback hook through a proxy).

The time limit is 5 s and not 2: the holder answers a body that waits out its
own time only after 2 s. The worst a person would feel: one tool call held by
at most 5 s before it runs and 5 s after, until the tab is restarted; after
five such turns, sessions started later in that run of the app use the command
form. A chat that used no tool in five turns is taken for one too: it costs
speed, nothing else. In a session that is really blocked, Needs you clears and
the canvas queue moves at the next prompt or Stop only.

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
time by command and by http. No baseline test's assertions changed.

Measurements (processes and processor time, before and after) are in the CI
run's readings and go in the pull request.

Adversarial pass (ADR-009): owed to the one pass over the release candidate.
What it has to look at from this change: the token and port written into the
session's settings file and taken out again (`helper-hook-commands.ts`); the
reading of the user's and the machine's settings files (`tool-post.ts`); the
`hook.listen` request and its reply (`connection.ts`, `protocol.ts`); the step
before the launch and its fall-backs (`manager.ts`, `helper-pty.ts`); and what
PR 2 named. The author does not attack it.

Left for later: nothing of this plan. Machines other than this computer and
Codex keep the command (ADR-061).
