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
  its holder for the inbox (`helper-pty.ts`). The holder takes them from the connection attached
  to the terminal alone (L13's serve.rs answers any other `not-connected`), so a connection is
  attached to the record only once its `term.attach` is answered (`HelperPtyDriver.attachedOn`):
  at the launch, at an attach again, and at a take-over, locally and on another machine. At an
  attach the holder's list is read before any put: a handed key is recorded and taken, never put
  again. Only a list refused `bad-field` (the launch did not ask) reads as "keeps no decision";
  any other failure leaves the note and the items as they are.
- The hooks gateway's reply (`hooks-gateway.ts`; not reachable in production today, see the open
  points): the main agent's Stop or prompt of a tab on the gateway's route is answered with its waiting decisions (`decision: block` with the lines,
  or the prompt's added context), built after the token check and before the event is passed
  on; handed only when the response finished writing while the socket was open, otherwise back
  to waiting with an offer counted. A subagent's event is never answered with one.
- Never dropped (plan D9): a Claude Code marker held past 120 s is still held; its canvas is told
  once why (`busy-timeout`), and it is read every 10 s from then on; its typing later is the
  record's change (typed, the reason cleared). A composer session's marker that was not
  delivered, and one the queue's cap pushed out (`queue-full`), is written again at the session's
  next Stop, unless the record has it delivered by then; the composer door claims from the
  record before it writes, so a Send again while a write is on its way writes nothing more.
- A session's end never hands a decision into the next conversation (the HIGH teardown
  invariant of `sessions/launch-bindings.ts`, kept): what it left undelivered stays in the record
  ENDED, with the reason (`session-gone`; `app-restarted` for what the saved record brings back).
  Nothing claims, puts, carries or pulls an ended item, and no SessionStart hands it on. It comes
  back only by the user's Send again (`sendDecisionAgain`, which types it into the run now), or
  by the list of the holder of a take-over of the session kept running (an adopted attach: what
  that holder still has is the same conversation's; nothing else comes back at a take-over, see
  fix round 2). What a session delivered leaves the record at its end, and the saved record
  keeps only what was not delivered, so the file does not grow with every session.
- A put that had no answer (`timeout`, or the connection lost under it) may have reached the
  holder: the item stays with the holder (`holder-unconfirmed`) until the holder's word (a take,
  or its list) settles it; only a refusal (`busy`, `bad-field`, `not-connected`,
  `unknown-type`) makes it the app's (`holder-put-failed`). A delivered item the holder still
  lists as held is taken. `restart-once` is said only for a holder older than the app's copy
  for its machine (`noInboxWhy`), on the local and the remote side.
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
- The plan's "a session's end keeps what was not delivered and hands it again at the next
  start" was reversed in fix round 1 (review BLOCKER 2): it broke the teardown invariant above.
  Ended items wait for the user's Send again instead.

### Fix round 1 (independent review, 2026-12-07)

BLOCKER 1 (attach before `term.attach`), BLOCKER 2 (the SessionStart re-hand), and the MINORs
and NITs were fixed as above, each with a regression test shown red without its fix. The
decision key is taken from the canvas's own fields (`DecisionRef`: review id, or version and
verdict) when the caller passes them, and the queue and the typing chain key a marker by the
item the record filed (`keyOf`), never by reading the line again; the saved record is validated
field by field. MAJOR 1 and MAJOR 2 are open points below.

### Fix round 2 (independent recheck, 2026-12-07)

