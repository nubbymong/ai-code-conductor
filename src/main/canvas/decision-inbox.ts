/**
 * The app's record of each tab's canvas decisions, and its one door
 * (nubbymong/aicc_planning#536; plan section 3.4, D6, D9 and D15). One item
 * per decision, keyed as the session's holder keys it
 * (session-helper/protocol.ts INBOX_KEY_RE). A decision is in one place at a
 * time, with the session's holder or with the app, and only the one that has
 * it may deliver it. A decision is never dropped.
 *
 * 2.1.3-beta.31 (lane L6). THE ONE DOOR. Nothing types a decision, lists it
 * for a pull or sends it again without a claim from this record:
 *  - an item with the holder is claimed by a take the holder answered `held`
 *    (it is the app's now); `offered` (a hook reply that carries it is open)
 *    waits for the holder's next word; `handed` (it arrived) ends it; `none`
 *    (the holder does not have it: a new holder, or a crash between a take
 *    and the typing) makes it the app's;
 *  - an item with the app is refused while a hook reply that carries it is
 *    open (`offered`), while another claim holds it, and once it is
 *    delivered.
 * The marker queue and the typing chain (canvas-marker-queue.ts,
 * claude-marker-typing.ts) ask this door; they keep no decision of their own.
 *
 * WHERE A DECISION GOES is decided at each put by where the tab's hooks go,
 * not by whether the helper holds the tab (DecisionRoute):
 *  - `holder`: a holder that offers `inbox` is attached for the tab and its
 *    hooks go to it (attachInboxHolder: the session helper manager registers
 *    one for a held tab here, the remote helper for a tab through the helper
 *    on another machine). The item is put there on filing, whatever the
 *    app's own reading of the turn says, and the holder's hook mode hands it
 *    to the agent in its reply to the main agent's Stop or prompt;
 *  - `gateway`: the tab's hooks go to the app's hooks gateway, and it can
 *    answer them. The app has the item from start to end; the gateway's
 *    reply to the main agent's Stop or prompt carries it (replyFor), and it
 *    is handed only when the request's socket was still open once the reply
 *    was written (replyWritten);
 *  - `none`: nowhere the app can answer (a usual-path SSH tab, a tab started
 *    while the gateway was off, a holder with no `inbox`, a provider that
 *    reads no hook's reply). The item stays with the app, is typed at the
 *    idle prompt, never dropped, and the notice says which of these it is.
 *
 * AT LEAST ONCE (D15). A decision reaches the agent twice in three named
 * cases only: a reply that was printed and whose "printed" word was never
 * written (the holder's side), a typed line the app could not confirm, and an
 * app crash between typing a line and saving that it did. Every line names
 * its canvas's review or version, so a repeat reads as the same decision. A
 * put of a key the holder already has changes nothing there.
 */
import { createHash } from 'crypto'
import type { InboxStateItem, InboxTook } from '../session-helper/protocol'
import { INBOX_ITEMS_MAX, INBOX_KEY_RE, INBOX_LINE_MAX, INBOX_OFFERS_MAX } from '../session-helper/protocol'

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

/** One item as the record keeps it: with the canvas it was filed on, when
 *  the caller named one. */
export interface DecisionInboxRecordItem extends DecisionInboxItem {
  canvasId?: string
}

/** The run screens (SessionProvider.runScreen) of the providers whose CLI
 *  reads a hook's reply: only their decisions are put into a holder or
 *  carried in the gateway's reply. Each such provider's own package names its
 *  run screen here as it loads (readsHookReplyBy); the app asks by the
 *  session's own provider through the registry (readsHookReply), never by a
 *  provider's name. Every other provider keeps its composer door, never
 *  dropped, and retried at its next Stop (canvas-marker-delivery.ts). */
const HOOK_REPLY_SCREENS = new WeakSet<object>()

/** A provider's package: its CLI reads a hook's reply (a Stop's
 *  `decision: block`, a prompt's added context). */
export function readsHookReplyBy(runScreen: object): void {
  HOOK_REPLY_SCREENS.add(runScreen)
}

/** Whether a provider (the registry's, for the session's own provider id)
 *  reads a hook's reply. None, or one whose package did not say so: no. */
export function readsHookReply(provider: { readonly runScreen?: object } | null | undefined): boolean {
  const screen = provider?.runScreen
  return screen !== undefined && HOOK_REPLY_SCREENS.has(screen)
}

