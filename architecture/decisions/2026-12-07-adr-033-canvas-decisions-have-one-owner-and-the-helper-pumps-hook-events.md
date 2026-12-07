# ADR-033: Canvas decisions have one owner each, and the session helper pumps hook events

- Status: Accepted (owner approval of the 2.1.3-beta.31 scope, "Yes", and of
  plan v4 on the Agent Canvas, "Approved", both 2026-12-07; planning #536).
  Built by lanes L6 (the app's side) and L13 (the helper's side); recorded by
  lane L11.
- Date: 2026-12-07
- Related: ADR-029 (remote sessions through a device helper), ADR-030 (one
  session helper on every machine), ADR-009 (adversarial review; the passes
  for this change are tabled to the round before stable, #320)

## Context

A canvas decision is the user's approval of a version, or a version sent
back, on the Agent Canvas. The agent learns of it from one short line in its
input that names the canvas. Before 2.1.3-beta.31 the app typed that line at
the session's idle prompt, and a gate that could not type it within 120 s
dropped it. On 6 December four decisions were lost that way; the loss was
said only on the canvas page; and the helper's hook feed lost the turn
openings the app could have used instead (planning #536, RC1, RC2 and RC5).

The owner's direction on the ticket: the session helper receives each
decision for its tab, holds it, and delivers it at the next real chance it
sees from the tab's own hook events, and no decision is ever lost.

Two designs would have let a decision reach the agent twice or not at all.
If both the app and the holder may deliver the same item, a hook reply and a
typed line can each carry it. If the holder's own hook mode writes each event
to a slow app before it answers, a slow app holds every hook mode back, and
Claude Code's hook call can time out before the reply that carries the
decision is read.

## Decision

**D6: one owner per decision.** Each decision is in exactly one place at a
time: with the tab's holder, or with the app. Only the place that has it
delivers it.

- The app's record of each tab's decisions, `src/main/canvas/decision-inbox.ts`,
  is its one door. Nothing types a decision, lists it for a pull, or sends it
  again without a claim from that record: for an item with the holder, a
  take the holder answered `held` (or `none`); for an item with the app,
  refused while a hook reply that carries it is open, and once it is
  delivered.
- The route is decided at each put by where the tab's hooks go, never by
  whether the helper holds the tab (`DecisionRoute`): `holder` when the
  tab's hooks go to a holder that offers `inbox`; `gateway` when the app's
  hooks gateway can answer the main agent's Stop; otherwise `none`, with the
  reason shown, and the line is typed at the idle prompt or pulled by the
  agent (`canvas_inbox`).
- On the holder (`helper/src/inbox.rs`), an item is `held`, `offered` or
  `handed`. A take moves a held or handed item back to the app; an offered
  one is left as it is. The holder keeps at most 32 items for the session's
  life and runs, opens and writes nothing for one.
- The hand-over (D15): to the main agent's `Stop` or `UserPromptSubmit` only
  (an event that names no `agent_id`), the holder's reply offers every held
  item offered fewer than three times. The hook mode prints them only with at
  least 250 ms of its 2 s left, then says so (`inbox.printed`); a connection
  that ends without saying so puts what it was offered back to held. An item
  offered three times waits for the app.
- Never dropped (D9): a decision that cannot be typed yet stays held, its
  tab and the Agent Canvas say why, and a decision whose session ended stays
  in the record, ended, until the user sends it again, copies it or
  dismisses it. A session's end never hands a decision into the next
  conversation.

**D17: the helper pumps hook events.** One thread of the holder, its hook
pump, writes the queued hook events to the attached connection, oldest first,
under that connection's gate. A hook mode's `hook.event` is numbered, queued
and answered at once, so a hook mode's connection is never held, and never
keeps its slot, while the app reads slowly. The queue's bounds (256 events,
2 MiB of payload, oldest dropped first, `lost` counted) hold while the app is
slow, as they do while no connection is attached. The pump also writes
`inbox.state` to the attached app after an item is handed or comes back from
an offer, under the same gate, so the app hears of each change in the order
the inbox changed.

The protocol is `docs/remote/helper-protocol.md` (hook events; the session's
inbox); the frames' shapes on the app's side are
`src/main/session-helper/protocol.ts`.

## Consequences

- A decision reaches the agent at the end of its turn only in a Claude Code
  tab the session helper holds whose launch asked for the inbox. Every other
  tab gets it at the session's idle prompt, held there until it can be typed.
  The Feature Guide's known issues and the 2.1.3-beta.31 changelog say which
  tabs those are.
- The `gateway` route is built but not reachable in production in 2.1.3-beta.31:
  no production path hands the app's in-process gateway to the record. A
  tab on this computer started with the gateway off reads `none`
  (`gateway-off`), and its note says to turn the gateway on and restart the
  tab. That advice works for a tab the session helper holds: its hooks
  switch to its holder only while the gateway takes hook events
  (`session-helper/manager.ts`), so after that restart it reads `holder`.
  For any other tab here it changes nothing yet, as the tab then reads
  `gateway-no-reply`; the surfaces say so. Making the route reachable, or
  retiring it, is open (lane L6's fragment, "needs a re-scope").
- A holder from before 2.1.3-beta.31 offers no `inbox`, so its tab reads
  `none` (`restart-once`) until that session is restarted once.
- The hook mode now prints text that Claude Code adds to the conversation.
  That text comes only from lines the attached app put, each bounded and free
  of control characters, built by the helper's own JSON writer; nothing it
  reads on its standard input is printed
  (`docs/remote/helper-threat-model.md`, 3.13).
- The holder's local protocol gained a capability, six frames and new members
  on `hook.event`, `hook.taken` and `event`. These are owed an adversarial
  pass in the round before stable (#320), as the lane fragments record.