- MAJOR: fix round 1's take-over brought back every ENDED item of the tab. The record keeps no
  stamp of the session an item was filed in, and an update or a crash leaves the items of a
  session a Restart ended beside those of the session kept running, ENDED alike, so a decision
  filed before a Restart could be put into the next session's holder after an update. Now a
  take-over brings back only what its holder lists (the holder's list is the only proof the
  item is that conversation's); what was with the app when the run ended stays ENDED for Send
  again. The other way, a launch stamp saved with each item, was not taken: both holders would
  have to carry it, and Send again already covers the rest.
- MINOR: only the tab's registered holder moves an item or brings an ENDED one back. A port
  whose session ended (its connection is open until its term.end is answered) is heard only for
  what it handed, and is never attached again; a claim whose take was on its way at the end
  answers wait (a claim turn, so a Send again in that window is not typed twice); an ENDED item
  whose put is refused keeps the reason it ended with. A holder this run launched that lists an
  ENDED item (by a fault: nothing puts one) gives it back.
- MINOR: the remote attach test checks, on every connection, that its `term.attach` came before
  its first inbox frame and that every list was answered, as the local manager's test does.
- Each with a regression test shown red without its fix (13 mutants, and the builder tip's early
  attach for the remote order check).

### Open points

- NEEDS A RE-SCOPE (review MAJOR 1): the gateway reply route is not reachable in any production
  setup today. The reply is wired only to an in-process `HooksGateway` set through `setGateway`,
  and production never sets one: with hooks on, the gateway set is the proxy to the gateway's own
  utility process (`ServiceSupervisor`, hooks-host-core), which carries no reply source across;
  the in-process gateway of its fail-open is the proxy's own and is never passed to
  `setGateway`; with hooks off, the in-process gateway never listens. So every tab not on the
  holder's route reads `none` (`gateway-no-reply` or `gateway-off`): its decision is typed at
  the idle prompt, never dropped, with the reason in the record. Making the route real needs
  `service-transport.ts`, `hooks-host-core.ts` and `hooks-gateway-proxy.ts`, none of them this
  lane's. The builder's earlier note here ("wired to the fail-open fallback") was wrong.
- NOT BUILT (review MAJOR 2): the app-machine check rows of `tests/e2e/remote-app-machine.spec.ts`
  for the inbox. Owners: the holder rows (a decision put, handed at a Stop, taken back) run as
  the live legs of `tests/live/remote-inbox.live.ts` on the integration branch once L13.3's
  helper is in; the gateway row waits for the re-scope above; the SSH row needs the canvas pane
  and a fake CLI ready prompt in that spec, a file this lane was not given.
- For lane L7 (renderer): the canvas notice's words for `busy-timeout` (the undelivered-line
  table, `UNDELIVERED_WORDS`) still say the agent did not get the line; with D9 it is still held
  and typed later. Drive the notice from `onDecisionInboxChanged` / `listDecisions` (an item
  typed after it was told late shows as delivered). Pass `DecisionRef` from `canvas:agentMarker`
  into `deliverCanvasMarker`. Give ended items (reasons `session-gone`, `app-restarted`) Send
  again and Copy; Send again is also the only way back for what a take-over's holder does not
  list (fix round 2). The notice's Dismiss after Copy calls `remove()`, which has no caller yet:
  ENDED items are kept with no end, so that dismiss is the only way they leave the record. New
  reason words to show: `queue-full`, `holder-unconfirmed`, `holder-put-failed`.
- For lane L12 (integration): this lane's `src/main/index.ts` lines sit outside the window the
  scope gave it (near 1085-1098): the record's import with the others at the top, and the boot
  block that starts the record and wires the gateway's reply (about 1088-1155). Keep them in the
  merge.
- `tests/live/remote-inbox.live.ts` needs lane L13.3's helper; its CI step (the paste check's
  shape, `REMOTE_INBOX_CLAUDE`, an rc step reading `.aicc-e2e-inbox-env`) is lane L12's to add
  to ci.yml. The background-agent case is covered there by a subagent's Stop handed nothing,
  not by a real background agent (the model stand-in scripts no agent call).

### ADR-009 note for #320 (the pre-stable pass), A8 and A9

What this lane gives the attack surface, for that pass to attack:

- A8, the helper protocol on the app side: the inbox frames are sent only on a connection that
  acked `inbox` and is the one attached to the terminal (the holder refuses any other
  `not-connected`; the app attaches a connection to the record only once its `term.attach` is
  answered), which the app asks for only for a provider whose CLI reads a hook's reply; the
  key, the line (400 code points, no control character) and the take's 32 keys are checked
  before anything is sent; `inbox.state` and `inbox.took` are read strictly (fields, states, the
  three-offer cap, 32 items, one entry per key asked); the pump's list is read only on such a
  connection. Cases to attack: a take that pulls a decision away just before its Stop, a reply
  reaching a subagent's hook, replay after an attach, a handed key made held again, a second
  connection to the same holder reaching the inbox, an adopted attach that is not the same
  conversation (only what its holder lists is taken back), a frame or an attach from the port
  of a session that ended (only a handed word is heard from it).
- The teardown invariant (a decision is never written into another conversation) is kept with
  ENDED items; the plan's SessionStart re-hand was reversed in fix round 1, and fix round 2
  takes only the take-over holder's own list as proof an ended item is its conversation's. Cases
  to attack: an ended item reaching the typing without the user's Send again (a list from a
  holder that is not a take-over's, a load, a re-filing, a take-over after a Restart and an
  update or a crash, a claim on its way across a session's end), and the saved record edited by
  hand.
- A9, the gateway's reply (not reachable in production today: the open point above; attack it
  once the re-scope wires it): built only after the per-session token check, keyed by the
  authenticated session, only for the main agent's Stop or prompt, and marked handed only on a
  response that finished writing on an open socket. Cases to attack: the same instruction path
  for a local tab not on the helper and for a held tab whose hooks stayed on the gateway; text
  that reaches the model as an instruction (the line is the canvas pane's marker line only).
