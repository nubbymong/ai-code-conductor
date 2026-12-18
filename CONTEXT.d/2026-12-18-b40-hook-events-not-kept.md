## 2026-12-18 -- OPT40 PR 4: nobody keeps hook events (beta.40)

What changed. A session's hook events were kept in three places in main, up to 1,000 of up
to 8 KB each (8 MB a session, 200 MB at 25 sessions): the gateway's ring
(`HooksGateway.buffers`), the proxy's mirror of the hooks process
(`HooksGatewayProxy.buffers`) and the session helper's ring (`helperRings` in
`session-signals/hooks.ts`). The one reader of that history outside main was the Agent Canvas
notice for the second provider, and it asked only "has this session sent any event?". All
three rings go, with the merge of two rings and its arrival order, the overflow marks, the
hand-over at fail-open (`seedBuffers`), `getBuffer`, and the channels `hooks:get-buffer`,
`hooks:dropped` and `hooks:session-ended`. Nothing about the Hooks feed on screen changes: no
word, no look, no timer, no toast.

In their place, one set (`heard`, `session-signals/hooks.ts`): the sessions an event was
heard from in this run. Set where a ring was fed (the gateway's subscriber, only while the
gateway still holds the session's token, so an event of a run that is over sets nothing; the
helper path), cleared where a ring was: the run's end (the gateway's or the proxy's
`unregisterSession` of a token it held, through `setSessionEndedSink`, also across the
fall-back; `endHelperHooks`) and the hooks switch going off (`dropHeardHooks`, for the
in-process gateway, the proxy with its hooks process and the proxy after its fall-back). One
call asks it: `hooks.heard(sessionId)`, channel `hooks:heard`, a boolean (anything but a
non-empty string of at most 256 characters answers false).

The window gets `{ sessionId, event, agentId, ts }` and nothing else (`HookEventSignal`,
made by `hookEventSignal()` at the three places an event reaches it); `imagePaste.ts` reads
the session, the event and the agent id, and needed no change. Parts of main that act on an event (attention source, effort
tracker, rules engine, the Watchdog's StopFailure, the second provider's start, the canvas
marker queue) get it whole as before: `feedEntryOf` still redacts and bounds it first, then
the fan-out. The 8 KB bound stays for what crosses from the hooks process; that process now
posts each entry through the gateway's own `subscribe`, so its `emit` carries nothing.

Memory, measured. `tests/unit/main/hook-events-not-kept.test.ts` reads `heapUsed` after a
forced collection (`--expose-gc` through `v8.setFlagsFromString`, `gc()` twice), before and
after 25 sessions x 2,000 events of an ~8 KB bounded payload (the ring's cap is 1,000), after
a short warm-up of 100 events a session so a first event's one-off cost is not read as what an
event keeps; the suite's logger and status-spy mock records are cleared meanwhile, as they are
the test's memory. On the code before this change main held 224.1 MB more through the
gateway's ingest, 191.7 MB through the proxy's mirror and 199.2 MB through the helper path;
after it, -0.01, -0.00 and -0.00 MB (the test's limit is 2 MB). What leaves main for the
window goes from up to 8 KB an event to about 100 bytes (the test's limit is 300). A
reader's full payload field still arrives (notification_type, effort.level, transcript_path,
the StopFailure error, the second provider's start) on the gateway and the helper path, and a
payload over the bound reaches them cut to 8 KB: 10 control cases that were green before and
after. Mutants that turn it red: the small event carrying the payload (2 tests), heard()
surviving the run's end (5), the switch going off forgetting nothing (1), redaction after the
fan-out on either path (6 each), and the fall-back losing heard (1).

Guards that only go down. `tests/wp1/session-contract.json`: five stores off
(`HooksGateway.buffers`, `HooksGateway.overflowLatched`, `HooksGatewayProxy.buffers`,
`helperRings`, `helperOverflowed`), one on (`heard`): stores 131 to 127, `notHeld` 121 to 117.
Teardown ledger: the rows `gateway buffers`, `hooks helperRings` and `hooks helperOverflowed`
go, `hooks heard` comes (a remote tab's holder ends it; the sweep of a tab with no token does
not: `unregisterSession` tells the sink only for a token it held).

ADR-009 note (for the adversarial pass, which the author does not run). The hooks gateway and
IPC/preload are listed paths. Surface: three channels go (`hooks:get-buffer`, `hooks:dropped`,
`hooks:session-ended`), one comes (`hooks:heard`, a boolean, input validated: a non-empty
string of at most 256 characters), and `hooks:event` carries four fields where it carried the
whole entry, so the window sees less. The gateway: redaction (`feedEntryOf`) is still in front
of every reader; the fan-out is still after it, on both paths; the per-event bound is unchanged;
no new listener, no new port, no new file.

Behaviour that moved, so a reviewer does not find it by accident.
- Services shows `Trimmed` from `metrics().dropsTotal`; nothing is trimmed now, so it reads 0
  for good. Removing the counter is a visible change and is left to a decision (PR 5 or the
  Services owner), not made here.
- The switch going off now forgets every session heard for all three gateway kinds; the proxy
  with its hooks process used to keep its mirror at a stop.
- A gateway run end clears `heard` for that session whichever path set it (one set, as the
  plan says); a tab with no token is untouched.
- `tests/e2e/remote-app-machine.spec.ts` `directHookArrived` asks `hooks.heard`: "any event
  of the current run" in place of "a SessionStart since t"; the run's identity is carried by
  the clear at the run's end. CI-only; not run on this PC.
- Files outside the brief's list, each for a dead name or a comment: `service-transport.ts`
  (the `dropped` message), `service-supervisor.ts` (its forward condition),
  `bound-feed-payload.ts` (header), `session-contract.json` and the two ledger tests.

What PR 4 leaves. `SessionSecretRecord` in `hooks-types.ts` is unused (PR 3 owns the secrets);
the hooks-process `emit` option is optional now and carries nothing (PR 5, with the emit
publisher); the Trimmed counter above; the changelog line sits last in the beta.40 entry, so
a merge with the other PRs' lines may need a hand. The cloud agent engine question from the
plan has no answer yet and the default stands (it stays), which PR 4 does not touch.

User-facing surface sweep: changelog line (done). `app-knowledge.ts`, the tips library, the
tour and the README need nothing: no feature, setting, screen or word changed.
