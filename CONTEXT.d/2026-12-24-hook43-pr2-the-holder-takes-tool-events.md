## 2026-12-24 -- The session's holder can take the two tool events by http on this computer (lane HOOK43 PR 2, ADR-061)

Why: a tool call in a held Claude Code session starts processes for its two
hook events. After the first step (beta.40) the reading was still 737 processor
seconds an hour against a line of 72. This is the holder's half of having the
CLI post those two events to the session's own holder. Nothing in the app asks
for it yet, so nothing changes for a user.

What changed:

- `helper/src/hook_http.rs`, standard library only: a listener on 127.0.0.1,
  on a port the system picks, with a token of 32 random bytes; `POST /event`,
  one request a connection, an answer that is a status and no body; bounded at
  8 KiB of head, 4 MiB of body, 2 s a request, 32 connections and 8 MiB of
  bodies.
- It opens only in a holder started with `hold --hook-port`, when the app asks
  (`hook.listen`, capability `hook-http`, offered last), before the launch,
  once. It stays bound until the holder's process ends.
- An event that comes that way is read and cut by `hook::event_from`, as the
  hook mode's is, and queued by one function for both ways in (`keep_event`).
  One that is not kept is counted in `refused`.
- The "No networking" CI step allows that one file and its test, and holds it
  to 127.0.0.1.
- Helper 0.6.0. Protocol section 15, threat model 3.4, 3.10 and 3.13.

Red first: the helper script tests failed on this PC before `ci.yml` and the
documents (the three tests of the step, red on the tree itself before a line
is planted, then section 15's numbers). CI run 51500585894
(head b921d58c0) failed at the No networking step, which saw the new test
file. CI run 51501121778 (head e2fff8bc3, the step amended) built and then
failed all 26 tests of `helper/tests/hook_http.rs` on Linux and Windows: no
capability, and `unknown option --hook-port`. The review round's own red run is
51519916801 (head 681e028d5): `a_body_with_no_room_in_its_time_gets_the_same_200_and_is_counted`,
`a_body_that_never_comes_whole_gets_the_same_200_and_is_counted` and
`a_connection_whose_event_panics_gives_its_place_back` red in all six Helper jobs.
Each mutant of that round turned a test red: a token taken from after the body,
`without_the_token_it_is_401_and_the_body_is_neither_waited_for_nor_kept`; bound
to every address, `it_listens_on_127_0_0_1_only_with_a_token_of_its_own`;
answered only once handed to the app,
`the_answer_comes_while_the_attached_app_reads_nothing`; asked for without
`local`, `hook_http_is_offered_last_and_is_asked_for_only_beside_local`; answered
before the event is queued, `the_answer_is_sent_only_once_the_event_is_queued`.

Each promise, and the test that holds it on the new way in (in
`helper/tests/hook_http.rs` unless a file is named):

- P1 events wait with no app attached, oldest first, bounded, the dropped ones
  counted: `events_wait_while_no_app_is_attached_and_the_last_256_come_in_order`
  (the 2 MiB bound is the queue's own, one queue for both ways in). One that
  found no room for its body, or did not come whole, is counted too:
  `a_body_with_no_room_in_its_time_gets_the_same_200_and_is_counted`,
  `a_body_that_never_comes_whole_gets_the_same_200_and_is_counted`.
- P2 nothing of one app run stays in what the CLI reads once: the port and
  token are the holder's, `the_port_and_token_outlive_the_apps_connection`.
- P3 a tool call does not stand still:
  `a_head_sent_a_byte_at_a_time_is_cut_at_two_seconds`,
  `connections_that_send_nothing_do_not_hold_up_a_good_one`,
  `the_answer_comes_while_the_attached_app_reads_nothing`. The CLI's own limit
  is the entry's `timeout`, which PR 3 writes.
- P4 the answer carries no decision:
  `the_same_payloads_give_the_same_stored_event_by_the_command_and_by_http`
  (the exact bytes of the answer),
  `the_answer_is_sent_only_once_the_event_is_queued`.
- P5 one numbering, in order:
  `events_wait_while_no_app_is_attached_and_the_last_256_come_in_order`; the
  app takes none twice and says what is missing, unchanged
  (`tests/unit/main/session-helper-manager.test.ts`).
- P6 a payload is checked before it counts:
  `the_same_payloads_give_the_same_stored_event_by_the_command_and_by_http`,
  `a_dropped_event_is_answered_the_same_and_counted_as_refused`.
- P7 only declared kinds:
  `a_dropped_event_is_answered_the_same_and_counted_as_refused`.
- P8 canvas decisions stay on the hook mode:
  `a_stop_by_http_takes_no_canvas_decision`.
- P9 the sudo window: the app is sent the same `event` either way
  (`the_same_payloads_give_the_same_stored_event_by_the_command_and_by_http`),
  and its rule is unchanged: "its CLI's first hook event ends the window",
  `tests/unit/remote-helper/remote-sudo.test.ts`.
- P10 a refusal is one the app can act on:
  `a_holder_started_without_the_flag_refuses_and_opens_no_port`,
  `it_is_refused_a_second_time_and_after_the_launch`. Putting the gateway
  hooks back for an http entry is PR 3's.
- P11 the user's own hooks: the holder writes no settings. PR 3's.
- P12 a remote machine gets no port:
  `a_holder_started_without_the_flag_refuses_and_opens_no_port`, and on each
  remote leg `tests/live/remote-helper-device.live.ts` ("a holder on this host
  refuses hook.listen and opens no TCP port") and
  `tests/live/remote-windows-host.live.ts` (`noHookPortOn`).
- P13 Codex's hook command text: not touched; "the hook command is the same
  text for every session", `tests/unit/providers/codex/spawn-hooks.test.ts`.
- P14 who can reach it, and what is trusted:
  `without_the_token_it_is_401_and_the_body_is_neither_waited_for_nor_kept`,
  `an_origin_or_another_host_is_refused`,
  `it_listens_on_127_0_0_1_only_with_a_token_of_its_own`,
  `a_relays_and_a_hook_modes_connection_are_refused`.
- P15 a fault of the app's is quiet in the CLI:
  `a_dropped_event_is_answered_the_same_and_counted_as_refused` (the same empty
  200), `nothing_the_holder_writes_names_the_token_or_the_address`. The one log
  line that says why is the app's, PR 3.

Assumed, not yet known: how the real CLI frames the request. Its documentation
says it sends the event "as the POST request body with `Content-Type:
application/json`" and takes "2xx with an empty body" as success with no
output. It does not say whether the request has a `Content-Length` or is
chunked, what `Host` it names, or whether it sends `Origin`. The listener
assumes a `Content-Length`, a `Host` of `127.0.0.1:<port>`, no `Origin` and no
proxy in between; the rest is refused. This must be read from the real CLI
before PR 3 writes an entry.

Adversarial pass (ADR-009): owed to the one adversarial pass over the release
candidate (ADR-009). What it has to look at, as changed here: the loopback
listener and its token (`helper/src/hook_http.rs`), `hold --hook-port`, the
`hook.listen` request, the capability `hook-http`, and the changed CI check
(the "No networking" step, which now allows that one file and its test). The
author does not attack it.

No changelog line: nothing a user can see yet.

Left for PR 3: the app passes `--hook-port` for holders on its own computer
only, asks `hook.listen` before the launch, writes the two http entries (URL,
`X-CCC-Hook-Token`, a `timeout` of seconds, since the CLI's default is 600),
falls back to the command form where the holder has no `hook-http` or refuses,
and says why once in the log.
