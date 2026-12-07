## 2026-12-07 -- beta.31 lane L13: the helper's decision inbox (planning #536)

Premise: canvas decisions were lost between the canvas and the agent's input (#536: four lost
on 6 Dec, the screen gate dropping a marker it could not type after 120 s). The owner's
direction on the ticket: decisions go through the session helper, which holds each one and
delivers it at the next real chance it sees from the tab's own hook events. The owner approved
the beta.31 scope on 2026-12-07 ("Yes") and plan v4 on the Agent Canvas ("Approved"). This
lane is the helper's half, in Rust, built to the L0 contract
(`src/main/session-helper/protocol.ts`) byte for byte. The app's half is lane L6; until it
lands no connection the app makes acks `inbox` and nothing a user sees changes.

### The four steps

- L13.1, the hook pump (D17). One thread of the holder writes hook events to the attached
  connection, under its gate, so a slow app holds them in the queue's bounds instead of holding
  back the hook modes. A hook mode turned away at a full door (`busy`) tries again every 50 ms
  inside its 2 s. An event dropped while the pump wrote it counts only the drops after it.
- L13.2, the store and its frames. `helper/src/inbox.rs`: at most 32 items, each a key, one
  line of up to 400 characters, a state (`held`, `offered`, `handed`) and an offer count; the
  frames `inbox.put`, `inbox.take`, `inbox.list`, `inbox.state`, `inbox.took`, read strictly.
  `term.launch` takes `inbox: true`. Only the attached connection that acked `inbox` beside
  `local` may send the frames, and only in a session whose launch asked for the inbox.
- L13.3, the hand-over (D6, D15). The holder offers `inbox`, last. To the main agent's `Stop`
  or `UserPromptSubmit` (no `agent_id`) from a hook mode that acked it, `hook.taken` carries
  `offer`: every held item offered fewer than three times. The hook mode prints one JSON object
  (Stop: `decision` `block` with the lines as the reason; prompt: `additionalContext`) inside
  its 2 s, then sends `inbox.printed`; a connection that ends without it puts its items back to
  held, one offer counted. After either, the pump writes one `inbox.state` to the attached app.
  The hook mode's cut keeps `agent_id`, so a subagent's large event still says whose it is.
- L13.4, the numbers (fact F12). To a connection that acked `inbox`, an event whose hook mode
  said what it `spent` carries that, `held` (milliseconds in the queue) and `refused`
  (connections the door turned away since the last event written).

### Choices the L0 contract leaves open

- A put of a new key into a full inbox is `busy` and the connection stays; a frame from a
  connection that is not attached is `not-connected`.
- `inbox.printed` from a connection offered nothing changes nothing.
- An `inbox.state` push whose write fails is not written again: the next attach reads the list
  itself, as L0 says the app does.
- `spent` is taken on any connection that acked `hooks`; only the hook mode that saw `inbox`
  offered sends it.

### ADR-009 notes for #320

The owner tabled adversarial passes for betas to one round before stable; these are the
touches that round must cover.

- The holder's local protocol (`helper/src/serve.rs`, `helper/src/request.rs`,
  `helper/src/inbox.rs`): a new capability, five app frames, one hook-mode frame and new members
  on `hook.event`, `hook.taken` and `event`. Every frame has exactly its fields, read strictly;
  wrong-role frames are `unknown-type` and a close, as for `sudo`.
- The hook mode's standard output (`helper/src/hook.rs`): from this lane it prints, for the main
  agent's Stop or prompt only, text that Claude Code adds to the conversation. The text comes
  only from lines the attached app put; each line is bounded and free of control characters,
  and the object is built by the helper's own JSON writer.
- The door count (`helper/src/serve.rs`): a counter the door adds to and the pump reads; it
  changes nothing the holder does.

Code: `helper/src/inbox.rs`, `helper/src/serve.rs`, `helper/src/hook.rs`,
`helper/src/holder.rs`, `helper/src/request.rs`; tests in each and in `helper/tests/hooks.rs`;
protocol: `docs/remote/helper-protocol.md` (hook events, the session's inbox). Rust was built
and tested in CI only (`ci.yml`, `helper` and `remote_helper_e2e`).