/** Why a tab is on the no-reply route, in one word, for its notice (S21, S25). */
export type NoReplyWhy =
  /** A tab on the usual SSH path: it has no hook reply on purpose. */
  | 'usual-ssh'
  /** The hooks gateway was off or not listening when it started, or it holds
   *  no token for the tab. */
  | 'gateway-off'
  /** The hooks gateway runs where it cannot carry a decision in its reply. */
  | 'gateway-no-reply'
  /** Its hooks go to a holder that does not offer `inbox`, one older than
   *  the app's own helper copy: restarting the session once gives it that. */
  | 'restart-once'
  /** Its hooks go to a holder that does not offer `inbox`. */
  | 'holder-no-inbox'
  /** Its hooks were not switched to its holder and stay nowhere the app can
   *  answer (the hooks switch's `no-gateway-hooks`). */
  | 'no-gateway-hooks'
  /** Its provider's CLI reads no hook's reply (it keeps its composer door). */
  | 'composer'

/** How the app reads a tab's route when no holder routed for it is attached. */
export interface RouteReading {
  route: Exclude<DecisionRoute, 'holder'>
  /** With `none`: why. */
  why?: NoReplyWhy
}

/** The holder side of one tab's inbox: the frames on the attached app
 *  connection that acked `inbox` (connection.ts). Each rejects when the
 *  connection is gone or the holder refuses. */
export interface InboxHolderPort {
  put(key: string, line: string): Promise<InboxStateItem[]>
  take(keys: string[]): Promise<Array<{ key: string; was: InboxTook }>>
  list(): Promise<InboxStateItem[]>
  /** Whether the tab's hooks go to this holder now (its hooks switch answered
   *  `switched`, a take-over, or a launch that carried the hook mode). */
  routed(): boolean
}

/** What a claim answers: type it (`go`), not now (`wait`), or nothing to do,
 *  it is delivered or not in the record (`done`). */
export type ClaimAnswer = 'go' | 'wait' | 'done'

/** A gateway reply built from the record: the JSON body and the keys it carries. */
export interface GatewayReply {
  keys: string[]
  body: Record<string, unknown>
}

export interface DecisionInboxDeps {
  /** The route of a tab with no holder routed for it attached. */
  route(sessionId: string): RouteReading
  /** Whether the session's provider reads a hook's reply (readsHookReply). */
  takesHookReply(sessionId: string): boolean
  /** The whole record, after each change (kept with the canvas record). */
  save?(items: DecisionInboxRecordItem[]): void
  /** Told after each change of a session's items (the tab's notice, the canvas). */
  changed?(sessionId: string): void
  log?(message: string): void
}

const DELIVERED: ReadonlySet<DecisionState> = new Set<DecisionState>(['handed', 'typed', 'pulled'])
export const isDelivered = (s: DecisionState): boolean => DELIVERED.has(s)

const VERDICTS = ['approved', 'rejected', 'superseded', 'withdrawn', 'dismissed'] as const
const REVIEW_IN_LINE = /\bcanvas_review (R[0-9]{1,9})\b/
const VERSION_IN_LINE = /\b(v[0-9]{1,9})\b/
const VERDICT_IN_LINE = new RegExp(`\\b(${VERDICTS.join('|')})\\b`, 'i')
const CANVAS_IN_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * The key of the decision a marker line tells: the canvas id and the review
 * id the line names (`canvas_review R3`), or the canvas id, the version and
 * its verdict (`Approved v7 ...`), joined by `:`. A line that names neither
 * is keyed by a digest of its words. Always within INBOX_KEY_RE.
 */
export function decisionKeyOf(canvasId: string | undefined, line: string): string {
  const canvas = typeof canvasId === 'string' && CANVAS_IN_KEY.test(canvasId) ? canvasId : 'nocanvas'
  const review = REVIEW_IN_LINE.exec(line)
  if (review) return `${canvas}:${review[1]}`
  const version = VERSION_IN_LINE.exec(line)
  const verdict = VERDICT_IN_LINE.exec(line)
  if (version && verdict) return `${canvas}:${version[1]}:${verdict[1].toLowerCase()}`
  const digest = createHash('sha256').update(line, 'utf8').digest('hex').slice(0, 16)
  return `${canvas}:x${digest}`
}

/** A line the holder takes: within INBOX_LINE_MAX code points, none a
 *  control character (the marker bound already holds every marker line). */
