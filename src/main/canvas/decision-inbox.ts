/**
 * The app's record of each tab's canvas decisions, and its one door
 * (nubbymong/aicc_planning#536; plan section 3.4, D6, D9 and D15). One item
 * per decision, keyed as the session's holder keys it
 * (session-helper/protocol.ts INBOX_KEY_RE). A decision is in one place at a
 * time, with the session's holder or with the app, and only the one that has
 * it may deliver it. A decision is never dropped.
 *
 * 2.1.3-beta.31, the beta's contract (lane L0): the shapes only. Lane L6
 * builds the record (kept with the canvas record), the door and the three
 * routes. Nothing reads or writes this file yet.
 */

/** Where a tab's hooks go, which decides who has its decisions. */
export type DecisionRoute =
  /** To its holder, which offers `inbox`: the holder has each decision until
   *  the app takes it back to type it or to answer a pull. */
  | 'holder'
  /** To the app's hooks gateway: the app has each decision from start to end. */
  | 'gateway'
  /** Nowhere the app can answer: typed at the idle prompt, or pulled. */
  | 'none'

/** Where one decision is now. */
export type DecisionPlace = 'holder' | 'app'

/** What has become of one decision. `handed`: a hook reply carried it to the
 *  agent; `typed`: the app typed it at the prompt; `pulled`: the agent listed
 *  it. The last three are delivered. */
export type DecisionState = 'waiting' | 'offered' | 'handed' | 'typed' | 'pulled'

/** One decision in a tab's inbox. */
export interface DecisionInboxItem {
  /** The canvas id and the review id, or the canvas id, the version id and
   *  its verdict (protocol.ts INBOX_KEY_RE). */
  key: string
  /** The app's session id of the tab that owns the decision's canvas. */
  sessionId: string
  /** The marker line the agent is given (shared/canvas-marker-line.ts). */
  line: string
  /** The conversation it was filed in, when the app knows it. */
  conversationId?: string
  place: DecisionPlace
  state: DecisionState
  /** How many times it has been offered to the agent, 0 to INBOX_OFFERS_MAX
   *  (session-helper/protocol.ts). For an item with the holder it is the
   *  holder's count (InboxStateItem.offers); for one on the gateway's route
   *  it is the app's own, one more each time a reply that carried it was not
   *  delivered (the request's socket had closed before the write). At the cap
   *  the item waits for the idle prompt or a pull. */
  offers: number
  /** While it is not delivered: why, in one word, for the tab's notice. */
  reason?: string
}
