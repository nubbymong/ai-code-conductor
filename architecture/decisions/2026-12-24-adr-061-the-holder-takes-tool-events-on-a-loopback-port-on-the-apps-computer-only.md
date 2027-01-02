# ADR-061: The holder takes a session's tool events on a loopback port of its own, on the app's computer only

- Status: Accepted (2.1.3-beta.43). The holder's half and the app's half are
  built: from 2.1.3-beta.43 the app asks for the port for a Claude Code
  session on its own computer whose CLI would post there, and writes the
  command form otherwise.
- Date: 2026-12-24
- Related: ADR-030 (one session helper on every machine; this ADR amends its
  "no daemon, no port"), ADR-048 (hook events of a held session go through the
  holder), ADR-033 (canvas decisions), ADR-047, ADR-045 (the harness contract),
  ADR-050 (one session contract), ADR-009 (the adversarial review note is in
  the change's `CONTEXT.d` fragment). `docs/remote/helper-protocol.md` section
  15 is the request and the listener; `docs/remote/helper-threat-model.md`
  3.4, 3.10 and 3.13 are what they open.

## Context

Hook events of a held session go through a command, so that they outlive the
app (ADR-030, ADR-048). On Windows each event costs four processes and about
57 ms of processor, a working hour makes about 3,200 to 5,400 events on one
measured PC, and 97.5 % of them come before and after a tool call.

## Decision

1. The two tool-call kinds, `PreToolUse` and `PostToolUse`, go by http to the
   session's own holder, on the app's computer only.
2. The address and a random token live as long as the holder, and the CLI
   ends with it.
3. Every other kind, every remote session and Codex keep the command.
4. A holder opens the port only when the app asks (`hook.listen`), and only if
   it was started for this computer (`hold --hook-port`).
5. The holder's listener is one file, `helper/src/hook_http.rs`, written
   against the standard library alone. It does its own framing and nothing
   else: the event is read by the same code as the hook command's.

## Rejected

- The app's gateway first: the CLI reads its settings once and has no second
  address, and a port that outlives its owner can be taken by another program.
- Fewer kinds: each has a reader.
- A tool hook through the relay: what it does with an unreadable answer is to
  refuse the call.
- A second program without a console: still a process for every event.

## Consequences

- ADR-030's "no port" holds for every machine but the app's own.
- The CI check against networking code allows one file, and holds that file to
  127.0.0.1 and to no outgoing connection.
- Another user of the same computer can make a tool call wait: up to 5 s for
  each of its two events, so about 10 s for a tool call if whoever holds the
  port never answers. It can read or add nothing.
- Another program of the same user can read the CLI's settings, and so the
  token: it can add an event of the two kinds to that session's list, which
  it can already do through the holder's own endpoint.