function lineFits(line: string): boolean {
  // eslint-disable-next-line no-control-regex -- matching the control range IS the point
  return [...line].length <= INBOX_LINE_MAX && !/[\u0000-\u001F\u007F-\u009F]/.test(line)
}

interface Live {
  item: DecisionInboxRecordItem
  /** A claim holds it (it is being typed, or listed for a pull). */
  claimed: boolean
}

export class DecisionInbox {
  private readonly deps: DecisionInboxDeps
  private readonly sessions = new Map<string, Map<string, Live>>()
  private readonly holders = new Map<string, InboxHolderPort>()
  /** What the session helper said of a tab's hooks: they go to its holder
   *  (`holder`, kept while its connection drops and comes back), or nowhere
   *  the app can answer, and why. No note: the gateway reading decides. */
  private readonly notes = new Map<string, NoReplyWhy | 'holder'>()

  constructor(deps: DecisionInboxDeps) {
    this.deps = deps
  }

  private log(message: string): void {
    try { this.deps.log?.(`[decision-inbox] ${message}`) } catch { /* a log line never breaks the record */ }
  }

  private items(sessionId: string): Map<string, Live> {
    let m = this.sessions.get(sessionId)
    if (!m) {
      m = new Map()
      this.sessions.set(sessionId, m)
    }
    return m
  }

  private changed(sessionId: string): void {
    try { this.deps.save?.(this.all()) } catch (err) { this.log(`the record could not be saved: ${(err as Error).message}`) }
    try { this.deps.changed?.(sessionId) } catch { /* a listener never breaks the record */ }
  }

  /** Every item, in filing order per session. */
  all(): DecisionInboxRecordItem[] {
    const out: DecisionInboxRecordItem[] = []
    for (const m of this.sessions.values()) for (const l of m.values()) out.push({ ...l.item })
    return out
  }

  /** One session's items, in filing order (the tab's notice, canvas_inbox). */
  list(sessionId: string): DecisionInboxRecordItem[] {
    return [...(this.sessions.get(sessionId)?.values() ?? [])].map((l) => ({ ...l.item }))
  }

  /** One item, or undefined. */
  get(sessionId: string, key: string): DecisionInboxRecordItem | undefined {
    const l = this.sessions.get(sessionId)?.get(key)
    return l ? { ...l.item } : undefined
  }

  /** The route a put for this session takes now, and why when it is `none`. */
  routeOf(sessionId: string): { route: DecisionRoute; why?: NoReplyWhy } {
    if (!this.deps.takesHookReply(sessionId)) return { route: 'none', why: 'composer' }
    const port = this.holders.get(sessionId)
    if (port && port.routed()) return { route: 'holder' }
    const note = this.notes.get(sessionId)
    if (note === 'holder') return { route: 'holder' }
    if (note !== undefined) return { route: 'none', why: note }
    const r = this.deps.route(sessionId)
    return r.route === 'none' ? { route: 'none', ...(r.why ? { why: r.why } : {}) } : { route: r.route }
  }

  /** What the session helper says of a tab's hooks (HelperInboxDeps.noReply):
   *  nowhere the app can answer, and why; null clears the note, and the
   *  gateway reading decides again. */
  noteRoute(sessionId: string, why: NoReplyWhy | null): void {
    if (why === null) this.notes.delete(sessionId)
    else this.notes.set(sessionId, why)
  }

  /** Items kept from the last run (the saved record), before any tab starts.
   *  An offer that was open when the app went away comes back as waiting,
   *  with that offer counted: its reply may not have been written. */
  load(items: readonly DecisionInboxRecordItem[]): void {
    for (const raw of items) {
      if (!raw || typeof raw.sessionId !== 'string' || typeof raw.key !== 'string' || !INBOX_KEY_RE.test(raw.key) || typeof raw.line !== 'string') continue
      const item: DecisionInboxRecordItem = { ...raw, offers: Number.isSafeInteger(raw.offers) ? Math.max(0, Math.min(INBOX_OFFERS_MAX, raw.offers)) : 0 }
      if (item.place !== 'holder') item.place = 'app'
      if (item.place === 'app' && item.state === 'offered') {
        item.state = 'waiting'
        item.offers = Math.min(INBOX_OFFERS_MAX, item.offers + 1)
      }
      this.items(item.sessionId).set(item.key, { item, claimed: false })
    }
  }

