## 2026-12-07 -- beta.31 lane L6: canvas decisions through the session helper, the app side (#536)

Premise: aicc_planning#536. Four canvas decisions filed on 6 Dec never reached the agent: the
typing gate dropped a marker it could not type after 120 s (RC1), the drop was shown only on
the canvas page (RC2), and the helper's hook feed lost turn openings (RC5). The owner's
direction on the ticket: the session helper receives each decision for its tab, holds it, and
delivers it at the next real opportunity; a decision is never lost. The owner approved the
beta.31 scope on 2026-12-07 ("Yes") and plan v4 on the Agent Canvas the same day ("Approved").
This lane is the app side (plan section 3.4); the helper side is lane L13.

### What it builds

- The app's record of each tab's decisions and its one door, `src/main/canvas/decision-inbox.ts`
  (plan D6). One item per decision, keyed by its canvas and review (or version and verdict), in
  one place at a time: with the tab's holder or with the app. Nothing types a decision, lists
  it for a pull or sends it again without a claim from the record: for an item with the holder,
  a take the holder answered `held` (or `none`); for an item with the app, refused while a hook
  reply that carries it is open and once it is delivered. Saved beside the canvas records
  (`canvas/decision-inbox.json`, at most every 250 ms and at the quit), so it outlives a
  restart; an offer open at a restart comes back as waiting with that offer counted.
  `session-input`'s `submitMarker` needed no change: it already passes the canvas id the key
  is made from.
- The route is decided at each put by where the tab's hooks go, never by whether the helper
  holds the tab: `holder` (its hooks switch answered `switched`, or a take-over, and its holder
  acked `inbox`), `gateway` (the app's hooks gateway can answer its Stop), or `none` with the
  reason shown (`usual-ssh`, `gateway-off`, `gateway-no-reply`, `restart-once`,
  `holder-no-inbox`, `no-gateway-hooks`, `composer`). A tab through the helper on another
  machine attaches the same way (`remote-helper/session.ts`). Whether a provider's CLI reads
  a hook's reply is said by its own package (Claude Code's run screen, `readsHookReplyBy`) and
  asked through the registry for the session's own provider (`readsHookReply`), never by a
  provider's name (the provider-name ratchet).
- The inbox frames on the holder connection (`connection.ts`: `inboxPut`, `inboxList`,
  `inboxTake`, the pump's `inbox.state`), acked only when asked for and offered; the launch asks
  its holder for the inbox (`helper-pty.ts`). At an attach the holder's list is read before any
  put: a handed key is recorded and taken, never put again.
- The hooks gateway's reply (`hooks-gateway.ts`): the main agent's Stop or prompt of a tab on
  the gateway's route is answered with its waiting decisions (`decision: block` with the lines,
  or the prompt's added context), built after the token check and before the event is passed
  on; handed only when the response finished writing while the socket was open, otherwise back
  to waiting with an offer counted. A subagent's event is never answered with one.
- Never dropped (plan D9): a Claude Code marker held past 120 s is still held; its canvas is told
  once why (`busy-timeout`), and it is read every 10 s from then on. A composer session's marker
  that was not delivered is written again at the session's next Stop. What a session's end left
  undelivered stays in the record with the reason, and its next SessionStart (a new run, or
  `/clear`) hands it to the typing again. `sendDecisionAgain` is the Send again entry.
- The holder's screen for the prompt reading (plan D14): a tab whose door hands its holder's
  screen reads the prompt there, not on the renderer's view.
- The hook feed's log (fact F12): a gap in `seq` split into the app's own drops while the
  route was off, the holder's `lost`, and the rest; at most once a minute the largest `spent`
  and `held` and the `refused` count. The event's field list takes the three members on a
  connection that acked `inbox`; an older holder's events read as before. The open agent calls
  of the marker queue also reset at the fallback bound (RC5's consequence; SessionStart already
  did).

### Where the plan and L0 differ, and what was followed

- None in the frame shapes: L0's types and bounds were built to as they are.

### Open points

- The default hooks gateway runs in its own utility process (`ServiceSupervisor`,
  hooks-host-core). The reply is wired only to an in-process gateway (the fail-open fallback),
  because carrying it across needs `service-transport.ts`, `hooks-host-core.ts` and
  `hooks-gateway-proxy.ts`, which are not this lane's files. Until then a tab on the default
  gateway reads the `none` route with `gateway-no-reply`: its decision is typed at the idle
  prompt, never dropped, and the reason is in the record.
- The canvas notice's words for `busy-timeout` (the renderer's undelivered-line table,
  `UNDELIVERED_WORDS`) still say the agent did not get the line; with D9 the line is still held
  and typed later. The renderer is not this lane's.
- `tests/live/remote-inbox.live.ts` needs lane L13.3's helper; its CI step (the paste check's
  shape, `REMOTE_INBOX_CLAUDE`, an rc step reading `.aicc-e2e-inbox-env`) is lane L12's to add
  to ci.yml. The background-agent case is covered there by a subagent's Stop handed nothing,
  not by a real background agent (the model stand-in scripts no agent call).

### ADR-009 note for #320 (the pre-stable pass), A8 and A9

What this lane gives the attack surface, for that pass to attack:

- A8, the helper protocol on the app side: the inbox frames are sent only on a connection that
  acked `inbox`, which the app asks for only for a provider whose CLI reads a hook's reply; the
  key, the line (400 code points, no control character) and the take's 32 keys are checked
  before anything is sent; `inbox.state` and `inbox.took` are read strictly (fields, states, the
  three-offer cap, 32 items, one entry per key asked); the pump's list is read only on such a
  connection. Cases to attack: a take that pulls a decision away just before its Stop, a reply
  reaching a subagent's hook, replay after an attach, a handed key made held again.
- A9, the gateway's reply: built only after the per-session token check, keyed by the
  authenticated session, only for the main agent's Stop or prompt, and marked handed only on a
  response that finished writing on an open socket. Cases to attack: the same instruction path
  for a local tab not on the helper and for a held tab whose hooks stayed on the gateway; text
  that reaches the model as an instruction (the line is the canvas pane's marker line only).