  /**
   * A decision filed for a tab. Kept in the record at once; on the holder's
   * route it is put there too, whatever the app's own reading of the turn
   * says. A key the record has and has not delivered is the same decision:
   * nothing more is put (the line is the newer one). A key it delivered is a
   * new filing of the same decision (a version approved again after a
   * reopen) and starts again. `settled` resolves once the put (if any) has
   * been answered.
   */
  file(sessionId: string, line: string, canvasId?: string, conversationId?: string): { key: string; settled: Promise<void> } {
    const key = decisionKeyOf(canvasId, line)
    const m = this.items(sessionId)
    const had = m.get(key)
    if (had && !isDelivered(had.item.state)) {
      if (had.item.line !== line) { had.item.line = line; this.changed(sessionId) }
      return { key, settled: Promise.resolve() }
    }
    if (had) m.delete(key)
    const route = this.routeOf(sessionId)
    const item: DecisionInboxRecordItem = {
      key,
      sessionId,
      line,
      ...(conversationId ? { conversationId } : {}),
      ...(canvasId ? { canvasId } : {}),
      place: 'app',
      state: 'waiting',
      offers: 0,
      ...(route.route === 'none' && route.why ? { reason: route.why } : {}),
    }
    m.set(key, { item, claimed: false })
    this.prune(sessionId)
    this.changed(sessionId)
    const settled = route.route === 'holder' ? this.putToHolder(sessionId, key) : Promise.resolve()
    return { key, settled }
  }

  /** Keep at most INBOX_ITEMS_MAX items per session: delivered ones go first,
   *  oldest first. One not delivered is never dropped. */
  private prune(sessionId: string): void {
    const m = this.sessions.get(sessionId)
    if (!m || m.size <= INBOX_ITEMS_MAX) return
    for (const [key, l] of m) {
      if (m.size <= INBOX_ITEMS_MAX) break
      if (isDelivered(l.item.state)) m.delete(key)
    }
  }

  /** Give one waiting item of the app's to the holder. On a refusal or no
   *  answer it stays with the app, with the reason. */
  private async putToHolder(sessionId: string, key: string): Promise<void> {
    const port = this.holders.get(sessionId)
    const l = this.sessions.get(sessionId)?.get(key)
    if (!port || !l || l.claimed || l.item.place !== 'app' || l.item.state !== 'waiting') return
    if (!lineFits(l.item.line)) {
      this.log(`${sessionId}: a decision's line does not fit the holder's bound, so the app keeps it`)
      return
    }
    // With the holder from the moment the put is sent: nothing of the app's
    // types it while the put is on its way (a take sent after it is answered
    // after it, on the one connection).
    l.item.place = 'holder'
    l.item.reason = undefined
    let list: InboxStateItem[]
    try {
      list = await port.put(key, l.item.line)
    } catch (err) {
      if (this.sessions.get(sessionId)?.get(key) === l && l.item.place === 'holder' && !isDelivered(l.item.state)) {
        l.item.place = 'app'
        l.item.state = 'waiting'
        l.item.reason = 'holder-put-failed'
        this.log(`${sessionId}: the holder did not take a decision (${(err as Error).message}), so the app keeps it`)
        this.changed(sessionId)
      }
      return
    }
    this.holderSaid(sessionId, list, port)
  }

  /**
   * What the holder says it has (its answer to a put or a list, or the list
   * its pump writes after a hand-over or a return). The app shows what the
   * holder last said; it never works out for itself whether an item with the
   * holder arrived. A handed key is recorded and taken, so the holder can
   * forget it.
   */
  holderSaid(sessionId: string, list: readonly InboxStateItem[], port?: InboxHolderPort): void {
    const m = this.sessions.get(sessionId)
    const handed: string[] = []
    let moved = false
    const said = new Map(list.map((i) => [i.key, i]))
    for (const l of m?.values() ?? []) {
      const s = said.get(l.item.key)
      if (!s) continue
      if (s.state === 'handed') {
        // The holder's word that it arrived stands wherever the app last
        // thought the item was (a put whose answer was lost, then handed).
        if (!isDelivered(l.item.state)) { l.item.state = 'handed'; l.item.place = 'holder'; moved = true }
        l.item.reason = undefined
        handed.push(l.item.key)
        continue
      }
      if (l.item.place !== 'holder') {
        // The holder has an item the app thought it kept (a put whose answer
        // was lost): it is the holder's, unless a claim of the app's holds it.
        if (l.claimed || isDelivered(l.item.state)) continue
        l.item.place = 'holder'
        l.item.reason = undefined
        moved = true
      }
      const state: DecisionState = s.state === 'offered' ? 'offered' : 'waiting'
      const offers = Math.max(0, Math.min(INBOX_OFFERS_MAX, s.offers))
      if (!isDelivered(l.item.state) && (l.item.state !== state || l.item.offers !== offers)) {
        l.item.state = state
        l.item.offers = offers
        moved = true
      }
    }
    // A handed key no item of the app's has (taken already, or from before
    // the app's own record) is taken too: the holder can forget it.
    for (const s of list) if (s.state === 'handed' && !handed.includes(s.key)) handed.push(s.key)
    if (moved) this.changed(sessionId)
    const p = port ?? this.holders.get(sessionId)
    if (p && handed.length > 0) void p.take(handed).catch(() => undefined)
  }

  /**
   * A holder that offers `inbox` is attached for the tab. Its list is read
   * before anything is put: what it handed while the app was away is
   * recorded and taken, and only the waiting items it does not have are put.
   * A key the holder knows is never put again.
   */
  async attachHolder(sessionId: string, port: InboxHolderPort): Promise<void> {
    if (!this.deps.takesHookReply(sessionId)) return
    this.holders.set(sessionId, port)
    let list: InboxStateItem[]
    try {
      list = await port.list()
    } catch (err) {
      if (this.holders.get(sessionId) === port) {
        this.holders.delete(sessionId)
        // Its hooks go to a holder that keeps no decision for it (a session
        // whose launch did not ask: one from before the update, taken over).
        this.notes.set(sessionId, 'holder-no-inbox')
      }
      this.log(`${sessionId}: its holder's inbox list could not be read (${(err as Error).message}), so the app keeps its decisions`)
      this.backToApp(sessionId, 'holder-no-inbox')
      return
    }
    if (this.holders.get(sessionId) !== port) return
    // Its hooks go to this holder, also while its connection drops and comes back.
    if (port.routed()) this.notes.set(sessionId, 'holder')
    const known = new Set(list.map((i) => i.key))
    this.holderSaid(sessionId, list, port)
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const l of m.values()) {
      if (isDelivered(l.item.state) || l.claimed || l.item.place !== 'holder' || known.has(l.item.key)) continue
      // The holder does not have it (a new holder, or a crash between a take
      // and the typing): the app's again, and put once more below.
      l.item.place = 'app'
      l.item.state = 'waiting'
      moved = true
    }
    if (moved) this.changed(sessionId)
    if (!port.routed()) return
    for (const l of [...m.values()]) {
      if (l.claimed || l.item.place !== 'app' || l.item.state !== 'waiting' || known.has(l.item.key)) continue
      await this.putToHolder(sessionId, l.item.key)
    }
  }

  /** The tab's holder connection is gone (or replaced). Items with the
   *  holder stay with it: the next attach reads its list. */
  detachHolder(sessionId: string, port?: InboxHolderPort): void {
    if (port && this.holders.get(sessionId) !== port) return
    this.holders.delete(sessionId)
  }

  /** Whether a holder is registered for the tab (diagnostics, tests). */
  hasHolder(sessionId: string): boolean {
    return this.holders.has(sessionId)
  }

  /** Every item with the holder becomes the app's again (its holder has no
   *  inbox after all), with the reason. */
  private backToApp(sessionId: string, reason: string): void {
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const l of m.values()) {
      if (l.item.place !== 'holder' || isDelivered(l.item.state)) continue
      l.item.place = 'app'
      l.item.state = 'waiting'
      l.item.reason = reason
      moved = true
    }
    if (moved) this.changed(sessionId)
  }

  /**
   * Ask to deliver one item now (type it, list it for a pull, send it
   * again). `go`: the item is the app's and held by this claim until
   * delivered() or release(). `wait`: a hook reply that carries it is open,
   * another claim holds it, or it is with a holder that is not attached now.
   * `done`: it is delivered, or the record has no such item.
   */
  async claim(sessionId: string, key: string): Promise<ClaimAnswer> {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l || isDelivered(l.item.state)) return 'done'
    if (l.claimed) return 'wait'
    if (l.item.place === 'app') {
      if (l.item.state === 'offered') return 'wait'
      l.claimed = true
      return 'go'
    }
    const port = this.holders.get(sessionId)
    // No holder attached now: the app cannot learn whether it arrived. It
    // waits for the next attach, which reads the holder's list.
    if (!port) return 'wait'
    l.claimed = true
    let was: InboxTook = 'none'
    try {
      const took = await port.take([key])
      was = took.find((t) => t.key === key)?.was ?? 'none'
    } catch {
      l.claimed = false
      return 'wait'
    }
    if (this.sessions.get(sessionId)?.get(key) !== l) return 'done'
    if (was === 'handed') {
      l.claimed = false
      if (!isDelivered(l.item.state)) l.item.state = 'handed'
      l.item.reason = undefined
      this.changed(sessionId)
      return 'done'
    }
    if (was === 'offered') {
      l.claimed = false
      if (!isDelivered(l.item.state)) l.item.state = 'offered'
      this.changed(sessionId)
      return 'wait'
    }
    // `held` (the holder gave it up) or `none` (the holder does not have it):
    // the app's now, held by this claim.
    l.item.place = 'app'
    l.item.state = 'waiting'
    this.changed(sessionId)
    return 'go'
  }

  /** A claimed item was delivered: typed at the prompt, or listed for a pull. */
  delivered(sessionId: string, key: string, how: 'typed' | 'pulled'): void {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l) return
    l.claimed = false
    l.item.place = 'app'
    if (!isDelivered(l.item.state)) l.item.state = how
    l.item.reason = undefined
    this.changed(sessionId)
  }

  /**
   * A claimed item was not delivered (a line that could not be typed or
   * confirmed). It goes back: on the holder's route, with a put; otherwise
   * it waits with the app, with `reason` when given.
   */
  release(sessionId: string, key: string, reason?: string): void {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l) return
    l.claimed = false
    if (isDelivered(l.item.state)) return
    l.item.place = 'app'
    l.item.state = 'waiting'
    if (reason) l.item.reason = reason
    this.changed(sessionId)
    if (this.routeOf(sessionId).route === 'holder') void this.putToHolder(sessionId, key)
  }

  /** The reason an item waits, for the tab's notice (the prompt has not read
   *  ready within the bound, its session ended). Never drops it. */
  setReason(sessionId: string, key: string, reason: string): void {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l || isDelivered(l.item.state) || l.item.reason === reason) return
    l.item.reason = reason
    this.changed(sessionId)
  }

  /**
   * The gateway's reply to a hook event of a tab on its route: for the main
   * agent's Stop or prompt (an event with no agent id) of a provider that
   * reads a hook's reply, every waiting item of the app's that no claim holds
   * and that is under the offer cap, marked offered, in filing order. Built
   * before the event is passed on, so the typing that the same Stop sets off
   * skips them. Null when there is nothing to carry.
   */
  replyFor(sessionId: string, event: string, agentId?: string): GatewayReply | null {
    if (event !== 'Stop' && event !== 'UserPromptSubmit') return null
    if (typeof agentId === 'string' && agentId !== '') return null
    const m = this.sessions.get(sessionId)
    if (!m || this.routeOf(sessionId).route !== 'gateway') return null
    const carried: Live[] = []
    for (const l of m.values()) {
      if (l.claimed || l.item.place !== 'app' || l.item.state !== 'waiting' || l.item.offers >= INBOX_OFFERS_MAX) continue
      carried.push(l)
    }
    if (carried.length === 0) return null
    for (const l of carried) l.item.state = 'offered'
    this.changed(sessionId)
    const lines = carried.map((l) => l.item.line).join('\n')
    const body: Record<string, unknown> = event === 'Stop'
      ? { decision: 'block', reason: lines }
      : { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: lines } }
    return { keys: carried.map((l) => l.item.key), body }
  }

  /** The gateway wrote a reply that carried `keys`: handed when the
   *  request's socket was still open once it was written; otherwise back to
   *  waiting, with one offer counted. */
  replyWritten(sessionId: string, keys: readonly string[], delivered: boolean): void {
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const key of keys) {
      const l = m.get(key)
      if (!l || l.item.state !== 'offered' || l.item.place !== 'app') continue
      if (delivered) {
        l.item.state = 'handed'
        l.item.reason = undefined
      } else {
        l.item.state = 'waiting'
        l.item.offers = Math.min(INBOX_OFFERS_MAX, l.item.offers + 1)
      }
      moved = true
    }
    if (moved) this.changed(sessionId)
  }

  /**
   * A pull (the agent's `canvas_inbox`): each undelivered item is claimed
   * first. One the claim took is listed and is delivered by being listed;
   * one whose offer is open is named as arriving, not listed.
   */
  async pull(sessionId: string): Promise<{ listed: Array<{ key: string; line: string }>; arriving: string[] }> {
    const listed: Array<{ key: string; line: string }> = []
    const arriving: string[] = []
    for (const item of this.list(sessionId)) {
      if (isDelivered(item.state)) continue
      const answer = await this.claim(sessionId, item.key)
      if (answer === 'go') {
        listed.push({ key: item.key, line: this.sessions.get(sessionId)?.get(item.key)?.item.line ?? item.line })
        this.delivered(sessionId, item.key, 'pulled')
      } else if (answer === 'wait') {
        arriving.push(item.key)
      }
    }
    return { listed, arriving }
  }

  /** Whether the item is delivered, or not in the record. */
  settled(sessionId: string, key: string): boolean {
    const l = this.sessions.get(sessionId)?.get(key)
    return !l || isDelivered(l.item.state)
  }

  /** The tab's session ended: its holder is gone; what it did not deliver is
   *  kept, with the reason, so the canvas can say so and offer Copy. */
  sessionEnded(sessionId: string): void {
    this.holders.delete(sessionId)
    this.notes.delete(sessionId)
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const l of m.values()) {
      l.claimed = false
      if (isDelivered(l.item.state) || l.item.place === 'holder') continue
      if (l.item.state === 'offered') l.item.state = 'waiting'
      if (l.item.reason !== 'session-gone') { l.item.reason = 'session-gone'; moved = true }
    }
    if (moved) this.changed(sessionId)
  }

  /** One decision leaves the record (its canvas is gone, or the user
   *  dismissed it after Copy). */
  remove(sessionId: string, key: string): void {
    const m = this.sessions.get(sessionId)
    if (m?.delete(key)) this.changed(sessionId)
  }
}

// ── the app's one record ─────────────────────────────────────────────────────

let inbox: DecisionInbox | null = null
const listeners = new Set<(sessionId: string) => void>()

/** Start the app's record (once, at boot: src/main/index.ts), with the items
 *  kept from the last run. */
export function startDecisionInbox(deps: DecisionInboxDeps, kept: readonly DecisionInboxRecordItem[] = []): DecisionInbox {
  if (inbox) return inbox
  inbox = new DecisionInbox({
    ...deps,
    changed: (sessionId) => {
      try { deps.changed?.(sessionId) } catch { /* a listener never breaks the record */ }
      for (const cb of [...listeners]) { try { cb(sessionId) } catch { /* a listener never breaks the record */ } }
    },
  })
  inbox.load(kept)
  return inbox
}

/** The app's record, or null before boot (and in tests that never start it). */
export function decisionInbox(): DecisionInbox | null {
  return inbox
}

/** Told the session id after each change of its decisions (the tab's notice). */
export function onDecisionInboxChanged(cb: (sessionId: string) => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

/** A holder that offers `inbox` is attached for the tab (the session helper
 *  manager for a held tab here, the remote helper for a tab through the
 *  helper on another machine). Nothing before boot. */
export function attachInboxHolder(sessionId: string, port: InboxHolderPort): void {
  void inbox?.attachHolder(sessionId, port)
}

/** The tab's connection that acked `inbox` is gone. */
export function detachInboxHolder(sessionId: string, port: InboxHolderPort): void {
  inbox?.detachHolder(sessionId, port)
}

/** The holder's pump wrote its list after a hand-over or a return. */
export function inboxStateFromHolder(sessionId: string, items: readonly InboxStateItem[], port: InboxHolderPort): void {
  inbox?.holderSaid(sessionId, items, port)
}

/** The agent's pull (`canvas_inbox`, lane L7): claims each item first. */
export function pullDecisions(sessionId: string): Promise<{ listed: Array<{ key: string; line: string }>; arriving: string[] }> {
  return inbox ? inbox.pull(sessionId) : Promise.resolve({ listed: [], arriving: [] })
}

/** A session's decisions, for its notice (lane L7). */
export function listDecisions(sessionId: string): DecisionInboxRecordItem[] {
  return inbox?.list(sessionId) ?? []
}

/** Test seam. */
export function _resetDecisionInboxForTest(): void {
  inbox = null
  listeners.clear()
}
